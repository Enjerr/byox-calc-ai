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
      cleaned.push(line.replace(/(\S)[ ]{2,}/g, "$1 ").trimEnd());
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
for (const oldFile of fs.readdirSync(jsDir)) {
  if (oldFile.endsWith(".js")) {
    fs.unlinkSync(path.join(jsDir, oldFile));
  }
}

const engineModules: Array<[string, string]> = [
  [
    "sanitizer.js",
    buildIifeModule(
      ["src/core/sanitizer.ts"],
      [],
      ["SANITIZER_KNOWN_FUNCTIONS", "SANITIZER_CONSTANTS", "splitTopLevelCommas", "sanitizeMathInput"]
    )
  ],
  [
    "parser.js",
    buildIifeModule(
      ["src/core/parser.ts"],
      ["SANITIZER_KNOWN_FUNCTIONS"],
      ["MathParseError", "tokenizeMath", "parseExpression", "astToString", "astToLatex", "collectVariables"]
    )
  ],
  [
    "evaluator.js",
    buildIifeModule(["src/core/evaluator.ts"], [], ["evalReal", "evalComplex", "formatComplex"])
  ],
  [
    "linalg.js",
    buildIifeModule(
      ["src/core/linalg.ts"],
      [],
      ["transposeMatrix", "multiplyMatrices", "rrefMatrix", "determinantMatrix", "inverseMatrix", "linearRegression"]
    )
  ],
  [
    "cas-diff.js",
    buildIifeModule(
      ["src/core/cas-diff.ts"],
      ["astToString", "collectVariables"],
      ["numNode", "binNode", "unNode", "callNode", "astEquals", "isCleanNumber", "hasVariable", "simplifyAst", "differentiate"]
    )
  ],
  [
    "cas-int.js",
    buildIifeModule(
      ["src/core/cas-int.ts"],
      ["astToString", "evalReal", "binNode", "callNode", "hasVariable", "numNode", "simplifyAst", "unNode"],
      ["extractLinear", "integrateSymbolic", "integrateNumeric"]
    )
  ],
  [
    "cas-solve.js",
    buildIifeModule(
      ["src/core/cas-solve.ts"],
      ["astToString", "evalReal", "formatComplex", "binNode", "differentiate", "hasVariable", "isCleanNumber", "numNode", "simplifyAst"],
      ["solveEquation", "computeLimit", "taylorSeries"]
    )
  ],
  [
    "graphDiagnostics.js",
    buildIifeModule(
      ["src/ai/graphDiagnostics.ts"],
      ["sanitizeMathInput", "MathParseError", "astToString", "collectVariables", "parseExpression", "evalComplex", "evalReal"],
      ["diagnoseExpressionForPlot"]
    )
  ],
  [
    "stepHelpers.js",
    buildIifeModule(
      ["src/ai/stepHelpers.ts"],
      ["sanitizeMathInput", "MathParseError", "astToString", "parseExpression", "evalReal", "solveEquation"],
      ["SAMPLE_XS", "cleanStepPrefix", "compareExprsNumerically", "diagnoseAlgebraicMisconception", "checkAlgebraSteps"]
    )
  ],
  [
    "stepChecker.js",
    buildIifeModule(
      ["src/ai/stepChecker.ts"],
      [
        "sanitizeMathInput",
        "MathParseError",
        "astToString",
        "parseExpression",
        "evalReal",
        "differentiate",
        "integrateSymbolic",
        "SAMPLE_XS",
        "cleanStepPrefix",
        "compareExprsNumerically",
        "checkAlgebraSteps"
      ],
      ["checkSolutionSteps"],
      true
    )
  ]
];

const uiFileNames = ["plotter-core.js", "plotter.js", "ui-state.js", "ui-plot-panel.js", "ui-panels.js", "ui-events.js"];
const maxBytes = 16000;

for (const [name, content] of engineModules) {
  const bytes = Buffer.byteLength(content, "utf8");
  assert.ok(bytes <= maxBytes, `docs/js/${name} exceeds ${maxBytes} bytes (${bytes})`);
  fs.writeFileSync(path.join(jsDir, name), content, "utf8");
  console.log(`docs/js/${name}: ${bytes} bytes`);
}

for (const uiName of uiFileNames) {
  const code = fs.readFileSync(path.join(rootDir, "src/ui", uiName), "utf8");
  new Function(code);
  const bytes = Buffer.byteLength(code, "utf8");
  assert.ok(bytes <= maxBytes, `docs/js/${uiName} exceeds ${maxBytes} bytes (${bytes})`);
  fs.writeFileSync(path.join(jsDir, uiName), code, "utf8");
  console.log(`docs/js/${uiName}: ${bytes} bytes`);
}

const indexHtml = fs.readFileSync(path.join(rootDir, "src/ui/template.html"), "utf8");
const htmlBytes = Buffer.byteLength(indexHtml, "utf8");
assert.ok(htmlBytes <= maxBytes, `docs/index.html exceeds ${maxBytes} bytes (${htmlBytes})`);
fs.writeFileSync(path.join(docsDir, "index.html"), indexHtml, "utf8");
console.log(`docs/index.html: ${htmlBytes} bytes`);

const ctx = vm.createContext({});
for (const [, content] of engineModules) {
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
