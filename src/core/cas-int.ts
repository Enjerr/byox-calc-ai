import type { AngleMode, ExprNode, IntegrateResult } from "./types.ts";
import { astToString } from "./parser.ts";
import { evalReal } from "./evaluator.ts";
import { binNode, callNode, hasVariable, numNode, simplifyAst, unNode } from "./cas-diff.ts";

export function extractLinear(node: ExprNode, variable: string): { a: number; b: number } | null {
  const s = simplifyAst(node);
  if (!hasVariable(s, variable)) {
    const val = evalReal(s, {}).value;
    return Number.isFinite(val) ? { a: 0, b: val } : null;
  }
  if (s.type === "symbol" && s.name === variable) return { a: 1, b: 0 };
  if (s.type === "unary" && s.op === "-") {
    const inner = extractLinear(s.arg, variable);
    return inner ? { a: -inner.a, b: -inner.b } : null;
  }
  if (s.type === "binary") {
    if (s.op === "+" || s.op === "-") {
      const l = extractLinear(s.left, variable);
      const r = extractLinear(s.right, variable);
      if (!l || !r) return null;
      return s.op === "+" ? { a: l.a + r.a, b: l.b + r.b } : { a: l.a - r.a, b: l.b - r.b };
    }
    if (s.op === "*") {
      if (!hasVariable(s.left, variable)) {
        const c = evalReal(s.left, {}).value;
        const r = extractLinear(s.right, variable);
        return Number.isFinite(c) && r ? { a: c * r.a, b: c * r.b } : null;
      }
      if (!hasVariable(s.right, variable)) {
        const c = evalReal(s.right, {}).value;
        const l = extractLinear(s.left, variable);
        return Number.isFinite(c) && l ? { a: c * l.a, b: c * l.b } : null;
      }
    }
    if (s.op === "/" && !hasVariable(s.right, variable)) {
      const c = evalReal(s.right, {}).value;
      const l = extractLinear(s.left, variable);
      return Number.isFinite(c) && c !== 0 && l ? { a: l.a / c, b: l.b / c } : null;
    }
  }
  return null;
}

export function integrateSymbolic(node: ExprNode, variable = "x"): IntegrateResult {
  const steps: string[] = [];

  function integ(n: ExprNode): ExprNode | null {
    const s = simplifyAst(n);
    if (!hasVariable(s, variable)) {
      steps.push(`Integral de constante ${astToString(s)} → ${astToString(s)}·${variable}`);
      return binNode("*", s, { type: "symbol", name: variable });
    }
    if (s.type === "symbol" && s.name === variable) {
      steps.push(`Regla de potencia en ${variable}: ${variable}^2 / 2`);
      return binNode("/", binNode("^", s, numNode(2)), numNode(2));
    }
    if (s.type === "unary" && s.op === "-") {
      const inner = integ(s.arg);
      return inner ? unNode("-", inner) : null;
    }
    if (s.type === "binary") {
      if (s.op === "+" || s.op === "-") {
        const il = integ(s.left);
        const ir = integ(s.right);
        if (!il || !ir) return null;
        return binNode(s.op, il, ir);
      }
      if (s.op === "*") {
        if (!hasVariable(s.left, variable)) {
          const ir = integ(s.right);
          return ir ? binNode("*", s.left, ir) : null;
        }
        if (!hasVariable(s.right, variable)) {
          const il = integ(s.left);
          return il ? binNode("*", s.right, il) : null;
        }
      }
      if (s.op === "/") {
        if (!hasVariable(s.right, variable)) {
          const il = integ(s.left);
          return il ? binNode("/", il, s.right) : null;
        }
        if (!hasVariable(s.left, variable)) {
          const c = s.left;
          const lin = extractLinear(s.right, variable);
          if (lin && lin.a !== 0) {
            steps.push(`Logarítmica: ∫ ${astToString(c)}/(${lin.a}${variable}+${lin.b}) d${variable}`);
            return binNode("/", binNode("*", c, callNode("ln", [callNode("abs", [s.right])])), numNode(lin.a));
          }
          if (s.right.type === "binary" && s.right.op === "^" && s.right.left.type === "symbol" && s.right.left.name === variable && s.right.right.type === "number") {
            const p = s.right.right.value;
            if (p === 1) return binNode("*", c, callNode("ln", [callNode("abs", [s.right.left])]));
            const newExp = 1 - p;
            return binNode("/", binNode("*", c, binNode("^", s.right.left, numNode(newExp))), numNode(newExp));
          }
          if (
            s.right.type === "binary" &&
            s.right.op === "+" &&
            ((s.right.left.type === "number" && s.right.left.value === 1 && s.right.right.type === "binary" && s.right.right.op === "^" && s.right.right.left.type === "symbol" && s.right.right.left.name === variable && s.right.right.right.type === "number" && s.right.right.right.value === 2) ||
              (s.right.right.type === "number" && s.right.right.value === 1 && s.right.left.type === "binary" && s.right.left.op === "^" && s.right.left.left.type === "symbol" && s.right.left.left.name === variable && s.right.left.right.type === "number" && s.right.left.right.value === 2))
          ) {
            steps.push(`Arcotangente: ∫ ${astToString(c)}/(1+${variable}^2) d${variable} = ${astToString(c)}·atan(${variable})`);
            return binNode("*", c, callNode("atan", [{ type: "symbol", name: variable }]));
          }
        }
      }
      if (s.op === "^") {
        if (s.left.type === "symbol" && s.left.name === variable && !hasVariable(s.right, variable)) {
          if (s.right.type === "number" && s.right.value === -1) {
            steps.push(`Caso n = -1: ∫ ${variable}^(-1) d${variable} = ln(|${variable}|)`);
            return callNode("ln", [callNode("abs", [s.left])]);
          }
          const newExp = simplifyAst(binNode("+", s.right, numNode(1)));
          steps.push(`Regla de potencia: ∫ ${variable}^n d${variable} = ${variable}^(n+1)/(n+1)`);
          return binNode("/", binNode("^", s.left, newExp), newExp);
        }
        if (s.left.type === "symbol" && s.left.name.toLowerCase() === "e") {
          const lin = extractLinear(s.right, variable);
          if (lin && lin.a !== 0) {
            steps.push(`Exponencial lineal: ∫ e^(${astToString(s.right)}) d${variable}`);
            return binNode("/", s, numNode(lin.a));
          }
        }
        if (!hasVariable(s.left, variable) && s.right.type === "symbol" && s.right.name === variable) {
          steps.push(`Exponencial a^${variable} → a^${variable} / ln(a)`);
          return binNode("/", s, callNode("ln", [s.left]));
        }
      }
    }
    if (s.type === "call") {
      const lin = extractLinear(s.args[0], variable);
      if (lin && lin.a !== 0) {
        if (s.callee === "sin") {
          steps.push(`∫ sin(${astToString(s.args[0])}) d${variable} = -cos(${astToString(s.args[0])})/${lin.a}`);
          return binNode("/", unNode("-", callNode("cos", [s.args[0]])), numNode(lin.a));
        }
        if (s.callee === "cos") {
          steps.push(`∫ cos(${astToString(s.args[0])}) d${variable} = sin(${astToString(s.args[0])})/${lin.a}`);
          return binNode("/", callNode("sin", [s.args[0]]), numNode(lin.a));
        }
        if (s.callee === "exp") {
          steps.push(`∫ exp(${astToString(s.args[0])}) d${variable} = exp(${astToString(s.args[0])})/${lin.a}`);
          return binNode("/", callNode("exp", [s.args[0]]), numNode(lin.a));
        }
      }
    }
    return null;
  }

  const res = integ(node);
  return {
    antiderivative: res ? simplifyAst(res) : null,
    steps
  };
}

