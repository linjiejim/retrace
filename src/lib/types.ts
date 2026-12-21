// Mirrors src-tauri/src/core/model.rs (camelCase on the wire).

export interface Project {
  id: string
  name: string
  trunkOverride: string | null
  /** The group it's listed under; null, or an id no longer in the groups, means ungrouped. */
  group: string | null
  /** Listed first, above the groups; `group` is where it goes back when unpinned. */
  pinned: boolean
}

/** A folder in the projects list. */
export interface Group {
  id: string
  name: string
}

export interface ProjectSummary {
  id: string
  missing: boolean
  lastCommitAt: number | null
  linkedTrees: number
  dirtyTrees: number
  /** The repository on GitHub (from `origin`, else the first remote), when it has one. */
  webUrl: string | null
}

export interface Candidate {
  path: string
  name: string
  added: boolean
}

export interface AddResult {
  added: Project[]
  candidates: Candidate[]
}

export interface Worktree {
  path: string
  branch: string | null
  head: string | null
  isMain: boolean
  bare: boolean
  locked: boolean
  prunable: boolean
}

export interface Trunk {
  name: string
  tipRef: string
  tip: string
  localTip: string | null
  remoteRef: string | null
  remoteTip: string | null
  overridden: boolean
}

export interface BranchRef {
  name: string
  tip: string
  remote: boolean
}

export interface RefLabel {
  name: string
  kind: "branch" | "remote" | "tag"
}

export interface Overview {
  project: Project
  trunk: Trunk | null
  trees: Worktree[]
  branches: BranchRef[]
  refs: Record<string, RefLabel[]>
  hasRemote: boolean
  /** The repository on GitHub, for pull request links. */
  webUrl: string | null
}

export type Integration = "none" | "ancestor" | "squash"

export interface TrunkCompare {
  ahead: number
  behind: number
  integration: Integration
}

export interface TreeStatus {
  path: string
  head: string | null
  files: number
  staged: number
  unstaged: number
  untracked: number
  conflicted: number
  operation: "merge" | "rebase" | "cherry-pick" | "revert" | "bisect" | null
  trunk: TrunkCompare | null
  error: string | null
  /** Its folder is gone: git only keeps a record of it, with the HEAD it had (compared in `trunk`). */
  missing: boolean
}

/** `[kind, from, to, color]`; kind 0 pass-through, 1 into the node, 2 out of the node, 3 cut-off edge. */
export type Segment = [number, number, number, number]

export interface HistoryRow {
  id: string
  parents: string[]
  author: string
  time: number
  subject: string
  col: number
  color: number
  segs: Segment[]
  /** Merges folded: a first-parent merge, true while what it merged is hidden, false once expanded. */
  folded?: boolean
  /** Other branches folded: the tip of one, standing for its own commits while folded. */
  branch?: { folded: boolean; commits: number }
}

export interface HistoryPage {
  rows: HistoryRow[]
  hasMore: boolean
  /** History continues, but rows stop at the backend cap. */
  capped: boolean
  /** Tips the history was built from; later pages pass them back. */
  tips: string[]
}

export interface CleanupCandidate {
  path: string
  branch: string | null
  head: string
  integration: Integration
  lastCommitAt: number | null
  /** Ignored files a build won't bring back (.env…): removing the tree deletes them. */
  notableIgnored: string[]
  /** HEAD, index or reflog changed in the last 15 minutes. */
  recent: boolean
  /** Its branch has a copy on origin (its upstream, or the same commit), as of the last fetch. */
  onOrigin: boolean
  /** Its folder is already gone: removing it drops git's record of it, nothing on disk. */
  missing: boolean
}

/** A local branch no worktree has checked out, judged against the trunk. */
export interface BranchStatus {
  name: string
  tip: string
  /** Commits the trunk doesn't have. */
  ahead: number
  integration: Integration
  lastCommitAt: number | null
  /** It tracked a remote branch that has since been deleted. */
  upstreamGone: boolean
  /** Created and never committed to. */
  neverCommitted: boolean
  /** Created or moved in the last 15 minutes. */
  recent: boolean
  /** A long-lived name (develop, release/*…): never offered for deletion. */
  protected: boolean
  /** The user chose to keep it. */
  kept: boolean
  /** It has a copy on origin (its upstream, or the same commit), as of the last fetch. */
  onOrigin: boolean
}

export interface RemoveOutcome {
  branchDeleted: boolean
  /** The branch actually deleted, read again at removal time. */
  deletedBranch: string | null
  branchKeptReason: string | null
  remote: RemoteDeletion
}

