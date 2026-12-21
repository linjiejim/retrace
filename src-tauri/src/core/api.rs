//! The one entry point the frontend calls: `dispatch(cmd, args)`. The Tauri command and the
//! dev bridge both forward here, so the command table exists once.

use crate::tr;
use super::config::{self, GroupEntry, Prefs, ProjectEntry};
use super::model::*;
use super::{activity, board, cleanup, diff, files, git, github, history, repo, State};
use anyhow::{anyhow, bail, Context, Result};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Duration;

fn args<T: DeserializeOwned>(v: Value) -> Result<T> {
    serde_json::from_value(v).with_context(|| tr!("参数格式不对", "Malformed arguments"))
}

#[derive(Deserialize)]
struct Id {
    id: String,
}

fn project_dir(state: &State, id: &str) -> Result<PathBuf> {
    let known = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().any(|p| p.path == id);
    if !known {
        bail!(tr!("没有这个项目：{id}", "No such project: {id}"));
    }
    let dir = PathBuf::from(id);
    if !dir.is_dir() {
        bail!(tr!("项目目录不存在：{id}", "Project folder not found: {id}"));
    }
    Ok(dir)
}

/// Worktree paths come from the frontend; only accept ones git lists for this project.
fn checked_tree(dir: &Path, tree: &str) -> Result<()> {
    let trees = repo::worktrees(dir)?;
    if trees.iter().any(|t| t.path == tree) {
        Ok(())
    } else {
        bail!(tr!("不是这个项目的 worktree：{tree}", "Not a worktree of this project: {tree}"))
    }
}

fn check_target(dir: &Path, target: &Target) -> Result<()> {
    if let Target::Worktree { tree } = target {
        checked_tree(dir, tree)?;
    }
    let revs: Vec<&String> = match target {
        Target::Commit { hash } => vec![hash],
        Target::Compare { base, tip } => vec![base, tip],
        Target::Worktree { .. } => vec![],
    };
    if revs.iter().any(|r| r.starts_with('-')) {
        bail!(tr!("提交标识无效", "Invalid commit id"));
    }
    Ok(())
}

/// One save at a time, each writing the state as of its turn: two at once would share the temp
/// file, and an older snapshot could land last.
static SAVING: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn save(state: &State) -> Result<()> {
    let _turn = SAVING.lock().unwrap_or_else(|e| e.into_inner());
    let cfg = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.clone();
    config::save(&state.config_path, &cfg)
}

fn project_of(entry: &ProjectEntry) -> Project {
    Project { id: entry.path.clone(), name: repo::display_name(Path::new(&entry.path)), trunk_override: entry.trunk.clone(), group: entry.group.clone(), pinned: entry.pinned }
}

fn group_of(entry: &GroupEntry) -> Group {
    Group { id: entry.id.clone(), name: entry.name.clone() }
}

fn group_name(name: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        bail!(tr!("分组名不能为空", "A group needs a name"));
    }
    Ok(name.chars().take(80).collect())
}

/// A fresh group id: unique in this config, stable once saved.
fn new_group_id(groups: &[GroupEntry]) -> String {
    let base = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let mut n = 0u32;
    loop {
        let id = format!("g{base:x}{}", if n == 0 { String::new() } else { format!("-{n}") });
        if !groups.iter().any(|g| g.id == id) {
            return id;
        }
        n += 1;
    }
}

fn add_roots(state: &State, roots: Vec<PathBuf>) -> Result<Vec<Project>> {
    let mut added = Vec::new();
    {
        let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
        for root in roots {
            let path = root.to_string_lossy().into_owned();
            if !cfg.projects.iter().any(|p| p.path == path) {
                let entry = ProjectEntry { path, ..Default::default() };
                added.push(project_of(&entry));
                cfg.projects.push(entry);
            }
        }
    }
    save(state)?;
    Ok(added)
}

