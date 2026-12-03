(function (globalScope) {
"use strict";
const M = globalScope.__CalcAI || (globalScope.__CalcAI = {});
const { astToString, collectVariables } = M;
// --- src/core/cas-diff.ts ---
function numNode(value        )           {
  return { type: "number", value: Object.is(value, -0) ? 0 : value };
}
function binNode(op                             , left          , right          )           {
  return { type: "binary", op, left, right };
}
function unNode(op           , arg          )           {
  return { type: "unary", op, arg };
}
function callNode(callee        , args            )           {
  return { type: "call", callee, args };
}
function astEquals(a          , b          )          {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case "number":
      return b.type === "number" && Math.abs(a.value - b.value) < 1e-12;
    case "symbol":
      return b.type === "symbol" && a.name === b.name;
    case "unary":
      return b.type === "unary" && a.op === b.op && astEquals(a.arg, b.arg);
    case "binary":
      return b.type === "binary" && a.op === b.op && astEquals(a.left, b.left) && astEquals(a.right, b.right);
    case "call":
      return b.type === "call" && a.callee === b.callee && a.args.length === b.args.length && a.args.every((arg, idx) => astEquals(arg, b.args[idx]));
    case "equation":
      return b.type === "equation" && astEquals(a.left, b.left) && astEquals(a.right, b.right);
    default:
      return false;
  }
}
function isCleanNumber(v        )          {
  if (!Number.isFinite(v)) return false;
  if (Number.isInteger(v)) return true;
  const scaled = v * 10000;
  return Math.abs(scaled - Math.round(scaled)) < 1e-9;
}
function hasVariable(node          , variable        )          {
  return collectVariables(node).includes(variable);
}
function simplifyOnce(node ) {
  switch (node.type) {
    case "number":
    case "symbol":
      return node;
    case "unary": {
      const arg = simplifyOnce(node.arg);
      if (node.op === "+") return arg;
      if (node.op === "-") {
        if (arg.type === "number") return numNode(-arg.value);
        if (arg.type === "unary" && arg.op === "-") return arg.arg;
        if (arg.type === "binary" && arg.op === "*" && arg.left.type === "number") {
          return binNode("*", numNode(-arg.left.value), arg.right);
        }
      }
      return { ...node, arg };
    }
    case "call":
      return { ...node, args: node.args.map(simplifyOnce) };
    case "equation":
      return { ...node, left: simplifyOnce(node.left), right: simplifyOnce(node.right) };
    case "vector":
      return { ...node, elements: node.elements.map(simplifyOnce) };
    case "matrix":
      return { ...node, rows: node.rows.map((r) => r.map(simplifyOnce)) };
    case "binary": {
      const l = simplifyOnce(node.left);
      const r = simplifyOnce(node.right);
      if (l.type === "number" && r.type === "number") {
        if (node.op === "+") return numNode(l.value + r.value);
        if (node.op === "-") return numNode(l.value - r.value);
        if (node.op === "*") return numNode(l.value * r.value);
        if (node.op === "/" && r.value !== 0) {
          const q = l.value / r.value;
          if (isCleanNumber(q)) return numNode(q);
        }
        if (node.op === "^") {
          const p = Math.pow(l.value, r.value);
          if (isCleanNumber(p)) return numNode(p);
        }
      }
      if (node.op === "+") {
        if (l.type === "number" && l.value === 0) return r;
        if (r.type === "number" && r.value === 0) return l;
        if (r.type === "unary" && r.op === "-") return binNode("-", l, r.arg);
        if (r.type === "number" && r.value < 0) return binNode("-", l, numNode(-r.value));
        if (astEquals(l, r)) return binNode("*", numNode(2), l);
        if (l.type === "binary" && l.op === "*" && l.left.type === "number" && astEquals(l.right, r)) {
          return binNode("*", numNode(l.left.value + 1), r);
        }
        if (r.type === "binary" && r.op === "*" && r.left.type === "number" && astEquals(r.right, l)) {
          return binNode("*", numNode(r.left.value + 1), l);
        }
        if (
          l.type === "binary" && l.op === "*" && l.left.type === "number" &&
          r.type === "binary" && r.op === "*" && r.left.type === "number" &&
          astEquals(l.right, r.right)
        ) {
          return binNode("*", numNode(l.left.value + r.left.value), l.right);
        }
      }
      if (node.op === "-") {
        if (r.type === "number" && r.value === 0) return l;
        if (l.type === "number" && l.value === 0) return unNode("-", r);
        if (r.type === "unary" && r.op === "-") return binNode("+", l, r.arg);
        if (r.type === "number" && r.value < 0) return binNode("+", l, numNode(-r.value));
        if (astEquals(l, r)) return numNode(0);
      }
      if (node.op === "*") {
        if ((l.type === "number" && l.value === 0) || (r.type === "number" && r.value === 0)) return numNode(0);
        if (l.type === "number" && l.value === 1) return r;
        if (r.type === "number" && r.value === 1) return l;
        if (l.type === "number" && l.value === -1) return unNode("-", r);
        if (r.type === "number" && r.value === -1) return unNode("-", l);
        if (r.type === "number" && l.type !== "number") return binNode("*", r, l);
        if (l.type === "number" && r.type === "binary" && r.op === "*" && r.left.type === "number") {
          return binNode("*", numNode(l.value * r.left.value), r.right);
        }
        if (r.type === "number" && l.type === "binary" && l.op === "*" && l.left.type === "number") {
          return binNode("*", numNode(r.value * l.left.value), l.right);
        }
        if (l.type === "number" && r.type === "binary" && r.op === "/") {
          if (r.right.type === "number") {
            const k = l.value / r.right.value;
            if (isCleanNumber(k)) return binNode("*", numNode(k), r.left);
          }
          return binNode("/", binNode("*", l, r.left), r.right);
        }
        if (l.type === "unary" && l.op === "-" && r.type === "unary" && r.op === "-") {
          return binNode("*", l.arg, r.arg);
        }
        if (l.type === "unary" && l.op === "-") return unNode("-", binNode("*", l.arg, r));
        if (r.type === "unary" && r.op === "-") return unNode("-", binNode("*", l, r.arg));
        if (astEquals(l, r)) return binNode("^", l, numNode(2));
      }
      if (node.op === "/") {
        if (l.type === "number" && l.value === 0) return numNode(0);
        if (r.type === "number" && r.value === 1) return l;
        if (r.type === "number" && r.value === -1) return unNode("-", l);
        if (astEquals(l, r)) return numNode(1);
        if (l.type === "binary" && l.op === "*" && l.left.type === "number" && r.type === "number") {
          const k = l.left.value / r.value;
          if (isCleanNumber(k)) return binNode("*", numNode(k), l.right);
        }
        if (l.type === "binary" && l.op === "/" && r.type === "number" && l.right.type === "number") {
          return binNode("/", l.left, numNode(l.right.value * r.value));
        }
      }
      if (node.op === "^") {
        if (r.type === "number" && r.value === 0) return numNode(1);
        if (r.type === "number" && r.value === 1) return l;
        if (l.type === "number" && l.value === 1) return numNode(1);
        if (l.type === "number" && l.value === 0 && r.type === "number" && r.value > 0) return numNode(0);
        if (l.type === "binary" && l.op === "^") {
          return binNode("^", l.left, binNode("*", l.right, r));
        }
      }
      return { ...node, left: l, right: r };
    }
  }
}
function simplifyAst(node          )           {
  let cur = node;
  for (let pass = 0; pass < 8; pass += 1) {
    const next = simplifyOnce(cur);
    if (astEquals(cur, next)) break;
    cur = next;
  }
  return cur;
}
function differentiate(node          , variable = "x")                      {
  const steps = [];
  function diff(n ) {
    if (!hasVariable(n, variable)) {
      return numNode(0);
    }
    switch (n.type) {
      case "number":
        return numNode(0);
      case "symbol":
        return n.name === variable ? numNode(1) : numNode(0);
      case "unary": {
        if (n.op === "+") return diff(n.arg);
        if (n.op === "-") return unNode("-", diff(n.arg));
        return numNode(NaN);
      }
      case "binary": {
        if (n.op === "+" || n.op === "-") {
          const dl = diff(n.left);
          const dr = diff(n.right);
          steps.push(`Linealidad (${n.op}): d/d${variable}[${astToString(n)}] = ${astToString(dl)} ${n.op} ${astToString(dr)}`);
          return binNode(n.op, dl, dr);
        }
        if (n.op === "*") {
          if (!hasVariable(n.left, variable)) {
            return binNode("*", n.left, diff(n.right));
          }
          if (!hasVariable(n.right, variable)) {
            return binNode("*", n.right, diff(n.left));
          }
          const dl = diff(n.left);
          const dr = diff(n.right);
          steps.push(`Regla del producto: (${astToString(n.left)})'·(${astToString(n.right)}) + (${astToString(n.left)})·(${astToString(n.right)})'`);
          return binNode("+", binNode("*", dl, n.right), binNode("*", n.left, dr));
        }
        if (n.op === "/") {
          if (!hasVariable(n.right, variable)) {
            return binNode("/", diff(n.left), n.right);
          }
          const dl = diff(n.left);
          const dr = diff(n.right);
          steps.push(`Regla del cociente en (${astToString(n.left)}) / (${astToString(n.right)})`);
          return binNode(
            "/",
            binNode("-", binNode("*", dl, n.right), binNode("*", n.left, dr)),
            binNode("^", n.right, numNode(2))
          );
        }
        if (n.op === "^") {
          if (!hasVariable(n.right, variable)) {
            const du = diff(n.left);
            const newExp = simplifyAst(binNode("-", n.right, numNode(1)));
            steps.push(`Regla de la potencia (+ cadena si aplica): d/d${variable}[u^${astToString(n.right)}] = ${astToString(n.right)}·u^(${astToString(newExp)})·u'`);
            return binNode("*", binNode("*", n.right, binNode("^", n.left, newExp)), du);
          }
          if (!hasVariable(n.left, variable)) {
            const dv = diff(n.right);
            if (n.left.type === "symbol" && n.left.name.toLowerCase() === "e") {
              steps.push(`Regla exponencial: d/d${variable}[e^u] = e^u · u'`);
              return binNode("*", n, dv);
            }
            steps.push(`Exponencial general: d/d${variable}[a^u] = a^u · ln(a) · u'`);
            return binNode("*", binNode("*", n, callNode("ln", [n.left])), dv);
          }
          const rewritten = binNode("*", callNode("ln", [n.left]), n.right);
          steps.push(`Derivación logarítmica para f(x)^g(x)`);
          return binNode("*", n, diff(rewritten));
        }
        return numNode(0);
      }
      case "call": {
        const u = n.args[0];
        const du = diff(u);
        const needChain = !(u.type === "symbol" && u.name === variable);
        let outer ;
        switch (n.callee) {
          case "sin":
            outer = callNode("cos", [u]);
            break;
          case "cos":
            outer = unNode("-", callNode("sin", [u]));
            break;
          case "tan":
            outer = binNode("/", numNode(1), binNode("^", callNode("cos", [u]), numNode(2)));
            break;
          case "cot":
            outer = unNode("-", binNode("/", numNode(1), binNode("^", callNode("sin", [u]), numNode(2))));
            break;
          case "sec":
            outer = binNode("*", callNode("sec", [u]), callNode("tan", [u]));
            break;
          case "csc":
            outer = unNode("-", binNode("*", callNode("csc", [u]), callNode("cot", [u])));
            break;
          case "asin":
            outer = binNode("/", numNode(1), callNode("sqrt", [binNode("-", numNode(1), binNode("^", u, numNode(2)))]));
            break;
          case "acos":
            outer = unNode("-", binNode("/", numNode(1), callNode("sqrt", [binNode("-", numNode(1), binNode("^", u, numNode(2)))])));
            break;
          case "atan":
            outer = binNode("/", numNode(1), binNode("+", numNode(1), binNode("^", u, numNode(2))));
            break;
          case "sinh":
            outer = callNode("cosh", [u]);
            break;
          case "cosh":
            outer = callNode("sinh", [u]);
            break;
          case "tanh":
            outer = binNode("/", numNode(1), binNode("^", callNode("cosh", [u]), numNode(2)));
            break;
          case "exp":
            outer = callNode("exp", [u]);
            break;
          case "ln":
            outer = binNode("/", numNode(1), u);
            break;
          case "log":
          case "log10":
            outer = binNode("/", numNode(1), binNode("*", u, callNode("ln", [numNode(10)])));
            break;
          case "log2":
            outer = binNode("/", numNode(1), binNode("*", u, callNode("ln", [numNode(2)])));
            break;
          case "sqrt":
            outer = binNode("/", numNode(1), binNode("*", numNode(2), callNode("sqrt", [u])));
            break;
          case "cbrt":
            outer = binNode("/", numNode(1), binNode("*", numNode(3), binNode("^", callNode("cbrt", [u]), numNode(2))));
            break;
          case "abs":
            outer = binNode("/", u, callNode("abs", [u]));
            break;
          default:
            return numNode(NaN);
        }
        steps.push(
          needChain
            ? `Regla de la cadena en ${n.callee}(${astToString(u)}): derivada exterior × d/d${variable}[${astToString(u)}]`
            : `Derivada elemental de ${n.callee}(${variable})`
        );
        return binNode("*", outer, du);
      }
      case "equation":
        return { type: "equation", left: diff(n.left), right: diff(n.right) };
      default:
        return numNode(NaN);
    }
  }
  const raw = diff(simplifyAst(node));
  const simplified = simplifyAst(raw);
  if (steps.length === 0) {
    steps.push(`Derivada directa respecto a ${variable}: ${astToString(simplified)}`);
  }
  return { derivative: simplified, steps };
}
M.numNode = numNode;
M.binNode = binNode;
M.unNode = unNode;
M.callNode = callNode;
M.astEquals = astEquals;
M.isCleanNumber = isCleanNumber;
M.hasVariable = hasVariable;
M.simplifyAst = simplifyAst;
M.differentiate = differentiate;
})(typeof globalThis !== "undefined" ? globalThis : window);