/** The branch's copy on origin. Both null: there was none, or deleting it wasn't asked for. */
export interface RemoteDeletion {
  /** `origin/<name>`, now deleted on origin. */
  deleted: string | null
  /** Why the copy on origin was kept. */
  keptReason: string | null
}

export interface PatchText {
  patch: string
  truncated: boolean
}

export interface CommitDetail {
  hash: string
  parents: string[]
  author: string
  email: string
  authorTime: number
  committer: string
  commitTime: number
  subject: string
  body: string
}

export type Target =
  | { kind: "commit"; hash: string }
  | { kind: "worktree"; tree: string }
  | { kind: "compare"; base: string; tip: string }

export type ChangeStatus = "added" | "modified" | "deleted" | "renamed" | "copied" | "typechange" | "untracked" | "conflicted"

export interface FileChange {
  path: string
  oldPath: string | null
  status: ChangeStatus
  additions: number | null
  deletions: number | null
  binary: boolean
}

export interface Blob {
  text: string | null
  size: number
  binary: boolean
  tooLarge: boolean
}

export interface FilePair {
  old: Blob | null
  new: Blob | null
}

export interface Prefs {
  editor: string
  terminal: string
  fetchMinutes: number
  /** Empty: the system's default browser. */
  browser: string
}

export interface RepoChanged {
  id: string
  git: boolean
  trees: string[]
}

export const WORKTREE_ROW = "WORKTREE"

export interface FileList {
  paths: string[]
  truncated: boolean
}

/** One file for previewing: `text` for text (and SVG), `data` (base64) + `mime` for images. */
export interface FileContent {
  text: string | null
  data: string | null
  mime: string | null
  size: number
  binary: boolean
  tooLarge: boolean
}

/** A pull request on GitHub, as `gh` reports it. */
export interface PullRequest {
  number: number
  title: string
  author: string
  state: "open" | "merged" | "closed"
  isDraft: boolean
  headRefName: string
  headRefOid: string
  baseRefName: string
  /** The base tip GitHub compares with (for a merged PR: as it was before the merge). */
  baseRefOid: string
  /** From a fork: its branch isn't one of ours. */
  isCrossRepository: boolean
  headOwner: string | null
  reviewDecision: "approved" | "changesRequested" | "reviewRequired" | null
  mergeable: "mergeable" | "conflicting" | "unknown"
  additions: number
  deletions: number
  changedFiles: number
  checks: Check[]
  createdAt: number | null
  updatedAt: number | null
  mergedAt: number | null
  closedAt: number | null
  url: string
  /** Only when one pull request is read. */
  body: string | null
  labels: Label[]
  /** Logins of the people asked to review, slugs of the teams. */
  reviewRequests: string[]
  assignees: string[]
  /**
   * Only when one pull request is read, and only while it's open: whether it can merge now.
   * `behind`: the base moved on and the rules want it up to date; `blocked`: a review or a required
   * check the rules want; `unstable`: a check that isn't required failed. Null while GitHub works it out.
   */
  mergeState?: "clean" | "behind" | "blocked" | "dirty" | "unstable" | "draft" | null
  /** Auto-merge is on: it merges by itself once what the rules want is there. */
  autoMerge?: { method: "merge" | "squash" | "rebase"; by: string | null } | null
}

/** A label on GitHub. `color`: six hex digits, without `#`. */
export interface Label {
  name: string
  color: string | null
  description: string | null
}

/** A list read through gh: the state says when it isn't available. */
export type GhListState = "ok" | "noGh" | "noAuth" | "noGithub" | "error"

export interface LinkedPr {
  number: number
  title: string
  state: "open" | "merged" | "closed"
  isDraft: boolean
  url: string
}

export interface Issue {
  number: number
  title: string
  state: "open" | "closed"
  stateReason: "completed" | "notPlanned" | "duplicate" | "reopened" | null
  author: string
  assignees: string[]
  labels: Label[]
  milestone: string | null
  comments: number
  /** Pull requests that close it when they merge. */
  linkedPrs: LinkedPr[]
  createdAt: number | null
  updatedAt: number | null
  closedAt: number | null
  url: string
}

/** An issue's or a pull request's state after closing or reopening it. */
export interface ItemState {
  state: "open" | "closed" | "merged"
  stateReason: Issue["stateReason"]
  closedAt: number | null
}

/** What the user asks of an issue or a pull request: closing an issue as completed (a pull request without merging), as not planned, or reopening. */
export type StateChange = "close" | "closeNotPlanned" | "reopen"

export interface Issues {
  state: GhListState | "disabled"
  message: string | null
  /** The most recently updated ones. */
  items: Issue[]
  /** How many there are in this state on GitHub. */
  total: number
}

