# maze

一个可跨项目、跨智能体使用的工程实践 Skill。用 maze 把重复的评审意见转成自动检查，复现真实用户路径，并核对测试证据是否覆盖待发布的代码。

## 从一次只读体检开始

打开目标项目，按所在客户端选择入口。若使用 [Orca](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/codex.mdx)，在项目里选择相应的本地智能体。

| 本地客户端 | 如何开始 |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$maze 只读体检当前项目` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/maze 只读体检当前项目` |
| [Antigravity App 或 CLI](https://antigravity.google/docs/skills/?tab=cli) | `/maze 只读体检当前项目`。CLI 可用 `/skills reload` 刷新。 |
| [Antigravity IDE](https://antigravity.google/docs/skills/?tab=ide) | 在 Customizations 确认 `maze`，输入「请使用 maze 只读体检当前项目」。 |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/)、[Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)、[Zed](https://zed.dev/docs/ai/skills)、[Warp](https://docs.warp.dev/agents/capabilities/skills/) 等支持共享目录的版本 | 在技能列表里选择 `maze` 或按名称请求使用。各工具的快捷语法可能不同。 |

下面的任务以 Codex 为例，换用其他客户端时只需替换开头的调用方式。

```text
$maze 只读检查这个项目。找出一个有证据支持的重复问题，
定位涉及的入口，解释现有测试为什么没拦住它，并给出最小改动和验收方法。
```

Skill 会先查阅项目指引、构建配置、已有用例和 CI 命令。只提供 Skill 名时，默认做只读检查。要改动代码时，请说明要修复的行为和范围。

| 任务 | 可直接使用的提示 |
| --- | --- |
| 修复反复出现的问题 | `$maze 手动添加和批量导入标签时会重复。先复现，再统一两个入口的去重逻辑，保留首次写法和顺序，补回归测试。` |
| 建立运行验证 | `$maze 为搜索功能建立功能地图，覆盖旧请求晚到、清空和同词重试，给出可复跑的验证命令。` |
| 复核发布证据 | `$maze 只读检查当前候选与验收记录是否一致，复跑关键边界，给出是否建议发布和未覆盖项。` |

例如，导出照片时每 20 张算一批。如果现有测试只覆盖 0、1 和 21 张，全部通过仍可能漏掉整批边界。复核时应再验证 20 张显示 1 批、40 张显示 2 批，并检查验收记录对应的源码版本。

## 安装到新设备

在 macOS 或 Linux 上，用有仓库读取权限的 GitHub CLI 账号，在没有同名仓库的目录中运行整段命令。安装会保留个人技能目录中已有的同名文件、目录或链接。克隆或切换目录失败时会停止，只有复制完成后才会启用新 Skill。

```sh
(
  set -eu
  skills="${HOME:?}/.agents/skills"
  if [ -e "$skills/maze" ] || [ -L "$skills/maze" ]; then
    printf '已存在，跳过安装 %s\n' "$skills/maze"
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

在新的 Codex 会话里输入 `$maze` 即可使用。若只给一个项目使用，可将 [技能目录](skills/maze/) 复制到该项目的 `.agents/skills/maze/`。个人级和项目级安装选择其一，避免同名条目。

## 多个智能体共享一份安装

先完成上面的个人级安装。在本仓库根目录执行以下命令。首次克隆后，进入新建的 `maze` 仓库目录再运行。

```sh
python3 -B scripts/share.py
python3 -B scripts/share.py --check
```

[共享脚本](scripts/share.py) 为本机已有配置目录的 Claude Code、Antigravity、Cursor、Windsurf 和 Trae 创建目录符号链接。它们与支持 `~/.agents/skills/` 的客户端共用 `~/.agents/skills/maze/` 中的文件。更新这份主目录后重新打开会话即可。重复执行会保留正确链接，遇到其他同名条目或失效链接会保留原状并返回非零。`--check` 只读检查路径。

从 v0.4 起，即使主目录本身是符号链接，客户端也通过这个固定入口跟随版本切换。旧链接如果直接指向某个版本，检查会报告冲突并保留它。确认目标后，可先移走旧客户端链接，再重新运行共享脚本。若使用旧版 Gemini 命令，复核时一并加入 `--gemini-command` 参数。

- 若旧版 Gemini CLI 还不支持 Skill，可执行 `python3 -B scripts/share.py --gemini-command`。它会增加 [自定义命令](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/custom-commands.md) `/maze`，提示客户端读取主目录的 `SKILL.md`。此入口需要客户端有权读取该目录。
- 对于其他支持 Agent Skills 的工具，可将完整的 `skills/maze/` 放入该客户端的技能目录。若只支持读取本地文件，可直接要求「请读取 `~/.agents/skills/maze/SKILL.md`，按其中的流程只读检查当前项目，按该文件所在目录查找相对资源」。纯聊天、远程或容器环境需要单独提供这些文件。
- 使用项目级安装时，请按客户端选择 `.agents/skills/maze/` 或 `.claude/skills/maze/`。不要将个人电脑上的绝对路径提交给团队。

## 内容与验证

- [Skill 入口](skills/maze/SKILL.md) 说明何时只读、如何修复和怎样交付证据。
- [验证指南](skills/maze/references/verification.md) 覆盖界面、服务、命令行、数据管道与库。
- [项目指引](skills/maze/assets/AGENTS.example.md) · [纠错记录](skills/maze/assets/correction.md) · [功能地图](skills/maze/assets/feature-map.md) · [PR 证据](skills/maze/assets/pull_request_template.md) 可按需选用。
- [摘要脚本](skills/maze/scripts/snapshot.py) 对明确指定的文件计算 SHA-256，便于发现测试后发生的修改。摘要只覆盖所选文件，不能代替运行验证。

在仓库根目录使用 Python 3.11+ 和 Node.js 24 运行两组离线测试，无需安装第三方包。日常调用 Skill 无需安装 Node.js。

```sh
python3 -B -m unittest discover -s tests -v
python3 -B -m unittest discover -s evals -v
```

测试覆盖元数据、四种任务入口、资源引用、安装失败、摘要一致性和执行权限。测试会在临时副本中删除描述、移除流程、反转只读和发布规则，确认校验能拦住这些改动。元数据采用固定顺序，带引号的字段使用单行 JSON 字符串。修改关键规则时请同步审阅断言。

[GitHub Actions](.github/workflows/checks.yml) 在推送到 main 或发起 PR 时，分别在 Ubuntu 和 macOS 上用 Python 3.11、3.13 运行两组检查。工作流仅需读权限。是否要求通过检查后才能合并由仓库设置决定。

**v0.4 行为评测**。判分程序允许提取修复所需的辅助模块，分别检验两个公开入口的回归测试，并拒绝用同名空方法覆盖原测试。可按[评测指南](evals/README.md)在五个隔离场景中测试智能体，核对只读边界、跨入口修复、验收记录的有效性与设备缺失时的判断。CI 运行离线测试，真实智能体答复需单独复核。

**v0.4 路径检查**。用实际大小写传入每一级目录名和文件名。沿用改名前的大小写会返回 2，无法列出父目录时也会停止。路径拼写正确的 v0.3 基线仍然可用，不同名称的硬链接按各自路径记录。

**v0.2 升级提示**。整体摘要纳入所有者、组和其他人的独立执行位，旧版用户需要重录整体基线。单文件 SHA-256 仍可比较。检测到读取期间文件变化时，脚本退出码为 2，不输出摘要。

## 方法来源

设计参考了 Lauren Tan 的 [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g) 和 [pstack](https://github.com/cursor/plugins/tree/main/pstack) 中将纠错沉淀为工程约束的思路。此 Skill 可独立使用，无需安装 pstack。
