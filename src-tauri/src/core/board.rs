//! The GitHub sections: a project's issues and Actions runs, read through the user's own `gh` like
//! pull requests are (see `github.rs`). Read-only but for two writes the user makes by hand: an
//! issue's or a pull request's labels (`set_labels`), and closing or reopening one (`set_state`).
//! Nothing here writes to the repository.

use super::github::{author, classify, gh, logins, nodes, parse_labels, repo_slug, run, s, time, Failure};
use super::model::{Issue, IssueDetail, Issues, ItemState, JobLog, Label, LinkedPr, LogLine, PrReply, RunDetail, RunJob, RunStep, WorkflowRun, WorkflowRuns};
use super::git;
use crate::tr;
use anyhow::{anyhow, bail, Result};
use serde_json::Value;
use std::path::Path;
use std::time::Duration;

/// Issues listed at most: the most recently updated ones.
pub const ISSUE_LIMIT: u32 = 100;
/// Workflow runs listed at most: the latest ones.
pub const RUN_LIMIT: u32 = 100;
/// The most of a job's log read.
pub const LOG_LIMIT: usize = 20 * 1024 * 1024;
/// Lines of the failed step shown (its end); lines of the log's end when no step failed visibly.
pub const STEP_LINES: usize = 150;
pub const TAIL_LINES: usize = 80;
const LOG_TIMEOUT: Duration = Duration::from_secs(60);

/// `host`, `owner`, `name` of the project's GitHub repository.
struct Repo {
    host: String,
    owner: String,
    name: String,
}

fn repo(web_url: Option<&str>) -> Option<Repo> {
    let slug = web_url.and_then(repo_slug)?;
    let mut parts = slug.split('/').map(str::to_string);
    Some(Repo { host: parts.next()?, owner: parts.next()?, name: parts.next()? })
}

fn no_github() -> anyhow::Error {
    anyhow!(tr!("这个项目没有 GitHub 远程仓库", "This project has no GitHub remote"))
}

fn unreadable() -> anyhow::Error {
    anyhow!(tr!("看不懂 gh 的输出", "Couldn't read gh's output"))
}

fn json(text: &str) -> Result<Value> {
    serde_json::from_str(text).map_err(|_| unreadable())
}

/// `gh api <endpoint>` on the project's host.
fn api(dir: &Path, r: &Repo, endpoint: &str) -> std::result::Result<String, Failure> {
    run(dir, &["api", endpoint, "--hostname", &r.host])
}

fn graphql(dir: &Path, r: &Repo, query: &str, extra: &[String]) -> std::result::Result<String, Failure> {
    graphql_vars(dir, r, query, &[], extra)
}

// ---------- who am I ----------

/// The login gh uses on the project's host: who "me" is in the filters.
pub fn viewer(dir: &Path, web_url: Option<&str>) -> Result<Option<String>> {
    let Some(r) = repo(web_url) else { return Ok(None) };
    let text = api(dir, &r, "user").map_err(|f| anyhow!(f.to_string()))?;
    Ok(json(&text)?.get("login").and_then(Value::as_str).filter(|l| !l.is_empty()).map(str::to_string))
}

// ---------- issues ----------

const LINKED: &str = "closedByPullRequestsReferences(first:5,includeClosedPrs:true){nodes{number title state isDraft url}}";

fn issue_fields(linked: bool) -> String {
    format!(
        "number title state stateReason url createdAt updatedAt closedAt author{{login}} assignees(first:10){{nodes{{login}}}} \
labels(first:20){{nodes{{name color description}}}} milestone{{title}} comments{{totalCount}} {}",
        if linked { LINKED } else { "" }
    )
}

/// GitHub Enterprise Server before the field existed answers "Field '…' doesn't exist on type 'Issue'".
fn without_linked(f: &Failure) -> bool {
    matches!(f, Failure::Other(m) if m.contains("closedByPullRequestsReferences"))
}

/// Open, closed or all (`all`) issues, the most recently updated first. Never an error: the state says what went wrong.
pub fn issues(dir: &Path, web_url: Option<&str>, which: &str) -> Issues {
    let fail = |state, message| Issues { state, message, items: vec![], total: 0 };
    let Some(r) = repo(web_url) else { return fail("noGithub", None) };
    let states = match which {
        "closed" => "CLOSED",
        "all" => "OPEN,CLOSED",
        _ => "OPEN",
    };
    let query = |linked: bool| {
        format!(
            "query($owner:String!,$name:String!){{repository(owner:$owner,name:$name){{hasIssuesEnabled \
issues(first:{ISSUE_LIMIT},states:[{states}],orderBy:{{field:UPDATED_AT,direction:DESC}}){{totalCount nodes{{{}}}}}}}}}",
            issue_fields(linked)
        )
    };
    let text = match graphql(dir, &r, &query(true), &[]) {
        Err(f) if without_linked(&f) => graphql(dir, &r, &query(false), &[]),
        other => other,
    };
    match text {
        Ok(text) => match serde_json::from_str::<Value>(&text).ok().as_ref().and_then(parse_issues) {
            Some(list) => list,
            None => fail("error", Some(tr!("看不懂 gh 的输出", "Couldn't read gh's output"))),
        },
        Err(f) => fail(f.state(), Some(f.to_string())),
    }
}

pub fn parse_issues(v: &Value) -> Option<Issues> {
    let repo = v.get("data")?.get("repository")?;
    if !repo.is_object() {
        return None;
    }
    if repo.get("hasIssuesEnabled").and_then(Value::as_bool) == Some(false) {
        return Some(Issues { state: "disabled", message: None, items: vec![], total: 0 });
    }
    let list = repo.get("issues")?;
    let total = list.get("totalCount").and_then(Value::as_u64).unwrap_or(0);
    let items = list.get("nodes")?.as_array()?.iter().filter_map(parse_issue).collect();
    Some(Issues { state: "ok", message: None, items, total })
}

fn pr_state(v: &Value) -> &'static str {
    match s(v, "state") {
        "MERGED" => "merged",
        "CLOSED" => "closed",
        _ => "open",
    }
}

fn state_reason(v: &Value) -> Option<&'static str> {
    match s(v, "stateReason") {
        "COMPLETED" => Some("completed"),
        "NOT_PLANNED" => Some("notPlanned"),
        "DUPLICATE" => Some("duplicate"),
        "REOPENED" => Some("reopened"),
        _ => None,
    }
}

