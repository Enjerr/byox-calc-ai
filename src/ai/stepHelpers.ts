import type { AngleMode, ExprNode, StepCheckItem, StepCheckReport } from "../core/types.ts";
import { sanitizeMathInput } from "../core/sanitizer.ts";
import { MathParseError, astToString, parseExpression } from "../core/parser.ts";
import { evalReal } from "../core/evaluator.ts";
import { solveEquation } from "../core/cas.ts";

export const SAMPLE_XS = [-3.7, -2.3, -1.4, -0.7, -0.25, 0.35, 0.85, 1.6, 2.5, 3.8, 5.1];

export function cleanStepPrefix(line: string): string {
  return line
    .trim()
    .replace(/^(?:paso\s*\d+\s*[:.)\-]|step\s*\d+\s*[:.)\-]|\d+[.)]\s+)/i, "")
    .trim();
}

export function compareExprsNumerically(
  a: ExprNode,
  b: ExprNode,
  angleMode: AngleMode
): { equivalent: boolean; counterexample?: string; ratioConst?: number } {
  let matched = 0;
  let maxErr = 0;
  let badX: number | null = null;
  let badA = NaN;
  let badB = NaN;
  const ratios: number[] = [];

  for (const x of SAMPLE_XS) {
    const va = evalReal(a, { x }, angleMode).value;
    const vb = evalReal(b, { x }, angleMode).value;
    if (!Number.isFinite(va) || !Number.isFinite(vb)) continue;
    matched += 1;
    const diff = Math.abs(va - vb);
    if (diff > maxErr) {
      maxErr = diff;
    }
    if (diff > 1e-4 && badX === null) {
      badX = x;
      badA = va;
      badB = vb;
    }
    if (Math.abs(vb) > 1e-6) {
      ratios.push(va / vb);
    }
  }

  if (matched === 0) {
    return { equivalent: false, counterexample: "No hubo puntos comunes finitos para comparar ambas expresiones." };
  }

  if (maxErr <= 1e-4) {
    return { equivalent: true };
  }

  let ratioConst: number | undefined;
  if (ratios.length >= 4) {
    const r0 = ratios[0];
    if (ratios.every((r) => Math.abs(r - r0) < 1e-4)) {
      ratioConst = Number(r0.toPrecision(6));
    }
  }

  const cx = badX ?? SAMPLE_XS[0];
  return {
    equivalent: false,
    counterexample: `Con x = ${cx}: valor real = ${Number(badA.toPrecision(6))}, tu paso = ${Number(badB.toPrecision(6))}`,
    ratioConst
  };
}

