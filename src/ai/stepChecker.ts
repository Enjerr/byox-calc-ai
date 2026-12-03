import type { AngleMode, ExprNode, StepCheckItem, StepCheckReport } from "../core/types.ts";
import { sanitizeMathInput } from "../core/sanitizer.ts";
import { MathParseError, astToString, parseExpression } from "../core/parser.ts";
import { evalReal } from "../core/evaluator.ts";
import { differentiate, integrateSymbolic } from "../core/cas.ts";
import { SAMPLE_XS, checkAlgebraSteps, cleanStepPrefix, compareExprsNumerically } from "./stepHelpers.ts";

function checkDerivativeSteps(
  problemInput: string,
  userLines: string[],
  angleMode: AngleMode
): StepCheckReport {
  const sanProb = sanitizeMathInput(cleanStepPrefix(problemInput));
  let probAst: ExprNode;
  try {
    probAst = parseExpression(sanProb.rhs ?? sanProb.normalized);
  } catch (err) {
    return {
      mode: "derivative",
      allValid: false,
      firstErrorIndex: 0,
      summary: `No se pudo interpretar la función a derivar: ${err instanceof Error ? err.message : String(err)}`,
      steps: []
    };
  }

  const { derivative: trueDeriv, steps: ruleTrace } = differentiate(probAst, "x");
  const expectedStr = astToString(trueDeriv);
  const steps: StepCheckItem[] = [];
  let firstErrorIndex = -1;

  for (let i = 0; i < userLines.length; i += 1) {
    const raw = cleanStepPrefix(userLines[i]);
    const san = sanitizeMathInput(raw);
    let ast: ExprNode;
    try {
      ast = parseExpression(san.rhs ?? san.normalized);
    } catch (err) {
      if (firstErrorIndex === -1) firstErrorIndex = i;
      steps.push({
        index: i,
        raw,
        normalized: san.normalized,
        status: "error",
        diagnosis: `Error de sintaxis: ${err instanceof MathParseError ? err.details.message : String(err)}`
      });
      continue;
    }

    const cmp = compareExprsNumerically(trueDeriv, ast, angleMode);
    if (cmp.equivalent) {
      steps.push({
        index: i,
        raw,
        normalized: san.normalized,
        status: "valid",
        diagnosis: `Derivada correcta: coincide exactamente con d/dx[${sanProb.rhs ?? sanProb.normalized}] = ${expectedStr}.`,
        expected: expectedStr
      });
    } else {
      if (firstErrorIndex === -1) firstErrorIndex = i;
      let diagnosis = `Tu derivada no coincide con la derivada exacta (${expectedStr}).`;
      let ruleHint = ruleTrace[0] ?? "Revisa las reglas de derivación aplicadas.";

      if (cmp.ratioConst !== undefined) {
        if (Math.abs(cmp.ratioConst + 1) < 1e-4) {
          diagnosis = "Signo invertido en la derivada (falta o sobra un signo «-»).";
          ruleHint = "Comprueba los signos de derivadas trigonométricas (d/dx[cos(x)] = -sin(x)) o regla del cociente.";
        } else {
          diagnosis = `Olvidaste aplicar la regla de la cadena (falta el factor constante ${cmp.ratioConst} de la derivada interna).`;
          ruleHint = `Por regla de la cadena, d/dx[f(g(x))] = f'(g(x)) · g'(x). Aquí falta multiplicar por ${cmp.ratioConst}.`;
        }
      } else {
        const dynamicRatios = SAMPLE_XS.slice(2, 7).map((x) => {
          const t = evalReal(trueDeriv, { x }, angleMode).value;
          const u = evalReal(ast, { x }, angleMode).value;
          return Number.isFinite(t) && Number.isFinite(u) && Math.abs(u) > 1e-5 ? t / u : NaN;
        });
        if (dynamicRatios.every(Number.isFinite)) {
          const isLinearInX = Math.abs((dynamicRatios[2] - dynamicRatios[1]) / (SAMPLE_XS[4] - SAMPLE_XS[3]) - (dynamicRatios[3] - dynamicRatios[2]) / (SAMPLE_XS[5] - SAMPLE_XS[4])) < 1e-2;
          if (isLinearInX) {
            diagnosis = "Olvidaste multiplicar por la derivada del argumento interior (regla de la cadena).";
            ruleHint = "La razón entre la derivada real y tu resultado varía linealmente con x (es g'(x)).";
          }
        }
      }

      steps.push({
        index: i,
        raw,
        normalized: san.normalized,
        status: "error",
        diagnosis,
        ruleHint,
        counterexample: cmp.counterexample,
        expected: expectedStr
      });
    }
  }

  const lastUser = userLines[userLines.length - 1];
  const lastNorm = lastUser ? sanitizeMathInput(cleanStepPrefix(lastUser)).normalized : "";

  return {
    mode: "derivative",
    allValid: firstErrorIndex === -1 && steps.length > 0,
    firstErrorIndex,
    summary:
      firstErrorIndex === -1
        ? `¡Correcto! La derivada coincide con ${expectedStr}.`
        : `Tu derivada difiere de la exacta (${expectedStr}).`,
    steps,
    plotCompare: lastNorm
      ? {
          exprA: expectedStr,
          exprB: lastNorm,
          labelA: `Derivada real: ${expectedStr}`,
          labelB: `Tu derivada: ${lastNorm}`
        }
      : undefined
  };
}

