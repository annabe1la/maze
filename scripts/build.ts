import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

// Keep each CLI standalone. The installed Skill only needs snapshot.mjs and Node.
const entries = {
  "src/snapshot.ts": "skills/maze/scripts/snapshot.mjs",
  "src/share.ts": "scripts/share.mjs",
  "src/run.ts": "evals/run.mjs",
};
const root = resolve(import.meta.dirname, "..");
const check = process.argv.includes("--check");
// Older runtimes silently skip every guarded CLI entry and exit successfully.
const runtimeGuard = `if (import.meta.main === undefined) {
    console.error("maze requires Node.js 24.2+");
    process.exit(2);
}
`;

for (const [source, target] of Object.entries(entries)) {
  const code = readFileSync(resolve(root, source), "utf8");
  const { outputText } = ts.transpileModule(code, {
    fileName: source,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      verbatimModuleSyntax: true,
      newLine: ts.NewLineKind.LineFeed,
    },
  });
  const output = "// Generated from " + source + " by npm run build. Do not edit.\n" + runtimeGuard + outputText;
  const file = resolve(root, target);
  if (check) {
    if (!existsSync(file) || readFileSync(file, "utf8") !== output) {
      console.error(target + " is missing or stale. Run npm run build.");
      process.exitCode = 1;
    }
  } else {
    writeFileSync(file, output);
  }
}
