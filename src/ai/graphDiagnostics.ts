import type { AngleMode, DiagnosticItem, ExprNode, Viewport } from "../core/types.ts";
import { sanitizeMathInput } from "../core/sanitizer.ts";
import { MathParseError, astToString, collectVariables, parseExpression } from "../core/parser.ts";
import { evalComplex, evalReal } from "../core/evaluator.ts";

function buildFitViewport(xMin: number, xMax: number, ys: number[]): Viewport {
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = -10;
    hi = 10;
  }
  if (Math.abs(hi - lo) < 1e-4) {
    lo -= 5;
    hi += 5;
  } else {
    const pad = (hi - lo) * 0.15;
    lo -= pad;
    hi += pad;
  }
  return { xMin, xMax, yMin: Number(lo.toFixed(2)), yMax: Number(hi.toFixed(2)) };
}

function hasTrigFunction(node: ExprNode): boolean {
  if (node.type === "call") {
    if (["sin", "cos", "tan", "cot", "sec", "csc"].includes(node.callee)) return true;
    return node.args.some(hasTrigFunction);
  }
  if (node.type === "unary") return hasTrigFunction(node.arg);
  if (node.type === "binary" || node.type === "equation") return hasTrigFunction(node.left) || hasTrigFunction(node.right);
  return false;
}

