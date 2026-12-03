import type { AngleMode, Complex, ExprNode, LimitResult, SolveResult } from "./types.ts";
import { astToString } from "./parser.ts";
import { evalReal, formatComplex } from "./evaluator.ts";
import { binNode, differentiate, hasVariable, isCleanNumber, numNode, simplifyAst } from "./cas-diff.ts";

export function solveEquation(
  lhs: ExprNode,
  rhs: ExprNode,
  variable = "x",
  env: Record<string, number> = {},
  angleMode: AngleMode = "rad"
): SolveResult {
  const diffNode = simplifyAst(binNode("-", lhs, rhs));
  const steps: string[] = [`Reescribimos la ecuación como f(${variable}) = ${astToString(diffNode)} = 0`];
  const f = (x: number) => evalReal(diffNode, { ...env, [variable]: x }, angleMode).value;

  const d1 = differentiate(diffNode, variable).derivative;
  const d2 = differentiate(d1, variable).derivative;
  const d3 = differentiate(d2, variable).derivative;
  const isPolyAtMost2 = !hasVariable(d3, variable) && evalReal(d3, env, angleMode).value === 0;

  if (isPolyAtMost2) {
    const c = f(0);
    const b = evalReal(d1, { ...env, [variable]: 0 }, angleMode).value;
    const a = evalReal(d2, { ...env, [variable]: 0 }, angleMode).value / 2;
    if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
      const fCheck = f(2.5) - (a * 6.25 + b * 2.5 + c);
      if (Math.abs(fCheck) < 1e-7) {
        if (Math.abs(a) < 1e-11) {
          if (Math.abs(b) < 1e-11) {
            return {
              roots: [],
              exactText: [Math.abs(c) < 1e-11 ? "Identidad (infinitas soluciones)" : "Sin solución"],
              steps
            };
          }
          const x = -c / b;
          steps.push(`Ecuación lineal ${Number(b.toPrecision(8))}·${variable} + ${Number(c.toPrecision(8))} = 0 → ${variable} = ${Number(x.toPrecision(8))}`);
          return { roots: [x], exactText: [String(Number(x.toPrecision(10)))], steps };
        }
        const disc = b * b - 4 * a * c;
        steps.push(`Ecuación cuadrática a=${Number(a.toPrecision(6))}, b=${Number(b.toPrecision(6))}, c=${Number(c.toPrecision(6))}, Δ = b² - 4ac = ${Number(disc.toPrecision(8))}`);
        if (disc > 1e-11) {
          const r1 = (-b - Math.sqrt(disc)) / (2 * a);
          const r2 = (-b + Math.sqrt(disc)) / (2 * a);
          const sorted = [r1, r2].sort((u, v) => u - v);
          return {
            roots: sorted,
            exactText: sorted.map((r) => String(Number(r.toPrecision(10)))),
            steps
          };
        }
        if (Math.abs(disc) <= 1e-11) {
          const r = -b / (2 * a);
          return { roots: [r], exactText: [`${Number(r.toPrecision(10))} (doble)`], steps };
        }
        const re = -b / (2 * a);
        const im = Math.sqrt(-disc) / Math.abs(2 * a);
        const c1: Complex = { re, im };
        const c2: Complex = { re, im: -im };
        steps.push("Δ < 0 → Raíces complejas conjugadas (no corta el eje X en ℝ)");
        return {
          roots: [],
          complexRoots: [c1, c2],
          exactText: [formatComplex(c1), formatComplex(c2)],
          steps
        };
      }
    }
  }

  const roots: number[] = [];
  const lo = -80;
  const hi = 80;
  const nSteps = 2400;
  const dx = (hi - lo) / nSteps;

  function addRoot(r: number): void {
    const val = f(r);
    if (!Number.isFinite(val) || Math.abs(val) > 1e-5) return;
    const clean = Math.abs(r) < 1e-10 ? 0 : r;
    if (!roots.some((prev) => Math.abs(prev - clean) < 1e-4)) {
      roots.push(clean);
    }
  }

  function refineRoot(a0: number, b0: number): number | null {
    let a = a0;
    let b = b0;
    let fa = f(a);
    let fb = f(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
    for (let iter = 0; iter < 50; iter += 1) {
      const m = (a + b) / 2;
      const fm = f(m);
      if (!Number.isFinite(fm)) return null;
      if (Math.abs(fm) < 1e-11 || Math.abs(b - a) < 1e-11) return m;
      if (fa * fm <= 0) {
        b = m;
        fb = fm;
      } else {
        a = m;
        fa = fm;
      }
    }
    return (a + b) / 2;
  }

  let prevX = lo;
  let prevY = f(prevX);
  for (let i = 1; i <= nSteps; i += 1) {
    const x = lo + i * dx;
    const y = f(x);
    if (Number.isFinite(prevY) && Math.abs(prevY) < 1e-9) {
      addRoot(prevX);
    }
    if (Number.isFinite(prevY) && Number.isFinite(y) && prevY * y < 0) {
      if (Math.abs(prevY - y) < 1e4) {
        const root = refineRoot(prevX, x);
        if (root !== null) addRoot(root);
      }
    }
    prevX = x;
    prevY = y;
  }

  roots.sort((u, v) => u - v);
  steps.push(
    roots.length > 0
      ? `Búsqueda numérica en [-80, 80] encontró ${roots.length} raíz/raíces reales verificadas`
      : "No se encontraron raíces reales en [-80, 80]"
  );
  return {
    roots,
    exactText: roots.map((r) => String(Number(r.toPrecision(8)))),
    steps
  };
}

