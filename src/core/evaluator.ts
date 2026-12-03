import type { AngleMode, Complex, EvalResult, ExprNode } from "./types.ts";

function toRadians(val: number, mode: AngleMode): number {
  return mode === "deg" ? (val * Math.PI) / 180 : val;
}

function fromRadians(val: number, mode: AngleMode): number {
  return mode === "deg" ? (val * 180) / Math.PI : val;
}

function evalGammaFactorial(n: number): number {
  if (n < 0 || !Number.isInteger(n) || n > 170) return NaN;
  let res = 1;
  for (let k = 2; k <= n; k += 1) res *= k;
  return res;
}

function evalGcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export function evalReal(
  node: ExprNode,
  env: Record<string, number> = {},
  angleMode: AngleMode = "rad"
): EvalResult {
  switch (node.type) {
    case "number":
      return { value: node.value };
    case "symbol": {
      const low = node.name.toLowerCase();
      if (low === "pi") return { value: Math.PI };
      if (low === "tau") return { value: 2 * Math.PI };
      if (low === "e") return { value: Math.E };
      if (low === "inf" || low === "infinity") return { value: Infinity };
      if (low === "i") return { value: NaN, domainIssue: "Unidad imaginaria i (solo definida en modo Complejo ℂ)" };
      if (Object.prototype.hasOwnProperty.call(env, node.name)) {
        return { value: env[node.name] };
      }
      if (Object.prototype.hasOwnProperty.call(env, low)) {
        return { value: env[low] };
      }
      return { value: NaN, domainIssue: `Variable o parámetro no definido: "${node.name}"` };
    }
    case "unary": {
      const inner = evalReal(node.arg, env, angleMode);
      if (!Number.isFinite(inner.value) && node.op !== "+" && node.op !== "-") {
        return inner;
      }
      if (node.op === "+") return inner;
      if (node.op === "-") return { value: -inner.value, domainIssue: inner.domainIssue };
      const fact = evalGammaFactorial(inner.value);
      return Number.isNaN(fact)
        ? { value: NaN, domainIssue: "El factorial solo acepta enteros entre 0 y 170" }
        : { value: fact };
    }
    case "binary": {
      const l = evalReal(node.left, env, angleMode);
      if (Number.isNaN(l.value)) return l;
      const r = evalReal(node.right, env, angleMode);
      if (Number.isNaN(r.value)) return r;
      switch (node.op) {
        case "+":
          return { value: l.value + r.value };
        case "-":
          return { value: l.value - r.value };
        case "*":
          return { value: l.value * r.value };
        case "/":
          if (r.value === 0) {
            return { value: NaN, domainIssue: "División por cero" };
          }
          return { value: l.value / r.value };
        case "^": {
          if (l.value === 0 && r.value < 0) {
            return { value: NaN, domainIssue: "Cero elevado a exponente negativo (división por cero)" };
          }
          if (l.value < 0 && !Number.isInteger(r.value)) {
            return { value: NaN, domainIssue: "Base negativa con exponente fraccionario/irracional en ℝ" };
          }
          const pow = Math.pow(l.value, r.value);
          if (!Number.isFinite(pow)) {
            return { value: NaN, domainIssue: "Desbordamiento numérico (resultado infinito)" };
          }
          return { value: pow };
        }
      }
      break;
    }
    case "equation": {
      const l = evalReal(node.left, env, angleMode);
      if (Number.isNaN(l.value)) return l;
      const r = evalReal(node.right, env, angleMode);
      if (Number.isNaN(r.value)) return r;
      return { value: l.value - r.value };
    }
    case "call": {
      const vals: number[] = [];
      for (const arg of node.args) {
        const res = evalReal(arg, env, angleMode);
        if (Number.isNaN(res.value)) return res;
        vals.push(res.value);
      }
      const x = vals[0];
      switch (node.callee) {
        case "sin":
          return { value: Math.sin(toRadians(x, angleMode)) };
        case "cos":
          return { value: Math.cos(toRadians(x, angleMode)) };
        case "tan": {
          const rad = toRadians(x, angleMode);
          if (Math.abs(Math.cos(rad)) < 1e-15) {
            return { value: NaN, domainIssue: "Asíntota de tan(x) donde cos(x) = 0" };
          }
          return { value: Math.tan(rad) };
        }
        case "cot": {
          const s = Math.sin(toRadians(x, angleMode));
          if (Math.abs(s) < 1e-15) return { value: NaN, domainIssue: "Asíntota de cot(x) donde sin(x) = 0" };
          return { value: Math.cos(toRadians(x, angleMode)) / s };
        }
        case "sec": {
          const c = Math.cos(toRadians(x, angleMode));
          if (Math.abs(c) < 1e-15) return { value: NaN, domainIssue: "Asíntota de sec(x) donde cos(x) = 0" };
          return { value: 1 / c };
        }
        case "csc": {
          const s = Math.sin(toRadians(x, angleMode));
          if (Math.abs(s) < 1e-15) return { value: NaN, domainIssue: "Asíntota de csc(x) donde sin(x) = 0" };
          return { value: 1 / s };
        }
        case "asin":
          if (x < -1 || x > 1) return { value: NaN, domainIssue: "arcsin(u) requiere -1 ≤ u ≤ 1 en ℝ" };
          return { value: fromRadians(Math.asin(x), angleMode) };
        case "acos":
          if (x < -1 || x > 1) return { value: NaN, domainIssue: "arccos(u) requiere -1 ≤ u ≤ 1 en ℝ" };
          return { value: fromRadians(Math.acos(x), angleMode) };
        case "atan":
          return { value: fromRadians(Math.atan(x), angleMode) };
        case "sinh":
          return { value: Math.sinh(x) };
        case "cosh":
          return { value: Math.cosh(x) };
        case "tanh":
          return { value: Math.tanh(x) };
        case "ln":
          if (x <= 0) return { value: NaN, domainIssue: "ln(u) requiere u > 0 en ℝ" };
          return { value: Math.log(x) };
        case "log":
        case "log10": {
          if (x <= 0) return { value: NaN, domainIssue: "log(u) requiere u > 0 en ℝ" };
          if (vals.length === 2) {
            const base = vals[1];
            if (base <= 0 || base === 1) return { value: NaN, domainIssue: "Base de logaritmo inválida (requiere base > 0 y ≠ 1)" };
            return { value: Math.log(x) / Math.log(base) };
          }
          return { value: Math.log10(x) };
        }
        case "log2":
          if (x <= 0) return { value: NaN, domainIssue: "log2(u) requiere u > 0 en ℝ" };
          return { value: Math.log2(x) };
        case "sqrt":
          if (x < 0) return { value: NaN, domainIssue: "sqrt(u) requiere u ≥ 0 en ℝ (usa modo Complejo ℂ para negativos)" };
          return { value: Math.sqrt(x) };
        case "cbrt":
          return { value: Math.cbrt(x) };
        case "abs":
          return { value: Math.abs(x) };
        case "exp":
          return { value: Math.exp(x) };
        case "floor":
          return { value: Math.floor(x) };
        case "ceil":
          return { value: Math.ceil(x) };
        case "round":
          return { value: Math.round(x) };
        case "sign":
          return { value: Math.sign(x) };
        case "min":
          return { value: Math.min(...vals) };
        case "max":
          return { value: Math.max(...vals) };
        case "gcd":
          return { value: vals.reduce((acc, v) => evalGcd(acc, v)) };
        case "lcm":
          return {
            value: vals.reduce((acc, v) => {
              const g = evalGcd(acc, v);
              return g === 0 ? 0 : Math.abs(Math.round(acc) * Math.round(v)) / g;
            })
          };
        case "ncr": {
          const n = Math.round(vals[0]);
          const k = Math.round(vals[1] ?? 0);
          if (k < 0 || k > n) return { value: 0 };
          return { value: Math.round(evalGammaFactorial(n) / (evalGammaFactorial(k) * evalGammaFactorial(n - k))) };
        }
        case "npr": {
          const n = Math.round(vals[0]);
          const k = Math.round(vals[1] ?? 0);
          if (k < 0 || k > n) return { value: 0 };
          return { value: Math.round(evalGammaFactorial(n) / evalGammaFactorial(n - k)) };
        }
        case "mean":
          return { value: vals.reduce((a, b) => a + b, 0) / vals.length };
        case "median": {
          const sorted = [...vals].sort((a, b) => a - b);
          const mid = Math.floor(sorted.length / 2);
          return { value: sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid] };
        }
        case "std": {
          const m = vals.reduce((a, b) => a + b, 0) / vals.length;
          const v = vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length;
          return { value: Math.sqrt(v) };
        }
        case "re":
          return { value: x };
        case "im":
          return { value: 0 };
        case "conj":
          return { value: x };
        case "arg":
          return { value: x >= 0 ? 0 : Math.PI };
        default:
          return { value: NaN, domainIssue: `Función "${node.callee}" no soportada en evaluación real` };
      }
    }
    case "vector":
    case "matrix":
      return { value: NaN, domainIssue: "Vector o matriz no evaluable como escalar" };
  }
  return { value: NaN };
}