function checkIntegralSteps(
  problemInput: string,
  userLines: string[],
  angleMode: AngleMode
): StepCheckReport {
  const sanProb = sanitizeMathInput(cleanStepPrefix(problemInput));
  let integrandAst: ExprNode;
  try {
    integrandAst = parseExpression(sanProb.rhs ?? sanProb.normalized);
  } catch (err) {
    return {
      mode: "integral",
      allValid: false,
      firstErrorIndex: 0,
      summary: `No se pudo interpretar el integrando: ${err instanceof Error ? err.message : String(err)}`,
      steps: []
    };
  }

  const sym = integrateSymbolic(integrandAst, "x");
  const expectedStr = sym.antiderivative ? `${astToString(sym.antiderivative)} + C` : undefined;
  const steps: StepCheckItem[] = [];
  let firstErrorIndex = -1;

  for (let i = 0; i < userLines.length; i += 1) {
    const raw = cleanStepPrefix(userLines[i]);
    const hasConstantC = /\+\s*[ck]\s*$/i.test(raw);
    const withoutC = raw.replace(/\+\s*[ck]\s*$/i, "").trim();
    const san = sanitizeMathInput(withoutC);

    let propAst: ExprNode;
    try {
      propAst = parseExpression(san.rhs ?? san.normalized);
    } catch (err) {
      if (firstErrorIndex === -1) firstErrorIndex = i;
      steps.push({
        index: i,
        raw,
        normalized: san.normalized,
        status: "error",
        diagnosis: `Error de sintaxis en tu primitiva: ${err instanceof MathParseError ? err.details.message : String(err)}`
      });
      continue;
    }

    const userDeriv = differentiate(propAst, "x").derivative;
    const cmp = compareExprsNumerically(integrandAst, userDeriv, angleMode);

    if (cmp.equivalent) {
      steps.push({
        index: i,
        raw,
        normalized: san.normalized,
        status: "valid",
        diagnosis: `Integral correcta: al derivar tu primitiva se recupera exactamente ${astToString(integrandAst)}.`,
        ruleHint: hasConstantC ? undefined : "Consejo: recuerda añadir «+ C» al tratarse de una integral indefinida.",
        expected: expectedStr
      });
    } else {
      if (firstErrorIndex === -1) firstErrorIndex = i;
      let diagnosis = `Al derivar tu propuesta sale ${astToString(userDeriv)}, que no coincide con el integrando ${astToString(integrandAst)}.`;
      let ruleHint = "Verifica sustituciones, signos y factores constantes dividiendo entre la derivada interna.";

      if (cmp.ratioConst !== undefined) {
        if (Math.abs(cmp.ratioConst + 1) < 1e-4) {
          diagnosis = "Signo invertido en la primitiva.";
          ruleHint = "Recuerda: ∫ sin(x)dx = -cos(x) + C y ∫ cos(x)dx = sin(x) + C.";
        } else {
          const factor = Number((1 / cmp.ratioConst).toPrecision(6));
          diagnosis = `Error de factor constante al integrar: al derivar tu respuesta resulta ${factor} veces el integrando.`;
          ruleHint = `Falta compensar el factor multiplicando tu resultado por ${Number(cmp.ratioConst.toPrecision(6))} (por ejemplo ∫ cos(kx)dx = sin(kx)/k).`;
        }
      }

      steps.push({
        index: i,
        raw,
        normalized: san.normalized,
        status: "error",
        diagnosis,
        ruleHint,
        counterexample: cmp.counterexample,
        expected: expectedStr
      });
    }
  }

  const lastRaw = userLines[userLines.length - 1] ?? "";
  const lastWithoutC = cleanStepPrefix(lastRaw).replace(/\+\s*[ck]\s*$/i, "").trim();
  let plotCompare: StepCheckReport["plotCompare"];
  if (lastWithoutC) {
    try {
      const lastSan = sanitizeMathInput(lastWithoutC);
      const lastDeriv = differentiate(parseExpression(lastSan.rhs ?? lastSan.normalized), "x").derivative;
      plotCompare = {
        exprA: sanProb.rhs ?? sanProb.normalized,
        exprB: astToString(lastDeriv),
        labelA: `Integrando f(x): ${sanProb.rhs ?? sanProb.normalized}`,
        labelB: `Derivada de tu integral F'(x): ${astToString(lastDeriv)}`
      };
    } catch {
      plotCompare = undefined;
    }
  }

  return {
    mode: "integral",
    allValid: firstErrorIndex === -1 && steps.length > 0,
    firstErrorIndex,
    summary:
      firstErrorIndex === -1
        ? "¡Integral verificada correctamente por derivación inversa!"
        : `Tu antiderivada no recupera el integrando ${astToString(integrandAst)} al derivarla.`,
    steps,
    plotCompare
  };
}

export function checkSolutionSteps(
  mode: "algebra" | "derivative" | "integral",
  problemInput: string,
  rawStepsText: string | string[],
  angleMode: AngleMode = "rad"
): StepCheckReport {
  const userLines = (Array.isArray(rawStepsText) ? rawStepsText : rawStepsText.split(/\r?\n/))
    .map((l) => l.trim())
    .filter(Boolean);

  if (mode === "derivative") {
    return checkDerivativeSteps(problemInput, userLines, angleMode);
  }
  if (mode === "integral") {
    return checkIntegralSteps(problemInput, userLines, angleMode);
  }
  return checkAlgebraSteps(problemInput, userLines, angleMode);
}
