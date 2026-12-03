import test from "node:test";
import assert from "node:assert/strict";

import { sanitizeMathInput } from "../src/core/sanitizer.ts";
import { MathParseError, astToString, parseExpression } from "../src/core/parser.ts";
import { evalComplex, evalReal, formatComplex } from "../src/core/evaluator.ts";
import {
  computeLimit,
  differentiate,
  integrateNumeric,
  integrateSymbolic,
  simplifyAst,
  solveEquation,
  taylorSeries
} from "../src/core/cas.ts";
import { determinantMatrix, inverseMatrix, linearRegression, rrefMatrix } from "../src/core/linalg.ts";
import { diagnoseExpressionForPlot } from "../src/ai/graphDiagnostics.ts";
import { checkSolutionSteps } from "../src/ai/stepChecker.ts";

test("Sanitizer normalizes Spanish aliases, superscripts, decimal commas, bars, and implicit multiplication", () => {
  const r1 = sanitizeMathInput("2sen x + x²");
  assert.equal(r1.normalized, "2*sin(x)+x^2");
  assert.equal(r1.kind, "explicit");
  assert.ok(r1.repairs.length >= 2);

  const r2 = sanitizeMathInput("sin^2(x) + cos^2(x)");
  assert.equal(r2.normalized, "(sin(x))^2+(cos(x))^2");

  const r3 = sanitizeMathInput("3,5x + |x - 2|");
  assert.equal(r3.normalized, "3.5*x+abs(x-2)");

  const r4 = sanitizeMathInput("√(x + 1");
  assert.equal(r4.normalized, "sqrt(x+1)");

  const r5 = sanitizeMathInput("x^2 + y^2 = 16");
  assert.equal(r5.kind, "implicit");

  const r6 = sanitizeMathInput("r = 2 + 2cos(theta)");
  assert.equal(r6.kind, "polar");
  assert.equal(r6.rhs, "2+2*cos(theta)");

  const r7 = sanitizeMathInput("z = sin(x)*cos(y)");
  assert.equal(r7.kind, "surface3d");
});

test("Parser & Evaluator handle right-assoc power, complex numbers, RAD/DEG, and detailed syntax errors", () => {
  const powAst = parseExpression("2^3^2");
  assert.equal(evalReal(powAst).value, 512);

  const complexAst = parseExpression("(2 + 3*i) * (1 - i)");
  const cVal = evalComplex(complexAst);
  assert.equal(cVal.re, 5);
  assert.equal(cVal.im, 1);
  assert.equal(formatComplex(cVal), "5 + i");

  const degSin = evalReal(parseExpression("sin(30)"), {}, "deg").value;
  assert.ok(Math.abs(degSin - 0.5) < 1e-12);

  assert.throws(
    () => parseExpression("sni(x)"),
    (err: unknown) =>
      err instanceof MathParseError &&
      err.details.column === 1 &&
      Boolean(err.details.suggestion?.includes("sin"))
  );
});

test("Symbolic CAS: differentiation, symbolic & numeric integration, solveEquation, limits, Taylor, and matrices", () => {
  const diffRes = differentiate(parseExpression("sin(2*x)"), "x");
  assert.equal(evalReal(diffRes.derivative, { x: 0.7 }).value.toFixed(6), (2 * Math.cos(1.4)).toFixed(6));

  const intSym = integrateSymbolic(parseExpression("x^2 + cos(2*x)"), "x");
  assert.ok(intSym.antiderivative !== null);
  const reDiff = differentiate(intSym.antiderivative!, "x").derivative;
  assert.ok(Math.abs(evalReal(reDiff, { x: 1.2 }).value - (1.44 + Math.cos(2.4))) < 1e-9);

  const intNum = integrateNumeric(parseExpression("x^2"), "x", 0, 3);
  assert.ok(Math.abs(intNum.value - 9) < 1e-6);

  const eq = parseExpression("x^2 - 5*x + 6 = 0");
  assert.equal(eq.type, "equation");
  if (eq.type === "equation") {
    const sol = solveEquation(eq.left, eq.right, "x");
    assert.deepEqual(sol.roots, [2, 3]);
  }

  const complexEq = parseExpression("x^2 + 1 = 0");
  if (complexEq.type === "equation") {
    const sol = solveEquation(complexEq.left, complexEq.right, "x");
    assert.equal(sol.roots.length, 0);
    assert.equal(sol.complexRoots?.length, 2);
  }

  const lim = computeLimit(parseExpression("sin(x)/x"), "x", 0);
  assert.equal(lim.exists, true);
  assert.equal(lim.classification, "removable");
  assert.ok(Math.abs((lim.value ?? 0) - 1) < 1e-5);

  const tay = taylorSeries(parseExpression("exp(x)"), "x", 0, 3);
  const tayStr = astToString(simplifyAst(tay.polynomial));
  assert.ok(tayStr.includes("x^3"));
  assert.ok(Math.abs(evalReal(tay.polynomial, { x: 0.2 }).value - (1 + 0.2 + 0.02 + 0.008 / 6)) < 1e-6);

  const m = [
    [2, 1],
    [5, 3]
  ];
  assert.equal(determinantMatrix(m), 1);
  assert.deepEqual(inverseMatrix(m), [
    [3, -1],
    [-5, 2]
  ]);
  const rref = rrefMatrix([
    [1, 2, 5],
    [3, 4, 11]
  ]);
  assert.equal(rref.rank, 2);
  assert.ok(Math.abs(rref.matrix[0][2] - 1) < 1e-9);
  assert.ok(Math.abs(rref.matrix[1][2] - 2) < 1e-9);

  const reg = linearRegression([
    [1, 3],
    [2, 5],
    [3, 7]
  ]);
  assert.ok(Math.abs(reg.slope - 2) < 1e-9);
  assert.ok(Math.abs(reg.intercept - 1) < 1e-9);
  assert.ok(Math.abs(reg.r2 - 1) < 1e-9);
});

