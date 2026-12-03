import type { ExprNode, ParseErrorDetails } from "./types.ts";
import { SANITIZER_KNOWN_FUNCTIONS } from "./sanitizer.ts";

export class MathParseError extends Error {
  details: ParseErrorDetails;

  constructor(details: ParseErrorDetails) {
    super(details.message);
    this.name = "MathParseError";
    this.details = details;
  }
}

type TokenKind = "number" | "ident" | "op" | "lparen" | "rparen" | "lbracket" | "rbracket" | "comma" | "eq" | "eof";

type Token = {
  kind: TokenKind;
  value: string;
  start: number;
  end: number;
};

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_v, idx) => idx);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function suggestFunctionName(name: string): string | undefined {
  const low = name.toLowerCase();
  let best: string | undefined;
  let bestDist = 3;
  for (const fn of SANITIZER_KNOWN_FUNCTIONS) {
    const d = levenshtein(low, fn);
    if (d < bestDist) {
      bestDist = d;
      best = fn;
    }
  }
  return best;
}

export function tokenizeMath(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && i + 1 < src.length && /[0-9]/.test(src[i + 1]))) {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) {
        throw new MathParseError({
          message: `Número mal formado cerca de la columna ${i + 1}`,
          column: i + 1,
          token: ch,
          suggestion: "Revisa el separador decimal (usa punto, por ejemplo 3.14)"
        });
      }
      tokens.push({ kind: "number", value: m[0], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(src.slice(i));
      const word = m ? m[0] : ch;
      tokens.push({ kind: "ident", value: word, start: i, end: i + word.length });
      i += word.length;
      continue;
    }
    if (ch === "(") tokens.push({ kind: "lparen", value: ch, start: i, end: i + 1 });
    else if (ch === ")") tokens.push({ kind: "rparen", value: ch, start: i, end: i + 1 });
    else if (ch === "[") tokens.push({ kind: "lbracket", value: ch, start: i, end: i + 1 });
    else if (ch === "]") tokens.push({ kind: "rbracket", value: ch, start: i, end: i + 1 });
    else if (ch === ",") tokens.push({ kind: "comma", value: ch, start: i, end: i + 1 });
    else if (ch === "=") tokens.push({ kind: "eq", value: ch, start: i, end: i + 1 });
    else if ("+-*/^!".includes(ch)) tokens.push({ kind: "op", value: ch, start: i, end: i + 1 });
    else {
      throw new MathParseError({
        message: `Carácter inesperado "${ch}" en la columna ${i + 1}`,
        column: i + 1,
        token: ch,
        suggestion: "Usa operadores estándar (+, -, *, /, ^) y variables ASCII"
      });
    }
    i += 1;
  }
  tokens.push({ kind: "eof", value: "", start: src.length, end: src.length });
  return tokens;
}

