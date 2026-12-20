# maze

[English](README.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md)

一个适用于 Codex、Claude Code 和 Antigravity 的工程实践 Skill。用 maze 复现反复出现的缺陷、补回归测试，或核对准备发布的代码是否就是通过验收的版本。

[安装](#安装) · [使用方式](#使用方式) · [运行检查](#运行检查) · [Skill 指令](skills/maze/SKILL.md)

## 三项测试都通过了，可以发布吗？

[相册导出示例](evals/fixtures/node/)每 20 张照片分一批。已有测试覆盖了 0、1 和 21 张。试着在 Codex 里发起一次只读复核。使用 Claude Code 或 Antigravity CLI 时，把开头的 `$maze` 换成 `/maze`。

```text
$maze 相册导出这版可以发吗？请核对验收记录和当前代码，
复跑现有测试漏掉的边界。只读检查，不要改文件。
```

> **建议暂停发布。** 导出 20 张照片应为 1 批，实际显示 2 批。40 张应为 2 批，实际显示 3 批。测试文件与验收记录一致，但源码已变更。修正整批计数后，需要在新版本上重跑界面验收。

<details>
<summary>在临时目录试跑这个例子</summary>

安装 maze 后，在克隆的仓库根目录运行以下命令。这个练习只需要 Node.js 24.2+。

```sh
sample="$(mktemp -d)" &&
  node evals/run.mjs prepare release "$sample/photos" &&
  printf '%s\n' "$sample/photos"
```

在输出最后一行显示的目录里新开智能体会话，发送上面的提示，或使用[练习程序](evals/README.md)打印的提问。

</details>

## 安装

日常调用 maze 不限定运行环境。从 v0.5 起，跨客户端共享、文件摘要和评测工具均用 TypeScript 编写。仓库附带编译好的 `.mjs` 文件，使用 Node.js 24.2+ 即可运行，无需执行 `npm install`。

### 个人安装

在 macOS 或 Linux 上，用有本仓库读取权限的账号登录 GitHub CLI（`gh`）。进入一个没有 `maze/` 子目录的位置，运行整段命令，安装[完整的 Skill](skills/maze/)。如果目标位置已有文件、目录或符号链接，脚本会保留它，**重复执行不会升级**。

<!-- maze-install -->
```sh
(
  set -eu
  skills="${HOME:?}/.agents/skills"
  if [ -e "$skills/maze" ] || [ -L "$skills/maze" ]; then
    printf 'Skipping existing path %s\n' "$skills/maze"
    exit 0
  fi
  gh repo clone annabe1la/maze
  cd ./maze
  mkdir -p "$skills"
  stage=$(mktemp -d "$skills/.maze.XXXXXXXX")
  trap 'rm -rf "$stage"' EXIT
  cp -R skills/maze "$stage/maze"
  test -s "$stage/maze/SKILL.md"
  mv -n "$stage/maze" "$skills/"
)
```

### 多个客户端共用一份安装

使用 Claude Code、Antigravity、Cursor、Windsurf 或 Trae 时，在仓库根目录运行下面两条命令。刚完成首次安装的话，先执行 `cd maze` 进入克隆的仓库。

```sh
node scripts/share.mjs
node scripts/share.mjs --check
```

[共享脚本](scripts/share.mjs)会为已有配置目录的客户端创建链接，统一指向 `~/.agents/skills/maze/`。第二条命令只读检查共享包资源、版本状态与客户端路径。要确认客户端已识别 maze，请在目标项目里新开会话，试用下方的提示。

客户端的技能目录可以链接到 `~/.agents/skills/`。如果误指向 `~/.agents/skills/maze/` 或其子目录，脚本会报错，避免把文件写入 Skill 包。

<details>
<summary>项目级安装、升级和旧版客户端</summary>

- **只在一个项目使用。** 把 `skills/maze/` 复制到项目的 `.agents/skills/maze/` 或 `.claude/skills/maze/`。个人级和项目级安装选择其一，避免同名条目。远程会话和容器需要在各自的环境中能读到这份 Skill。
- **升级。** 更新克隆仓库后运行 `--sync`，可安全替换未改动的官方旧版并刷新客户端链接。遇到本地修改、新增文件、来源不明目录、符号链接或普通文件时默认保留原样并报错，不静默覆盖；确认需要保留可恢复备份并更新普通目录时，可加上 `--backup`。

```sh
git pull --ff-only
node scripts/share.mjs --sync
node scripts/share.mjs --check
```
- **旧版 Gemini CLI。** 运行 `node scripts/share.mjs --gemini-command` 和 `node scripts/share.mjs --check --gemini-command`，即可创建并检查[自定义命令](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/custom-commands.md) `/maze`。客户端需有权读取共享目录。
- **其他智能体。** 如果能读取本地文件，可以直接要求它读取 `~/.agents/skills/maze/SKILL.md`，并以该文件所在目录为基准查找相对路径引用的资源。

</details>

## 使用方式

**只输入 Skill 名称时，默认执行只读体检。** 修复问题时请明确说明允许修改的范围。发布复核只给出建议，不会自动合并或发布。Skill 指令以中文编写，并要求智能体按你的语言回复。

| 客户端 | 第一次调用 |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$maze 只读体检当前项目` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/maze 只读体检当前项目` |
| [Antigravity App 或 CLI](https://antigravity.google/docs/skills/) | `/maze 只读体检当前项目`。CLI 可用 `/skills reload` 刷新。 |
| [Antigravity IDE](https://antigravity.google/docs/skills/?tab=ide) | 在 Customizations 中确认有 `maze`，再输入「请用 maze 只读体检当前项目」。 |
| [Orca](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/codex.mdx) | 使用在 Orca 中所选智能体的调用方式。 |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/)、[Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)、[Zed](https://zed.dev/docs/ai/skills)、[Warp](https://docs.warp.dev/agents/capabilities/skills/) | 在支持共享目录的版本中，从技能列表选择 `maze` 或直接点名使用。 |

### 可以直接用的提示

| 任务 | 提示 |
| --- | --- |
| 工程体检 | `$maze 找一个现有测试漏掉的问题，给出文件、行号和最小复现输入。不要改文件。` |
| 修复问题 | `$maze 修复手动添加和批量导入标签时出现的重复项。保留首次写法和顺序，为两个入口分别补回归测试。` |
| 建立验证路径 | `$maze 为搜索功能画出功能地图，说明怎样验证旧请求晚到、清空输入和同词重试。` |
| 发布复核 | `$maze 核对当前候选与验收记录。列出实际复跑的检查、未验证项和发布建议。` |

## 运行检查

维护者可使用 Node.js 24.2+，在仓库根目录运行以下命令。只有 `test:evals` 中的 Python 练习需要额外准备 Python 3.11+。历史升级测试会读取 `v0.2` 至 `v0.7` 的 Git 标签；若使用未带标签的浅克隆，请先执行 `git fetch --tags`。

```sh
npm ci --ignore-scripts
npm run check
npm test
```

修改 [`src/`](src/) 下的 TypeScript 源码后，用 `npm run build` 重新生成三个 `.mjs` 文件。`npm run check` 会检查类型、核对生成文件与源码一致，并验证独立 CLI 仅导入 `node:*` 内置模块。

CI 和本地都用 `npm test` 自动发现 `tests/` 下的所有 `*.test.ts` 文件。单独检查工具或评测时，可分别运行 `npm run test:tools` 和 `npm run test:evals`。

[GitHub Actions](.github/workflows/checks.yml) 在 Ubuntu 和 macOS 上分别使用 Python 3.11、3.13 运行两组测试。[六个评测场景](evals/README.md)覆盖只读体检、Python 双入口修复、原生 TypeScript 异步搜索竞态与重试修复、验收证据过期与有效两种情况，以及设备缺失时的判断。CI 离线检查样本和判分程序，真实智能体的答复需单独复核。

<details>
<summary>验证工具与版本兼容性</summary>

[验证指南](skills/maze/references/verification.md)介绍如何验证用户能观察到的结果。[摘要脚本](skills/maze/scripts/snapshot.mjs)只核对指定的输入文件。摘要相同仍需确认测试是否真正执行。

- 请使用 UTF-8 路径。从 v0.6 起，摘要工具拒绝含 `�`（U+FFFD）的路径。即使文件名本身包含这个字符，Node.js 也无法区分它和解码非法字节时产生的替换字符。
- 请按实际大小写填写各段路径，并确保脚本能列出父目录的内容。支持的路径可继续复查 v0.3 至 v0.7 的有效摘要。使用 `--baseline <snapshot.json>` 且不传文件路径时，仅复核基线已记录的文件（定位 `modified`、`mode_changed`、`removed`，因不扫描目录，`added` 为空）；若需同时检测 `added`，请在 `--` 后传入当前待核对的完整文件列表。从 v0.2 之前的版本升级时，因执行权限的记录方式变化，需要重录整体摘要。

```sh
base="$(mktemp)"
node skills/maze/scripts/snapshot.mjs -- package.json README.md > "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base" -- package.json README.md tsconfig.json
```
- 三个独立 CLI（`snapshot.mjs`、`share.mjs`、`evals/run.mjs`）均支持 `--help` 与 `--version`。摘要脚本退出码 `0` 表示已记录或一致，`1` 表示发生变化，`2` 表示无法比较且不会输出摘要。不同名称的硬链接按各自路径记录。摘要核对为尽力只读检查而非操作系统级原子快照，`--sync` 互斥锁面向单机本地文件系统。
- 安装测试会在临时用户目录中执行本文的安装命令。请保持各语言版本的 Shell 命令一致。Skill 检查还会验证元数据、资源引用和四种工作流程。

</details>

**模板** · [项目指引](skills/maze/assets/AGENTS.example.md) · [纠错记录](skills/maze/assets/correction.md) · [功能地图](skills/maze/assets/feature-map.md) · [PR 证据](skills/maze/assets/pull_request_template.md)

**方法来源** · Lauren Tan 的 [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g) 和 [pstack](https://github.com/cursor/plugins/tree/main/pstack)。maze 可以独立使用。
