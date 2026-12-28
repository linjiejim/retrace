# Retrace

**只读的多仓库 Git 历史审查与复盘工具，给 coding agent 时代用的桌面 App。**

agent 会同时在十几棵 worktree 里写代码。Retrace 把所有项目、worktree 和分支放在一个窗口里，集成分支固定在提交图最左列；点一个提交就能看它的说明和 diff，也能按任一提交浏览当时的代码。它不提交、不暂存、不合并、不变基。

[官网](https://retrace.linjiejim.com) · [下载](../../releases/latest) · [English](README.md)

<p align="center">
  <img src="site/screens/zh/main.webp" alt="Retrace：左边是项目和改动，右上是集成分支固定在最左列的提交图，下面是提交说明、PR 链接和并排 diff" width="900" />
</p>

## 特点

- **多个仓库，一个窗口。** 添加仓库，或一个装着仓库的文件夹。有未提交改动的项目带小圆点，拖动可以排序，常用的可以置顶，其余的可以分组、折叠（拖分组标题给分组排序）。项目和分组都能右键打开菜单。
- **Home：一页看全项目。** 进项目先到 Home：最上面是要你处理的事（主干上没过的工作流、能合并的 PR 或合不了的原因、没推送或没拉下来的提交、上次发布之后的提交、未提交的改动、可以清理的已合并 worktree 和分支），然后是最近 7 天和再往前 7 天的对比、一年里每天的提交、主干的 CI、开放中和最近合并的 PR、issue。每一行点了都去它详情所在的地方；热力图上点某一天，打开那天的提交。
- **主干的提交列表。** Commits 默认按天列出 `main` 自己的提交（合进来的 PR 是一行）：类型、标题、PR、范围、作者和一起写的 agent、CI、改了几个文件几行。可以按类型、范围、作者筛，也能切回所有 worktree 和分支的提交图。点一个提交，下面的说明和 diff 和在提交图里点的一样。
- **集成分支永远在最左列。** `main`（或你指定的分支）占提交图第 0 列，提交图单行紧凑。其他分支按需加上，先本地，可再勾选远程。其他分支各收成一行彩色的行，写着有几个提交，一条线连到它基于的 `main` 提交：点这一行看它相对 `main` 的全部改动，展开看每个提交。打开「折叠合并进来的提交」后每条分支只画自己那条线，`main` 上只剩干净的合并提交；点合并行前的 ▸ 就地展开它带进来的提交。
- **worktree 和分支收纳好。** 主树之外分成「进行中」（有未提交改动或还没并入 main）、「已合并」（干净且已并入 main 的 worktree 和本地分支，squash 合并的也算）、「分支」（没有 worktree、还在进行中）。已合并的可以安全删除：不加 `--force`，删前逐项复查，分支只在仍指向你看到的那个提交时才删，删完可以马上撤销。`develop`、`release/*` 和你设为保留的分支不会列进来。
- **按审查的方式看提交。** 点提交行，在提交图下方打开说明和 diff，再点一次收起。正文默认完整显示（可折叠并记住）；squash 合并或 merge 提交会出现「PR #N」，在 Retrace 里直接打开这个 PR（旁边的按钮去 GitHub）。
- **在这里看 PR。** GitHub 项目的「PR」段用你本机的 GitHub CLI（`gh`）列出 PR（开放中 / 已合并 / 已关闭 / 全部），Retrace 不碰 token。点一个就在详情区看它：先整屏显示 PR 描述，在「改动」里选文件才看 diff（再点一次回到描述）；切到「提交」段，提交图画出它的提交，整体改动和 GitHub 的 Files changed 一致，描述、审查状态和每一项 CI 检查在 diff 上方。描述和评论里的截图直接显示（私有仓库的也行）；评论、审查意见和带着代码片段的行内评论接在描述下面，点一下跳到对应文件；上面还写着它会关掉哪些 issue，开放中的还写着现在能不能合并（落后 base、被分支规则拦住、有冲突、已开自动合并）。有开放中 PR 的 worktree 和分支会标出 PR 编号，它们的「相对 main 的全部改动」那一行能直接跳到 PR。
- **Home、Files、Commits、Issues、PR、Actions 六段。** GitHub 项目的提交图那块，标题栏最左边可以在 Home、Files、Commits 和 Issues、PR、Actions 之间切换（⌘1–⌘6），同样走本机的 `gh`。标签按前缀自动分组（`area:*`、P0–P3 这类），组内任选其一、组间同时满足；没有前缀但该放在一起的（`agent` / `human`、`doing` / `blocked`），可以自己建成**标签组**。还能按指派、作者、有没有关联 PR、审查状态、CI 结果、工作流、分支筛，也能筛「这一组的标签一个都没有」，找出还没分拣的。列表可以按优先级、任一标签组、指派、审查、CI、工作流**分组**，组头可折叠，还能排序。设好的筛选、分组和排序能存成**视图**（「派给 agent」：谁做 = agent，按优先级分组），点一下就切过去；视图可以设成所有项目可用。视图和标签组存在 Retrace 自己的设置文件里，不写到 GitHub。点一条就像点提交那样在详情区打开，↑ / ↓ 换条：issue 看正文和评论，运行记录看它的 job 和步骤，失败的 job 直接显示失败那一步的日志末尾；主干上挂着的工作流在 Actions 标签上亮红灯。issue、运行记录和 PR 检查之间点一下就跳过去。「复制为任务」把 issue（连同评论）或失败的 CI（连同日志）复制成一段可以直接交给 Claude Code、Codex 的任务描述。**标签**可以就地改：在 issue 或 PR 上按 L（或右键、或点详情里的笔），从仓库已有的标签里勾选；优先级（P0–P9）只能选一个，下拉关上时一次提交到 GitHub。issue（按完成或不做）和 PR 可以从右键菜单或详情里**关闭、重新打开**，带撤销。除了改标签和关闭，对 GitHub 只读。
- **好读的 diff。** 默认并排、不换行，语法高亮在后台线程里做；可以一个文件一个文件看，也可以连续阅读整个提交。图片改动显示改前改后。
- **审 agent 照着干活的文件。** 「Files」段显示项目在磁盘上现在的样子，主 worktree 或还在进行中的都行。AGENTS.md、CLAUDE.md、DESIGN.md、skills、子代理和它们的配置在目录里突出显示，点「规则」只列这些，按种类分组。按 N 给任何文件写备注，写在某一段或某几行旁边：备注只存在这台 Mac 上，文件改了会跟着原文走，可以整理成一份任务复制给 Claude Code 或 Codex。不往仓库里写任何东西。
- **浏览任一版本。** 在「Commits」里把「改动」切到「文件」，看选中提交时的整个目录（未提交的改动就是磁盘上的文件）：筛选、折叠，预览代码、图片，Markdown 像 GitHub 一样渲染，相对链接和图片都能用。点图可以放大看，issue 和 PR 里的图也一样：滚轮或双指缩放、拖动，← / → 看其他几张。在这里或「改动」里右键文件，可以在 Finder 里显示或用编辑器打开。在「改动」里勾上「隐藏测试」，列表和 diff 就不带测试文件。点开一个文件，提交图就只列改过它的提交，可以逐个看它每次的改动。文件图标有四套主题（设置 → 文件图标）。
- **布局随你。** 拖动视图左上角的把手，停靠到别的视图四边或交换位置；拖视图之间的分隔线调大小（专注模式也行）。每块视图都有最小尺寸，挤不坏。
- **像样的 Mac App。** 原生菜单栏，键盘优先，浅色 / 深色，中文 / 英文。屏幕右上角菜单栏里的 Retrace 图标列出所有项目（分组和 App 里一样），点一个就打开它；关掉窗口 Retrace 仍留在那里（自动获取开着就照常获取），⌘Q 才退出。

| | |
| --- | --- |
| <img src="site/screens/zh/worktrees.webp" alt="进行中的 worktree 收在一个下拉里，带未提交文件数和领先 / 落后" /> | <img src="site/screens/zh/files.webp" alt="文件视图，仓库的 README 渲染出来，图片也在" /> |
| 进行中的 worktree 收在一个下拉里 | 任一版本的文件，Markdown 渲染 |
| <img src="site/screens/zh/images.webp" alt="连续阅读一个替换了截图的提交，图片显示改前改后" /> | <img src="site/screens/zh/settings.webp" alt="设置：外观、布局、仓库、打开方式分组" /> |
| 图片改动，改前改后 | 设置 |

## 只读约定

所有 git 调用都带 `GIT_OPTIONAL_LOCKS=0`，不抢 agent 正在用的 `index.lock`；列改动只用 `diff-tree` / `diff-index` 这类不碰 index 的命令；判断 squash 合并时的临时对象写在仓库外面。

写操作只有两个：

- `git fetch`：只更新远程分支，可在设置里关掉。打开一个提交还没取到本地的 PR（上次 fetch 之后才推的、来自 fork 的、分支已删的）时，只取它的提交（`refs/pull/<N>/head`，需要时加上它的 base 分支），不建 ref、不写 `FETCH_HEAD`、不动子模块；
- 删除已合并的 worktree 和本地分支：只在你确认后执行（以及撤销时恢复刚删的分支）。勾选后，删掉的分支在 origin 上的那一份也一起删（`git push origin :<分支>`，带 `--force-with-lease`），前提是 origin 上仍是上次 fetch 看到的提交、而且提交都已在主干里。

## 安装

macOS 13 及以上，使用本机的 `git`。Windows 以后补。

在 [Releases](../../releases) 下载 Apple 芯片或 Intel 的 `.dmg`，或从源码构建（见下方）：`pnpm tauri build` 产出 `Retrace.app` 和 `.dmg`。

发布的版本还没有经过 Apple 公证，第一次打开时 macOS 可能提示「已损坏」或「无法验证」。把 Retrace 拖进「应用程序」后，到「系统设置 → 隐私与安全性」点「仍要打开」，或运行 `xattr -dr com.apple.quarantine /Applications/Retrace.app`。

之后 Retrace 会从 GitHub Releases 自动更新：启动时和之后每隔几小时查看最新版本，在后台下载，用 App 内置的签名公钥校验后装好，再提示你重启。在「设置 → 更新」里可以关掉，也可以用「Retrace → 检查更新…」马上查一次。0.5.0 及更早的版本还没有这个功能，需要手动下载一次新版本。

## 快捷键

| 快捷键 | 作用 |
| --- | --- |
| ↑ ↓ / j k | 上一个 / 下一个提交；在改动或文件列表里是上一个 / 下一个文件 |
| → / Enter | 从提交进入改动，打开 diff |
| ← | 回到提交图 |
| F | 专注：只留改动和 diff |
| L | 改列表里选中的 issue 或 PR 的标签 |
| Esc | 退出专注 → 关闭 diff → 清空筛选 |
| ⌘J | 打开 / 关闭 diff |
| ⌘F | 筛选提交（框尾的按钮可连提交说明正文一起搜） |
| ⌘R | 刷新并从远程获取 |
| ⌘\\ | 收起 / 展开项目栏 |
| ⌘O | 添加项目 |
| ⌘1 – ⌘6 | Home / Files / Commits / Issues / PR / Actions |
| N | 在 Files 里：开始写备注，或退出 |
| ⌘+ / ⌘- / ⌘0 | 放大 / 缩小 / 实际大小 |
| ⇧⌘F / ⌃\` / ⇧⌘A | 在 Finder / 终端 / 编辑器打开当前 worktree |
| ⌘, | 设置 |

## 开发

需要 Rust、Node 22、pnpm。

```bash
pnpm install
pnpm tauri dev                 # 桌面 App
```

只调界面时可以用浏览器：开发桥把同一套命令挂在 `127.0.0.1:5198`，Vite 把 `/api` 代理过去。

```bash
cargo run --manifest-path src-tauri/Cargo.toml --bin retrace-devbridge
pnpm dev                       # http://localhost:1420
```

`RETRACE_CONFIG_DIR=/tmp/retrace-dev` 可以让 App 和开发桥用一份临时配置，不碰真实的项目列表（默认在 `~/Library/Application Support/me.jimlin.retrace/config.json`）。

### 检查

```bash
cargo test --manifest-path src-tauri/Cargo.toml   # 车道算法、解析、临时仓库里的端到端场景
pnpm test                                         # 布局模型、改动树、翻译完整性、设计守卫
pnpm typecheck
pnpm tauri build                                  # 产出 Retrace.app 和 dmg
```

### PR 里的截图和录屏

```bash
node scripts/pr-assets.mjs 12 light.png dark.png demo.mp4   # 12 是 PR 号；还没开 PR 就写 draft
```

脚本把文件提交到本仓库的 `refs/pr-assets/pr-12`，在标准输出打印一段 markdown，直接贴进 PR 描述：竖图 240 宽每行三张，横图 460 宽每行两张，文件名当图注。链接钉在提交 SHA 上，之后再传也不会失效。

- 这个 ref 不在 `refs/heads` 下，`git clone`、`git fetch` 默认都不拉，仓库不会因为截图变大（`git clone --mirror` 会拉）。工作区和暂存区不受影响。
- 支持 png / jpg / webp / gif / mp4 / mov，单个文件不超过 50 MB。视频会用 ffmpeg 转成 GIF 内嵌（`brew install ffmpeg`），另附原片链接；没装 ffmpeg 就只有链接。
- **传上去就永久公开**：任何人拿到链接都能打开，旧的 ref 不清理，删掉也不保证马上打不开。截图里不能有真实用户的数据、密钥、token、本机路径。
- 要有本仓库的推送权限。从 fork 提 PR 的外部贡献者用不了，照旧把图拖进 GitHub 网页的输入框就行。
- Claude 云端会话只能推 `refs/heads/*`：脚本被拒后会自动改推临时分支 `pr-assets-inbox/<PR号>-<随机>`，[PR assets inbox](.github/workflows/pr-assets-inbox.yml) 工作流把素材搬进 `refs/pr-assets/pr-<PR号>`，再删掉这个分支。打印出的链接推上去就能用，搬完以后也一直能用。
- 想看一个 PR 传过哪些文件：`git fetch origin refs/pr-assets/pr-12 && git ls-tree -r --name-only FETCH_HEAD`。

### 代码在哪

```text
src-tauri/src/core/      git 调用（只读环境）、仓库与 worktree、车道算法、历史、改动与文件内容、命令分发、后端提示语言（i18n.rs）
src-tauri/src/watch.rs   监听当前项目的 .git 和工作区；定时 fetch
src-tauri/src/bin/       开发桥
src/components/app/      四块视图：项目、改动 / 文件、提交图、diff / 预览
src/components/layout/   可拖动停靠的平铺布局（模型在 src/lib/layout.ts）
src/lib/commands.ts      菜单栏、快捷键和按钮共用的命令；menu.ts 是 macOS 菜单栏和右上角的项目图标
src/lib/i18n.ts          界面语言：代码里写英文原文，中文在 src/locales/zh.ts
src/components/ui/       jim-uiux 组件（从 registry 安装）
site/                    官网（retrace.linjiejim.com）：纯 HTML、CSS、JS，Site 工作流部署
```

### 发布

推一个 `v0.4.0` 这样的 tag，Release 工作流会构建两种架构，连同签好名的更新包和更新清单 `latest.json` 一起挂到一个草稿 release 上。发布草稿才算真正推送更新：已安装的 App 只读最新一个已发布 release 里的 `latest.json`。更新签名需要仓库 secret `TAURI_SIGNING_PRIVATE_KEY`：`tauri.conf.json` 里 `plugins.updater.pubkey` 对应的那把私钥（无密码）。私钥要另存一份：已安装的 App 只接受这把钥匙签的更新，换钥匙就得换 `pubkey`，所有人都要手动下载一次。写 `latest.json` 之前，工作流会用这把公钥校验两个更新包，并核对 tag 和 `tauri.conf.json` 里的版本号是否一致。要签名和公证，在仓库 secrets 里加 `APPLE_CERTIFICATE`（base64 的 Developer ID Application 证书）、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_ID`、`APPLE_PASSWORD`（App 专用密码）和 `APPLE_TEAM_ID`。

## 致谢

Retrace 受到以下项目的启发：

- [Git Graph](https://marketplace.visualstudio.com/items?itemName=mhutchie.git-graph)，VS Code 扩展：在代码旁边把历史当成一张图来读。
- [FoldGit](https://foldgit.com/)：多个仓库收在一个窗口里，worktree 挂在各自的仓库下面。

## 许可证

[MIT](LICENSE)。欢迎贡献，见 [CONTRIBUTING.md](CONTRIBUTING.md)。

基于 [Tauri](https://tauri.app)、React、[@pierre/diffs](https://www.npmjs.com/package/@pierre/diffs)、[react-markdown](https://github.com/remarkjs/react-markdown)；界面遵循 [jim-uiux](https://design.linjiejim.com)。
