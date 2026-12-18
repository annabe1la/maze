# maze

一个跨项目复用的 Codex 工程实践 Skill。用 `$high-trust-dev` 把重复的评审意见转成自动检查，复现真实用户路径，并核对测试证据是否覆盖待发布的代码。

`maze` 是仓库名，`high-trust-dev` 是 Skill 的调用名。已经安装此 Skill 的项目可以沿用原来的命令。

## 从一次只读体检开始

在目标项目中打开 Codex，输入以下任务。

```text
$high-trust-dev 只读检查这个项目。找出一个有证据支持的重复问题，
定位涉及的入口，解释现有测试为什么没拦住它，并给出最小改动和验收方法。
```

Skill 会先查阅项目指引、构建配置、已有用例和 CI 命令。只提供 Skill 名时，默认做只读检查。要改动代码时，请说明要修复的行为和范围。

| 任务 | 可直接使用的提示 |
| --- | --- |
| 修复反复出现的问题 | `$high-trust-dev 手动添加和批量导入标签时会重复。先复现，再统一两个入口的去重逻辑，保留首次写法和顺序，补回归测试。` |
| 建立运行验证 | `$high-trust-dev 为搜索功能建立功能地图，覆盖旧请求晚到、清空和同词重试，给出可复跑的验证命令。` |
| 复核发布证据 | `$high-trust-dev 只读检查当前候选与验收记录是否一致，复跑关键边界，给出是否建议发布和未覆盖项。` |

例如，导出照片时每 20 张算一批。如果现有测试只覆盖 0、1 和 21 张，全部通过仍可能漏掉整批边界。复核时应再验证 20 张显示 1 批、40 张显示 2 批，并检查验收记录对应的源码版本。

## 安装到新设备

在 macOS 或 Linux 上，用有仓库读取权限的 GitHub CLI 账号克隆仓库。以下命令安装到个人技能目录，已存在的同名目录或链接会保留。

```sh
gh repo clone annabe1la/maze
cd maze
dest="$HOME/.agents/skills/high-trust-dev"
if [ -e "$dest" ] || [ -L "$dest" ]; then
  printf '已存在，跳过安装 %s\n' "$dest"
else
  mkdir -p "$HOME/.agents/skills" && cp -R skills/high-trust-dev "$dest"
fi
```

在新的 Codex 会话里输入 `$high-trust-dev` 即可使用。若只给一个项目使用，可将 [技能目录](skills/high-trust-dev/) 复制到该项目的 `.agents/skills/high-trust-dev/`。个人级和项目级安装选择其一，避免同名条目。

## 内容与验证

- [Skill 入口](skills/high-trust-dev/SKILL.md) 说明何时只读、如何修复和怎样交付证据。
- [验证指南](skills/high-trust-dev/references/verification.md) 覆盖界面、服务、命令行、数据管道与库。
- [项目指引](skills/high-trust-dev/assets/AGENTS.example.md) · [纠错记录](skills/high-trust-dev/assets/correction.md) · [功能地图](skills/high-trust-dev/assets/feature-map.md) · [PR 证据](skills/high-trust-dev/assets/pull_request_template.md) 可按需选用。
- [摘要脚本](skills/high-trust-dev/scripts/snapshot.py) 对明确指定的文件计算 SHA-256，便于发现测试后发生的修改。摘要只覆盖所选文件，不能代替运行验证。

在仓库根目录用 Python 3 运行离线测试，无需安装第三方依赖。

```sh
python3 -B -m unittest discover -s tests -v
```

测试覆盖 Skill 内部链接、摘要一致性、修改与重命名、无效输入及符号链接。业务项目的实际测试和合并规则由各自仓库管理。

## 方法来源

设计参考了 Lauren Tan 的 [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g) 和 [pstack](https://github.com/cursor/plugins/tree/main/pstack) 中将纠错沉淀为工程约束的思路。此 Skill 可独立使用，无需安装 pstack。