function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

function cSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

function cMul(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

function cDiv(a: Complex, b: Complex): Complex {
  const denom = b.re * b.re + b.im * b.im;
  if (denom === 0) return { re: NaN, im: NaN };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom
  };
}

function cAbs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

function cExp(z: Complex): Complex {
  const r = Math.exp(z.re);
  return { re: r * Math.cos(z.im), im: r * Math.sin(z.im) };
}

function cLn(z: Complex): Complex {
  const r = cAbs(z);
  if (r === 0) return { re: NaN, im: NaN };
  return { re: Math.log(r), im: Math.atan2(z.im, z.re) };
}

function cSqrt(z: Complex): Complex {
  const r = cAbs(z);
  const re = Math.sqrt((r + z.re) / 2);
  const imSign = z.im < 0 ? -1 : 1;
  const im = imSign * Math.sqrt(Math.max(0, (r - z.re) / 2));
  return { re, im };
}

function cPow(a: Complex, b: Complex): Complex {
  if (b.im === 0 && Number.isInteger(b.re) && Math.abs(b.re) <= 20) {
    let n = b.re;
    let res: Complex = { re: 1, im: 0 };
    let base = a;
    if (n < 0) {
      base = cDiv({ re: 1, im: 0 }, a);
      n = -n;
    }
    for (let k = 0; k < n; k += 1) {
      res = cMul(res, base);
    }
    return res;
  }
  if (a.re === 0 && a.im === 0) {
    if (b.re > 0) return { re: 0, im: 0 };
    return { re: NaN, im: NaN };
  }
  return cExp(cMul(b, cLn(a)));
}