export interface IssueDetail {
  issue: Issue
  body: string
  comments: PrReply[]
  /** Older comments weren't read. */
  moreComments: boolean
}

export interface WorkflowRun {
  id: number
  number: number
  attempt: number
  title: string
  workflow: string
  workflowId: number
  branch: string | null
  sha: string
  event: string
  status: "queued" | "waiting" | "inProgress" | "completed"
  state: CheckState
  actor: string | null
  prs: number[]
  createdAt: number | null
  updatedAt: number | null
  startedAt: number | null
  url: string
}

export interface WorkflowRuns {
  state: GhListState
  message: string | null
  items: WorkflowRun[]
  total: number
}

export interface RunStep {
  number: number
  name: string
  state: CheckState
  startedAt: number | null
  completedAt: number | null
}

export interface RunJob {
  id: number
  name: string
  state: CheckState
  status: WorkflowRun["status"]
  startedAt: number | null
  completedAt: number | null
  url: string
  steps: RunStep[]
}

export interface RunDetail {
  run: WorkflowRun
  jobs: RunJob[]
}

export interface LogLine {
  text: string
  kind: "error" | "warning" | "group" | "plain"
}

/** The end of the failed step in a job's log. */
export interface JobLog {
  /** The failed step's first line (`Run npm test`), when the log marks one. */
  step: string | null
  lines: LogLine[]
  /** Lines left out above these. */
  skipped: number
  /** Only the start of a very long log was read. */
  cut: boolean
}

export type CheckState = "success" | "failure" | "pending" | "skipped" | "neutral" | "cancelled"

export interface Check {
  name: string
  workflow: string | null
  state: CheckState
  url: string | null
  startedAt: number | null
  completedAt: number | null
}

export interface PullRequests {
  /** `noGh`: gh isn't installed; `noAuth`: not logged in; `noGithub`: no GitHub remote. */
  state: "ok" | "noGh" | "noAuth" | "noGithub" | "error"
  message: string | null
  items: PullRequest[]
}

/** An image from a pull request, fetched by the backend (gh for GitHub's own, curl for the rest). */
export interface RemoteImage {
  mime: string
  /** Base64. */
  data: string
}

export type ReviewState = "approved" | "changesRequested" | "commented" | "dismissed"

/** A comment on the conversation, or a review's summary (its line comments are threads). */
export interface PrPost {
  kind: "comment" | "review"
  /** Reviews only: threads point to it with `reviewId`. */
  id: string | null
  author: string
  body: string
  state: ReviewState | null
  at: number | null
  url: string
}

export interface PrReply {
  author: string
  body: string
  at: number | null
  url: string
}

/** Comments on one place in the diff. */
export interface PrThread {
  path: string
  /** The line in the current diff; `null` once the code has changed (outdated). */
  line: number | null
  startLine: number | null
  originalLine: number | null
  /** On the old side of the diff: a removed line. */
  oldSide: boolean
  resolved: boolean
  outdated: boolean
  reviewId: string | null
  diffHunk: string
  comments: PrReply[]
}

/** An issue a pull request closes when it merges, maybe in another repository. */
export interface LinkedIssue {
  number: number
  title: string
  state: "open" | "closed"
  url: string
  /** `owner/name`. */
  repo: string
}

export interface PrDiscussion {
  posts: PrPost[]
  threads: PrThread[]
  /** The issues it closes when it merges. */
  closes: LinkedIssue[]
  /** More than Retrace reads in one go (100 of each); the rest is on GitHub. */
  truncated: boolean
}

/** The pull request's commits are here; `ahead` of them on top of its base. */
export interface PreparedPr {
  ahead: number
}

/** One of the trunk's own commits (first parents), with how much it changed against its first parent. */
export interface TrunkCommit {
  hash: string
  /** 2 or more: a merge. */
  parents: number
  author: string
  time: number
  subject: string
  /** Names in its Co-authored-by trailers (an agent's, usually). */
  coauthors: string[]
  add: number
  del: number
  files: number
}

export interface TrunkLog {
  items: TrunkCommit[]
  hasMore: boolean
}

/** What the Home section draws from git. */
export interface Activity {
  /** When each trunk commit of about the last year was made (seconds), newest first. */
  times: number[]
  /** The last fifteen days' trunk commits and their size, lock files left out. */
  recent: { time: number; add: number; del: number }[]
  /** The newest tag on the trunk, and how many trunk commits came after it. */
  release: { tag: string; time: number | null; since: number } | null
  /** The local trunk against its remote. */
  sync: { ahead: number; behind: number } | null
}