pub fn parse_issue(v: &Value) -> Option<Issue> {
    let number = u32::try_from(v.get("number")?.as_u64()?).ok()?;
    let linked_prs = v
        .get("closedByPullRequestsReferences")
        .and_then(|c| c.get("nodes"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|p| {
            Some(LinkedPr {
                number: u32::try_from(p.get("number")?.as_u64()?).ok()?,
                title: s(p, "title").to_string(),
                state: pr_state(p),
                is_draft: p.get("isDraft").and_then(Value::as_bool).unwrap_or(false),
                url: s(p, "url").to_string(),
            })
        })
        .collect();
    Some(Issue {
        number,
        title: s(v, "title").to_string(),
        state: if s(v, "state") == "CLOSED" { "closed" } else { "open" },
        state_reason: state_reason(v),
        author: author(v),
        assignees: logins(v.get("assignees")),
        labels: parse_labels(v.get("labels")),
        milestone: v.get("milestone").map(|m| s(m, "title").to_string()).filter(|m| !m.is_empty()),
        comments: v.get("comments").and_then(|c| c.get("totalCount")).and_then(Value::as_u64).unwrap_or(0),
        linked_prs,
        created_at: time(s(v, "createdAt")),
        updated_at: time(s(v, "updatedAt")),
        closed_at: time(s(v, "closedAt")),
        url: s(v, "url").to_string(),
    })
}

/// One issue with its text and its latest 100 comments.
pub fn issue(dir: &Path, web_url: Option<&str>, number: u32) -> Result<IssueDetail> {
    let r = repo(web_url).ok_or_else(no_github)?;
    // `thread`: `comments` already asks for the count above, with other arguments.
    let query = |linked: bool| {
        format!(
            "query($owner:String!,$name:String!,$n:Int!){{repository(owner:$owner,name:$name){{issue(number:$n){{{} body \
thread:comments(last:100){{totalCount nodes{{author{{login}} body createdAt url isMinimized}}}}}}}}}}",
            issue_fields(linked)
        )
    };
    let n = vec![format!("n={number}")];
    let text = match graphql(dir, &r, &query(true), &n) {
        Err(f) if without_linked(&f) => graphql(dir, &r, &query(false), &n),
        other => other,
    }
    .map_err(|f| anyhow!(f.to_string()))?;
    parse_issue_detail(&json(&text)?).ok_or_else(unreadable)
}

pub fn parse_issue_detail(v: &Value) -> Option<IssueDetail> {
    let node = v.get("data")?.get("repository")?.get("issue")?;
    let issue = parse_issue(node)?;
    let (list, more_comments) = nodes(node, "thread");
    let comments = list
        .iter()
        // Hidden on GitHub (spam, off-topic, outdated): hidden here too.
        .filter(|c| !c.get("isMinimized").and_then(Value::as_bool).unwrap_or(false))
        .map(|c| PrReply { author: author(c), body: s(c, "body").to_string(), at: time(s(c, "createdAt")), url: s(c, "url").to_string() })
        .collect();
    Some(IssueDetail { issue, body: s(node, "body").to_string(), comments, more_comments })
}

// ---------- Actions ----------

/// Runs on the trunk read for its red light: enough to see each workflow's latest finished run.
pub const TRUNK_RUN_LIMIT: u32 = 20;

/// The latest workflow runs, or with `branch` only that branch's latest few. A run of a pull request
/// from a fork whose branch has the same name is still among them (`exclude_pull_requests` only
/// empties their pull request lists): the trunk's red light skips pull request events itself.
/// Never an error: the state says what went wrong.
pub fn runs(dir: &Path, web_url: Option<&str>, branch: Option<&str>) -> WorkflowRuns {
    let fail = |state, message| WorkflowRuns { state, message, items: vec![], total: 0 };
    let Some(r) = repo(web_url) else { return fail("noGithub", None) };
    let query = match branch {
        Some(b) => format!("branch={}&per_page={TRUNK_RUN_LIMIT}&exclude_pull_requests=true", encode(b)),
        None => format!("per_page={RUN_LIMIT}"),
    };
    match api(dir, &r, &format!("repos/{}/{}/actions/runs?{query}", r.owner, r.name)) {
        Ok(text) => match serde_json::from_str::<Value>(&text).ok().as_ref().and_then(|v| parse_runs(v, &r.owner, &r.name)) {
            Some(list) => list,
            None => fail("error", Some(tr!("看不懂 gh 的输出", "Couldn't read gh's output"))),
        },
        Err(f) => fail(f.state(), Some(f.to_string())),
    }
}

/// Runs of `owner/name`; their pull requests only when they're this repository's (a run in a fork
/// can list the upstream's).
pub fn parse_runs(v: &Value, owner: &str, name: &str) -> Option<WorkflowRuns> {
    let items = v.get("workflow_runs")?.as_array()?.iter().filter_map(|run| parse_run(run, owner, name)).collect();
    Some(WorkflowRuns { state: "ok", message: None, items, total: v.get("total_count").and_then(Value::as_u64).unwrap_or(0) })
}

/// A query value: everything but unreserved characters percent-encoded (a branch can hold `&`, `#`, `+`).
fn encode(v: &str) -> String {
    v.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-._~/".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// REST's status, in fewer words.
fn status(v: &Value) -> &'static str {
    match s(v, "status") {
        "completed" => "completed",
        "in_progress" => "inProgress",
        "waiting" | "action_required" => "waiting",
        _ => "queued",
    }
}

/// A run, job or step as a check state: still going is pending; done, by its conclusion.
fn state(v: &Value) -> &'static str {
    if s(v, "status") != "completed" {
        return "pending";
    }
    match s(v, "conclusion") {
        "success" => "success",
        "failure" | "timed_out" | "startup_failure" | "action_required" => "failure",
        "cancelled" => "cancelled",
        "skipped" => "skipped",
        _ => "neutral",
    }
}

fn id(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64)
}

pub fn parse_run(v: &Value, owner: &str, name: &str) -> Option<WorkflowRun> {
    let ours = format!("/repos/{owner}/{name}").to_ascii_lowercase();
    Some(WorkflowRun {
        id: id(v, "id")?,
        number: id(v, "run_number").unwrap_or(0),
        attempt: id(v, "run_attempt").and_then(|a| u32::try_from(a).ok()).unwrap_or(1),
        title: s(v, "display_title").to_string(),
        workflow: s(v, "name").to_string(),
        workflow_id: id(v, "workflow_id").unwrap_or(0),
        branch: Some(s(v, "head_branch").to_string()).filter(|b| !b.is_empty()),
        sha: s(v, "head_sha").to_string(),
        event: s(v, "event").to_string(),
        status: status(v),
        state: state(v),
        actor: v.get("triggering_actor").or_else(|| v.get("actor")).and_then(|a| a.get("login")).and_then(Value::as_str).map(str::to_string),
        prs: v
            .get("pull_requests")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            // `base.repo.url` is the API's `…/repos/<owner>/<name>`.
            .filter(|p| p.get("base").and_then(|b| b.get("repo")).map(|r| s(r, "url").to_ascii_lowercase().ends_with(&ours)).unwrap_or(false))
            .filter_map(|p| p.get("number")?.as_u64().and_then(|n| u32::try_from(n).ok()))
            .collect(),
        created_at: time(s(v, "created_at")),
        updated_at: time(s(v, "updated_at")),
        started_at: time(s(v, "run_started_at")),
        url: s(v, "html_url").to_string(),
    })
}