export function diagnoseExpressionForPlot(
  rawInput: string,
  viewport: Viewport,
  params: Record<string, number> = {},
  angleMode: AngleMode = "rad"
): DiagnosticItem[] {
  const items: DiagnosticItem[] = [];
  const trimmed = rawInput.trim();
  if (!trimmed) {
    items.push({
      severity: "info",
      code: "EMPTY_INPUT",
      title: "Fórmula vacía",
      message: "Introduce una expresión, ecuación implícita, curva polar o comando CAS para analizar y graficar.",
      suggestion: "Prueba con: x^3 - 3x, x^2 + y^2 = 16 o sqrt(x - 50)"
    });
    return items;
  }

  const san = sanitizeMathInput(trimmed);
  if (san.repairs.length > 0) {
    items.push({
      severity: "info",
      code: "SANITIZER_REPAIRED",
      title: "Entrada normalizada automáticamente",
      message: `Interpretado como: ${san.normalized}`,
      suggestion: san.repairs.join(" · ")
    });
  }

  if (san.kind === "matrix" || san.kind === "command") {
    items.push({
      severity: "info",
      code: "COMMAND_MODE",
      title: san.kind === "matrix" ? "Expresión matricial detectada" : "Comando CAS detectado",
      message: `Esta entrada es una operación ${san.kind === "matrix" ? "de álgebra lineal" : "simbólica"} (${san.normalized}).`,
      suggestion: "Ejecútala desde la pestaña CAS Simbólico & Matrices para ver los pasos completos."
    });
    return items;
  }

  if (san.kind === "parametric" && san.paramExprs) {
    try {
      const astX = parseExpression(san.paramExprs[0]);
      const astY = parseExpression(san.paramExprs[1]);
      const vars = new Set([...collectVariables(astX), ...collectVariables(astY)]);
      vars.delete("t");
      const missing = Array.from(vars).filter((v) => params[v] === undefined);
      if (missing.length > 0) {
        items.push({
          severity: "error",
          code: "UNDEFINED_PARAMS",
          title: "Parámetros sin definir en curva paramétrica",
          message: `Faltan valores para: ${missing.join(", ")}.`,
          fixAction: { label: `Crear sliders (${missing.join(", ")})`, type: "add-sliders", payload: missing }
        });
        return items;
      }
      items.push({
        severity: "ok",
        code: "PLOT_OK",
        title: "Curva paramétrica válida",
        message: `Graficando (${astToString(astX)}, ${astToString(astY)}) respecto al parámetro t.`
      });
    } catch (err) {
      if (err instanceof MathParseError) {
        items.push({
          severity: "error",
          code: "SYNTAX_ERROR",
          title: "Error de sintaxis en curva paramétrica",
          message: err.details.message,
          suggestion: err.details.suggestion
        });
      }
    }
    return items;
  }

  const exprToParse = san.kind === "explicit" || san.kind === "polar" || san.kind === "surface3d" || san.kind === "vertical"
    ? (san.rhs ?? san.normalized)
    : san.normalized;

  let ast: ExprNode;
  try {
    ast = parseExpression(exprToParse);
  } catch (err) {
    if (err instanceof MathParseError) {
      items.push({
        severity: "error",
        code: "SYNTAX_ERROR",
        title: `Error de sintaxis (columna ${err.details.column})`,
        message: err.details.message,
        suggestion: err.details.suggestion ?? "Revisa paréntesis, multiplicaciones y nombres de funciones."
      });
    } else {
      items.push({
        severity: "error",
        code: "SYNTAX_ERROR",
        title: "No se pudo interpretar la fórmula",
        message: err instanceof Error ? err.message : String(err)
      });
    }
    return items;
  }

  const allowedVars = new Set<string>();
  if (san.kind === "explicit" || san.kind === "equation" || san.kind === "vertical") allowedVars.add("x");
  if (san.kind === "implicit" || san.kind === "surface3d") {
    allowedVars.add("x");
    allowedVars.add("y");
  }
  if (san.kind === "polar") allowedVars.add("theta");

  const vars = collectVariables(ast);
  const missing = vars.filter((v) => !allowedVars.has(v) && params[v] === undefined);
  if (missing.length > 0) {
    items.push({
      severity: "error",
      code: "UNDEFINED_PARAMS",
      title: `Falta definir: ${missing.join(", ")}`,
      message: `La fórmula contiene ${missing.length === 1 ? "el parámetro" : "los parámetros"} "${missing.join(", ")}" sin valor numérico asignado, por eso no se puede evaluar.`,
      suggestion: "Crea deslizadores interactivos para darles valor en tiempo real.",
      fixAction: {
        label: `Crear slider${missing.length > 1 ? "s" : ""} para ${missing.join(", ")}`,
        type: "add-sliders",
        payload: missing
      }
    });
    return items;
  }

  if (san.kind === "surface3d") {
    items.push({
      severity: "info",
      code: "SURFACE_3D_HINT",
      title: "Superficie 3D z = f(x, y) detectada",
      message: `La expresión depende de x e y (${astToString(ast)}). Para verla como superficie interactiva usa la vista 3D.`,
      fixAction: { label: "Abrir en Vista 3D", type: "switch-3d", payload: astToString(ast) }
    });
    return items;
  }

  if (san.kind === "implicit") {
    const diffNode: ExprNode = ast.type === "equation" ? { type: "binary", op: "-", left: ast.left, right: ast.right } : ast;
    let hasNeg = false;
    let hasPos = false;
    let minAbs = Infinity;
    let validGrid = 0;
    const gN = 28;
    for (let ix = 0; ix <= gN; ix += 1) {
      const x = viewport.xMin + ((viewport.xMax - viewport.xMin) * ix) / gN;
      for (let iy = 0; iy <= gN; iy += 1) {
        const y = viewport.yMin + ((viewport.yMax - viewport.yMin) * iy) / gN;
        const v = evalReal(diffNode, { ...params, x, y }, angleMode).value;
        if (!Number.isFinite(v)) continue;
        validGrid += 1;
        if (v < 0) hasNeg = true;
        if (v > 0) hasPos = true;
        if (Math.abs(v) < minAbs) minAbs = Math.abs(v);
      }
    }
    if (validGrid > 0 && !(hasNeg && hasPos) && minAbs > 1e-2) {
      let extNeg = false;
      let extPos = false;
      const extXs: number[] = [];
      const extYs: number[] = [];
      for (let ix = 0; ix <= 36; ix += 1) {
        const x = -40 + (80 * ix) / 36;
        for (let iy = 0; iy <= 36; iy += 1) {
          const y = -40 + (80 * iy) / 36;
          const v = evalReal(diffNode, { ...params, x, y }, angleMode).value;
          if (!Number.isFinite(v)) continue;
          if (v < 0) extNeg = true;
          if (v > 0) extPos = true;
          if (Math.abs(v) < 2) {
            extXs.push(x);
            extYs.push(y);
          }
        }
      }
      if (extNeg && extPos) {
        const fitXMin = extXs.length ? Math.min(...extXs) - 4 : -40;
        const fitXMax = extXs.length ? Math.max(...extXs) + 4 : 40;
        const fitYMin = extYs.length ? Math.min(...extYs) - 4 : -40;
        const fitYMax = extYs.length ? Math.max(...extYs) + 4 : 40;
        items.push({
          severity: "warning",
          code: "OUTSIDE_VIEWPORT",
          title: "La curva implícita está fuera del área visible",
          message: "No hay soluciones dentro de la ventana actual, pero sí existen en un rango mayor.",
          fixAction: {
            label: "Encuadrar curva implícita",
            type: "auto-fit",
            payload: { xMin: fitXMin, xMax: fitXMax, yMin: fitYMin, yMax: fitYMax }
          }
        });
      } else {
        items.push({
          severity: "error",
          code: "IMPOSSIBLE_IMPLICIT",
          title: "Ecuación sin soluciones reales en ℝ²",
          message: `No se puede dibujar porque F(x, y) = ${astToString(diffNode)} mantiene el mismo signo en todo el plano (|F| mín ≈ ${Number(minAbs.toPrecision(4))}).`,
          suggestion: "Comprueba si un término cuadrático igualado a un número negativo impide soluciones reales (p. ej. x² + y² = -4)."
        });
      }
      return items;
    }
    items.push({
      severity: "ok",
      code: "PLOT_OK",
      title: "Curva implícita graficable",
      message: "Se detectaron cambios de signo de F(x, y) dentro del área visible."
    });
    return items;
  }

  const probeVar = san.kind === "polar" ? "theta" : "x";
  const pStart = san.kind === "polar" ? 0 : viewport.xMin;
  const pEnd = san.kind === "polar" ? 2 * Math.PI : viewport.xMax;

  const evalTargetNode: ExprNode =
    ast.type === "equation" ? { type: "binary", op: "-", left: ast.left, right: ast.right } : ast;

  const nSamples = 200;
  const ys: number[] = [];
  const xsValid: number[] = [];
  const domainIssues = new Set<string>();
  const asymptoteXs: number[] = [];
  let prevX = pStart;
  let prevY = NaN;
  const ySpan = Math.max(1, viewport.yMax - viewport.yMin);

  for (let i = 0; i <= nSamples; i += 1) {
    const tVal = pStart + ((pEnd - pStart) * i) / nSamples;
    const res = evalReal(evalTargetNode, { ...params, [probeVar]: tVal }, angleMode);
    if (res.domainIssue) domainIssues.add(res.domainIssue);
    if (Number.isFinite(res.value)) {
      xsValid.push(tVal);
      ys.push(res.value);
      if (Number.isFinite(prevY) && Math.abs(res.value - prevY) > ySpan * 12 && prevY * res.value < 0) {
        asymptoteXs.push(Number(((prevX + tVal) / 2).toFixed(2)));
      }
      prevY = res.value;
    } else {
      prevY = NaN;
    }
    prevX = tVal;
  }

  if (ys.length === 0) {
    const extXs: number[] = [];
    const extYs: number[] = [];
    for (let i = 0; i <= 500; i += 1) {
      const xProbe = -250 + i;
      const res = evalReal(evalTargetNode, { ...params, [probeVar]: xProbe }, angleMode);
      if (Number.isFinite(res.value)) {
        extXs.push(xProbe);
        extYs.push(res.value);
      } else if (res.domainIssue) {
        domainIssues.add(res.domainIssue);
      }
    }

    if (extXs.length > 0 && san.kind !== "polar") {
      const domStart = Math.min(...extXs);
      const domEnd = Math.min(domStart + 30, Math.max(...extXs));
      const sliceYs = extYs.filter((_y, idx) => extXs[idx] >= domStart && extXs[idx] <= domEnd);
      const fit = buildFitViewport(domStart - 2, domEnd, sliceYs);
      items.push({
        severity: "warning",
        code: "DOMAIN_OUTSIDE_VIEWPORT_X",
        title: "Dominio real fuera de la ventana X actual",
        message: `En [${viewport.xMin}, ${viewport.xMax}] no hay puntos reales (${Array.from(domainIssues).join("; ") || "fuera de dominio"}), pero la función sí existe a partir de x ∈ [${domStart}, ${Math.max(...extXs)}].`,
        suggestion: "Encuadra el visor en el dominio real descubierto.",
        fixAction: {
          label: `Encuadrar en [${fit.xMin}, ${fit.xMax}]`,
          type: "auto-fit",
          payload: fit
        }
      });
      return items;
    }

    const complexSamples = [-2, -0.5, 0.5, 2].map((xVal) => evalComplex(evalTargetNode, { ...params, [probeVar]: xVal }, angleMode));
    const hasComplexValues = complexSamples.some((c) => Number.isFinite(c.re) && Number.isFinite(c.im) && Math.abs(c.im) > 1e-8);
    if (hasComplexValues) {
      items.push({
        severity: "error",
        code: "COMPLEX_ONLY_DOMAIN",
        title: "Sin dominio real: la expresión toma valores complejos ℂ",
        message: `No se puede graficar en el plano real porque todos los puntos devuelven un valor complejo (${Array.from(domainIssues).join("; ") || "argumento fuera de dominio real"}).`,
        suggestion: "Puedes visualizar |f(x)|, Re(f(x)) e Im(f(x)) activando el modo Complejo ℂ.",
        fixAction: { label: "Activar Modo Complejo ℂ", type: "switch-complex" }
      });
    } else {
      items.push({
        severity: "error",
        code: "EMPTY_DOMAIN",
        title: "Dominio indefinido en todo el rango evaluado",
        message: `Causa detectada: ${Array.from(domainIssues).join("; ") || "sin valores numéricos finitos"}.`,
        suggestion: "Revisa divisiones por cero o argumentos de raíces/logaritmos."
      });
    }
    return items;
  }

  const yDataMin = Math.min(...ys);
  const yDataMax = Math.max(...ys);

  if (san.kind !== "polar" && (yDataMin > viewport.yMax || yDataMax < viewport.yMin)) {
    const fit = buildFitViewport(viewport.xMin, viewport.xMax, ys);
    items.push({
      severity: "warning",
      code: "OUTSIDE_VIEWPORT_Y",
      title: "La curva cae fuera del eje Y visible",
      message: `La función sí se evalúa en X, pero sus valores están entre y = ${Number(yDataMin.toPrecision(5))} y y = ${Number(yDataMax.toPrecision(5))} (ventana Y actual: [${viewport.yMin}, ${viewport.yMax}]).`,
      fixAction: {
        label: `Ajustar eje Y a [${fit.yMin}, ${fit.yMax}]`,
        type: "auto-fit",
        payload: fit
      }
    });
  }

  if (asymptoteXs.length > 0 || domainIssues.size > 0) {
    const asymText = asymptoteXs.length > 0 ? `Posibles asíntotas verticales cerca de x ≈ ${asymptoteXs.slice(0, 3).join(", ")}. ` : "";
    const domText = domainIssues.size > 0 ? `Restricciones de dominio encontradas: ${Array.from(domainIssues).join("; ")}.` : "";
    items.push({
      severity: "info",
      code: "ASYMPTOTES_OR_HOLES",
      title: "Discontinuidades o restricciones de dominio detectadas",
      message: `${asymText}${domText}`.trim()
    });
  }

  if (angleMode === "deg" && hasTrigFunction(ast) && viewport.xMax - viewport.xMin <= 45) {
    items.push({
      severity: "warning",
      code: "TRIG_DEG_SCALE",
      title: "Modo Grados (DEG) en ventana X pequeña",
      message: "Con el ángulo en grados (DEG), sin(x) tarda 360 unidades en completar un ciclo y se verá casi recta en [-10, 10].",
      suggestion: "Cambia a Radianes (RAD) o amplía el eje X a [-360, 360].",
      fixAction: { label: "Cambiar a Radianes (RAD)", type: "switch-rad" }
    });
  }

  if (items.every((it) => it.severity === "info")) {
    items.push({
      severity: "ok",
      code: "PLOT_OK",
      title: "Gráfica lista",
      message: `${ys.length} puntos evaluados correctamente en [${Number(yDataMin.toPrecision(4))}, ${Number(yDataMax.toPrecision(4))}].`
    });
  }

  return items;
}
