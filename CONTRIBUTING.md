# Contributing

Thanks for helping. Retrace is small and opinionated: a read-only window onto many Git repositories. Bug reports, fixes and focused improvements are welcome; for a larger feature, open an issue first so we can agree on the shape.

## Setup

You need Rust (stable), Node 22 and pnpm.

```bash
pnpm install
pnpm tauri dev                 # the desktop app
```

Most UI work is quicker in a browser. The dev bridge serves the app's commands over HTTP on `127.0.0.1:5198`, and Vite proxies `/api` to it:

```bash
RETRACE_CONFIG_DIR=/tmp/retrace-dev cargo run --manifest-path src-tauri/Cargo.toml --bin retrace-devbridge
pnpm dev                       # http://localhost:1420
```

`RETRACE_CONFIG_DIR` keeps your real project list out of the way. To run a second copy from another worktree, give both the same free port: `RETRACE_BRIDGE_PORT=5199` for the bridge and for `pnpm dev --port 1430`.

## Before you open a pull request

```bash
pnpm typecheck
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
```

CI runs the same three on macOS, and checks that the version in `package.json` has its release notes (see [Releasing](#releasing)).

For a change you can see, put screenshots or a short recording in the description. With push access, `node scripts/pr-assets.mjs <PR number> <files…>` stores them outside the branches and prints the markdown; see [Screenshots and recordings in pull requests](README.md#screenshots-and-recordings-in-pull-requests) for what it does and why everything you upload must be safe to publish. From a fork, drag the images into the PR box on GitHub.

## Ground rules

- **Read-only stays read-only.** Retrace must never commit, stage, merge, rebase or rewrite anything in a user's repository. Every git call runs with `GIT_OPTIONAL_LOCKS=0`; list changes with plumbing that doesn't touch the index. The only writes are `git fetch` (including, for a pull request whose commits haven't been fetched, a fetch of `refs/pull/<N>/head` and its base branch that writes objects only: no ref, no `FETCH_HEAD`, no submodules) and, after the user confirms, removing worktrees and local branches already in the trunk (a branch only while it still points at the commit that was checked, with Undo), and, when the user ticks it, a deleted branch's own copy on origin (`git push` with `--force-with-lease`, only if its commits are in the trunk). On GitHub everything is read through the user's `gh` and the only writes are the ones the user makes by hand on an issue or a pull request: its labels, as picked from the repository's own (added and removed by id through GraphQL, so a label the repository doesn't have is refused, never created), and closing or reopening it (an issue as completed or not planned; a pull request without merging, never a merged one). Notes written in the Files section are kept in the app's own storage, never in the repository. New write paths need a strong case and an issue first.
- **The page loads nothing remote.** The webview's CSP allows no remote images or requests. Images in a pull request's text are fetched by the backend (`gh api` for GitHub's own, curl over https for other hosts) and handed over as data only when the bytes are an image; Markdown files in a repository never load remote images.
- **Strings go through `t()`.** Write the English text in code (`t("Pick a project")`, or `tp(one, other, n)` for counts) and add the Chinese to `src/locales/zh.ts`. `pnpm test` fails when a translation is missing or Chinese text is left in the code. Backend messages use `tr!("中文", "English")`.
- **UI follows jim-uiux.** Components in `src/components/ui/` come from the [jim-uiux](https://design.linjiejim.com) registry; prefer them and the theme tokens over new styles. The design guards in `pnpm test` reject raw colours and off-scale type.
- **Tests with the change.** Git behaviour is tested end to end against throwaway repositories in `src-tauri/tests/scenarios.rs`; layout and helpers have unit tests next to them.

## Releasing

What changed is written once, for the people using the app, in `CHANGELOG.md` and `CHANGELOG.zh-CN.md` (same versions, same groups). The GitHub release, the updater's `latest.json` and the app's *What's new* all come from there.

1. `node scripts/release-notes.mjs draft --write` puts a draft of the next section at the top of `CHANGELOG.md`, from the `feat`, `fix` and `perf` commits since the last tag, with the version they call for.
2. Edit it into plain words: what people can do now or what works differently, under Heads-up, New, Improved or Fixed; no commit ids, PR numbers or module names. Write the same section in `CHANGELOG.zh-CN.md`.
3. Bump the version in `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and its `Cargo.lock`, and commit it as `chore(release): X.Y.Z`.
4. Tag `vX.Y.Z` and push the tag. The release workflow builds both Macs into a draft release: that section in both languages, then the download table.
5. Read the draft and publish it. Publishing is what ships the update.

## The website

`site/` is the website at retrace.linjiejim.com: plain HTML, CSS and JS, no build step. Preview it with `python3 -m http.server --directory site`; pushing changes under `site/` to `main` deploys it to GitHub Pages. The screenshots in `site/screens/` are shared with the README.

## Commits

Conventional Commits (`feat(scope): …`, `fix: …`), one concern per commit.