/// A run as it is now, with its jobs (the latest attempt's) and their steps.
pub fn run_detail(dir: &Path, web_url: Option<&str>, run_id: u64) -> Result<RunDetail> {
    let r = repo(web_url).ok_or_else(no_github)?;
    let base = format!("repos/{}/{}/actions/runs/{run_id}", r.owner, r.name);
    let jobs_endpoint = format!("{base}/jobs?per_page=100");
    let (run, jobs) = std::thread::scope(|sc| {
        let jobs = sc.spawn(|| api(dir, &r, &jobs_endpoint));
        (api(dir, &r, &base), jobs.join().unwrap_or_else(|_| Err(Failure::Other(tr!("gh 运行失败", "gh failed")))))
    });
    let run = parse_run(&json(&run.map_err(|f| anyhow!(f.to_string()))?)?, &r.owner, &r.name).ok_or_else(unreadable)?;
    let jobs = parse_jobs(&json(&jobs.map_err(|f| anyhow!(f.to_string()))?)?).ok_or_else(unreadable)?;
    Ok(RunDetail { run, jobs })
}

pub fn parse_jobs(v: &Value) -> Option<Vec<RunJob>> {
    Some(
        v.get("jobs")?
            .as_array()?
            .iter()
            .filter_map(|j| {
                Some(RunJob {
                    id: id(j, "id")?,
                    name: s(j, "name").to_string(),
                    state: state(j),
                    status: status(j),
                    started_at: time(s(j, "started_at")),
                    completed_at: time(s(j, "completed_at")),
                    url: s(j, "html_url").to_string(),
                    steps: j
                        .get("steps")
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .map(|st| RunStep {
                            number: id(st, "number").and_then(|n| u32::try_from(n).ok()).unwrap_or(0),
                            name: s(st, "name").to_string(),
                            state: state(st),
                            started_at: time(s(st, "started_at")),
                            completed_at: time(s(st, "completed_at")),
                        })
                        .collect(),
                })
            })
            .collect(),
    )
}

/// The end of the failed step in a finished job's log (see [`cut_log`]).
pub fn job_log(dir: &Path, web_url: Option<&str>, job: u64) -> Result<JobLog> {
    let r = repo(web_url).ok_or_else(no_github)?;
    let endpoint = format!("repos/{}/{}/actions/jobs/{job}/logs", r.owner, r.name);
    let fetch = |escapes: bool| -> Result<git::FinishedBytes> {
        let mut args = vec!["api"];
        // Logs are full of colour codes; newer gh refuses to print them unless told to.
        if escapes {
            args.push("--allow-escape-sequences");
        }
        args.extend([endpoint.as_str(), "--hostname", r.host.as_str()]);
        let child = match gh(dir, &args).spawn() {
            Ok(c) => c,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => bail!(Failure::NoGh.to_string()),
            Err(e) => bail!(tr!("无法运行 gh：{e}", "Can't run gh: {e}")),
        };
        git::wait_for_bytes(child, LOG_TIMEOUT, Some(LOG_LIMIT))?.ok_or_else(|| anyhow!(tr!("gh 超时（{} 秒）", "gh timed out ({} s)", LOG_TIMEOUT.as_secs())))
    };
    let mut done = fetch(true)?;
    // An older gh without the flag.
    if !done.ok && done.stderr.contains("unknown flag") {
        done = fetch(false)?;
    }
    // A cut read stops early and gh exits on the closed pipe: the part read is still good.
    if !done.ok && !done.cut {
        bail!(classify(done.code, &done.stderr).to_string());
    }
    let mut log = cut_log(&String::from_utf8_lossy(&done.stdout));
    log.cut = done.cut;
    Ok(log)
}

/// `2026-12-06T18:09:11.9972234Z text` → `text`.
fn strip_time(line: &str) -> &str {
    let b = line.as_bytes();
    if b.len() > 20 && b[4] == b'-' && b[7] == b'-' && b[10] == b'T' {
        // Bytes, not a str slice: the text after the time can start with any character.
        if let Some(z) = b[..b.len().min(40)].windows(2).position(|w| w == b"Z ") {
            return &line[z + 2..];
        }
    }
    line
}

/// Colour and cursor codes out; tabs kept, other control characters dropped.
fn strip_escapes(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                // Parameters, then one final letter (or `~`).
                for c in chars.by_ref() {
                    if c.is_ascii_alphabetic() || c == '~' {
                        break;
                    }
                }
            }
            continue;
        }
        if c == '\t' || !c.is_control() {
            out.push(c);
        }
    }
    out
}

/// Where a step's own output starts: the runner opens each step with `##[group]Run …`.
fn is_step_start(raw: &str) -> bool {
    raw.starts_with("##[group]Run ")
}

/// The failed step out of a job's log: from the last step start before the first `##[error]` to
/// the next step (or the job's clean-up), its last [`STEP_LINES`] lines. With no `##[error]`, the
/// log's last [`TAIL_LINES`]. Timestamps, colours and the runner's markers come out.
pub fn cut_log(text: &str) -> JobLog {
    let raw: Vec<String> = text.trim_start_matches('\u{feff}').lines().map(|l| strip_escapes(strip_time(l.trim_end_matches('\r')))).collect();
    let first_error = raw.iter().position(|l| l.starts_with("##[error]"));
    let (start, end, step, keep) = match first_error {
        Some(e) => {
            let start = raw[..=e].iter().rposition(|l| is_step_start(l)).unwrap_or(0);
            let end = raw[e + 1..].iter().position(|l| is_step_start(l) || l.starts_with("Post job cleanup.")).map_or(raw.len(), |i| e + 1 + i);
            let step = raw[start].strip_prefix("##[group]").filter(|_| is_step_start(&raw[start])).map(str::to_string);
            (start, end, step, STEP_LINES)
        }
        None => (0, raw.len(), None, TAIL_LINES),
    };
    let section: Vec<LogLine> = raw[start..end]
        .iter()
        .filter(|l| !l.starts_with("##[endgroup]"))
        .map(|l| {
            let (kind, text) = if let Some(t) = l.strip_prefix("##[error]") {
                ("error", t)
            } else if let Some(t) = l.strip_prefix("##[warning]") {
                ("warning", t)
            } else if let Some(t) = l.strip_prefix("##[group]") {
                ("group", t)
            } else {
                ("plain", l.as_str())
            };
            // A minified bundle on one line would be megabytes.
            LogLine { text: text.chars().take(2000).collect(), kind }
        })
        .collect();
    let skipped = section.len().saturating_sub(keep);
    JobLog { step, lines: section[skipped..].to_vec(), skipped, cut: false }
}

