//! The trunk at a glance: its commits as a list (first parents, with how much each changed) and how
//! busy it has been (the Home section). Read-only, like everything else.

use super::git;
use super::model::{Activity, DayWork, Release, TrunkCommit, TrunkLog, TrunkSync};
use crate::tr;
use anyhow::{bail, Result};
use std::path::Path;

const RECORD: char = '\u{1e}';
const FIELD: char = '\u{1f}';
const LIST: char = '\u{1d}';

/// Lock files don't count towards the lines a week changed: one dependency bump would drown the rest.
pub fn is_lockfile(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).trim_end_matches(['"', '}']);
    matches!(name, "package-lock.json" | "pnpm-lock.yaml" | "yarn.lock" | "bun.lock" | "bun.lockb" | "Cargo.lock" | "Gemfile.lock" | "poetry.lock" | "uv.lock" | "composer.lock" | "Podfile.lock" | "go.sum")
}

/// Lines added and removed and files touched, from `--numstat` lines (binary files count as files only).
#[derive(Default, Debug, PartialEq)]
struct Size {
    add: u64,
    del: u64,
    files: u32,
    /// The same, lock files left out.
    add_code: u64,
    del_code: u64,
}

fn numstat<'a>(lines: impl Iterator<Item = &'a str>) -> Size {
    let mut size = Size::default();
    for line in lines {
        let mut parts = line.splitn(3, '\t');
        let (Some(a), Some(d), Some(path)) = (parts.next(), parts.next(), parts.next()) else { continue };
        size.files += 1;
        let (a, d) = (a.parse::<u64>().unwrap_or(0), d.parse::<u64>().unwrap_or(0));
        size.add += a;
        size.del += d;
        if !is_lockfile(path) {
            size.add_code += a;
            size.del_code += d;
        }
    }
    size
}

const LOG_FORMAT: &str = "--format=%x1e%H%x1f%P%x1f%an%x1f%ct%x1f%s%x1f%(trailers:key=Co-authored-by,valueonly,separator=%x1d)";

/// `git log` output in `LOG_FORMAT` with `--numstat` after each header.
pub fn parse_log(text: &str) -> Vec<TrunkCommit> {
    text.split(RECORD)
        .filter(|r| !r.trim().is_empty())
        .filter_map(|record| {
            let (head, rest) = record.split_once('\n').unwrap_or((record, ""));
            let f: Vec<&str> = head.split(FIELD).collect();
            if f.len() < 6 || !super::github::is_oid(f[0]) {
                return None;
            }
            let size = numstat(rest.lines());
            Some(TrunkCommit {
                hash: f[0].to_string(),
                parents: f[1].split_whitespace().count() as u32,
                author: f[2].to_string(),
                time: f[3].trim().parse().unwrap_or(0),
                subject: f[4].to_string(),
                // `Name <mail>` each; the name is what says which agent it was.
                coauthors: f[5..]
                    .join("\u{1f}")
                    .split(LIST)
                    .map(|c| c.split('<').next().unwrap_or("").trim().to_string())
                    .filter(|c| !c.is_empty())
                    .collect(),
                add: size.add,
                del: size.del,
                files: size.files,
            })
        })
        .collect()
}

fn checked(tip: &str) -> Result<()> {
    if !super::github::is_oid(tip) {
        bail!(tr!("提交无效", "Invalid commit"));
    }
    Ok(())
}

/// The trunk's own commits, newest first (first parents: a merged pull request is one row), a page at a time.
pub fn trunk_log(dir: &Path, tip: &str, offset: usize, count: usize) -> Result<TrunkLog> {
    checked(tip)?;
    let count = count.clamp(1, 500);
    let (skip, n) = (format!("--skip={offset}"), format!("-n{}", count + 1));
    let text = String::from_utf8_lossy(&git::run(dir, &["log", tip, "--first-parent", "--diff-merges=first-parent", "--numstat", "--no-renames", &skip, &n, LOG_FORMAT, "--"])?).into_owned();
    let mut items = parse_log(&text);
    let has_more = items.len() > count;
    items.truncate(count);
    Ok(TrunkLog { items, has_more })
}