pub fn dispatch(state: &State, cmd: &str, a: Value) -> Result<Value> {
    Ok(match cmd {
        "listProjects" => {
            let cfg = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
            json!(cfg.projects.iter().map(project_of).collect::<Vec<_>>())
        }
        "projectSummary" => {
            let Id { id } = args(a)?;
            let dir = PathBuf::from(&id);
            if !state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().any(|p| p.path == id) {
                bail!(tr!("没有这个项目：{id}", "No such project: {id}"));
            }
            if !dir.is_dir() {
                return Ok(json!(ProjectSummary { id, missing: true, last_commit_at: None, linked_trees: 0, dirty_trees: 0, web_url: None }));
            }
            let trees = repo::worktrees(&dir)?;
            let linked: Vec<_> = trees.iter().filter(|t| !t.is_main && !t.bare).collect();
            let dirty = std::thread::scope(|s| {
                let handles: Vec<_> = trees
                    .iter()
                    .filter(|t| !t.bare && !t.prunable && Path::new(&t.path).is_dir())
                    .map(|t| {
                        s.spawn(move || {
                            git::run_heavy(Path::new(&t.path), &["status", "--porcelain=v2", "-z", "--untracked-files=normal"])
                                .map(|out| repo::parse_status(&out).files > 0)
                                .unwrap_or(false)
                        })
                    })
                    .collect();
                handles.into_iter().map(|h| h.join().unwrap_or(false)).filter(|d| *d).count()
            });
            // The trunk isn't resolved here, so this is `origin` (else the first remote): the clone's own repository.
            let web_url = repo::web_url(&dir, None);
            json!(ProjectSummary { id, missing: false, last_commit_at: repo::last_commit_time(&dir), linked_trees: linked.len(), dirty_trees: dirty, web_url })
        }
        "addPath" => {
            #[derive(Deserialize)]
            struct A {
                path: String,
            }
            let A { path } = args(a)?;
            let path = PathBuf::from(path);
            match repo::project_root(&path) {
                Ok(root) => json!(AddResult { added: add_roots(state, vec![root])?, candidates: vec![] }),
                Err(_) => {
                    let known: Vec<String> = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().map(|p| p.path.clone()).collect();
                    let candidates = repo::scan_children(&path, &known);
                    if candidates.is_empty() {
                        bail!(tr!("这个文件夹不是 git 仓库，里面也没有仓库", "This folder isn't a git repository and holds none"));
                    }
                    json!(AddResult { added: vec![], candidates })
                }
            }
        }
        "addProjects" => {
            #[derive(Deserialize)]
            struct A {
                paths: Vec<String>,
            }
            let A { paths } = args(a)?;
            let roots = paths.iter().filter_map(|p| repo::project_root(Path::new(p)).ok()).collect();
            json!(add_roots(state, roots)?)
        }
        "listGroups" => {
            let cfg = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
            json!(cfg.groups.iter().map(group_of).collect::<Vec<_>>())
        }
        "createGroup" => {
            #[derive(Deserialize)]
            struct A {
                name: String,
                #[serde(default)]
                projects: Vec<String>,
                /// Where to put it among the groups; the end when absent.
                index: Option<usize>,
            }
            let A { name, projects, index } = args(a)?;
            let name = group_name(&name)?;
            let group = {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                let entry = GroupEntry { id: new_group_id(&cfg.groups), name };
                let at = index.unwrap_or(usize::MAX).min(cfg.groups.len());
                cfg.groups.insert(at, entry.clone());
                for p in cfg.projects.iter_mut().filter(|p| projects.contains(&p.path)) {
                    p.group = Some(entry.id.clone());
                }
                entry
            };
            save(state)?;
            json!(group_of(&group))
        }
        "renameGroup" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                name: String,
            }
            let A { id, name } = args(a)?;
            let name = group_name(&name)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                let g = cfg.groups.iter_mut().find(|g| g.id == id).ok_or_else(|| anyhow!(tr!("没有这个分组", "No such group")))?;
                g.name = name;
            }
            save(state)?;
            Value::Null
        }
        "deleteGroup" => {
            // The projects stay in the list, ungrouped.
            let Id { id } = args(a)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                cfg.groups.retain(|g| g.id != id);
                for p in cfg.projects.iter_mut().filter(|p| p.group.as_deref() == Some(id.as_str())) {
                    p.group = None;
                }
            }
            save(state)?;
            Value::Null
        }
        "reorderGroups" => {
            #[derive(Deserialize)]
            struct A {
                ids: Vec<String>,
            }
            let A { ids } = args(a)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                let rank = |g: &str| ids.iter().position(|i| i == g).unwrap_or(usize::MAX);
                cfg.groups.sort_by_key(|g| rank(&g.id));
            }
            save(state)?;
            Value::Null
        }
        "setProjectGroup" => {
            #[derive(Deserialize)]
            struct A {
                ids: Vec<String>,
                group: Option<String>,
            }
            let A { ids, group } = args(a)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                if let Some(g) = &group {
                    if !cfg.groups.iter().any(|x| &x.id == g) {
                        bail!(tr!("没有这个分组", "No such group"));
                    }
                }
                // Moved by hand: no longer pinned, or it wouldn't show in its group.
                for p in cfg.projects.iter_mut().filter(|p| ids.contains(&p.path)) {
                    p.group = group.clone();
                    p.pinned = false;
                }
            }
            save(state)?;
            Value::Null
        }
        "setProjectPinned" => {
            #[derive(Deserialize)]
            struct A {
                ids: Vec<String>,
                pinned: bool,
            }
            let A { ids, pinned } = args(a)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                for p in cfg.projects.iter_mut().filter(|p| ids.contains(&p.path)) {
                    p.pinned = pinned;
                }
            }
            save(state)?;
            Value::Null
        }
        "removeProject" => {
            let Id { id } = args(a)?;
            state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.retain(|p| p.path != id);
            save(state)?;
            Value::Null
        }
        "setTrunk" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                branch: Option<String>,
            }
            let A { id, branch } = args(a)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                let entry = cfg.projects.iter_mut().find(|p| p.path == id).ok_or_else(|| anyhow!(tr!("没有这个项目", "No such project")))?;
                entry.trunk = branch.filter(|b| !b.trim().is_empty());
            }
            save(state)?;
            Value::Null
        }
        "overview" => {
            let Id { id } = args(a)?;
            let dir = project_dir(state, &id)?;
            let entry = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().find(|p| p.path == id).cloned().unwrap_or_default();
            let trees = repo::worktrees(&dir)?;
            let refs = repo::refs(&dir)?;
            let trunk = repo::resolve_trunk(&dir, entry.trunk.as_deref(), &refs, &trees);
            let has_remote = !git::text(&dir, &["remote"]).unwrap_or_default().trim().is_empty();
            let web_url = if has_remote { repo::web_url(&dir, trunk.as_ref()) } else { None };
            json!(Overview { project: project_of(&entry), trunk, trees, branches: repo::branches(&refs), refs: repo::ref_labels(&refs), has_remote, web_url })
        }
        "treeStatuses" => {
            let Id { id } = args(a)?;
            let dir = project_dir(state, &id)?;
            let entry = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().find(|p| p.path == id).cloned().unwrap_or_default();
            let trees = repo::worktrees(&dir)?;
            let refs = repo::refs(&dir)?;
            let trunk = repo::resolve_trunk(&dir, entry.trunk.as_deref(), &refs, &trees);
            // Four at a time: big monorepos make `git status` the slow part.
            let mut statuses = Vec::with_capacity(trees.len());
            for chunk in trees.chunks(4) {
                std::thread::scope(|s| {
                    let handles: Vec<_> = chunk.iter().map(|t| s.spawn(|| repo::tree_status(&dir, t, trunk.as_ref(), &state.integration))).collect();
                    for h in handles {
                        if let Ok(st) = h.join() {
                            statuses.push(st);
                        }
                    }
                });
            }
            json!(statuses)
        }
        "compare" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                tip: String,
            }
            let A { id, tip } = args(a)?;
            let dir = project_dir(state, &id)?;
            let entry = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().find(|p| p.path == id).cloned().unwrap_or_default();
            let trees = repo::worktrees(&dir)?;
            let refs = repo::refs(&dir)?;
            let trunk = repo::resolve_trunk(&dir, entry.trunk.as_deref(), &refs, &trees).ok_or_else(|| anyhow!(tr!("没有找到集成分支", "No integration branch found")))?;
            json!(repo::compare_with_trunk(&dir, &trunk, &tip, &state.integration)?)
        }
        "pullRequests" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                /// `open` (the default) | `merged` | `closed` | `all`
                state: Option<String>,
            }
            let A { id, state: which } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(github::list(&dir, web.as_deref(), which.as_deref().unwrap_or("open")))
        }
        "githubViewer" => {
            let Id { id } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::viewer(&dir, web.as_deref())?)
        }
        "issues" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                /// `open` | `closed` | `all`
                state: String,
            }
            let A { id, state: which } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::issues(&dir, web.as_deref(), &which))
        }
        "issue" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                number: u32,
            }
            let A { id, number } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::issue(&dir, web.as_deref(), number)?)
        }
        "repoLabels" => {
            let Id { id } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::repo_labels(&dir, web.as_deref())?)
        }
        "setLabels" => {
            // A write to GitHub: an issue's or a pull request's labels, as the user picked them.
            #[derive(Deserialize)]
            struct A {
                id: String,
                number: u32,
                add: Vec<String>,
                remove: Vec<String>,
            }
            let A { id, number, add, remove } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::set_labels(&dir, web.as_deref(), number, &add, &remove)?)
        }
        "setState" => {
            // Closing or reopening an issue or a pull request, as the user asked.
            #[derive(Deserialize)]
            struct A {
                id: String,
                number: u32,
                pr: bool,
                change: board::StateChange,
            }
            let A { id, number, pr, change } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::set_state(&dir, web.as_deref(), number, pr, change)?)
        }
        "workflowRuns" => {
            let Id { id } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::runs(&dir, web.as_deref(), None))
        }
        "trunkRuns" => {
            // The trunk's latest runs, for its red light. No trunk: nothing to read.
            let Id { id } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            let web = repo::web_url(&dir, trunk.as_ref());
            match trunk {
                Some(t) => json!(board::runs(&dir, web.as_deref(), Some(&t.name))),
                None => json!(WorkflowRuns { state: "ok", message: None, items: vec![], total: 0 }),
            }
        }
        "workflowRun" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                run: u64,
            }
            let A { id, run } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::run_detail(&dir, web.as_deref(), run)?)
        }
        "jobLog" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                job: u64,
            }
            let A { id, job } = args(a)?;
            let (dir, web) = github_of(state, &id)?;
            json!(board::job_log(&dir, web.as_deref(), job)?)
        }
        "pullRequest" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                number: u32,
            }
            let A { id, number } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            json!(github::view(&dir, repo::web_url(&dir, trunk.as_ref()).as_deref(), number)?)
        }
        "prDiscussion" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                number: u32,
            }
            let A { id, number } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            json!(github::discussion(&dir, repo::web_url(&dir, trunk.as_ref()).as_deref(), number)?)
        }
        "trunkLog" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                /// The trunk tip the first page was read from: later pages walk from it, so new commits can't shift them.
                tip: Option<String>,
                #[serde(default)]
                offset: usize,
                count: Option<usize>,
            }
            let A { id, tip, offset, count } = args(a)?;
            let dir = project_dir(state, &id)?;
            let tip = match tip {
                Some(t) => Some(t),
                None => trunk_and_trees(state, &id, &dir)?.0.map(|t| t.tip),
            };
            match tip {
                Some(t) => json!(activity::trunk_log(&dir, &t, offset, count.unwrap_or(100))?),
                None => json!(TrunkLog { items: vec![], has_more: false }),
            }
        }
        "activity" => {
            let Id { id } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            match trunk {
                Some(t) => json!(activity::activity(&dir, &t.tip, t.local_tip.as_deref(), t.remote_tip.as_deref())?),
                None => json!(Activity { times: vec![], recent: vec![], release: None, sync: None }),
            }
        }
        "prImage" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                url: String,
            }
            let A { id, url } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            json!(github::image(&dir, repo::web_url(&dir, trunk.as_ref()).as_deref(), &url)?)
        }
        "preparePr" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct A {
                id: String,
                number: u32,
                head: String,
                base: String,
                base_ref: String,
            }
            let A { id, number, head, base, base_ref } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            json!(github::prepare(&dir, repo::primary_remote(&dir, trunk.as_ref()).as_deref(), number, &head, &base, &base_ref)?)
        }
        "history" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct A {
                id: String,
                trunk_tip: Option<String>,
                tip: Option<String>,
                worktree_head: Option<String>,
                #[serde(default)]
                all_branches: bool,
                #[serde(default)]
                remotes: bool,
                #[serde(default)]
                offset: usize,
                count: Option<usize>,
                /// Tips returned by the first page; when set, branches are not resolved again.
                tips: Option<Vec<String>>,
                /// Only this file's history.
                path: Option<String>,
                /// Walk first parents only; `expanded` merges show what they brought in.
                #[serde(default)]
                fold: bool,
                #[serde(default)]
                expanded: Vec<String>,
                /// Draw every other branch as one row at its tip; `open_branches` (tips) stay drawn in full.
                #[serde(default)]
                fold_branches: bool,
                #[serde(default)]
                open_branches: Vec<String>,
            }
            let A { id, trunk_tip, tip, worktree_head, all_branches, remotes, offset, count, tips: snapshot, path, fold, expanded, fold_branches, open_branches } = args(a)?;
            let dir = project_dir(state, &id)?;
            let path = path.filter(|p| !p.is_empty());
            if path.as_deref().is_some_and(|p| p.starts_with('/') || p.contains('\0') || p.split('/').any(|s| s == "..")) {
                bail!(tr!("文件路径无效", "Invalid file path"));
            }
            for r in [&trunk_tip, &tip, &worktree_head].into_iter().flatten() {
                if r.starts_with('-') {
                    bail!(tr!("提交标识无效", "Invalid commit id"));
                }
            }
            let tips = match snapshot {
                Some(t) => t,
                None => {
                    let mut t: Vec<String> = tip.iter().cloned().collect();
                    if all_branches {
                        t.extend(history::branch_tips(&dir, remotes)?);
                    }
                    t
                }
            };
            if tips.iter().chain(&expanded).chain(&open_branches).any(|t| t.starts_with('-')) {
                bail!(tr!("提交标识无效", "Invalid commit id"));
            }
            json!(state.history.page(history::Query {
                dir: &dir,
                trunk_tip: trunk_tip.as_deref(),
                tips,
                head: tip.as_deref(),
                worktree_head: worktree_head.as_deref(),
                path: path.as_deref(),
                fold,
                expanded,
                fold_branches,
                open_branches,
                offset,
                count: count.unwrap_or(500).clamp(1, 5000),
            })?)
        }
        "grepHistory" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                /// The trunk and the tips a history page was built from.
                revs: Vec<String>,
                query: String,
            }
            let A { id, revs, query } = args(a)?;
            let dir = project_dir(state, &id)?;
            if revs.iter().any(|r| r.starts_with('-')) {
                bail!(tr!("提交标识无效", "Invalid commit id"));
            }
            json!(history::grep(&dir, &revs, &query)?)
        }
        "commit" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                hash: String,
            }
            let A { id, hash } = args(a)?;
            let dir = project_dir(state, &id)?;
            if hash.starts_with('-') {
                bail!(tr!("提交标识无效", "Invalid commit id"));
            }
            json!(history::commit_detail(&dir, &hash)?)
        }
        "changes" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                target: Target,
            }
            let A { id, target } = args(a)?;
            let dir = project_dir(state, &id)?;
            check_target(&dir, &target)?;
            json!(diff::changes(&dir, &target)?)
        }
        "filePair" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct A {
                id: String,
                target: Target,
                path: String,
                old_path: Option<String>,
            }
            let A { id, target, path, old_path } = args(a)?;
            let dir = project_dir(state, &id)?;
            check_target(&dir, &target)?;
            json!(diff::file_pair(&dir, &target, &path, old_path.as_deref())?)
        }
        "files" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                target: Target,
            }
            let A { id, target } = args(a)?;
            let dir = project_dir(state, &id)?;
            check_target(&dir, &target)?;
            json!(files::files(&dir, &target)?)
        }
        "fileContent" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct A {
                id: String,
                target: Target,
                path: String,
                side: files::Side,
                old_path: Option<String>,
            }
            let A { id, target, path, side, old_path } = args(a)?;
            let dir = project_dir(state, &id)?;
            check_target(&dir, &target)?;
            json!(files::file_content(&dir, &target, &path, side, old_path.as_deref())?)
        }
        "openUrl" => {
            #[derive(Deserialize)]
            struct A {
                url: String,
            }
            let A { url } = args(a)?;
            let browser = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.prefs.browser.clone();
            open_url(&url, &browser)?;
            Value::Null
        }
        "reorderProjects" => {
            #[derive(Deserialize)]
            struct Moved {
                id: String,
                group: Option<String>,
                /// Dragged into or out of the pinned projects; unchanged when absent.
                #[serde(default)]
                pinned: Option<bool>,
            }
            #[derive(Deserialize)]
            struct A {
                ids: Vec<String>,
                /// A project dragged into (or out of) a group or the pinned ones, along with the new order.
                moved: Option<Moved>,
            }
            let A { ids, moved } = args(a)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                let rank = |p: &str| ids.iter().position(|i| i == p).unwrap_or(usize::MAX);
                cfg.projects.sort_by_key(|p| rank(&p.path));
                if let Some(Moved { id, group, pinned }) = moved {
                    let group = group.filter(|g| cfg.groups.iter().any(|x| &x.id == g));
                    if let Some(p) = cfg.projects.iter_mut().find(|p| p.path == id) {
                        p.group = group;
                        if let Some(pinned) = pinned {
                            p.pinned = pinned;
                        }
                    }
                }
            }
            save(state)?;
            Value::Null
        }
        "patch" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                target: Target,
            }
            let A { id, target } = args(a)?;
            let dir = project_dir(state, &id)?;
            check_target(&dir, &target)?;
            json!(diff::patch(&dir, &target)?)
        }
        "cleanupCandidates" => {
            let Id { id } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, trees) = trunk_and_trees(state, &id, &dir)?;
            match trunk {
                Some(trunk) => json!(cleanup::candidates(&dir, &trunk, &trees, &state.integration)),
                None => json!(Vec::<CleanupCandidate>::new()),
            }
        }
        "removeWorktree" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct A {
                id: String,
                path: String,
                head: String,
                #[serde(default)]
                acknowledged_ignored: Vec<String>,
                delete_branch: bool,
                #[serde(default)]
                delete_remote: bool,
            }
            let A { id, path, head, acknowledged_ignored, delete_branch, delete_remote } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            let trunk = trunk.ok_or_else(|| anyhow!(tr!("没有找到集成分支", "No integration branch found")))?;
            let outcome = cleanup::remove(&dir, &trunk, &path, &head, &acknowledged_ignored, delete_branch, delete_remote, &kept_branches(state, &id)?, &state.integration)?;
            if let Some(deleted) = outcome.deleted.clone() {
                remember_deleted(state, &id, deleted);
            }
            json!(outcome)
        }
        "branchStatuses" => {
            let Id { id } = args(a)?;
            let dir = project_dir(state, &id)?;
            let entry = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().find(|p| p.path == id).cloned().unwrap_or_default();
            let trees = repo::worktrees(&dir)?;
            let refs = repo::refs(&dir)?;
            match repo::resolve_trunk(&dir, entry.trunk.as_deref(), &refs, &trees) {
                Some(trunk) => json!(cleanup::branch_statuses(&dir, &trunk, &refs, &trees, &entry.kept_branches, &state.integration)),
                None => json!(Vec::<BranchStatus>::new()),
            }
        }
        "deleteBranch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct A {
                id: String,
                name: String,
                tip: String,
                #[serde(default)]
                delete_remote: bool,
            }
            let A { id, name, tip, delete_remote } = args(a)?;
            let dir = project_dir(state, &id)?;
            let (trunk, _) = trunk_and_trees(state, &id, &dir)?;
            let trunk = trunk.ok_or_else(|| anyhow!(tr!("没有找到集成分支", "No integration branch found")))?;
            let (deleted, remote) = cleanup::delete_branch(&dir, &trunk, &name, &tip, delete_remote, &kept_branches(state, &id)?, &state.integration)?;
            remember_deleted(state, &id, deleted);
            json!(remote)
        }
        "restoreBranch" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                name: String,
            }
            let A { id, name } = args(a)?;
            let dir = project_dir(state, &id)?;
            let key = format!("{id}\0{name}");
            let deleted = state.deleted_branches.lock().ok().and_then(|d| d.get(&key).cloned());
            let deleted = deleted.ok_or_else(|| anyhow!(tr!("只能恢复刚才删掉的分支", "Only branches deleted here can be restored")))?;
            // Once the branch is back the record is spent, even if some settings couldn't be written.
            let settings_failed = cleanup::restore_branch(&dir, &deleted)?;
            if let Ok(mut deleted) = state.deleted_branches.lock() {
                deleted.remove(&key);
            }
            json!({ "settingsFailed": settings_failed })
        }
        "keepBranch" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                name: String,
                keep: bool,
            }
            let A { id, name, keep } = args(a)?;
            {
                let mut cfg = state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
                let entry = cfg.projects.iter_mut().find(|p| p.path == id).ok_or_else(|| anyhow!(tr!("没有这个项目", "No such project")))?;
                entry.kept_branches.retain(|b| *b != name);
                if keep {
                    entry.kept_branches.push(name);
                    entry.kept_branches.sort();
                }
            }
            save(state)?;
            Value::Null
        }
        "fetch" => {
            let Id { id } = args(a)?;
            let dir = project_dir(state, &id)?;
            fetch(&dir)?;
            Value::Null
        }
        "setLanguage" => {
            #[derive(Deserialize)]
            struct A {
                lang: String,
            }
            let A { lang } = args(a)?;
            super::i18n::set(&lang);
            Value::Null
        }
        "board" => {
            let cfg = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
            if cfg.board.is_object() {
                cfg.board.clone()
            } else {
                json!({})
            }
        }
        "setBoard" => {
            #[derive(Deserialize)]
            struct A {
                board: Value,
            }
            let A { board } = args(a)?;
            check_board(&board)?;
            state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.board = board;
            save(state)?;
            Value::Null
        }
        "getPrefs" => json!(state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.prefs),
        "setPrefs" => {
            let prefs: Prefs = args(a)?;
            state.config.write().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.prefs = prefs;
            save(state)?;
            Value::Null
        }
        "open" => {
            #[derive(Deserialize)]
            struct A {
                id: String,
                path: String,
                with: String,
            }
            let A { id, path, with } = args(a)?;
            let dir = project_dir(state, &id)?;
            // Only paths inside this project's worktrees, compared after resolving `..` and symlinks.
            let target = std::fs::canonicalize(&path).map_err(|_| anyhow!(tr!("路径不存在：{path}", "Path not found: {path}")))?;
            let trees = repo::worktrees(&dir)?;
            let inside = trees.iter().filter_map(|t| std::fs::canonicalize(&t.path).ok()).any(|root| target.starts_with(root));
            if !inside {
                bail!(tr!("只能打开这个项目里的路径", "Only paths inside this project can be opened"));
            }
            open_with(state, &target.to_string_lossy(), &with)?;
            Value::Null
        }
        _ => bail!(tr!("未知命令：{cmd}", "Unknown command: {cmd}")),
    })
}