// ---------- labels: the one write ----------

/// Labels read at most from a repository, for the picker.
pub const LABEL_LIMIT: usize = 500;
/// Labels added or removed at most in one go.
pub const LABEL_CHANGES: usize = 50;

/// The repository's labels, by name: what the label picker offers.
pub fn repo_labels(dir: &Path, web_url: Option<&str>) -> Result<Vec<Label>> {
    let r = repo(web_url).ok_or_else(no_github)?;
    let query = "query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){labels(first:100,after:$after,orderBy:{field:NAME,direction:ASC}){nodes{name color description}pageInfo{hasNextPage endCursor}}}}";
    let mut all: Vec<Label> = vec![];
    let mut after: Option<String> = None;
    loop {
        let (owner, name, q) = (format!("owner={}", r.owner), format!("name={}", r.name), format!("query={query}"));
        let cursor = after.as_ref().map(|c| format!("after={c}"));
        let mut args: Vec<&str> = vec!["api", "graphql", "--hostname", &r.host, "-f", &owner, "-f", &name];
        if let Some(c) = &cursor {
            // -f: a cursor stays a string.
            args.extend(["-f", c.as_str()]);
        }
        args.extend(["-f", &q]);
        let text = run(dir, &args).map_err(|f| anyhow!(f.to_string()))?;
        let (page, next) = parse_label_page(&json(&text)?).ok_or_else(unreadable)?;
        all.extend(page);
        match next {
            Some(c) if all.len() < LABEL_LIMIT => after = Some(c),
            _ => break,
        }
    }
    all.truncate(LABEL_LIMIT);
    Ok(all)
}

/// One page of a repository's labels, and the cursor of the next when there is one.
pub fn parse_label_page(v: &Value) -> Option<(Vec<Label>, Option<String>)> {
    let labels = v.get("data")?.get("repository")?.get("labels")?;
    let info = labels.get("pageInfo");
    let next = if info.and_then(|i| i.get("hasNextPage")).and_then(Value::as_bool) == Some(true) {
        info.and_then(|i| i.get("endCursor")).and_then(Value::as_str).map(str::to_string)
    } else {
        None
    };
    Some((parse_labels(Some(labels)), next))
}

/// `gh api graphql` with string variables (`-f`, so "123", "true" and "@x" stay strings) and
/// typed ones (`-F`, for numbers). `key[]=value` makes an array.
fn graphql_vars(dir: &Path, r: &Repo, query: &str, strings: &[String], typed: &[String]) -> std::result::Result<String, Failure> {
    let (owner, name, query) = (format!("owner={}", r.owner), format!("name={}", r.name), format!("query={query}"));
    let mut args: Vec<&str> = vec!["api", "graphql", "--hostname", &r.host, "-f", &owner, "-f", &name];
    for v in strings {
        args.extend(["-f", v.as_str()]);
    }
    for v in typed {
        args.extend(["-F", v.as_str()]);
    }
    args.extend(["-f", &query]);
    run(dir, &args)
}

const LABEL_NODES: &str = "labels(first:100){nodes{name color description}}";

/// What a label change works on: the item's id and labels, and the ids of the labels named.
#[derive(Debug, PartialEq)]
pub struct LabelTargets {
    pub item: String,
    pub labels: Vec<Label>,
    pub add: Vec<String>,
    pub remove: Vec<String>,
}

/// Reads the lookup `set_labels` makes: `l0`… are the names to add, then the names to remove. A
/// name to add that the repository doesn't have is refused (adding never makes a label); a name to
/// remove that it no longer has is already off every item.
pub fn parse_label_targets(v: &Value, number: u32, add: &[String], remove: &[String]) -> Result<LabelTargets> {
    let repo = v.get("data").and_then(|d| d.get("repository")).ok_or_else(unreadable)?;
    let item = repo.get("issueOrPullRequest").filter(|i| !i.is_null()).ok_or_else(|| anyhow!(tr!("找不到 #{number}", "#{number} wasn't found")))?;
    let id_of = |i: usize| repo.get(format!("l{i}")).and_then(|l| l.get("id")).and_then(Value::as_str).map(str::to_string);
    let missing: Vec<&str> = add.iter().enumerate().filter(|(i, _)| id_of(*i).is_none()).map(|(_, n)| n.as_str()).collect();
    if !missing.is_empty() {
        let names = missing.join(", ");
        bail!(tr!("仓库里已经没有这些标签：{names}", "The repository no longer has these labels: {names}"));
    }
    Ok(LabelTargets {
        item: item.get("id").and_then(Value::as_str).ok_or_else(unreadable)?.to_string(),
        labels: parse_labels(item.get("labels")),
        add: (0..add.len()).filter_map(id_of).collect(),
        remove: (add.len()..add.len() + remove.len()).filter_map(id_of).collect(),
    })
}

/// GitHub's two refusals a write meets (no such item, no permission: `denied`), in the app's
/// words; anything else as gh put it.
fn write_failure(f: Failure, r: &Repo, number: u32, denied: String) -> anyhow::Error {
    let (owner, name) = (&r.owner, &r.name);
    match &f {
        Failure::Other(m) if m.contains("Could not resolve to an issue or pull request") => anyhow!(tr!("{owner}/{name} 里找不到 #{number}", "#{number} wasn't found in {owner}/{name}")),
        Failure::Other(m) if m.contains("FORBIDDEN") || m.contains("correct permissions") || m.contains("Resource not accessible") || m.contains("HTTP 403") => anyhow!(denied),
        _ => anyhow!(f.to_string()),
    }
}

fn label_failure(f: Failure, r: &Repo, number: u32) -> anyhow::Error {
    let (owner, name) = (&r.owner, &r.name);
    write_failure(f, r, number, tr!("没有给 {owner}/{name} 改标签的权限", "No permission to change labels on {owner}/{name}"))
}