export function parseExpression(src: string): ExprNode {
  const trimmed = src.trim();
  if (!trimmed) {
    throw new MathParseError({
      message: "La fórmula está vacía",
      column: 1,
      token: "",
      suggestion: "Escribe una expresión como x^2 - 4 o sin(x)"
    });
  }
  const tokens = tokenizeMath(src);
  let pos = 0;

  function peek(): Token {
    return tokens[pos];
  }

  function next(): Token {
    const t = tokens[pos];
    pos += 1;
    return t;
  }

  function parseEquation(): ExprNode {
    const left = parseAddSub();
    if (peek().kind === "eq") {
      next();
      if (peek().kind === "eof") {
        throw new MathParseError({
          message: `Falta el lado derecho después de "=" (columna ${peek().start + 1})`,
          column: peek().start + 1,
          token: "=",
          suggestion: "Completa la ecuación, por ejemplo = 0"
        });
      }
      const right = parseAddSub();
      if (peek().kind === "eq") {
        throw new MathParseError({
          message: `Demasiados signos "=" en la columna ${peek().start + 1}`,
          column: peek().start + 1,
          token: "="
        });
      }
      return { type: "equation", left, right, start: left.start, end: right.end };
    }
    return left;
  }

  function parseAddSub(): ExprNode {
    let node = parseMulDiv();
    while (peek().kind === "op" && (peek().value === "+" || peek().value === "-")) {
      const opTok = next();
      const right = parseMulDiv();
      node = {
        type: "binary",
        op: opTok.value as "+" | "-",
        left: node,
        right,
        start: node.start,
        end: right.end
      };
    }
    return node;
  }

  function parseMulDiv(): ExprNode {
    let node = parseUnary();
    while (peek().kind === "op" && (peek().value === "*" || peek().value === "/")) {
      const opTok = next();
      const right = parseUnary();
      node = {
        type: "binary",
        op: opTok.value as "*" | "/",
        left: node,
        right,
        start: node.start,
        end: right.end
      };
    }
    return node;
  }

  function parseUnary(): ExprNode {
    if (peek().kind === "op" && (peek().value === "+" || peek().value === "-")) {
      const opTok = next();
      const arg = parseUnary();
      return {
        type: "unary",
        op: opTok.value as "+" | "-",
        arg,
        start: opTok.start,
        end: arg.end
      };
    }
    return parsePower();
  }

  function parsePower(): ExprNode {
    const base = parsePostfix();
    if (peek().kind === "op" && peek().value === "^") {
      next();
      const exp = parseUnary();
      return {
        type: "binary",
        op: "^",
        left: base,
        right: exp,
        start: base.start,
        end: exp.end
      };
    }
    return base;
  }

  function parsePostfix(): ExprNode {
    let node = parsePrimary();
    while (peek().kind === "op" && peek().value === "!") {
      const opTok = next();
      node = {
        type: "unary",
        op: "!",
        arg: node,
        start: node.start,
        end: opTok.end
      };
    }
    return node;
  }

  function parsePrimary(): ExprNode {
    const tok = peek();
    if (tok.kind === "number") {
      next();
      return { type: "number", value: Number(tok.value), start: tok.start, end: tok.end };
    }
    if (tok.kind === "ident") {
      next();
      if (peek().kind === "lparen") {
        next();
        if (peek().kind === "rparen") {
          throw new MathParseError({
            message: `Llamada a "${tok.value}()" sin argumentos en columna ${tok.start + 1}`,
            column: tok.start + 1,
            token: tok.value,
            suggestion: `Escribe un argumento dentro de ${tok.value}(x)`
          });
        }
        const args: ExprNode[] = [];
        while (true) {
          args.push(parseAddSub());
          if (peek().kind === "comma") {
            next();
            continue;
          }
          break;
        }
        if (peek().kind !== "rparen") {
          throw new MathParseError({
            message: `Falta ")" para cerrar "${tok.value}(..." en columna ${peek().start + 1}`,
            column: peek().start + 1,
            token: peek().value || "EOF"
          });
        }
        const closeTok = next();
        const callee = tok.value.toLowerCase();
        if (!SANITIZER_KNOWN_FUNCTIONS.has(callee)) {
          const hint = suggestFunctionName(callee);
          throw new MathParseError({
            message: `Función desconocida "${tok.value}" en columna ${tok.start + 1}`,
            column: tok.start + 1,
            token: tok.value,
            suggestion: hint ? `¿Quizás quisiste escribir ${hint}(...)?` : `Revisa si querías multiplicar: ${tok.value}*(...)`
          });
        }
        return { type: "call", callee, args, start: tok.start, end: closeTok.end };
      }
      return { type: "symbol", name: tok.value, start: tok.start, end: tok.end };
    }
    if (tok.kind === "lparen") {
      const openTok = next();
      if (peek().kind === "rparen") {
        throw new MathParseError({
          message: `Paréntesis vacíos "()" en columna ${openTok.start + 1}`,
          column: openTok.start + 1,
          token: "()",
          suggestion: "Elimina los paréntesis vacíos o escribe una expresión dentro"
        });
      }
      const expr = parseAddSub();
      if (peek().kind !== "rparen") {
        throw new MathParseError({
          message: `Falta ")" de cierre para el paréntesis abierto en columna ${openTok.start + 1}`,
          column: peek().start + 1,
          token: peek().value || "EOF"
        });
      }
      const closeTok = next();
      return { ...expr, start: openTok.start, end: closeTok.end };
    }
    if (tok.kind === "lbracket") {
      const openTok = next();
      const elements: ExprNode[] = [];
      if (peek().kind !== "rbracket") {
        while (true) {
          elements.push(parseAddSub());
          if (peek().kind === "comma") {
            next();
            continue;
          }
          break;
        }
      }
      if (peek().kind !== "rbracket") {
        throw new MathParseError({
          message: `Falta "]" de cierre para el vector/matriz en columna ${openTok.start + 1}`,
          column: peek().start + 1,
          token: peek().value || "EOF"
        });
      }
      const closeTok = next();
      if (elements.length > 0 && elements.every((el) => el.type === "vector")) {
        return {
          type: "matrix",
          rows: elements.map((el) => (el.type === "vector" ? el.elements : [])),
          start: openTok.start,
          end: closeTok.end
        };
      }
      return { type: "vector", elements, start: openTok.start, end: closeTok.end };
    }

    if (tok.kind === "rparen") {
      throw new MathParseError({
        message: `Paréntesis de cierre ")" sobrante en columna ${tok.start + 1}`,
        column: tok.start + 1,
        token: ")",
        suggestion: "Elimina el paréntesis de cierre extra o añade su apertura \"(\""
      });
    }
    if (tok.kind === "eof") {
      throw new MathParseError({
        message: `Expresión incompleta al final (columna ${tok.start + 1})`,
        column: tok.start + 1,
        token: "EOF",
        suggestion: "Falta un operando después del último operador"
      });
    }
    throw new MathParseError({
      message: `Token inesperado "${tok.value}" en columna ${tok.start + 1}`,
      column: tok.start + 1,
      token: tok.value,
      suggestion: "Revisa si hay dos operadores seguidos (como +* o //)"
    });
  }

  const ast = parseEquation();
  if (peek().kind !== "eof") {
    const extra = peek();
    throw new MathParseError({
      message: `Símbolo inesperado "${extra.value}" en columna ${extra.start + 1}`,
      column: extra.start + 1,
      token: extra.value,
      suggestion: extra.kind === "rparen" ? "Sobra un paréntesis \")\" o falta uno de apertura" : "Revisa la sintaxis alrededor de esa posición"
    });
  }
  return ast;
}