/// The most `setBoard` keeps: label groups and saved views are a few KB; more is a bug, not a setting.
const BOARD_LIMIT: usize = 256 * 1024;

/// What `setBoard` accepts: an object of reasonable size. Its fields are the frontend's to check.
fn check_board(board: &Value) -> Result<()> {
    if !board.is_object() {
        bail!(tr!("视图设置格式不对", "Malformed view settings"));
    }
    if serde_json::to_vec(board)?.len() > BOARD_LIMIT {
        bail!(tr!("视图设置太大，没有保存", "The view settings are too large to save"));
    }
    Ok(())
}

/// Undo can bring back only what was recorded here.
fn remember_deleted(state: &State, id: &str, deleted: DeletedBranch) {
    if let Ok(mut map) = state.deleted_branches.lock() {
        map.insert(format!("{id}\0{}", deleted.name), deleted);
    }
}

fn kept_branches(state: &State, id: &str) -> Result<Vec<String>> {
    let cfg = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?;
    Ok(cfg.projects.iter().find(|p| p.path == id).map(|p| p.kept_branches.clone()).unwrap_or_default())
}

/// The project's folder and its repository's web address (the remote the trunk tracks, else origin).
fn github_of(state: &State, id: &str) -> Result<(PathBuf, Option<String>)> {
    let dir = project_dir(state, id)?;
    let (trunk, _) = trunk_and_trees(state, id, &dir)?;
    let web = repo::web_url(&dir, trunk.as_ref());
    Ok((dir, web))
}