/// Adds and removes labels on an issue or a pull request: one read for the ids, one mutation for
/// both. By id, so only labels the repository has are ever put on. Returns the labels it has afterwards.
pub fn set_labels(dir: &Path, web_url: Option<&str>, number: u32, add: &[String], remove: &[String]) -> Result<Vec<Label>> {
    let r = repo(web_url).ok_or_else(no_github)?;
    if add.is_empty() && remove.is_empty() {
        bail!(tr!("没有要改的标签", "No labels to change"));
    }
    if add.len() + remove.len() > LABEL_CHANGES {
        bail!(tr!("一次最多改 {LABEL_CHANGES} 个标签", "At most {LABEL_CHANGES} labels in one go"));
    }
    // GitHub's own limit is 50 characters; anything longer can't be a label there.
    if add.iter().chain(remove).any(|n| n.trim().is_empty() || n.chars().count() > 100) {
        bail!(tr!("标签名不对", "Those label names aren't valid"));
    }
    let names: Vec<&String> = add.iter().chain(remove).collect();
    let decl: String = (0..names.len()).map(|i| format!(",$n{i}:String!")).collect();
    let fields: String = (0..names.len()).map(|i| format!(" l{i}:label(name:$n{i}){{id}}")).collect();
    let lookup = format!(
        "query($owner:String!,$name:String!,$number:Int!{decl}){{repository(owner:$owner,name:$name){{issueOrPullRequest(number:$number){{... on Issue{{id {LABEL_NODES}}} ... on PullRequest{{id {LABEL_NODES}}}}}{fields}}}}}"
    );
    let vars: Vec<String> = names.iter().enumerate().map(|(i, n)| format!("n{i}={n}")).collect();
    let failed = |f: Failure| label_failure(f, &r, number);
    let text = graphql_vars(dir, &r, &lookup, &vars, &[format!("number={number}")]).map_err(failed)?;
    let t = parse_label_targets(&json(&text)?, number, add, remove)?;
    if t.add.is_empty() && t.remove.is_empty() {
        return Ok(t.labels);
    }

    // Both in one request, run in order; the last one says what the item has now.
    let after = format!("labelable{{{LABEL_NODES}}}");
    let mut decl = String::from("$id:ID!");
    let mut body = String::new();
    let mut vars = vec![format!("id={}", t.item)];
    if !t.add.is_empty() {
        decl.push_str(",$add:[ID!]!");
        body.push_str(&format!("a:addLabelsToLabelable(input:{{labelableId:$id,labelIds:$add}}){{{after}}}"));
        vars.extend(t.add.iter().map(|id| format!("add[]={id}")));
    }
    if !t.remove.is_empty() {
        decl.push_str(",$remove:[ID!]!");
        body.push_str(&format!(" r:removeLabelsFromLabelable(input:{{labelableId:$id,labelIds:$remove}}){{{after}}}"));
        vars.extend(t.remove.iter().map(|id| format!("remove[]={id}")));
    }
    let mutation = format!("mutation({decl}){{{body}}}");
    let text = graphql_vars(dir, &r, &mutation, &vars, &[]).map_err(failed)?;
    let v = json(&text)?;
    let data = v.get("data").ok_or_else(unreadable)?;
    let last = data.get("r").filter(|x| !x.is_null()).or_else(|| data.get("a")).ok_or_else(unreadable)?;
    Ok(parse_labels(last.get("labelable").and_then(|l| l.get("labels"))))
}

// ---------- closing and reopening ----------

/// What the user asked of an issue or a pull request.
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StateChange {
    /// An issue as completed; a pull request without merging it.
    Close,
    /// An issue only.
    CloseNotPlanned,
    Reopen,
}

/// What `set_state` works on: the item's id, whether it is a pull request, and its state now.
#[derive(Debug, PartialEq)]
pub struct StateTarget {
    pub id: String,
    pub pr: bool,
    pub state: ItemState,
}

fn item_state(v: &Value, pr: bool) -> ItemState {
    ItemState {
        state: if pr { pr_state(v) } else if s(v, "state") == "CLOSED" { "closed" } else { "open" },
        state_reason: if pr { None } else { state_reason(v) },
        closed_at: time(s(v, "closedAt")),
    }
}

/// Reads the lookup `set_state` makes. `pr`: what the user acted on, so a number that turned out
/// to be the other kind is refused rather than closed.
pub fn parse_state_target(v: &Value, number: u32, pr: bool) -> Result<StateTarget> {
    let item = v
        .get("data")
        .and_then(|d| d.get("repository"))
        .ok_or_else(unreadable)?
        .get("issueOrPullRequest")
        .filter(|i| !i.is_null())
        .ok_or_else(|| anyhow!(tr!("找不到 #{number}", "#{number} wasn't found")))?;
    let is_pr = s(item, "__typename") == "PullRequest";
    if is_pr != pr {
        bail!(if is_pr { tr!("#{number} 是个 PR，不是 issue", "#{number} is a pull request, not an issue") } else { tr!("#{number} 是个 issue，不是 PR", "#{number} is an issue, not a pull request") });
    }
    Ok(StateTarget {
        id: item.get("id").and_then(Value::as_str).ok_or_else(unreadable)?.to_string(),
        pr,
        state: item_state(item, pr),
    })
}

/// The mutation for a change, or None when the item is already where it would take it. A merged
/// pull request and an issue closed for another reason are refused.
pub fn state_mutation(t: &StateTarget, change: StateChange, number: u32) -> Result<Option<String>> {
    const ISSUE: &str = "issue{state stateReason closedAt}";
    const PR: &str = "pullRequest{state closedAt}";
    let state = t.state.state;
    if state == "merged" {
        bail!(tr!("PR #{number} 已经合并，不能关闭或重新打开", "PR #{number} is merged: it can't be closed or reopened"));
    }
    if t.pr && change == StateChange::CloseNotPlanned {
        bail!(tr!("PR 没有「不计划」这种关闭", "A pull request can't be closed as not planned"));
    }
    let open = state == "open";
    Ok(match change {
        StateChange::Reopen if open => None,
        StateChange::Reopen if t.pr => Some(format!("mutation($id:ID!){{x:reopenPullRequest(input:{{pullRequestId:$id}}){{{PR}}}}}")),
        StateChange::Reopen => Some(format!("mutation($id:ID!){{x:reopenIssue(input:{{issueId:$id}}){{{ISSUE}}}}}")),
        // Already closed: as it is (closing again wouldn't change why).
        _ if !open => None,
        _ if t.pr => Some(format!("mutation($id:ID!){{x:closePullRequest(input:{{pullRequestId:$id}}){{{PR}}}}}")),
        c => {
            let reason = if c == StateChange::CloseNotPlanned { "NOT_PLANNED" } else { "COMPLETED" };
            Some(format!("mutation($id:ID!){{x:closeIssue(input:{{issueId:$id,stateReason:{reason}}}){{{ISSUE}}}}}"))
        }
    })
}