function precOf(node: ExprNode): number {
  if (node.type === "equation") return 0;
  if (node.type === "binary") {
    if (node.op === "+" || node.op === "-") return 1;
    if (node.op === "*" || node.op === "/") return 2;
    if (node.op === "^") return 4;
  }
  if (node.type === "unary") return node.op === "!" ? 5 : 3;
  return 6;
}

export function astToString(node: ExprNode): string {
  switch (node.type) {
    case "number": {
      if (Object.is(node.value, -0)) return "0";
      return Number.isInteger(node.value) ? String(node.value) : String(Number(node.value.toPrecision(10)));
    }
    case "symbol":
      return node.name;
    case "unary": {
      const inner = astToString(node.arg);
      if (node.op === "!") {
        return precOf(node.arg) < 5 ? `(${inner})!` : `${inner}!`;
      }
      if (node.op === "+") return inner;
      const needParens = node.arg.type === "binary" && (node.arg.op === "+" || node.arg.op === "-");
      return needParens ? `-(${inner})` : `-${inner}`;
    }
    case "binary": {
      const p = precOf(node);
      let leftStr = astToString(node.left);
      let rightStr = astToString(node.right);
      if (precOf(node.left) < p || (node.op === "^" && node.left.type === "unary") || (node.op === "^" && node.left.type === "binary" && node.left.op === "^")) {
        leftStr = `(${leftStr})`;
      }
      const rightNeedParens =
        precOf(node.right) < p ||
        ((node.op === "-" || node.op === "/") && precOf(node.right) <= p) ||
        (node.op === "^" && node.right.type === "unary");
      if (rightNeedParens) {
        rightStr = `(${rightStr})`;
      }
      return `${leftStr}${node.op === "*" || node.op === "^" || node.op === "/" ? node.op : ` ${node.op} `}${rightStr}`;
    }
    case "call":
      return `${node.callee}(${node.args.map(astToString).join(", ")})`;
    case "equation":
      return `${astToString(node.left)} = ${astToString(node.right)}`;
    case "vector":
      return `[${node.elements.map(astToString).join(", ")}]`;
    case "matrix":
      return `[${node.rows.map((r) => `[${r.map(astToString).join(", ")}]`).join(", ")}]`;
  }
}

export function astToLatex(node: ExprNode): string {
  switch (node.type) {
    case "number":
      return astToString(node);
    case "symbol":
      if (node.name === "pi") return "\\pi";
      if (node.name === "theta") return "\\theta";
      if (node.name === "inf") return "\\infty";
      return node.name;
    case "unary":
      if (node.op === "!") return `${astToLatex(node.arg)}!`;
      if (node.op === "+") return astToLatex(node.arg);
      return `-${node.arg.type === "binary" ? `(${astToLatex(node.arg)})` : astToLatex(node.arg)}`;
    case "binary":
      if (node.op === "/") return `\\frac{${astToLatex(node.left)}}{${astToLatex(node.right)}}`;
      if (node.op === "*") return `${astToLatex(node.left)} \\cdot ${astToLatex(node.right)}`;
      if (node.op === "^") return `{${node.left.type === "binary" ? `(${astToLatex(node.left)})` : astToLatex(node.left)}}^{${astToLatex(node.right)}}`;
      return `${astToLatex(node.left)} ${node.op} ${astToLatex(node.right)}`;
    case "call":
      if (node.callee === "sqrt") return `\\sqrt{${astToLatex(node.args[0])}}`;
      if (node.callee === "abs") return `\\left|${astToLatex(node.args[0])}\\right|`;
      return `\\operatorname{${node.callee}}\\left(${node.args.map(astToLatex).join(", ")}\\right)`;
    case "equation":
      return `${astToLatex(node.left)} = ${astToLatex(node.right)}`;
    case "vector":
      return `\\left[${node.elements.map(astToLatex).join(", ")}\\right]`;
    case "matrix":
      return `\\begin{bmatrix}${node.rows.map((r) => r.map(astToLatex).join(" & ")).join(" \\\\ ")}\\end{bmatrix}`;
  }
}

export function collectVariables(node: ExprNode): string[] {
  const vars = new Set<string>();
  const reserved = new Set(["pi", "e", "tau", "i", "inf"]);
  function walk(n: ExprNode): void {
    switch (n.type) {
      case "symbol":
        if (!reserved.has(n.name.toLowerCase())) vars.add(n.name);
        break;
      case "unary":
        walk(n.arg);
        break;
      case "binary":
      case "equation":
        walk(n.left);
        walk(n.right);
        break;
      case "call":
        for (const a of n.args) walk(a);
        break;
      case "vector":
        for (const el of n.elements) walk(el);
        break;
      case "matrix":
        for (const r of n.rows) for (const el of r) walk(el);
        break;
      case "number":
        break;
    }
  }
  walk(node);
  return Array.from(vars);
}