fn trunk_and_trees(state: &State, id: &str, dir: &Path) -> Result<(Option<Trunk>, Vec<Worktree>)> {
    let entry = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.projects.iter().find(|p| p.path == id).cloned().unwrap_or_default();
    let trees = repo::worktrees(dir)?;
    let refs = repo::refs(dir)?;
    Ok((repo::resolve_trunk(dir, entry.trunk.as_deref(), &refs, &trees), trees))
}

pub fn fetch(dir: &Path) -> Result<()> {
    if git::text(dir, &["remote"])?.trim().is_empty() {
        return Ok(());
    }
    git::run_with_timeout(dir, &["fetch", "--all", "--prune", "--quiet", "--no-write-fetch-head"], Duration::from_secs(120))
}

/// Links in a previewed Markdown file. Only web and mail links: `open` would also run apps and files.
pub fn link_allowed(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    ["https://", "http://", "mailto:"].iter().any(|s| lower.starts_with(s)) && !url.chars().any(char::is_control)
}

/// In `browser` (an application name for `open -a`), or the system default when it's empty.
fn open_url(url: &str, browser: &str) -> Result<()> {
    if !link_allowed(url) {
        bail!(tr!("只能打开网页链接", "Only web links can be opened"));
    }
    let mut cmd = std::process::Command::new("/usr/bin/open");
    if !browser.is_empty() && !url.trim().to_ascii_lowercase().starts_with("mailto:") {
        cmd.args(["-a", browser]);
    }
    let out = cmd.arg(url.trim()).output().with_context(|| tr!("无法调用 open", "Can't run open"))?;
    if !out.status.success() {
        if browser.is_empty() {
            bail!(tr!("打不开这个链接", "Couldn't open the link"));
        }
        bail!(tr!("打不开：找不到「{browser}」，可以在设置里换一个浏览器", "Couldn't open it: “{browser}” isn't installed. Pick another browser in Settings"));
    }
    Ok(())
}