/// Reads what a close or reopen mutation answered: the item's state afterwards.
pub fn parse_changed_state(v: &Value, pr: bool) -> Result<ItemState> {
    let x = v.get("data").and_then(|d| d.get("x")).filter(|x| !x.is_null()).ok_or_else(unreadable)?;
    let item = x.get(if pr { "pullRequest" } else { "issue" }).filter(|i| !i.is_null()).ok_or_else(unreadable)?;
    Ok(item_state(item, pr))
}

/// Closes or reopens an issue or a pull request (`pr`: which the user meant): one read for its id
/// and state, then the mutation when it isn't there already. Returns its state afterwards.
pub fn set_state(dir: &Path, web_url: Option<&str>, number: u32, pr: bool, change: StateChange) -> Result<ItemState> {
    let r = repo(web_url).ok_or_else(no_github)?;
    let (owner, name) = (&r.owner, &r.name);
    let denied = if pr {
        tr!("没有关闭或重新打开 {owner}/{name} 的 PR 的权限", "No permission to close or reopen pull requests on {owner}/{name}")
    } else {
        tr!("没有关闭或重新打开 {owner}/{name} 的 issue 的权限", "No permission to close or reopen issues on {owner}/{name}")
    };
    let failed = |f: Failure| write_failure(f, &r, number, denied.clone());
    let lookup = "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issueOrPullRequest(number:$number){__typename ... on Issue{id state stateReason closedAt} ... on PullRequest{id state closedAt}}}}";
    let text = graphql_vars(dir, &r, lookup, &[], &[format!("number={number}")]).map_err(failed)?;
    let t = parse_state_target(&json(&text)?, number, pr)?;
    let Some(mutation) = state_mutation(&t, change, number)? else { return Ok(t.state) };
    let text = graphql_vars(dir, &r, &mutation, &[format!("id={}", t.id)], &[]).map_err(failed)?;
    parse_changed_state(&json(&text)?, pr)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_what_a_state_change_works_on() {
        let issue = json!({"data": {"repository": {"issueOrPullRequest": {"__typename": "Issue", "id": "I_7", "state": "OPEN", "stateReason": "REOPENED", "closedAt": null}}}});
        let t = parse_state_target(&issue, 7, false).unwrap();
        assert_eq!((t.id.as_str(), t.pr, t.state.state, t.state.state_reason), ("I_7", false, "open", Some("reopened")));
        assert!(parse_state_target(&issue, 7, true).unwrap_err().to_string().contains("#7"), "an issue isn't closed as a pull request");

        let pr = json!({"data": {"repository": {"issueOrPullRequest": {"__typename": "PullRequest", "id": "PR_9", "state": "MERGED", "closedAt": "2026-12-01T10:00:00Z"}}}});
        let t = parse_state_target(&pr, 9, true).unwrap();
        assert_eq!((t.state.state, t.state.state_reason, t.state.closed_at.is_some()), ("merged", None, true));
        assert!(parse_state_target(&pr, 9, false).is_err());

        assert!(parse_state_target(&json!({"data": {"repository": {"issueOrPullRequest": null}}}), 3, false).is_err());
    }

    #[test]
    fn picks_the_mutation_for_a_state_change() {
        let at = |pr: bool, state: &'static str| StateTarget { id: "X".into(), pr, state: ItemState { state, state_reason: None, closed_at: None } };
        let m = |pr, state, c| state_mutation(&at(pr, state), c, 1);
        let close = m(false, "open", StateChange::Close).unwrap().unwrap();
        assert!(close.contains("closeIssue") && close.contains("COMPLETED"), "{close}");
        assert!(m(false, "open", StateChange::CloseNotPlanned).unwrap().unwrap().contains("NOT_PLANNED"));
        assert!(m(false, "closed", StateChange::Reopen).unwrap().unwrap().contains("reopenIssue"));
        assert!(m(true, "open", StateChange::Close).unwrap().unwrap().contains("closePullRequest"));
        assert!(m(true, "closed", StateChange::Reopen).unwrap().unwrap().contains("reopenPullRequest"));
        // Already there: nothing to send.
        assert_eq!(m(false, "closed", StateChange::Close).unwrap(), None);
        assert_eq!(m(false, "closed", StateChange::CloseNotPlanned).unwrap(), None);
        assert_eq!(m(true, "open", StateChange::Reopen).unwrap(), None);
        // Never: a merged pull request, or one closed as not planned.
        assert!(m(true, "merged", StateChange::Reopen).is_err());
        assert!(m(true, "merged", StateChange::Close).is_err());
        assert!(m(true, "open", StateChange::CloseNotPlanned).is_err());
    }

    #[test]
    fn reads_the_state_after_a_change() {
        let issue = json!({"data": {"x": {"issue": {"state": "CLOSED", "stateReason": "NOT_PLANNED", "closedAt": "2026-12-21T08:00:00Z"}}}});
        let s = parse_changed_state(&issue, false).unwrap();
        assert_eq!((s.state, s.state_reason, s.closed_at.is_some()), ("closed", Some("notPlanned"), true));
        let pr = json!({"data": {"x": {"pullRequest": {"state": "OPEN", "closedAt": null}}}});
        assert_eq!(parse_changed_state(&pr, true).unwrap(), ItemState { state: "open", state_reason: None, closed_at: None });
        assert!(parse_changed_state(&json!({"data": {"x": null}}), false).is_err());
    }

    #[test]
    fn refuses_a_state_change_without_github() {
        assert!(set_state(Path::new("."), None, 1, false, StateChange::Close).is_err());
    }

    #[test]
    fn says_why_a_state_change_was_refused() {
        let r = Repo { host: "github.com".into(), owner: "o".into(), name: "r".into() };
        let msg = |m: &str| write_failure(Failure::Other(format!("gh: {m}")), &r, 7, "denied".into()).to_string();
        assert_eq!(msg("Resource not accessible by integration (closeIssue)"), "denied");
        assert!(msg("Could not resolve to an issue or pull request with the number of 7.").contains("o/r"));
    }

    #[test]
    fn reads_a_page_of_labels() {
        let v = json!({"data": {"repository": {"labels": {"nodes": [{"name": "area:api", "color": "1D76DB", "description": "Backend"}, {"name": "P1", "color": "b60205", "description": null}],
            "pageInfo": {"hasNextPage": true, "endCursor": "Y3Vy"}}}}});
        let (labels, next) = parse_label_page(&v).unwrap();
        assert_eq!((labels.len(), labels[0].color.as_deref(), labels[0].description.as_deref(), next.as_deref()), (2, Some("1d76db"), Some("Backend"), Some("Y3Vy")));
        let last = json!({"data": {"repository": {"labels": {"nodes": [], "pageInfo": {"hasNextPage": false, "endCursor": null}}}}});
        assert_eq!(parse_label_page(&last).unwrap().1, None);
        assert!(parse_label_page(&json!({"data": {"repository": null}})).is_none());
    }

    #[test]
    fn finds_the_ids_a_label_change_needs() {
        let add = ["area:api".to_string(), "P1".to_string()];
        let remove = ["P2".to_string(), "gone".to_string()];
        let v = json!({"data": {"repository": {
            "issueOrPullRequest": {"id": "I_1", "labels": {"nodes": [{"name": "P2", "color": "fbca04"}]}},
            "l0": {"id": "LA_api"}, "l1": {"id": "LA_p1"}, "l2": {"id": "LA_p2"}, "l3": null
        }}});
        let t = parse_label_targets(&v, 7, &add, &remove).unwrap();
        assert_eq!((t.item.as_str(), t.add, t.remove, t.labels[0].name.as_str()), ("I_1", vec!["LA_api".to_string(), "LA_p1".into()], vec!["LA_p2".to_string()], "P2"), "a label already deleted is skipped");

        let no_label = json!({"data": {"repository": {"issueOrPullRequest": {"id": "I_1", "labels": {"nodes": []}}, "l0": null, "l1": {"id": "LA_p1"}}}});
        let e = parse_label_targets(&no_label, 7, &add, &[]).unwrap_err().to_string();
        assert!(e.contains("area:api") && !e.contains("P1"), "adding never makes a label: {e}");

        let no_item = json!({"data": {"repository": {"issueOrPullRequest": null, "l0": {"id": "x"}}}});
        assert!(parse_label_targets(&no_item, 7, &add[..1], &[]).is_err());
    }

    #[test]
    fn says_why_a_label_change_was_refused() {
        let r = Repo { host: "github.com".into(), owner: "o".into(), name: "r".into() };
        let msg = |m: &str| label_failure(Failure::Other(format!("gh 运行失败：gh: {m}")), &r, 7).to_string();
        assert!(msg("Could not resolve to an issue or pull request with the number of 7.").contains("#7"));
        assert!(msg("linjiejim does not have the correct permissions to execute `AddLabelsToLabelable`").contains("o/r"));
        assert!(msg("something else").contains("something else"), "anything else as gh put it");
        assert_eq!(label_failure(Failure::NoAuth, &r, 7).to_string(), Failure::NoAuth.to_string());
    }

    #[test]
    fn refuses_an_empty_or_odd_label_change() {
        // A host that resolves nowhere: should a check ever move, no request reaches GitHub.
        let web = Some("https://github.invalid/o/r");
        let dir = Path::new(".");
        assert!(set_labels(dir, web, 1, &[], &[]).is_err());
        assert!(set_labels(dir, web, 1, &[" ".into()], &[]).is_err());
        assert!(set_labels(dir, web, 1, &["x".repeat(101)], &[]).is_err());
        assert!(set_labels(dir, web, 1, &(0..51).map(|i| i.to_string()).collect::<Vec<_>>(), &[]).is_err());
        assert!(set_labels(dir, None, 1, &["P1".into()], &[]).is_err(), "no GitHub remote");
    }

    #[test]
    fn parses_issues_with_labels_and_linked_prs() {
        let v = json!({"data": {"repository": {"hasIssuesEnabled": true, "issues": {"totalCount": 35, "nodes": [
            {"number": 505, "title": "api 类型检查改成全量受检", "state": "OPEN", "stateReason": null, "url": "https://github.com/o/r/issues/505",
             "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-02T00:00:00Z", "closedAt": null,
             "author": {"login": "linjiejim"}, "assignees": {"nodes": [{"login": "a"}]},
             "labels": {"nodes": [{"name": "area:api", "color": "1D76DB", "description": ""}, {"name": "P2", "color": "#zzzzzz"}]},
             "milestone": null, "comments": {"totalCount": 3},
             "closedByPullRequestsReferences": {"nodes": [{"number": 7, "title": "fix", "state": "MERGED", "isDraft": false, "url": "u"}]}},
            {"number": 1, "title": "old", "state": "CLOSED", "stateReason": "NOT_PLANNED", "author": null, "labels": {"nodes": []}, "comments": {"totalCount": 0}}
        ]}}}});
        let list = parse_issues(&v).unwrap();
        assert_eq!((list.state, list.total, list.items.len()), ("ok", 35, 2));
        let i = &list.items[0];
        assert_eq!((i.number, i.state, i.comments, i.assignees.as_slice()), (505, "open", 3, ["a".to_string()].as_slice()));
        assert_eq!(i.labels[0].color.as_deref(), Some("1d76db"));
        assert_eq!(i.labels[1].color, None, "only six hex digits reach a style");
        assert_eq!((i.linked_prs[0].number, i.linked_prs[0].state), (7, "merged"));
        assert_eq!((list.items[1].state, list.items[1].state_reason, list.items[1].author.as_str()), ("closed", Some("notPlanned"), "ghost"));

        let off = json!({"data": {"repository": {"hasIssuesEnabled": false, "issues": {"totalCount": 0, "nodes": []}}}});
        assert_eq!(parse_issues(&off).unwrap().state, "disabled");
        assert!(parse_issues(&json!({"data": {"repository": null}})).is_none());
    }

    #[test]
    fn parses_an_issue_with_comments() {
        let v = json!({"data": {"repository": {"issue": {
            "number": 9, "title": "t", "state": "OPEN", "body": "text", "comments": {"totalCount": 120}, "labels": {"nodes": []},
            "thread": {"totalCount": 120, "nodes": [
                {"author": {"login": "b"}, "body": "hidden", "createdAt": "2026-12-01T00:00:00Z", "url": "c1", "isMinimized": true},
                {"author": {"login": "c"}, "body": "seen", "createdAt": "2026-12-02T00:00:00Z", "url": "c2", "isMinimized": false}
            ]}
        }}}});
        let d = parse_issue_detail(&v).unwrap();
        assert_eq!((d.body.as_str(), d.comments.len(), d.comments[0].body.as_str(), d.more_comments), ("text", 1, "seen", true));
        assert_eq!(d.issue.comments, 120);
    }

    #[test]
    fn parses_runs_and_jobs() {
        let v = json!({"total_count": 470, "workflow_runs": [
            {"id": 47683434004u64, "run_number": 88, "run_attempt": 2, "display_title": "E2E", "name": "E2E (full)", "workflow_id": 5,
             "head_branch": "main", "head_sha": "abc", "event": "schedule", "status": "completed", "conclusion": "failure",
             "actor": {"login": "x"}, "triggering_actor": {"login": "y"},
             "pull_requests": [{"number": 134, "base": {"repo": {"url": "https://api.github.com/repos/O/R"}}}, {"number": 9, "base": {"repo": {"url": "https://api.github.com/repos/upstream/R"}}}],
             "created_at": "2026-12-06T18:09:00Z", "updated_at": "2026-12-06T18:18:00Z", "run_started_at": "2026-12-06T18:09:00Z", "html_url": "https://github.com/o/r/actions/runs/1"},
            {"id": 2, "status": "in_progress", "conclusion": null, "name": "CI", "event": "push", "head_branch": ""},
            {"id": 3, "status": "completed", "conclusion": "timed_out"},
            {"id": 4, "status": "waiting"},
            {"no": "id"}
        ]});
        let runs = parse_runs(&v, "o", "r").unwrap();
        assert_eq!((runs.total, runs.items.len()), (470, 4));
        let r = &runs.items[0];
        assert_eq!((r.number, r.attempt, r.state, r.status, r.actor.as_deref(), r.prs.as_slice()), (88, 2, "failure", "completed", Some("y"), [134].as_slice()), "another repository's pull request is left out");
        assert_eq!((runs.items[1].state, runs.items[1].status, runs.items[1].branch.as_deref()), ("pending", "inProgress", None));
        assert_eq!(runs.items[2].state, "failure");
        assert_eq!(runs.items[3].status, "waiting");

        let jobs = parse_jobs(&json!({"jobs": [{"id": 1, "name": "e2e (6)", "status": "completed", "conclusion": "failure", "html_url": "j",
            "steps": [{"number": 7, "name": "Run node e2e/shard.mjs 6/6", "status": "completed", "conclusion": "failure"}, {"number": 8, "name": "Upload", "status": "completed", "conclusion": "skipped"}]}]}))
        .unwrap();
        assert_eq!((jobs[0].state, jobs[0].steps[0].state, jobs[0].steps[1].state), ("failure", "failure", "skipped"));
    }

    #[test]
    fn cuts_the_failed_step_out_of_a_log() {
        let mut log = String::from("\u{feff}2026-12-06T18:09:11.9972234Z Current runner version\n");
        log.push_str("2026-12-06T18:09:12.0Z ##[group]Run npm ci\n2026-12-06T18:09:13.0Z added 300 packages\n2026-12-06T18:09:13.1Z ##[endgroup]\n");
        log.push_str("2026-12-06T18:11:01.0Z ##[group]Run node e2e/shard.mjs 6/6\n2026-12-06T18:11:01.1Z \u{1b}[36;1mnode e2e/shard.mjs 6/6\u{1b}[0m\n2026-12-06T18:11:01.2Z ##[endgroup]\n");
        for i in 0..200 {
            log.push_str(&format!("2026-12-06T18:12:00.0Z test line {i}\n"));
        }
        log.push_str("2026-12-06T18:16:39.2Z ##[error]  1) [chromium] › e2e/pages.e2e.ts:6:3\n2026-12-06T18:16:40.0Z ##[warning]flaky\n");
        log.push_str("2026-12-06T18:17:48.2Z ##[error]Process completed with exit code 1.\n2026-12-06T18:17:48.3Z ##[group]Run actions/upload-artifact@v7\n2026-12-06T18:17:48.4Z uploading\n2026-12-06T18:17:50.5Z Post job cleanup.\n");
        let cut = cut_log(&log);
        assert_eq!(cut.step.as_deref(), Some("Run node e2e/shard.mjs 6/6"));
        assert_eq!(cut.lines.len(), STEP_LINES);
        assert_eq!(cut.skipped, 205 - STEP_LINES, "the step's 2 header lines + 200 + 3 markers, without the endgroup");
        let last = &cut.lines[STEP_LINES - 1];
        assert_eq!((last.kind, last.text.as_str()), ("error", "Process completed with exit code 1."));
        assert!(cut.lines.iter().any(|l| l.kind == "warning" && l.text == "flaky"));
        assert!(!cut.lines.iter().any(|l| l.text.contains("uploading")), "the next step isn't part of it");

        let short = cut_log("2026-12-06T18:11:01.0Z ##[group]Run make\n2026-12-06T18:11:01.1Z \u{1b}[31mboom\u{1b}[0m\n2026-12-06T18:11:02.0Z ##[error]exit 2\n");
        assert_eq!(short.lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["Run make", "boom", "exit 2"]);
        assert_eq!((short.lines[0].kind, short.skipped), ("group", 0));

        let clean = cut_log(&(0..100).map(|i| format!("2026-12-06T18:11:01.0Z line {i}\n")).collect::<String>());
        assert_eq!((clean.step, clean.lines.len(), clean.skipped, clean.lines[0].text.as_str()), (None, TAIL_LINES, 20, "line 20"));
    }

    #[test]
    fn encodes_branch_names_for_a_query() {
        assert_eq!(encode("main"), "main");
        assert_eq!(encode("release/1.2"), "release/1.2");
        assert_eq!(encode("a&b c#d+é"), "a%26b%20c%23d%2B%C3%A9");
    }

    #[test]
    fn strips_times_and_escapes_only() {
        assert_eq!(strip_time("2026-12-06T18:09:11.9972234Z hello world"), "hello world");
        assert_eq!(strip_time("not a time Z here"), "not a time Z here");
        assert_eq!(strip_time("2026-12-06T18:09:11.9Z ■■■■■■■■ 首页"), "■■■■■■■■ 首页", "a wide character across byte 40");
        assert_eq!(strip_time("2026-12-06T18:09:11■■■■■■■■■■■■■■■■"), "2026-12-06T18:09:11■■■■■■■■■■■■■■■■");
        assert_eq!(strip_escapes("\u{1b}[1;31mred\u{1b}[0m\tok\u{7}"), "red\tok");
    }
}
