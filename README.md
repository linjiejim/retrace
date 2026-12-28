# Retrace

**A read-only desktop app for reviewing Git history across many repositories — built for the age of coding agents.**

Agents now write code in a dozen worktrees at once. Retrace puts every project, worktree and branch in one window, keeps your integration branch pinned to the left of the commit graph, and lets you read each commit's message and diff, or browse the code as it was at any commit. It never commits, stages, merges or rebases.

[Website](https://retrace.linjiejim.com) · [Download](../../releases/latest) · [中文说明](README.zh-CN.md)

<p align="center">
  <img src="site/screens/en/main.webp" alt="Retrace: projects and changes on the left, the commit graph with the integration branch pinned left, and a commit's message, PR link and side-by-side diff" width="900" />
</p>

## Features

- **Many repositories, one window.** Add repositories, or a folder of them. A dot marks projects with uncommitted work; drag to reorder, pin the ones you use most to the top, and sort the rest into groups that fold away (drag a group's header to reorder the groups). Right-click a project or group for its menu.
- **Home: the project at a glance.** A project opens at *Home*: first what wants doing (a workflow red on the trunk, a pull request that can merge or why it can't, commits not pushed or not pulled, commits since the latest release, uncommitted work, merged worktrees and branches to clean up), then the last seven days against the seven before, the year's commits by day, the trunk's checks, and the open and lately merged pull requests and issues. Every line goes where its detail is; a day on the heatmap opens that day's commits.
- **The trunk as a list.** *Commits* lists `main`'s own commits (a merged pull request is one row) by day: its type, title, pull request, scope, author and the agent that co-wrote it, its checks, files and lines. Filter by type, scope and author, or switch to the graph of every tree and branch. Picking a commit opens the same message and diff as in the graph.
- **The integration branch stays left.** `main` (or whatever you pick) owns column 0 of a compact one-line graph. Other branches join only when you ask, local first, remote optionally. Each other branch folds into one coloured row with its commit count and a line to the `main` commit it's built on: click it for everything it adds to `main`, open it for its commits. Fold merged commits to keep each branch to its own line, so `main` reads as its merge commits; open any merge in place to see what it brought in.
- **Worktrees and branches, folded.** The main tree, then *Active* (uncommitted work, or commits not yet in `main`), *Merged* (clean worktrees and local branches already in `main`, squash merges included) and *Branches* without a worktree still in progress. Merged ones can be removed safely: no `--force`, everything checked again first, a branch deleted only while it still points at the commit you saw, and Undo right after. `develop`, `release/*` and branches you keep are never offered.
- **Commits as you'd review them.** Click a row to open its message and diff below the graph; click it again to close. The body is shown in full (fold it if you like), and squash or merge commits get a **PR #N** button that opens the pull request right here (or, next to it, on GitHub).
- **Pull requests, read here.** On a GitHub project, the *PRs* section lists pull requests (open, merged, closed or all) through your own GitHub CLI (`gh`): Retrace never sees a token. Pick one to read it in the detail area: it opens as its description, full width, and a file picked in *Changes* shows its diff (click the file again to go back). Switch to *Commits* for its commits in the graph; its whole change matches GitHub's *Files changed*, and its review status and every check sit above the diff. Screenshots in the description and in the comments show up too, from private repositories as well. The conversation (comments, reviews and line comments with the code they're on) follows the description, each thread a click away from its file; above it, the issues the pull request closes and, while it's open, whether it can merge now (behind its base, blocked by the branch rules, conflicts, auto-merge on). Worktrees and branches with an open pull request show its number, and their *Everything since main* row jumps to it.
- **Commits, issues, pull requests and Actions.** On a GitHub project the graph's title row starts with six sections, *Home*, *Files*, *Commits*, *Issues*, *PRs* and *Actions* (⌘1–⌘6), read through your `gh` as well. Labels group by prefix on their own (`area:*`, P0–P3 and the like): any label within a group, every group at once. Labels without a prefix that go together (`agent` / `human`, `doing` / `blocked`) can be made a **label group** of their own. Filter by assignee, author, linked pull request, review, checks, workflow and branch too, or by *none* of a group's labels to find what isn't sorted yet. **Group** a list by priority, by any label group, by assignee, review, checks or workflow, under headers that fold, and sort it. Save what you set up as a **view** (*For agents*: who = agent, grouped by priority) and switch with one click; a view can be offered in every project. Views and label groups are kept in Retrace's settings file, never on GitHub. Pick a row and it opens in the detail area the way a commit does, with ↑ / ↓ to step: an issue's text and comments, or a run's jobs and steps with the end of the failed step's log. A workflow that is red on the trunk lights up the *Actions* section. Issues, runs and a pull request's checks link to each other. **Copy as task** puts an issue with its comments, or a failed run with its log, on the clipboard, written for Claude Code or Codex to pick up. **Labels** can be changed in place: press L on an issue or pull request (or right-click it, or use the pencil in its detail) and tick them from the repository's own; a priority (P0–P9) replaces the other one, and the change goes to GitHub when the list closes. **Close or reopen** an issue (as completed or not planned) or a pull request from its right-click menu or its detail, with Undo. Apart from labels and closing, read-only on GitHub.
- **Diffs that read well.** Side by side by default, no wrapping, syntax highlighted off the main thread. Read one file at a time or every change in a row. Changed images show before and after.
- **Review the files your agents work by.** The *Files* section shows a project as it is on disk, in the main worktree or one still in progress. AGENTS.md, CLAUDE.md, DESIGN.md, skills, subagents and their settings stand out in the tree, and *Agent rules* lists only those, by kind. Press N to write notes on any file, beside a paragraph or a few lines: they stay on this Mac, follow their text when the file changes, and copy as one task to paste into Claude Code or Codex. Nothing is written to the repository.
- **Browse any version.** In *Commits*, switch *Changes* to *Files* to see the whole tree at the selected commit (or on disk for uncommitted work): filter, fold, and preview code, images, and Markdown rendered like GitHub with its relative links and images. Click a picture, here or in an issue or a pull request, to see it large: zoom with the wheel or a pinch, drag it, ← / → for the others. Right-click a file here or in *Changes* to show it in Finder or open it in your editor. Tick *Hide tests* in *Changes* to leave test files out of the list and the diff. Pick a file and the graph narrows to the commits that changed it, so you can step through its history diff by diff. File icons come in four themes (Settings → File icons).
- **Your layout.** Drag any view's grip to dock it on another view's edge or swap them, and the line between views to resize them (in focus too). Each view keeps a minimum size, so nothing gets squeezed.
- **A proper Mac app.** Native menu bar, keyboard first, light and dark, English and Chinese. Retrace's icon in the menu bar lists your projects, grouped as in the app: pick one to open it. Closing the window keeps Retrace there (still fetching, if that's on); ⌘Q quits.

| | |
| --- | --- |
| <img src="site/screens/en/worktrees.webp" alt="Active worktrees folded into one menu with their uncommitted files and ahead / behind counts" /> | <img src="site/screens/en/files.webp" alt="The files view with the repository's README rendered, images included" /> |
| Worktrees in progress, folded into one menu | Any version's files, Markdown rendered |
| <img src="site/screens/en/images.webp" alt="Continuous reading of a commit that replaced screenshots, with images before and after" /> | <img src="site/screens/en/main-dark.webp" alt="The same commit in the dark theme" /> |
| Changed images, before and after | Dark theme |

## Read-only by design

Every git call runs with `GIT_OPTIONAL_LOCKS=0`, so Retrace never takes the `index.lock` an agent is using. Changes are listed with plumbing (`diff-tree`, `diff-index`) that doesn't touch the index, and squash-merge detection writes its scratch objects outside the repository.

There are exactly two writes:

- `git fetch`, which only updates remote-tracking branches (turn it off in Settings). Opening a pull request whose commits haven't been fetched yet (pushed since the last fetch, from a fork, or its branch deleted) fetches just those commits, `refs/pull/<N>/head` and, if needed, its base branch, without writing any ref or `FETCH_HEAD` and without touching submodules;
- removing merged worktrees and deleting merged local branches, only after you confirm (and restoring a branch you just deleted). If you tick it, a deleted branch's own copy on origin goes too (`git push origin :<branch>`, guarded by `--force-with-lease`), only when origin still has it where the last fetch saw it and its commits are in the trunk.

## Install

Retrace runs on macOS 13 or later and uses the `git` on your machine. Windows support is planned.

Download the `.dmg` for Apple silicon or Intel from [Releases](../../releases), or build it from source (below): `pnpm tauri build` produces `Retrace.app` and a `.dmg`.

Releases aren't notarised yet, so macOS may refuse the first launch ("damaged" or "can't be verified"). After moving Retrace to Applications, choose **Open Anyway** in System Settings → Privacy & Security, or run `xattr -dr com.apple.quarantine /Applications/Retrace.app`.

After that Retrace keeps itself up to date from GitHub Releases: at launch and every few hours it looks at the latest release, downloads it in the background, checks it against the signing key built into the app and asks you to restart. Turn it off in Settings → Updates, or look now with Retrace → Check for Updates…. Versions up to 0.5.0 don't have this yet: download the next one by hand once.

## Keyboard

| Key | Action |
| --- | --- |
| ↑ ↓ / j k | Previous / next commit; in the file list, previous / next file |
| → / Enter | From a commit into its changes, opening the diff |
| ← | Back to the graph |
| F | Focus: only the changes and the diff |
| L | Labels of the issue or pull request picked in the list |
| Esc | Leave focus → close the diff → clear the filter |
| ⌘J | Show / hide the diff |
| ⌘F | Filter commits (the button at the box's end also searches whole messages) |
| ⌘R | Refresh and fetch |
| ⌘\\ | Show / hide the projects |
| ⌘O | Add a project |
| ⌘1 – ⌘6 | Home / Files / Commits / Issues / Pull requests / Actions |
| N | In Files: write notes, or stop |
| ⌘+ / ⌘- / ⌘0 | Zoom in / zoom out / actual size |
| ⇧⌘F / ⌃\` / ⇧⌘A | Open the current worktree in Finder / Terminal / your editor |
| ⌘, | Settings |

## Development

Needs Rust, Node 22 and pnpm.

```bash
pnpm install
pnpm tauri dev                 # the desktop app
```

For UI work a browser is enough: the dev bridge serves the same commands on `127.0.0.1:5198` and Vite proxies `/api` to it.

```bash
cargo run --manifest-path src-tauri/Cargo.toml --bin retrace-devbridge
pnpm dev                       # http://localhost:1420
```

`RETRACE_CONFIG_DIR=/tmp/retrace-dev` points the app and the bridge at a throwaway config instead of your project list (`~/Library/Application Support/me.jimlin.retrace/config.json`).

### Checks

```bash
cargo test --manifest-path src-tauri/Cargo.toml   # lane layout, parsing, end-to-end scenarios in temporary repositories
pnpm test                                         # layout model, file tree, translations, design guards
pnpm typecheck
pnpm tauri build                                  # Retrace.app and a .dmg
```

### Screenshots and recordings in pull requests

```bash
node scripts/pr-assets.mjs 12 light.png dark.png demo.mp4   # 12 is the PR number; before the PR exists, write draft
```

The script commits the files to `refs/pr-assets/pr-12` in this repository and prints markdown to paste into the PR description: portrait images 240 wide, three per row; landscape 460 wide, two per row; file names as captions. The links are pinned to the commit SHA, so later uploads don't break them.

- The ref isn't under `refs/heads`, so `git clone` and `git fetch` don't download it by default and screenshots don't make the repository bigger (`git clone --mirror` does fetch it). Your working tree and index are left alone.
- png, jpg, webp, gif, mp4 and mov, up to 50 MB each. Videos become an embedded GIF through ffmpeg (`brew install ffmpeg`) plus a link to the original; without ffmpeg there is only the link.
- **Uploads are public for good.** Anyone with the link can open them, old refs aren't cleaned up, and deleting one doesn't promise it stops loading right away. No real users' data, secrets, tokens or local paths in a screenshot.
- It needs push access to this repository. Contributors opening a PR from a fork can't use it: drag the images into the PR box on GitHub as usual.
- Claude cloud sessions can only push `refs/heads/*`. When the push is refused, the script pushes a temporary branch `pr-assets-inbox/<PR number>-<random>` instead; the [PR assets inbox](.github/workflows/pr-assets-inbox.yml) workflow moves the files onto `refs/pr-assets/pr-<PR number>` and deletes the branch. The printed links work as soon as the push lands and keep working after the move.
- To see what a PR has uploaded: `git fetch origin refs/pr-assets/pr-12 && git ls-tree -r --name-only FETCH_HEAD`.

### Where things are

```text
src-tauri/src/core/      git (read-only environment), repositories and worktrees, lanes, history,
                         changes and file contents, the command table, backend messages (i18n.rs)
src-tauri/src/watch.rs   watches the open project's .git and working tree; periodic fetch
src-tauri/src/bin/       the dev bridge
src/components/app/      the four views: projects, changes / files, graph, diff / preview
src/components/layout/   the dockable tiled layout (model in src/lib/layout.ts)
src/lib/commands.ts      commands shared by the menu bar, shortcuts and buttons; menu.ts builds the menu bar and its projects icon
src/lib/i18n.ts          UI language: English source strings, Chinese in src/locales/zh.ts
src/components/ui/       jim-uiux components, installed from its registry
site/                    the website (retrace.linjiejim.com): plain HTML, CSS and JS; the Site workflow deploys it
```

### Releasing

Push a tag such as `v0.4.0`: the Release workflow builds both architectures and attaches them to a draft release, with the signed update bundles and the updater's `latest.json`. Publishing the draft is what ships the update: installed copies read `latest.json` from the latest published release. The update signature needs the repository secret `TAURI_SIGNING_PRIVATE_KEY`: the private half (no password) of the key whose public half is `plugins.updater.pubkey` in `tauri.conf.json`. Keep a copy. Installed copies accept updates signed with that key only, so a new key means a new `pubkey` and one manual download for everyone. Before writing `latest.json` the workflow checks both bundles against that key, and the tag against the version in `tauri.conf.json`. To sign and notarise, add the repository secrets `APPLE_CERTIFICATE` (a base64 Developer ID Application certificate), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (an app-specific password) and `APPLE_TEAM_ID`.

## Acknowledgements

Retrace is inspired by:

- [Git Graph](https://marketplace.visualstudio.com/items?itemName=mhutchie.git-graph), the VS Code extension: history read as a graph, right beside the code.
- [FoldGit](https://foldgit.com/): many repositories in one window, worktrees under their repository.

## License

[MIT](LICENSE). Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

Built with [Tauri](https://tauri.app), React, [@pierre/diffs](https://www.npmjs.com/package/@pierre/diffs) and [react-markdown](https://github.com/remarkjs/react-markdown). The interface follows [jim-uiux](https://design.linjiejim.com).