function simpsonSegment(
  f: (x: number) => number,
  a: number,
  b: number,
  fa: number,
  fm: number,
  fb: number,
  whole: number,
  tol: number,
  depth: number
): number {
  const m = (a + b) / 2;
  const lm = (a + m) / 2;
  const rm = (m + b) / 2;
  const flm = f(lm);
  const frm = f(rm);
  if (!Number.isFinite(flm) || !Number.isFinite(frm)) return NaN;
  const left = ((m - a) / 6) * (fa + 4 * flm + fm);
  const right = ((b - m) / 6) * (fm + 4 * frm + fb);
  const delta = left + right - whole;
  if (depth <= 0 || Math.abs(delta) <= 15 * tol) {
    return left + right + delta / 15;
  }
  return (
    simpsonSegment(f, a, m, fa, flm, fm, left, tol / 2, depth - 1) +
    simpsonSegment(f, m, b, fm, frm, fb, right, tol / 2, depth - 1)
  );
}

export function integrateNumeric(
  node: ExprNode,
  variable: string,
  a: number,
  b: number,
  env: Record<string, number> = {},
  angleMode: AngleMode = "rad"
): { value: number; warning?: string } {
  if (a === b) return { value: 0 };
  const sign = a > b ? -1 : 1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const f = (x: number) => evalReal(node, { ...env, [variable]: x }, angleMode).value;

  const chunks = 16;
  const h = (hi - lo) / chunks;
  let total = 0;
  for (let i = 0; i < chunks; i += 1) {
    const x0 = lo + i * h + (i === 0 ? 1e-9 * h : 0);
    const x1 = lo + (i + 1) * h - (i === chunks - 1 ? 1e-9 * h : 0);
    const m = (x0 + x1) / 2;
    const f0 = f(x0);
    const fm = f(m);
    const f1 = f(x1);
    if (!Number.isFinite(f0) || !Number.isFinite(fm) || !Number.isFinite(f1)) {
      return { value: NaN, warning: "Singularidad o dominio indefinido dentro del intervalo de integración" };
    }
    const whole = ((x1 - x0) / 6) * (f0 + 4 * fm + f1);
    const part = simpsonSegment(f, x0, x1, f0, fm, f1, whole, 1e-7, 10);
    if (!Number.isFinite(part)) {
      return { value: NaN, warning: "La integral diverge o encuentra una discontinuidad en [a, b]" };
    }
    total += part;
  }
  return { value: sign * total };
}