fn open_with(state: &State, path: &str, with: &str) -> Result<()> {
    let prefs = state.config.read().map_err(|_| anyhow!(tr!("配置不可用", "Settings are unavailable")))?.prefs.clone();
    let mut cmd = std::process::Command::new("/usr/bin/open");
    match with {
        "finder" => cmd.arg(path),
        // Selects it in its folder instead of opening it.
        "reveal" => cmd.args(["-R", path]),
        "terminal" => cmd.args(["-a", &prefs.terminal, path]),
        "editor" => cmd.args(["-a", &prefs.editor, path]),
        _ => bail!(tr!("未知的打开方式", "Unknown way to open")),
    };
    let out = cmd.output().with_context(|| tr!("无法调用 open", "Can't run open"))?;
    if !out.status.success() {
        let app = if with == "terminal" { prefs.terminal } else { prefs.editor };
        bail!(tr!("打不开：找不到「{app}」，可以在设置里换一个应用", "Couldn't open it: “{app}” isn't installed. Pick another app in Settings"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{check_board, link_allowed, BOARD_LIMIT};
    use serde_json::json;

    #[test]
    fn the_board_is_an_object_of_reasonable_size() {
        assert!(check_board(&json!({ "labelGroups": {}, "views": [] })).is_ok());
        assert!(check_board(&json!([])).is_err());
        assert!(check_board(&json!(null)).is_err());
        assert!(check_board(&json!({ "views": "x".repeat(BOARD_LIMIT) })).is_err());
    }

    #[test]
    fn a_config_without_a_board_still_loads() {
        let cfg: crate::core::config::Config = serde_json::from_str(r#"{"projects":[],"groups":[]}"#).unwrap();
        assert!(cfg.board.is_null());
        let back: crate::core::config::Config = serde_json::from_value(serde_json::to_value(&cfg).unwrap()).unwrap();
        assert!(back.board.is_null());
    }

    #[test]
    fn only_web_and_mail_links_open() {
        assert!(link_allowed("https://example.com/a?b=c"));
        assert!(link_allowed("HTTP://example.com"));
        assert!(link_allowed("mailto:someone@example.com"));
        assert!(!link_allowed("file:///etc/passwd"));
        assert!(!link_allowed("/Applications/Calculator.app"));
        assert!(!link_allowed("javascript:alert(1)"));
        assert!(!link_allowed("https://example.com/\nx"));
    }
}