test("AI Graph Diagnostics catches every CalcMe-style plotting failure and generates 1-click fixes", () => {
  const vp = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };

  const complexOnly = diagnoseExpressionForPlot("sqrt(-x^2 - 1)", vp);
  assert.ok(complexOnly.some((d) => d.code === "COMPLEX_ONLY_DOMAIN" && d.fixAction?.type === "switch-complex"));

  const outX = diagnoseExpressionForPlot("sqrt(x - 50)", vp);
  const outXDiag = outX.find((d) => d.code === "DOMAIN_OUTSIDE_VIEWPORT_X");
  assert.ok(outXDiag && outXDiag.fixAction?.type === "auto-fit");

  const outY = diagnoseExpressionForPlot("x^2 + 500", vp);
  assert.ok(outY.some((d) => d.code === "OUTSIDE_VIEWPORT_Y" && d.fixAction?.type === "auto-fit"));

  const missingParams = diagnoseExpressionForPlot("a*x^2 + b*x + c", vp);
  const paramDiag = missingParams.find((d) => d.code === "UNDEFINED_PARAMS");
  assert.ok(paramDiag && paramDiag.fixAction?.type === "add-sliders");

  const asym = diagnoseExpressionForPlot("1/(x - 2)", vp);
  assert.ok(asym.some((d) => d.code === "ASYMPTOTES_OR_HOLES"));

  const degTrap = diagnoseExpressionForPlot("sin(x)", vp, {}, "deg");
  assert.ok(degTrap.some((d) => d.code === "TRIG_DEG_SCALE" && d.fixAction?.type === "switch-rad"));

  const impossible = diagnoseExpressionForPlot("x^2 + y^2 = -4", vp);
  assert.ok(impossible.some((d) => d.code === "IMPOSSIBLE_IMPLICIT"));
});

test("AI Step Checker detects Freshman's dream, lost roots, sign errors, chain rule omissions, and integral factors", () => {
  const fresh = checkSolutionSteps("algebra", "(x + 3)^2", "x^2 + 9");
  assert.equal(fresh.allValid, false);
  assert.equal(fresh.firstErrorIndex, 1);
  assert.ok(fresh.steps[1].diagnosis.includes("2·a·b"));

  const lostRoot = checkSolutionSteps("algebra", "x^2 = 9", "x = 3");
  assert.equal(lostRoot.allValid, false);
  assert.ok(lostRoot.steps[1].diagnosis.includes("-3"));

  const signErr = checkSolutionSteps("algebra", "2x + 4 = 10", "2x = 14\nx = 7");
  assert.equal(signErr.allValid, false);
  assert.equal(signErr.firstErrorIndex, 1);

  const validAlg = checkSolutionSteps("algebra", "2*(x + 3) - 4", "2*x + 6 - 4\n2*x + 2");
  assert.equal(validAlg.allValid, true);

  const chainErr = checkSolutionSteps("derivative", "sin(2*x)", "cos(2*x)");
  assert.equal(chainErr.allValid, false);
  assert.ok(chainErr.steps[0].diagnosis.includes("cadena"));
  assert.ok(chainErr.plotCompare !== undefined);

  const intFactorErr = checkSolutionSteps("integral", "cos(3*x)", "sin(3*x) + C");
  assert.equal(intFactorErr.allValid, false);
  assert.ok(intFactorErr.steps[0].diagnosis.includes("factor constante"));

  const intOk = checkSolutionSteps("integral", "cos(3*x)", "sin(3*x)/3 + C");
  assert.equal(intOk.allValid, true);
});