/// The newest tag on the trunk's first-parent line, when it was made, and how many commits came after it.
fn release(dir: &Path, tip: &str) -> Option<Release> {
    let (code, out) = git::code(dir, &["describe", "--tags", "--abbrev=0", "--first-parent", tip]).ok()?;
    let tag = String::from_utf8_lossy(&out).trim().to_string();
    if code != 0 || tag.is_empty() {
        return None;
    }
    let peeled = format!("{tag}^{{commit}}");
    let time = git::text(dir, &["log", "-1", "--format=%ct", &peeled, "--"]).ok()?.trim().parse().ok();
    let range = format!("{peeled}..{tip}");
    let since = git::text(dir, &["rev-list", "--count", "--first-parent", &range, "--"]).ok()?.trim().parse().ok()?;
    Some(Release { tag, time, since })
}

/// How far the local trunk is from its remote one, when both are there.
fn sync(dir: &Path, local: Option<&str>, remote: Option<&str>) -> Option<TrunkSync> {
    let (local, remote) = (local?, remote?);
    if !super::github::is_oid(local) || !super::github::is_oid(remote) {
        return None;
    }
    if local == remote {
        return Some(TrunkSync { ahead: 0, behind: 0 });
    }
    let range = format!("{local}...{remote}");
    let text = git::text(dir, &["rev-list", "--left-right", "--count", &range, "--"]).ok()?;
    let mut n = text.split_whitespace().map(|n| n.parse::<u32>().unwrap_or(0));
    Some(TrunkSync { ahead: n.next()?, behind: n.next()? })
}

/// For the Home section: when each of the last year's trunk commits was made (the page buckets them
/// into its own days), the last fifteen days' size, the newest release and how the trunk stands with its remote.
pub fn activity(dir: &Path, tip: &str, local: Option<&str>, remote: Option<&str>) -> Result<Activity> {
    checked(tip)?;
    let times = git::text(dir, &["log", tip, "--first-parent", "--since=54.weeks", "--format=%ct", "--"])?
        .lines()
        .filter_map(|l| l.trim().parse::<i64>().ok())
        .collect();
    let recent_text = git::text(dir, &["log", tip, "--first-parent", "--diff-merges=first-parent", "--numstat", "--no-renames", "--since=15.days", "--format=%x1e%ct", "--"])?;
    let recent = recent_text
        .split(RECORD)
        .filter(|r| !r.trim().is_empty())
        .filter_map(|r| {
            let (head, rest) = r.split_once('\n').unwrap_or((r, ""));
            let size = numstat(rest.lines());
            Some(DayWork { time: head.trim().parse().ok()?, add: size.add_code, del: size.del_code })
        })
        .collect();
    Ok(Activity { times, recent, release: release(dir, tip), sync: sync(dir, local, remote) })
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: &str = "1111111111111111111111111111111111111111";
    const B: &str = "2222222222222222222222222222222222222222";

    #[test]
    fn reads_a_page_of_the_trunk() {
        let text = format!(
            "\u{1e}{A}\u{1f}{B}\u{1f}Jim Lin\u{1f}1766000000\u{1f}fix(mobile): 刷新失败 (#633)\u{1f}Claude Opus 5.5 <noreply@anthropic.com>\u{1d}Cursor <c@x>\n\n12\t3\tapps/a.ts\n-\t-\tlogo.png\n100\t90\tpnpm-lock.yaml\n\
             \u{1e}{B}\u{1f}\u{1f}Jim Lin\u{1f}1765990000\u{1f}chore: start\u{1f}\n\n1\t0\tREADME.md\n"
        );
        let items = parse_log(&text);
        assert_eq!(items.len(), 2);
        let c = &items[0];
        assert_eq!((c.parents, c.time, c.subject.as_str()), (1, 1766000000, "fix(mobile): 刷新失败 (#633)"));
        assert_eq!(c.coauthors, ["Claude Opus 5.5", "Cursor"]);
        assert_eq!((c.add, c.del, c.files), (112, 93, 3), "a binary file counts as a file, the lock file's lines count in the list");
        assert_eq!((items[1].parents, items[1].coauthors.len()), (0, 0));
        assert!(parse_log("\u{1e}not-a-hash\u{1f}x").is_empty());
    }

    #[test]
    fn leaves_lock_files_out_of_the_lines_a_week_changed() {
        let s = numstat(["5\t1\tsrc/a.rs", "900\t800\tCargo.lock", "3\t3\tweb/package-lock.json", "-\t-\tx.png"].into_iter());
        assert_eq!((s.add, s.del, s.files, s.add_code, s.del_code), (908, 804, 4, 5, 1));
        assert!(is_lockfile("apps/mobile/pnpm-lock.yaml") && !is_lockfile("src/lockfile.ts"));
    }
}
