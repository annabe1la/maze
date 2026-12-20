# maze

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md)

maze 是一套適用於 Codex、Claude Code 和 Antigravity 的 Agent Skill。你可以請程式開發助理重現反覆出現的錯誤、補上迴歸測試，或確認候選版本是否與通過 QA 驗收的版本一致。

[安裝](#安裝) · [使用 maze](#使用-maze) · [執行檢查](#執行檢查) · [Skill 指引](skills/maze/SKILL.md)

## 三項測試都通過了，可以發布嗎？

[相片匯出範例](evals/fixtures/node/)以每 20 張相片為一批。現有測試涵蓋 0、1 和 21 張相片的情況。你可以在 Codex 試試以下唯讀檢查。若使用 Claude Code 或 Antigravity CLI，請將 `$maze` 換成 `/maze`。

```text
$maze 相片匯出功能可以發布了嗎？請比對 QA 驗收紀錄與這個候選版本，
再實測現有測試漏掉的邊界情況。請勿修改專案。
```

> **建議暫緩發布。** 匯出 20 張相片時，程式回報 2 批，匯出 40 張時則回報 3 批。正確結果分別是 1 批和 2 批。測試檔與 QA 驗收紀錄相符，但原始碼檔案已變更。請修正批次計算方式，重新建置後再檢查使用者介面。

<details>
<summary>在暫存目錄試跑這個範例</summary>

安裝 maze 後，請在本機儲存庫的根目錄執行下列指令。這項練習只需 Node.js 24.2 以上版本。

```sh
sample="$(mktemp -d)" &&
  node evals/run.mjs prepare release "$sample/photos" &&
  printf '%s\n' "$sample/photos"
```

在輸出最後一行顯示的目錄開啟新對話，輸入上面的提示詞，或使用[練習程式](evals/README.md)印出的問題。

</details>

## 安裝

日常使用 Skill 不需要特定的執行環境。v0.5 起，共用設定、快照和練習評分工具都改用 TypeScript 撰寫。儲存庫已附上編譯好的 `.mjs` 檔案，使用 Node.js 24.2 以上版本即可執行，無須執行 `npm install`。

### 個人安裝

在 macOS 或 Linux 上，請用有權讀取此儲存庫的帳號登入 GitHub CLI（`gh`）。請在尚未建立 `maze/` 資料夾的目錄中執行下列指令，為目前的使用者安裝[完整的 Skill](skills/maze/)。指令會保留既有檔案和符號連結，因此重複執行**不會升級**已安裝的版本。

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

### 讓多個用戶端共用 maze

若使用 Claude Code、Antigravity、Cursor、Windsurf 或 Trae，請在儲存庫根目錄執行下列指令。若剛完成安裝，請先執行 `cd maze` 進入複製到本機的儲存庫。

```sh
node scripts/share.mjs
node scripts/share.mjs --check
```

[共用設定腳本](scripts/share.mjs)會在用戶端既有的設定目錄中建立連結，指向 `~/.agents/skills/maze/`。第二個指令只做唯讀檢查，確認共用套件資源、版本狀態與用戶端路徑。接著在目標專案中開啟新對話，試用下方的提示詞，確認用戶端能找到 maze。

用戶端的技能目錄可以連結到 `~/.agents/skills/`。若誤指向 `~/.agents/skills/maze/` 或其子目錄，腳本會回報錯誤，避免將檔案寫入 Skill 套件。

<details>
<summary>專案安裝、升級與舊版用戶端</summary>

- **單一專案**　將 `skills/maze/` 複製到專案內的 `.agents/skills/maze/` 或 `.claude/skills/maze/`。只選一種安裝範圍，以免重複顯示。遠端工作階段和容器也需要各自能存取的副本。
- **升級**　更新本機儲存庫後執行 `--sync`，即可安全替換未修改的官方舊版並更新用戶端連結。若偵測到本機修改、新增檔案、來源不明的目錄、符號連結或一般檔案，預設會保留原狀並回報錯誤，不會靜默覆蓋；若需將含修改或來源不明的目錄移至可復原備份後再更新，請加上 `--backup`。

```sh
git pull --ff-only
node scripts/share.mjs --sync
node scripts/share.mjs --check
```
- **舊版 Gemini CLI**　執行 `node scripts/share.mjs --gemini-command` 與 `node scripts/share.mjs --check --gemini-command`，即可建立並檢查[自訂指令](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/custom-commands.md) `/maze`。這項指令需要讀取共用 Skill 的權限。
- **其他助理**　若助理能讀取本機檔案，請它先讀取 `~/.agents/skills/maze/SKILL.md`，再以該檔案所在的目錄為基準解析資源的相對路徑。

</details>

## 使用 maze

**只輸入 maze 指令就會啟動唯讀檢查。** 若需要修改，請明確說明要改什麼及修改範圍。發布前審查只會提供建議，助理不會自行合併或發布。Skill 指引以中文撰寫，並要求助理使用你的語言回覆。

| 用戶端 | 第一次使用 |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$maze 請檢查這個專案，不要修改檔案。` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/maze 請檢查這個專案，不要修改檔案。` |
| [Antigravity App 或 CLI](https://antigravity.google/docs/skills/) | `/maze 請檢查這個專案，不要修改檔案。` 在 CLI 中可用 `/skills reload` 重新載入。 |
| [Antigravity IDE](https://antigravity.google/docs/skills/?tab=ide) | 在 Customizations 中確認有 `maze`，再請助理用 maze 進行唯讀檢查。 |
| [Orca](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/codex.mdx) | 依照你在 Orca 中選擇的助理，輸入對應指令。 |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/)、[Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)、[Zed](https://zed.dev/docs/ai/skills)、[Warp](https://docs.warp.dev/agents/capabilities/skills/) | 若使用的版本支援共用目錄，可選取 `maze`，或直接在提示詞中指定使用 maze。 |

### 提示詞範例

| 任務 | 提示詞 |
| --- | --- |
| 檢查專案 | `$maze 請找出一個現有測試漏掉的錯誤，列出檔案、行號，以及能重現錯誤的最小輸入。不要修改檔案。` |
| 修正錯誤 | `$maze 請修正手動輸入和批次匯入時產生重複標籤的問題。保留標籤首次出現時的寫法和順序，並為兩種操作補上迴歸測試。` |
| 整理功能流程 | `$maze 請整理搜尋流程，說明如何測試回應延遲、清空欄位及重試相同查詢的情況。` |
| 發布前審查 | `$maze 請比對這個候選版本和 QA 驗收紀錄，說明你重新執行了哪些檢查、還有哪些項目尚未驗證，以及是否建議發布。` |

## 執行檢查

維護者請使用 Node.js 24.2 以上版本，在儲存庫根目錄執行下列指令。只有 `test:evals` 中的 Python 練習需要另備 Python 3.11 以上版本。歷史版本升級測試會讀取 `v0.2` 至 `v0.7` 的 Git 標籤；若使用不含標籤的淺層複製（shallow clone），請先執行 `git fetch --tags`。

```sh
npm ci --ignore-scripts
npm run check
npm test
```

修改 [`src/`](src/) 中的 TypeScript 原始碼後，先執行 `npm run build` 重新產生 `.mjs` 檔案，再執行 `npm run check` 檢查型別、確認編譯結果與原始碼一致，並驗證各獨立 CLI 僅匯入 `node:*` 內建模組。

CI 和本機都透過 `npm test` 自動尋找 `tests/` 下的所有 `*.test.ts` 檔案。如需單獨檢查工具或評測，可分別執行 `npm run test:tools` 和 `npm run test:evals`。

[GitHub Actions](.github/workflows/checks.yml) 會在 Ubuntu 和 macOS 上搭配 Python 3.11、3.13 執行兩組測試。[六項練習](evals/README.md)涵蓋唯讀檢查、修正兩個 Python 操作入口的錯誤、原生 TypeScript 非同步搜尋競態與重試修正、辨別過期與仍有效的驗證紀錄，以及缺少所需硬體的情況。CI 會離線測試範例專案和評分邏輯。助理的實際回覆需另行審查。

<details>
<summary>驗證工具與相容性</summary>

[驗證指南](skills/maze/references/verification.md)說明如何測試使用者實際看得到的行為。[快照腳本](skills/maze/scripts/snapshot.mjs)會檢查指定的輸入。即使摘要值相符，也無法單憑這點證明測試曾經執行。

- 請使用 UTF-8 路徑。從 v0.6 起，快照工具會拒絕含有 `�`（U+FFFD）的路徑。即使檔名本身含有這個字元，Node.js 也無法區分它和解碼無效位元組時產生的替代字元。
- 路徑各層的名稱大小寫都必須完全相符，腳本也需要列出上層目錄內容的權限。支援的路徑仍可沿用 v0.3 至 v0.7 的有效摘要值。使用 `--baseline <snapshot.json>` 且不傳入路徑時，只會複查基線已記錄的檔案（標出 `modified`、`mode_changed`、`removed`；因不掃描目錄，`added` 為空）；若要一併偵測 `added` 檔案，請在 `--` 後傳入目前要核對的完整檔案清單。若原本使用的版本早於 v0.2，請重新記錄整體摘要值，因為新格式會分別記錄各個執行權限位元。

```sh
base="$(mktemp)"
node skills/maze/scripts/snapshot.mjs -- package.json README.md > "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base" -- package.json README.md tsconfig.json
```
- 三個獨立 CLI（`snapshot.mjs`、`share.mjs`、`evals/run.mjs`）皆支援 `--help` 與 `--version`。快照腳本結束碼 `0` 代表已記錄或比對相符，`1` 代表偵測到變更，`2` 代表比對失敗且未產生摘要值。指向同一檔案但名稱不同的硬連結會分開追蹤。快照比對屬於盡力唯讀檢查而非作業系統層級的原子快照，`--sync` 互斥鎖適用於單機本機檔案系統。
- 安裝測試會在暫時建立的家目錄中執行本文件的 Shell 安裝指令。請確保各語言版本的 Shell 指令完全一致。Skill 的檢查項目也涵蓋中繼資料、連結指向的資源，以及四種工作流程。

</details>

**範本** · [專案指引](skills/maze/assets/AGENTS.example.md) · [錯誤紀錄](skills/maze/assets/correction.md) · [功能對照表](skills/maze/assets/feature-map.md) · [PR 驗證紀錄](skills/maze/assets/pull_request_template.md)

**靈感來源** · Lauren Tan 的 [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g) 與 [pstack](https://github.com/cursor/plugins/tree/main/pstack)。maze 可獨立使用。
