import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { resolve } from "node:path";
import ts from "typescript";

// Keep each CLI standalone. The installed Skill only needs snapshot.mjs and Node.
export const entries = {
  "src/snapshot.ts": "skills/maze/scripts/snapshot.mjs",
  "src/share.ts": "scripts/share.mjs",
  "src/run.ts": "evals/run.mjs",
} as const;

const root = resolve(import.meta.dirname, "..");
// Older runtimes silently skip every guarded CLI entry and exit successfully.
const runtimeGuard = `if (import.meta.main === undefined) {
    console.error("maze requires Node.js 24.2+");
    process.exit(2);
}
`;
const blockedModuleApis = new Set(["Module", "createRequire", "register", "registerHooks"]);
const blockedNames = new Set(["createRequire", "getBuiltinModule"]);

function verifyModuleSpecifier(source: string, specifier: ts.Expression, action: string): string {
  if (!ts.isStringLiteral(specifier) || !specifier.text.startsWith("node:") || !isBuiltin(specifier.text)) {
    const label = ts.isStringLiteral(specifier) ? specifier.text : specifier.getText();
    throw new Error(`${source} cannot ${action} non-node builtin module ${JSON.stringify(label)}`);
  }
  return specifier.text;
}

export function verifyStandalone(source: string, output: string): void {
  const ast = ts.createSourceFile(source, output, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) {
      const mod = verifyModuleSpecifier(source, node.moduleSpecifier, "import");
      if (mod === "node:module") {
        const clause = node.importClause;
        if (clause?.name || (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings))) {
          throw new Error(`${source} must use explicit named imports from "node:module"`);
        }
        if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          for (const element of clause.namedBindings.elements) {
            const imported = (element.propertyName ?? element.name).text;
            if (blockedModuleApis.has(imported)) {
              throw new Error(`${source} cannot import ${imported} from "node:module"`);
            }
          }
        }
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const mod = verifyModuleSpecifier(source, node.moduleSpecifier, "re-export");
      if (mod === "node:module") {
        if (!node.exportClause || !ts.isNamedExports(node.exportClause)) {
          throw new Error(`${source} cannot wildcard re-export "node:module"`);
        }
        for (const element of node.exportClause.elements) {
          const exported = (element.propertyName ?? element.name).text;
          if (blockedModuleApis.has(exported)) {
            throw new Error(`${source} cannot re-export ${exported} from "node:module"`);
          }
        }
      }
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        throw new Error(`${source} cannot use dynamic import()`);
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
        throw new Error(`${source} cannot use require()`);
      }
    } else if (ts.isIdentifier(node) && blockedNames.has(node.text)) {
      throw new Error(`${source} cannot reference ${node.text}`);
    } else if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      blockedNames.has(node.text)
    ) {
      throw new Error(`${source} cannot reference ${node.text}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}

export function buildStandalone(source: string, code: string): string {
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
  verifyStandalone(source, output);
  return output;
}

if (import.meta.main) {
  const check = process.argv.includes("--check");
  for (const [source, target] of Object.entries(entries)) {
    const code = readFileSync(resolve(root, source), "utf8");
    const output = buildStandalone(source, code);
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
}
