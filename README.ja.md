# maze

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **日本語**

maze は Codex、Claude Code、Antigravity で使える Agent Skill です。繰り返し起きるバグの再現や回帰テストの追加をコーディングエージェントに依頼できます。リリース候補が QA に合格したバージョンと一致するかどうかも確認できます。

[インストール](#インストール) · [maze の使い方](#maze-の使い方) · [テストの実行](#テストの実行) · [スキルの指示書](skills/maze/SKILL.md)

## テストは 3 件とも合格。リリースしても大丈夫？

[写真のエクスポート機能のサンプル](evals/fixtures/node/)では、写真を 20 枚ずつのバッチに分けます。既存のテストで確認しているのは 0 枚、1 枚、21 枚のケースです。Codex で次のように読み取り専用のレビューを依頼してみましょう。Claude Code と Antigravity CLI では、`$maze` を `/maze` に置き換えてください。

```text
$maze 写真のエクスポート機能をリリースしても大丈夫ですか？ このリリース候補を QA 記録と照合してください。
既存のテストがカバーしていない境界値でも動作を確認してください。プロジェクトは変更しないでください。
```

> **リリースは見送りましょう。** バッチ数を計算すると、写真が 20 枚のときは 2、40 枚のときは 3 になります。正しくはそれぞれ 1 と 2 です。テストファイルは QA 記録と一致していますが、ソースファイルは変更されています。バッチ数の計算を修正し、新しいビルドで UI を再確認してください。

<details>
<summary>一時ディレクトリでこの例を試す</summary>

この例で必要なのは Node.js 24.2 以上だけです。maze をインストールしたら、クローンしたリポジトリのルートで次のコマンドを実行します。

```sh
sample="$(mktemp -d)" &&
  node evals/run.mjs prepare release "$sample/photos" &&
  printf '%s\n' "$sample/photos"
```

出力の最終行に表示されたディレクトリで新しいセッションを開き、上のプロンプトを送信します。[演習用スクリプト](evals/README.md)が出力する中国語のプロンプトを使うこともできます。

</details>

## インストール

通常のスキル利用に特定のランタイムは必要ありません。v0.5 では、共有、スナップショット、演習の評価に使うツールを TypeScript に移行しました。コンパイル済みの `.mjs` ファイルを同梱しているため、Node.js 24.2 以上があれば `npm install` なしで実行できます。

### ユーザーごとにインストールする

macOS または Linux で、このリポジトリの読み取り権限があるアカウントを使って GitHub CLI（`gh`）にログインします。`maze/` が存在しないディレクトリで次のコマンドを実行すると、[スキル一式](skills/maze/)が現在のユーザー用にインストールされます。既存のファイルやシンボリックリンクはそのまま残るため、**再実行してもインストール済みのスキルは更新されません**。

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

### 複数のクライアントで共有する

Claude Code、Antigravity、Cursor、Windsurf、Trae で使う場合は、リポジトリのルートで次のコマンドを実行します。上の手順で初めてインストールした場合は、先に `cd maze` でクローン先に移動してください。

```sh
node scripts/share.mjs
node scripts/share.mjs --check
```

[共有スクリプト](scripts/share.mjs)は、設定ディレクトリがすでにあるクライアントに `~/.agents/skills/maze/` へのリンクを作成します。2 つ目のコマンドはファイルを変更せず、必須リソース、バージョン状態、クライアントのパスを確認します。対象のプロジェクトで新しいセッションを開き、下のプロンプトを試して maze が認識されるか確認してください。

クライアントのスキルディレクトリは `~/.agents/skills/` にリンクできます。`~/.agents/skills/maze/` やそのサブディレクトリを指している場合、スキル内への書き込みを防ぐためエラーになります。

<details>
<summary>プロジェクト単位のインストール、アップグレード、旧バージョンのクライアント</summary>

- **特定のプロジェクトで使う場合**は、`skills/maze/` をプロジェクト内の `.agents/skills/maze/` または `.claude/skills/maze/` にコピーします。重複して表示されないように、インストール先は 1 か所に絞ってください。リモートセッションやコンテナでは、それぞれの環境から読み取れる場所にコピーが必要です。
- **アップグレードする場合**は、クローンを更新して `--sync` を実行すると、未変更の公式旧バージョンが安全に置き換えられ、クライアントのリンクも更新されます。ローカルの変更、追加ファイル、出所不明のディレクトリ、シンボリックリンク、通常ファイルがある場合は上書きせず保持してエラーを報告します。変更済みまたは出所不明のディレクトリを復元可能なバックアップに退避して更新するには `--backup` を追加してください。

```sh
git pull --ff-only
node scripts/share.mjs --sync
node scripts/share.mjs --check
```
- **旧バージョンの Gemini CLI** では、`node scripts/share.mjs --gemini-command` と `node scripts/share.mjs --check --gemini-command` を実行して[カスタムコマンド](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/custom-commands.md) `/maze` を作成・確認します。共有先のスキルを読み取る権限が必要です。
- **その他のエージェント**でローカルファイルを読み取れる場合は、`~/.agents/skills/maze/SKILL.md` を読み、そこに記載された相対パスをこのファイルの場所を基準に解決するよう依頼してください。

</details>

## maze の使い方

**スキル名だけで呼び出すと、読み取り専用のレビューが始まります。** 変更を依頼するときは、変更内容と対象範囲を明示してください。リリースレビューでは、エージェントがリリースの可否について見解を示します。自動でマージや公開を行うことはありません。スキルの指示書は中国語で書かれており、ユーザーの言語で回答するようエージェントに指示しています。

| クライアント | 最初のプロンプト |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$maze ファイルを変更せずに、このプロジェクトをレビューしてください。` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/maze ファイルを変更せずに、このプロジェクトをレビューしてください。` |
| [Antigravity アプリまたは CLI](https://antigravity.google/docs/skills/) | `/maze ファイルを変更せずに、このプロジェクトをレビューしてください。` CLI では `/skills reload` で再読み込みできます。 |
| [Antigravity IDE](https://antigravity.google/docs/skills/?tab=ide) | 「Customizations」に `maze` があることを確認し、maze を使って読み取り専用でレビューするよう依頼します。 |
| [Orca](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/codex.mdx) | Orca で選択したエージェントのコマンドを使います。 |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/)、[Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)、[Zed](https://zed.dev/docs/ai/skills)、[Warp](https://docs.warp.dev/agents/capabilities/skills/) | 共有ディレクトリに対応したバージョンでは、`maze` を選択するか、名前を指定して依頼します。 |

### 目的別のプロンプト例

| 目的 | プロンプト |
| --- | --- |
| バグの調査 | `$maze 既存のテストで見逃しているバグを 1 件見つけ、ファイル名、行番号、再現に必要な最小の入力を示してください。ファイルは変更しないでください。` |
| 修正 | `$maze 手入力と一括インポートの両方でタグが重複する問題を修正してください。最初に出現したときの表記と順序を保ち、両方の操作に回帰テストを追加してください。` |
| 機能の把握 | `$maze 検索処理の流れを整理してください。応答が遅れた場合、入力欄を空にした場合、同じ検索語で再試行した場合のテスト方法も示してください。` |
| リリースレビュー | `$maze このリリース候補を QA 記録と照合し、再実行した検証項目、未確認の項目、リリースしてよいかどうかを教えてください。` |

## テストの実行

メンテナーは Node.js 24.2 以上を使い、リポジトリのルートで次のコマンドを実行します。Python 3.11 以上が必要なのは、`test:evals` に含まれる Python の演習を検証するときだけです。旧バージョンからのアップグレードテストは `v0.2` から `v0.7` までの Git タグを読み取るため、タグなしのシャロークローンでは先に `git fetch --tags` を実行してください。

```sh
npm ci --ignore-scripts
npm run check
npm test
```

[`src/`](src/) の TypeScript を変更したら、`npm run build` で `.mjs` を再生成し、`npm run check` で型チェック、生成ファイルの一致確認、および各スタンドアロン CLI が `node:*` 組み込みモジュールのみをインポートしていることの検証を行います。

CI でもローカルでも、`npm test` は `tests/` 以下のすべての `*.test.ts` を自動検出します。ツールのみを確認するには `npm run test:tools`、演習のみを確認するには `npm run test:evals` を使います。

[GitHub Actions](.github/workflows/checks.yml) では、Ubuntu と macOS で Python 3.11 と 3.13 を使って両方のテストスイートを実行します。[6 つの演習](evals/README.md)では、読み取り専用の調査、2 つの Python 入力経路にまたがる修正、ネイティブ TypeScript の非同期検索競合と再試行の修正、検証記録が古い場合と最新の場合の判断、必要なハードウェアがない場合の対応を扱います。CI ではテスト用のサンプルと採点ロジックをオフラインで検証します。エージェントの実際の回答は別途確認してください。

<details>
<summary>検証ツールと互換性</summary>

[検証ガイド](skills/maze/references/verification.md)では、ユーザーから見た動作のテスト方法を説明しています。[スナップショットスクリプト](skills/maze/scripts/snapshot.mjs)では、指定した入力を確認できます。ダイジェストが一致しても、それだけではテストを実行した証明にはなりません。

- パスには UTF-8 を使ってください。v0.6 以降、スナップショットツールは `�`（U+FFFD）を含むパスを受け付けません。Node.js では、ファイル名に含まれるこの文字と、不正なバイト列のデコード時に挿入された置換文字を区別できません。
- パスの各要素で大文字と小文字を正確に指定してください。スクリプトには親ディレクトリの内容を一覧表示できる権限が必要です。対応するパスでは v0.3 から v0.7 までの有効なダイジェストを引き続き使えます。ファイル引数を省略して `--baseline <snapshot.json>` を指定すると、ベースラインに記録済みのファイルだけを再確認します（ディレクトリを走査しないため `modified`、`mode_changed`、`removed` のみを検出し、`added` は空になります）。`added` も検出するには、`--` の後に現在の対象ファイル一覧をすべて渡してください。v0.2 より前のバージョンから移行する場合は、実行権限の各ビットを個別に記録する形式に変わったため、全体のダイジェストを取り直してください。

```sh
base="$(mktemp)"
node skills/maze/scripts/snapshot.mjs -- package.json README.md > "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base" -- package.json README.md tsconfig.json
```
- 3 つのスタンドアロン CLI（`snapshot.mjs`、`share.mjs`、`evals/run.mjs`）はすべて `--help` と `--version` に対応しています。スナップショットスクリプトの終了コード `0` は記録成功または一致、`1` は変更あり、`2` は比較に失敗しダイジェストが得られなかったことを示します。同じファイルを指すハードリンクでも、名前が異なれば個別に追跡します。スナップショット検証はベストエフォートの読み取り専用チェック（OS レベルのアトミックスナップショットではありません）であり、`--sync` の排他ロックは単一ホストのローカルファイルシステムを対象としています。
- インストールテストでは、一時的なホームディレクトリでこの README のシェルコマンドを実行します。すべての言語版でコマンドを同一に保ってください。スキルのテストでは、メタデータ、リンク先のリソース、4 つのワークフローも確認します。

</details>

**テンプレート** · [プロジェクトの指示書](skills/maze/assets/AGENTS.example.md) · [バグの記録](skills/maze/assets/correction.md) · [機能マップ](skills/maze/assets/feature-map.md) · [プルリクエストの検証記録](skills/maze/assets/pull_request_template.md)

**参考にしたもの** · Lauren Tan 氏の [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g) と [pstack](https://github.com/cursor/plugins/tree/main/pstack)。maze は単独で使えます。