export function diagnoseAlgebraicMisconception(
  prevRaw: string,
  curRaw: string,
  prevAst: ExprNode,
  curAst: ExprNode,
  angleMode: AngleMode
): {
  diagnosis: string;
  ruleHint: string;
} {
  if (/\)\s*\^\s*2/.test(prevRaw) && !/2\s*\*/.test(curRaw)) {
    const cmp = compareExprsNumerically(prevAst, curAst, angleMode);
    if (!cmp.equivalent) {
      return {
        diagnosis: "Probable error del binomio al cuadrado («Freshman's Dream»): falta el término cruzado 2·a·b.",
        ruleHint: "Recuerda: (a + b)² = a² + 2ab + b² y (a - b)² = a² - 2ab + b²."
      };
    }
  }

  if (/-\s*\(/.test(prevRaw)) {
    return {
      diagnosis: "Error al distribuir el signo negativo o factor frente a un paréntesis.",
      ruleHint: "El signo «-» delante de (a - b) cambia el signo de TODOS los términos dentro: -(a - b) = -a + b."
    };
  }

  if (/\^\s*\(/.test(prevRaw) || /\)\s*\^/.test(prevRaw)) {
    return {
      diagnosis: "Posible error en reglas de potencias.",
      ruleHint: "Potencia de potencia multiplica exponentes: (x^a)^b = x^(a·b), no x^(a+b)."
    };
  }

  if (/\bln\s*\(|\blog\s*\(/i.test(prevRaw)) {
    return {
      diagnosis: "Error en propiedades de logaritmos.",
      ruleHint: "El logaritmo de una suma NO es suma de logaritmos: ln(a + b) ≠ ln(a) + ln(b)."
    };
  }

  return {
    diagnosis: "Esta expresión no es algebraicamente equivalente al paso anterior.",
    ruleHint: "Revisa coeficientes, signos al agrupar términos o prioridades de paréntesis."
  };
}

export function checkAlgebraSteps(
  problemInput: string,
  userLines: string[],
  angleMode: AngleMode
): StepCheckReport {
  const steps: StepCheckItem[] = [];
  const cleanProb = cleanStepPrefix(problemInput);
  const allRaw: string[] = [];

  if (cleanProb) {
    allRaw.push(cleanProb);
    const firstUser = userLines[0] ? cleanStepPrefix(userLines[0]) : "";
    const probNorm = sanitizeMathInput(cleanProb).normalized;
    const firstNorm = firstUser ? sanitizeMathInput(firstUser).normalized : "";
    for (let i = firstNorm === probNorm ? 1 : 0; i < userLines.length; i += 1) {
      allRaw.push(cleanStepPrefix(userLines[i]));
    }
  } else {
    for (const l of userLines) allRaw.push(cleanStepPrefix(l));
  }

  if (allRaw.length === 0) {
    return {
      mode: "algebra",
      allValid: false,
      firstErrorIndex: 0,
      summary: "Introduce al menos un paso para analizar.",
      steps: []
    };
  }

  const parsed: Array<{ raw: string; normalized: string; ast: ExprNode | null; parseErr?: string }> = allRaw.map((raw) => {
    const san = sanitizeMathInput(raw);
    try {
      return { raw, normalized: san.normalized, ast: parseExpression(san.normalized) };
    } catch (err) {
      return {
        raw,
        normalized: san.normalized,
        ast: null,
        parseErr: err instanceof MathParseError ? err.details.message : String(err)
      };
    }
  });

  const first = parsed[0];
  if (!first.ast) {
    steps.push({
      index: 0,
      raw: first.raw,
      normalized: first.normalized,
      status: "error",
      diagnosis: `No se pudo leer el paso inicial: ${first.parseErr}`
    });
    return {
      mode: "algebra",
      allValid: false,
      firstErrorIndex: 0,
      summary: "Error de sintaxis en el paso inicial.",
      steps
    };
  }

  steps.push({
    index: 0,
    raw: first.raw,
    normalized: first.normalized,
    status: "start",
    diagnosis: "Expresión o ecuación de partida registrada."
  });

  let firstErrorIndex = -1;
  let lastValidIdx = 0;

  for (let i = 1; i < parsed.length; i += 1) {
    const cur = parsed[i];
    const prev = parsed[lastValidIdx];
    if (!cur.ast || !prev.ast) {
      if (firstErrorIndex === -1) firstErrorIndex = i;
      steps.push({
        index: i,
        raw: cur.raw,
        normalized: cur.normalized,
        status: "error",
        diagnosis: `Error de sintaxis: ${cur.parseErr ?? "revisa la fórmula"}`
      });
      continue;
    }

    if (prev.ast.type === "equation" && cur.ast.type === "equation") {
      const prevSol = solveEquation(prev.ast.left, prev.ast.right, "x", {}, angleMode);
      const curSol = solveEquation(cur.ast.left, cur.ast.right, "x", {}, angleMode);

      const missingRoots = prevSol.roots.filter((r) => !curSol.roots.some((cr) => Math.abs(cr - r) < 1e-3));
      const extraRoots = curSol.roots.filter((cr) => !prevSol.roots.some((r) => Math.abs(cr - r) < 1e-3));

      if (missingRoots.length === 0 && extraRoots.length === 0) {
        steps.push({
          index: i,
          raw: cur.raw,
          normalized: cur.normalized,
          status: "valid",
          diagnosis: "Paso válido: conserva exactamente el mismo conjunto de soluciones."
        });
        lastValidIdx = i;
      } else if (missingRoots.length > 0 && extraRoots.length === 0) {
        if (firstErrorIndex === -1) firstErrorIndex = i;
        const lostStr = missingRoots.map((r) => Number(r.toPrecision(5))).join(", ");
        steps.push({
          index: i,
          raw: cur.raw,
          normalized: cur.normalized,
          status: "error",
          diagnosis: `Se perdió una solución válida del paso anterior (raíz perdida: x = ${lostStr}).`,
          ruleHint: "Al despejar x² = k recuerda las dos soluciones x = ±√k; y nunca dividas ambos lados por una variable sin evaluar x = 0.",
          counterexample: `x = ${lostStr} cumple "${prev.normalized}" pero no "${cur.normalized}".`
        });
      } else {
        if (firstErrorIndex === -1) firstErrorIndex = i;
        const prevDiff: ExprNode = { type: "binary", op: "-", left: prev.ast.left, right: prev.ast.right };
        const signFlippedRhs: ExprNode = {
          type: "binary",
          op: "+",
          left: cur.ast.left,
          right: cur.ast.right
        };
        const rPrevText = prevSol.roots.map((r) => Number(r.toPrecision(5))).join(", ") || "ninguna en ℝ";
        const rCurText = curSol.roots.map((r) => Number(r.toPrecision(5))).join(", ") || "ninguna en ℝ";
        const isTransposition = cur.ast.left.type !== "number" && cur.ast.right.type === "number" && !compareExprsNumerically(prevDiff, signFlippedRhs, angleMode).equivalent;
        steps.push({
          index: i,
          raw: cur.raw,
          normalized: cur.normalized,
          status: "error",
          diagnosis: isTransposition
            ? "La ecuación cambió sus soluciones (posible error de signo o de operación al transponer términos)."
            : "La ecuación resultante no es equivalente a la del paso anterior.",
          ruleHint: "Al pasar un término sumando al otro lado del «=», debe cambiar de signo (+ ↔ -).",
          counterexample: `Soluciones anteriores: {${rPrevText}} ≠ Soluciones de este paso: {${rCurText}}`
        });
      }
      continue;
    }

    const cmp = compareExprsNumerically(prev.ast, cur.ast, angleMode);
    if (cmp.equivalent) {
      steps.push({
        index: i,
        raw: cur.raw,
        normalized: cur.normalized,
        status: "valid",
        diagnosis: "Transformación correcta: algebraicamente equivalente al paso anterior."
      });
      lastValidIdx = i;
    } else {
      if (firstErrorIndex === -1) firstErrorIndex = i;
      const mis = diagnoseAlgebraicMisconception(prev.raw, cur.raw, prev.ast, cur.ast, angleMode);
      steps.push({
        index: i,
        raw: cur.raw,
        normalized: cur.normalized,
        status: "error",
        diagnosis: mis.diagnosis,
        ruleHint: mis.ruleHint,
        counterexample: cmp.counterexample,
        expected: astToString(prev.ast)
      });
    }
  }

  const lastParsed = parsed[parsed.length - 1];
  const plotCompare =
    firstErrorIndex !== -1 && first.ast.type !== "equation" && lastParsed?.ast && lastParsed.ast.type !== "equation"
      ? {
          exprA: first.normalized,
          exprB: lastParsed.normalized,
          labelA: "Expresión original",
          labelB: "Tu resultado"
        }
      : undefined;

  return {
    mode: "algebra",
    allValid: firstErrorIndex === -1,
    firstErrorIndex,
    summary:
      firstErrorIndex === -1
        ? `¡Perfecto! Los ${steps.length - 1} pasos verificados son algebraicamente equivalentes.`
        : `Error detectado en el paso ${firstErrorIndex + 1}: ${steps[firstErrorIndex].diagnosis}`,
    steps,
    plotCompare
  };
}
