import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";

const rootDir = path.resolve(import.meta.dirname, "..");

function stripImportsAndExports(jsCode: string): string {
  const lines = jsCode.split(/\r?\n/);
  const cleaned: string[] = [];
  let inMultilineImport = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (inMultilineImport) {
      if (trimmed.includes(";") || trimmed.includes(" from ")) {
        inMultilineImport = false;
      }
      continue;
    }
    if (trimmed.startsWith("import ")) {
      if (!trimmed.endsWith(";")) {
        inMultilineImport = true;
      }
      continue;
    }
    if (trimmed.startsWith("export ")) {
      cleaned.push(line.replace(/^(\s*)export\s+/, "$1").trimEnd());
      continue;
    }
    if (trimmed.length > 0) {
      cleaned.push(line.trimEnd());
    }
  }
  return cleaned.join("\n");
}

function loadStripped(relPaths: string[]): string {
  return relPaths
    .map((rel) => {
      const abs = path.join(rootDir, rel);
      const tsSource = fs.readFileSync(abs, "utf8");
      const stripped = stripTypeScriptTypes(tsSource, { mode: "strip" });
      return `// --- ${rel} ---\n${stripImportsAndExports(stripped)}`;
    })
    .join("\n\n");
}

function buildIifeModule(
  sources: string[],
  preludeFromShared: string[],
  exportedNames: string[],
  setGlobalEngine = false
): string {
  const body = loadStripped(sources);
  const prelude = preludeFromShared.length
    ? `const { ${preludeFromShared.join(", ")} } = M;`
    : "";
  const assignments = exportedNames.map((n) => `M.${n} = ${n};`).join("\n");
  const finalGlobal = setGlobalEngine ? "\nglobalScope.CalcAIEngine = M;" : "";
  return `(function (globalScope) {
"use strict";
const M = globalScope.__CalcAI || (globalScope.__CalcAI = {});
${prelude}
${body}
${assignments}${finalGlobal}
})(typeof globalThis !== "undefined" ? globalThis : window);
`;
}

const docsDir = path.join(rootDir, "docs");
const jsDir = path.join(docsDir, "js");
fs.mkdirSync(jsDir, { recursive: true });

const modSp = buildIifeModule(
  ["src/core/types.ts", "src/core/sanitizer.ts", "src/core/parser.ts"],
  [],
  [
    "SANITIZER_KNOWN_FUNCTIONS",
    "SANITIZER_CONSTANTS",
    "splitTopLevelCommas",
    "sanitizeMathInput",
    "MathParseError",
    "tokenizeMath",
    "parseExpression",
    "astToString",
    "astToLatex",
    "collectVariables"
  ]
);

const modEv = buildIifeModule(
  ["src/core/evaluator.ts", "src/core/linalg.ts"],
  [],
  [
    "evalReal",
    "evalComplex",
    "formatComplex",
    "transposeMatrix",
    "multiplyMatrices",
    "rrefMatrix",
    "determinantMatrix",
    "inverseMatrix",
    "linearRegression"
  ]
);

const modCas = buildIifeModule(
  ["src/core/cas.ts"],
  ["astToString", "collectVariables", "evalReal", "formatComplex"],
  [
    "simplifyAst",
    "differentiate",
    "integrateSymbolic",
    "integrateNumeric",
    "solveEquation",
    "computeLimit",
    "taylorSeries"
  ]
);

const modAi = buildIifeModule(
  ["src/ai/graphDiagnostics.ts", "src/ai/stepChecker.ts"],
  [
    "sanitizeMathInput",
    "MathParseError",
    "astToString",
    "collectVariables",
    "parseExpression",
    "evalComplex",
    "evalReal",
    "differentiate",
    "integrateSymbolic",
    "solveEquation"
  ],
  ["diagnoseExpressionForPlot", "checkSolutionSteps"],
  true
);

const outFiles: Array<[string, string]> = [
  ["core-sp.js", modSp],
  ["core-ev.js", modEv],
  ["core-cas.js", modCas],
  ["core-ai.js", modAi]
];

for (const [name, content] of outFiles) {
  fs.writeFileSync(path.join(jsDir, name), content, "utf8");
}

const plotterJs = fs.readFileSync(path.join(rootDir, "src/ui/plotter.js"), "utf8");
const uiRenderJs = fs.readFileSync(path.join(rootDir, "src/ui/ui-render.js"), "utf8");
const uiEventsJs = fs.readFileSync(path.join(rootDir, "src/ui/ui-events.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(rootDir, "src/ui/template.html"), "utf8");

fs.writeFileSync(path.join(jsDir, "plotter.js"), plotterJs, "utf8");
fs.writeFileSync(path.join(jsDir, "ui-render.js"), uiRenderJs, "utf8");
fs.writeFileSync(path.join(jsDir, "ui-events.js"), uiEventsJs, "utf8");
fs.writeFileSync(path.join(docsDir, "index.html"), indexHtml, "utf8");

new Function(plotterJs);
new Function(uiRenderJs);
new Function(uiEventsJs);

const ctx = vm.createContext({});
for (const [, content] of outFiles) {
  vm.runInContext(content, ctx);
}
const E = (ctx as { CalcAIEngine?: Record<string, (...args: unknown[]) => unknown> }).CalcAIEngine;
assert.ok(E, "CalcAIEngine global missing");
assert.equal((E.sanitizeMathInput("2sen x + x²") as { normalized: string }).normalized, "2*sin(x)+x^2");
const vp = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
assert.ok((E.diagnoseExpressionForPlot("sqrt(x - 50)", vp) as Array<{ code: string }>).some((d) => d.code === "DOMAIN_OUTSIDE_VIEWPORT_X"));
assert.ok((E.diagnoseExpressionForPlot("sqrt(-x^2 - 1)", vp) as Array<{ code: string }>).some((d) => d.code === "COMPLEX_ONLY_DOMAIN"));
assert.equal((E.checkSolutionSteps("algebra", "(x + 3)^2", "x^2 + 9") as { allValid: boolean }).allValid, false);
assert.equal((E.checkSolutionSteps("derivative", "sin(2*x)", "cos(2*x)") as { allValid: boolean }).allValid, false);
assert.equal((E.checkSolutionSteps("integral", "cos(3*x)", "sin(3*x)/3 + C") as { allValid: boolean }).allValid, true);

for (const [name, content] of outFiles) {
  console.log(`docs/js/${name}: ${Buffer.byteLength(content, "utf8")} bytes`);
}
console.log(`docs/js/plotter.js: ${Buffer.byteLength(plotterJs, "utf8")} bytes`);
console.log(`docs/js/ui-render.js: ${Buffer.byteLength(uiRenderJs, "utf8")} bytes`);
console.log(`docs/js/ui-events.js: ${Buffer.byteLength(uiEventsJs, "utf8")} bytes`);
console.log(`docs/index.html: ${Buffer.byteLength(indexHtml, "utf8")} bytes`);