export function computeLimit(
  node: ExprNode,
  variable: string,
  target: number,
  env: Record<string, number> = {},
  angleMode: AngleMode = "rad"
): LimitResult {
  const f = (x: number) => evalReal(node, { ...env, [variable]: x }, angleMode).value;

  if (!Number.isFinite(target)) {
    const sign = target > 0 ? 1 : -1;
    const vals = [1e2, 1e3, 1e4, 1e5].map((m) => f(sign * m));
    const last = vals[vals.length - 1];
    const prev = vals[vals.length - 2];
    if (vals.every(Number.isFinite) && Math.abs(last - prev) < 1e-3) {
      const rounded = Math.abs(last) < 1e-8 ? 0 : Number(last.toPrecision(7));
      return {
        exists: true,
        value: rounded,
        leftLimit: rounded,
        rightLimit: rounded,
        classification: "finite",
        explanation: `Cuando ${variable} → ${sign > 0 ? "+∞" : "-∞"}, la función tiende al valor finito ${rounded}.`
      };
    }
    return {
      exists: false,
      value: null,
      leftLimit: null,
      rightLimit: null,
      classification: "infinite",
      explanation: `Cuando ${variable} → ${sign > 0 ? "+∞" : "-∞"}, la función no converge a un valor finito.`
    };
  }

  const deltas = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6];
  const leftVals = deltas.map((d) => f(target - d));
  const rightVals = deltas.map((d) => f(target + d));
  const lLast = leftVals[leftVals.length - 1];
  const rLast = rightVals[rightVals.length - 1];
  const lPrev = leftVals[leftVals.length - 2];
  const rPrev = rightVals[rightVals.length - 2];
  const direct = f(target);

  const leftConverges = Number.isFinite(lLast) && Number.isFinite(lPrev) && Math.abs(lLast - lPrev) < 1e-2 && Math.abs(lLast) < 1e5;
  const rightConverges = Number.isFinite(rLast) && Number.isFinite(rPrev) && Math.abs(rLast - rPrev) < 1e-2 && Math.abs(rLast) < 1e5;

  if (!leftConverges && !rightConverges) {
    if (Number.isFinite(lLast) && Math.abs(lLast) > 1e4) {
      return {
        exists: false,
        value: null,
        leftLimit: lLast > 0 ? Infinity : -Infinity,
        rightLimit: rLast > 0 ? Infinity : -Infinity,
        classification: "asymptote",
        explanation: `Asíntota vertical en ${variable} = ${target}: los límites laterales crecen sin cota (±∞).`
      };
    }
    return {
      exists: false,
      value: null,
      leftLimit: null,
      rightLimit: null,
      classification: "oscillating",
      explanation: `El límite en ${variable} = ${target} no existe o la función oscila/sale del dominio.`
    };
  }

  const leftVal = leftConverges ? Number(lLast.toPrecision(7)) : null;
  const rightVal = rightConverges ? Number(rLast.toPrecision(7)) : null;

  if (leftVal !== null && rightVal !== null && Math.abs(leftVal - rightVal) <= 1e-3) {
    const avg = Math.abs((leftVal + rightVal) / 2) < 1e-7 ? 0 : Number(((leftVal + rightVal) / 2).toPrecision(7));
    const isRemovable = !Number.isFinite(direct);
    return {
      exists: true,
      value: avg,
      leftLimit: leftVal,
      rightLimit: rightVal,
      classification: isRemovable ? "removable" : "finite",
      explanation: isRemovable
        ? `Discontinuidad evitable en ${variable} = ${target} (0/0): f(${target}) no está definida, pero el límite existe y vale ${avg}.`
        : `El límite existe y vale ${avg} (límites laterales coinciden).`
    };
  }

  return {
    exists: false,
    value: null,
    leftLimit: leftVal,
    rightLimit: rightVal,
    classification: "jump",
    explanation: `Discontinuidad de salto en ${variable} = ${target}: L⁻ = ${leftVal ?? "undef"} ≠ L⁺ = ${rightVal ?? "undef"}.`
  };
}

export function taylorSeries(
  node: ExprNode,
  variable = "x",
  center = 0,
  order = 4,
  angleMode: AngleMode = "rad"
): { polynomial: ExprNode; terms: string[] } {
  const safeOrder = Math.max(0, Math.min(8, Math.round(order)));
  let cur = node;
  let fact = 1;
  let poly: ExprNode = numNode(0);
  const terms: string[] = [];

  for (let k = 0; k <= safeOrder; k += 1) {
    if (k > 0) fact *= k;
    const derivVal = evalReal(cur, { [variable]: center }, angleMode).value;
    if (Number.isFinite(derivVal) && Math.abs(derivVal) > 1e-10) {
      const coeff = derivVal / fact;
      const cleanCoeff = isCleanNumber(coeff) ? coeff : Number(coeff.toPrecision(6));
      const base = center === 0 ? { type: "symbol" as const, name: variable } : binNode("-", { type: "symbol", name: variable }, numNode(center));
      let term: ExprNode;
      if (k === 0) term = numNode(cleanCoeff);
      else if (k === 1) term = binNode("*", numNode(cleanCoeff), base);
      else term = binNode("*", numNode(cleanCoeff), binNode("^", base, numNode(k)));
      poly = simplifyAst(binNode("+", poly, term));
      terms.push(astToString(simplifyAst(term)));
    }
    if (k < safeOrder) {
      cur = differentiate(cur, variable).derivative;
    }
  }
  return { polynomial: poly, terms };
}
