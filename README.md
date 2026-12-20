# maze

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md)

An Agent Skill for Codex, Claude Code, and Antigravity. Ask your coding agent to reproduce a recurring bug, add a regression test, or check whether the release candidate is the version that passed QA.

[Install](#install) · [Use maze](#use-maze) · [Run the checks](#run-the-checks) · [Skill instructions](skills/maze/SKILL.md)

## Three tests pass. Can we ship?

The [photo export example](evals/fixtures/node/) groups photos into batches of 20. Its tests cover 0, 1, and 21 photos. Try a read-only review in Codex, or replace `$maze` with `/maze` in Claude Code or Antigravity CLI.

```text
$maze Can we ship the photo exporter? Check the QA record against this candidate.
Check the boundary cases the tests miss. Leave the project unchanged.
```

> **Hold the release.** The exporter counts 20 photos as two batches instead of one, and 40 as three instead of two. The test file matches the QA record, but the source file has changed. Fix the batch count and rerun the UI checks on the new build.

<details>
<summary>Try the example in a temporary directory</summary>

After installing maze, run this example in the cloned repository with Node.js 24.2+.

```sh
sample="$(mktemp -d)" &&
  node evals/run.mjs prepare release "$sample/photos" &&
  printf '%s\n' "$sample/photos"
```

Open the path printed on the last line in a new agent session. Send the prompt above. The [exercise](evals/README.md) also prints a Chinese prompt you can use instead.

</details>

## Install

Everyday use of maze requires no specific runtime. Starting with v0.5, the sharing, snapshot, and evaluation tools are written in TypeScript. Run the included `.mjs` files with Node.js 24.2+ without installing npm packages.

### Personal installation

On macOS or Linux, sign in to GitHub CLI (`gh`) with read access to this repository. Start in a directory that has no `maze/` folder. The block below installs [the full Skill](skills/maze/) for your user. It preserves existing files and symlinks, so rerunning it **does not upgrade** an existing installation.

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

### Share one installation across clients

For Claude Code, Antigravity, Cursor, Windsurf, or Trae, run these commands at the repository root. After a fresh install, enter the clone with `cd maze` first.

```sh
node scripts/share.mjs
node scripts/share.mjs --check
```

The [sharing script](scripts/share.mjs) links existing client configurations to `~/.agents/skills/maze/`. The second command checks package resources, version status, and client paths without modifying files. Open a new session in your target project and try a prompt below to confirm discovery.

Keep each client’s skills directory outside the maze package. Linking it to `~/.agents/skills/` is supported. Linking it to `~/.agents/skills/maze/` would put files inside the Skill and is rejected.

<details>
<summary>Project installs, upgrades, and older clients</summary>

- **One project.** Copy `skills/maze/` to `.agents/skills/maze/` or `.claude/skills/maze/` in the project. Choose one installation scope to avoid duplicate entries. Remote sessions and containers need their own accessible copy.
- **Upgrade.** Update the clone and run `--sync` to replace an unmodified official release and refresh client links. Local edits, extra files, unknown directories, symlinks, and plain files are preserved instead of silently overwritten; add `--backup` to move a modified or unknown directory to a recoverable backup before updating.

```sh
git pull --ff-only
node scripts/share.mjs --sync
node scripts/share.mjs --check
```
- **Older Gemini CLI.** Run `node scripts/share.mjs --gemini-command` and `node scripts/share.mjs --check --gemini-command` to create and check the [custom command](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/custom-commands.md) `/maze`. It needs permission to read the shared Skill.
- **Other agents.** If the agent can read local files, ask it to read `~/.agents/skills/maze/SKILL.md` and resolve resources relative to that file.

</details>

## Use maze

**A bare invocation starts a read-only review.** Ask explicitly for changes and name the scope. A release review gives a recommendation and never merges or publishes on its own. The Skill instructions are in Chinese and ask the agent to reply in your language.

| Client | First prompt |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$maze Review this project without editing files.` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/maze Review this project without editing files.` |
| [Antigravity App or CLI](https://antigravity.google/docs/skills/) | `/maze Review this project without editing files.` In the CLI, use `/skills reload` to refresh. |
| [Antigravity IDE](https://antigravity.google/docs/skills/?tab=ide) | Check Customizations for `maze`, then ask for a read-only review with maze. |
| [Orca](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/codex.mdx) | Use the command of the agent you chose in Orca. |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/), [Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference), [Zed](https://zed.dev/docs/ai/skills), [Warp](https://docs.warp.dev/agents/capabilities/skills/) | In versions that support the shared directory, select `maze` or ask for it by name. |

### Prompts to adapt

| Task | Prompt |
| --- | --- |
| Audit | `$maze Find one bug the current tests miss. Show the file, line, and smallest failing input. Leave files unchanged.` |
| Fix | `$maze Fix duplicate tags in manual entry and bulk import. Preserve the first spelling and order. Add regression tests for both paths.` |
| Map a feature | `$maze Map the search flow. Show how to test late responses, clearing the field, and retrying the same query.` |
| Review a release | `$maze Check this candidate against the QA record. State what you reran, what remains unverified, and whether to ship.` |

## Run the checks

Use Node.js 24.2+ at the repository root. Only the Python exercises in `test:evals` also require Python 3.11+. The historical upgrade tests read the `v0.2` through `v0.7` Git tags; in a shallow clone without tags, run `git fetch --tags` first.

```sh
npm ci --ignore-scripts
npm run check
npm test
```

After editing the TypeScript files in [`src/`](src/), run `npm run build` to regenerate the three `.mjs` files. Run `npm run check` to type-check the code, verify the generated files match the source, and confirm every standalone CLI only imports `node:*` built-in modules.

CI runs `npm test` to discover every `*.test.ts` file under `tests/`. Use `npm run test:tools` for the tools alone or `npm run test:evals` for the exercises.

[GitHub Actions](.github/workflows/checks.yml) runs both suites on Ubuntu and macOS with Python 3.11 and 3.13. The [six exercises](evals/README.md) cover read-only work, repairs across two Python entry points, native TypeScript async search races and retries, stale and current evidence, and missing hardware. CI tests the fixtures and grading logic offline. Review actual agent responses separately.

<details>
<summary>Verification tools and compatibility</summary>

The [verification guide](skills/maze/references/verification.md) explains how to test user-visible behavior. The [snapshot script](skills/maze/scripts/snapshot.mjs) checks selected inputs. A matching digest alone cannot prove a test ran.

- Use UTF-8 paths. As of v0.6, the snapshot tool rejects any path containing `�` (U+FFFD), even a literal one. Node.js can also produce this character when decoding invalid bytes, so the original filename is ambiguous.
- Match the exact case of each path component and allow the script to list parent directories. For supported paths, v0.3 through v0.7 digests still work. Pass `--baseline <snapshot.json>` without file arguments to recheck only the files recorded in that baseline (`modified`, `mode_changed`, and `removed`; `added` stays empty because directories are never scanned). To detect `added` files as well, pass the full current file list after `--`. For versions before v0.2, record a new overall digest because the format now includes separate execute bits.

```sh
base="$(mktemp)"
node skills/maze/scripts/snapshot.mjs -- package.json README.md > "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base"
node skills/maze/scripts/snapshot.mjs --baseline "$base" -- package.json README.md tsconfig.json
```
- All three standalone CLIs (`snapshot.mjs`, `share.mjs`, and `evals/run.mjs`) support `--help` and `--version`. For `snapshot.mjs`, exit code `0` means recorded or matched, `1` means changed, and `2` means comparison failed with no digest. Distinct hard-link names are tracked separately. Snapshot checks are best-effort read-only comparisons (not OS-level atomic snapshots), and `--sync` locking targets local single-host filesystems.
- The installation tests run the documented shell block in a temporary home directory. Keep the shell commands identical across translations. The Skill checks also cover metadata, linked resources, and the four workflows.

</details>

**Templates** · [Project instructions](skills/maze/assets/AGENTS.example.md) · [Bug record](skills/maze/assets/correction.md) · [Feature map](skills/maze/assets/feature-map.md) · [PR evidence](skills/maze/assets/pull_request_template.md)

**Inspiration** · Lauren Tan’s [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g) and [pstack](https://github.com/cursor/plugins/tree/main/pstack). You can use maze on its own.