function cSin(z: Complex): Complex {
  return { re: Math.sin(z.re) * Math.cosh(z.im), im: Math.cos(z.re) * Math.sinh(z.im) };
}

function cCos(z: Complex): Complex {
  return { re: Math.cos(z.re) * Math.cosh(z.im), im: -Math.sin(z.re) * Math.sinh(z.im) };
}

export function evalComplex(
  node: ExprNode,
  env: Record<string, number | Complex> = {},
  angleMode: AngleMode = "rad"
): Complex {
  switch (node.type) {
    case "number":
      return { re: node.value, im: 0 };
    case "symbol": {
      const low = node.name.toLowerCase();
      if (low === "pi") return { re: Math.PI, im: 0 };
      if (low === "tau") return { re: 2 * Math.PI, im: 0 };
      if (low === "e") return { re: Math.E, im: 0 };
      if (low === "i") return { re: 0, im: 1 };
      const v = env[node.name] ?? env[low];
      if (v === undefined) return { re: NaN, im: NaN };
      return typeof v === "number" ? { re: v, im: 0 } : v;
    }
    case "unary": {
      const inner = evalComplex(node.arg, env, angleMode);
      if (node.op === "+") return inner;
      if (node.op === "-") return { re: -inner.re, im: -inner.im };
      return { re: evalGammaFactorial(inner.re), im: 0 };
    }
    case "binary": {
      const l = evalComplex(node.left, env, angleMode);
      const r = evalComplex(node.right, env, angleMode);
      if (node.op === "+") return cAdd(l, r);
      if (node.op === "-") return cSub(l, r);
      if (node.op === "*") return cMul(l, r);
      if (node.op === "/") return cDiv(l, r);
      return cPow(l, r);
    }
    case "equation":
      return cSub(evalComplex(node.left, env, angleMode), evalComplex(node.right, env, angleMode));
    case "call": {
      const z = evalComplex(node.args[0], env, angleMode);
      const scale = angleMode === "deg" ? Math.PI / 180 : 1;
      switch (node.callee) {
        case "sin":
          return cSin({ re: z.re * scale, im: z.im * scale });
        case "cos":
          return cCos({ re: z.re * scale, im: z.im * scale });
        case "tan": {
          const zs = { re: z.re * scale, im: z.im * scale };
          return cDiv(cSin(zs), cCos(zs));
        }
        case "sqrt":
          return cSqrt(z);
        case "exp":
          return cExp(z);
        case "ln":
          return cLn(z);
        case "log":
        case "log10":
          return cDiv(cLn(z), { re: Math.LN10, im: 0 });
        case "log2":
          return cDiv(cLn(z), { re: Math.LN2, im: 0 });
        case "abs":
          return { re: cAbs(z), im: 0 };
        case "re":
          return { re: z.re, im: 0 };
        case "im":
          return { re: z.im, im: 0 };
        case "conj":
          return { re: z.re, im: -z.im };
        case "arg":
          return { re: Math.atan2(z.im, z.re), im: 0 };
        default: {
          const realFallback = evalReal(node, {}, angleMode);
          return { re: realFallback.value, im: 0 };
        }
      }
    }
    default:
      return { re: NaN, im: NaN };
  }
}

export function formatComplex(c: Complex): string {
  const re = Math.abs(c.re) < 1e-10 ? 0 : Number(c.re.toPrecision(8));
  const im = Math.abs(c.im) < 1e-10 ? 0 : Number(c.im.toPrecision(8));
  if (im === 0) return String(re);
  if (re === 0) return im === 1 ? "i" : im === -1 ? "-i" : `${im}i`;
  const sign = im >= 0 ? "+" : "-";
  const absIm = Math.abs(im);
  return `${re} ${sign} ${absIm === 1 ? "i" : `${absIm}i`}`;
}
