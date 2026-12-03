import type { InputKind, SanitizeResult } from "./types.ts";

export const SANITIZER_KNOWN_FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc",
  "asin", "acos", "atan", "sinh", "cosh", "tanh",
  "ln", "log", "log10", "log2", "sqrt", "cbrt", "abs", "exp",
  "floor", "ceil", "round", "sign", "min", "max", "gcd", "lcm",
  "ncr", "npr", "mean", "median", "std",
  "re", "im", "conj", "arg",
  "det", "inv", "transpose", "rref",
  "diff", "int", "solve", "limit", "taylor", "simplify", "param", "linreg"
]);

export const SANITIZER_CONSTANTS = new Set(["pi", "e", "tau", "i", "inf", "theta"]);

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁺": "+", "⁻": "-", "ⁿ": "n"
};

function replaceSuperscripts(input: string, repairs: string[]): string {
  let out = input.replace(/\b(arcsen|sen|sin|cos|tan|tg)\s*⁻\s*¹/gi, (_m, fn: string) => {
    const lower = fn.toLowerCase();
    repairs.push(`${fn}⁻¹ → arc función inversa`);
    if (lower === "sen" || lower === "sin") return "asin";
    if (lower === "cos") return "acos";
    if (lower === "tan" || lower === "tg") return "atan";
    return fn;
  });

  const supRegex = /([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+)/g;
  if (supRegex.test(out)) {
    out = out.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+)/g, (seq) => {
      let decoded = "";
      for (const ch of seq) {
        decoded += SUPERSCRIPT_MAP[ch] ?? ch;
      }
      repairs.push(`Superíndice ${seq} → ^(${decoded})`);
      if (/^[0-9n]$/.test(decoded)) {
        return `^${decoded}`;
      }
      return `^(${decoded})`;
    });
  }
  return out;
}

function replaceTrigPowers(input: string, repairs: string[]): string {
  const fnPat = /(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh)\s*\^\s*(\([^)]+\)|-?\d+(?:\.\d+)?)\s*/gi;
  let result = "";
  let i = 0;
  while (i < input.length) {
    fnPat.lastIndex = i;
    const match = fnPat.exec(input);
    if (!match || match.index !== i) {
      result += input[i];
      i += 1;
      continue;
    }
    const fnName = match[1].toLowerCase();
    const expStr = match[2];
    let afterIdx = i + match[0].length;
    while (afterIdx < input.length && /\s/.test(input[afterIdx])) {
      afterIdx += 1;
    }
    if (afterIdx < input.length && input[afterIdx] === "(") {
      let depth = 0;
      let j = afterIdx;
      while (j < input.length) {
        if (input[j] === "(") depth += 1;
        else if (input[j] === ")") {
          depth -= 1;
          if (depth === 0) break;
        }
        j += 1;
      }
      if (depth === 0) {
        const inner = input.slice(afterIdx + 1, j);
        repairs.push(`${fnName}^${expStr}(${inner}) → (${fnName}(${inner}))^${expStr}`);
        result += `(${fnName}(${inner}))^${expStr}`;
        i = j + 1;
        continue;
      }
    }
    const bareMatch = /^([+-]?(?:\d+(?:\.\d+)?[a-zA-Z_]*|[a-zA-Z_][a-zA-Z0-9_]*))/.exec(input.slice(afterIdx));
    if (bareMatch) {
      const arg = bareMatch[1];
      repairs.push(`${fnName}^${expStr} ${arg} → (${fnName}(${arg}))^${expStr}`);
      result += `(${fnName}(${arg}))^${expStr}`;
      i = afterIdx + arg.length;
      continue;
    }
    result += input[i];
    i += 1;
  }
  return result;
}

function replaceAbsoluteBars(input: string, repairs: string[]): string {
  if (!input.includes("|")) return input;
  let out = "";
  let openBars = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch !== "|") {
      out += ch;
      continue;
    }
    const prev = out.trimEnd();
    const lastCh = prev.length > 0 ? prev[prev.length - 1] : "";
    const isStartOrOp = lastCh === "" || "+-*/^=(,[".includes(lastCh);
    if (openBars === 0 || isStartOrOp) {
      out += "abs(";
      openBars += 1;
    } else {
      out += ")";
      openBars -= 1;
    }
  }
  while (openBars > 0) {
    out += ")";
    openBars -= 1;
  }
  repairs.push("|...| → abs(...)");
  return out;
}

function normalizeDecimalCommas(input: string, repairs: string[]): string {
  const multiArgHead = /^(diff|int|limit|lim|taylor|solve|max|min|gcd|lcm|ncr|npr|mean|median|std|param|linreg|log)\s*\(/i;
  if (input.includes("[") || multiArgHead.test(input.trim())) {
    return input;
  }
  let changed = false;
  const out = input.replace(/(\d+),(\d+)/g, (_m, a: string, b: string) => {
    changed = true;
    return `${a}.${b}`;
  });
  if (changed) {
    repairs.push("Coma decimal convertida a punto");
  }
  return out;
}

function wrapBareFunctionCalls(input: string, repairs: string[]): string {
  const fnNames = "asin|acos|atan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|sqrt|cbrt|abs|exp|ln|log10|log2|log|floor|ceil|round";
  const regex = new RegExp(`(?<=^|[^a-zA-Z_])(${fnNames})\\s+(?!\\()([+-]?(?:\\d+(?:\\.\\d+)?[a-zA-Z_]*|[a-zA-Z_][a-zA-Z0-9_]*)(?:\\^[+-]?\\d+(?:\\.\\d+)?)?)`, "gi");
  let out = input;
  let changed = false;
  out = out.replace(regex, (_m, fn: string, arg: string) => {
    changed = true;
    return `${fn.toLowerCase()}(${arg})`;
  });
  if (changed) {
    repairs.push("Paréntesis añadidos a llamada sin paréntesis");
  }
  return out;
}

function insertImplicitMultiplication(input: string, repairs: string[]): string {
  type MiniTok = { kind: "num" | "id" | "op" | "lp" | "rp" | "lb" | "rb" | "comma"; text: string; hadSpaceBefore: boolean };
  const toks: MiniTok[] = [];
  let i = 0;
  let pendingSpace = false;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      pendingSpace = true;
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(input.slice(i));
      if (m) {
        toks.push({ kind: "num", text: m[0], hadSpaceBefore: pendingSpace });
        i += m[0].length;
        pendingSpace = false;
        continue;
      }
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(input.slice(i));
      if (m) {
        toks.push({ kind: "id", text: m[0], hadSpaceBefore: pendingSpace });
        i += m[0].length;
        pendingSpace = false;
        continue;
      }
    }
    if (ch === "(") toks.push({ kind: "lp", text: ch, hadSpaceBefore: pendingSpace });
    else if (ch === ")") toks.push({ kind: "rp", text: ch, hadSpaceBefore: pendingSpace });
    else if (ch === "[") toks.push({ kind: "lb", text: ch, hadSpaceBefore: pendingSpace });
    else if (ch === "]") toks.push({ kind: "rb", text: ch, hadSpaceBefore: pendingSpace });
    else if (ch === ",") toks.push({ kind: "comma", text: ch, hadSpaceBefore: pendingSpace });
    else toks.push({ kind: "op", text: ch, hadSpaceBefore: pendingSpace });
    pendingSpace = false;
    i += 1;
  }

  let out = "";
  let inserted = false;
  for (let idx = 0; idx < toks.length; idx += 1) {
    const cur = toks[idx];
    if (idx > 0) {
      const prev = toks[idx - 1];
      const prevEndsValue = prev.kind === "num" || prev.kind === "id" || prev.kind === "rp" || prev.kind === "rb" || (prev.kind === "op" && prev.text === "!");
      const curStartsValue = cur.kind === "num" || cur.kind === "id" || cur.kind === "lp" || cur.kind === "lb";
      let needStar = false;
      if (prevEndsValue && curStartsValue) {
        if (prev.kind === "id" && cur.kind === "lp") {
          const prevLow = prev.text.toLowerCase();
          const isDef = idx >= 2 ? false : (toks[idx + 2]?.kind === "op" && toks[idx + 2]?.text === "=");
          const isSingleVarEqDef = idx === 1 && /^[fghr]$/i.test(prev.text) && toks.slice(idx).some((t) => t.kind === "op" && t.text === "=");
          if (!SANITIZER_KNOWN_FUNCTIONS.has(prevLow) && !isDef && !isSingleVarEqDef) {
            needStar = true;
          }
        } else {
          needStar = true;
        }
      }
      if (needStar) {
        out += "*";
        inserted = true;
      } else if (cur.hadSpaceBefore && !(prev.kind === "id" && cur.kind === "lp")) {
        if (prev.kind !== "lp" && cur.kind !== "rp" && prev.kind !== "op" && cur.kind !== "op") {
          out += "";
        }
      }
    }
    out += cur.text;
  }

  if (inserted) {
    repairs.push("Multiplicación implícita (*) añadida");
  }
  return out;
}

function classifyKind(normalized: string): { kind: InputKind; lhsVar?: string; rhs?: string; paramExprs?: [string, string] } {
  const trimmed = normalized.trim();
  if (/^\[\[/.test(trimmed) || /^(det|inv|rref|transpose)\s*\(/i.test(trimmed)) {
    return { kind: "matrix" };
  }
  if (/^(diff|int|solve|limit|taylor|simplify|linreg)\s*\(/i.test(trimmed)) {
    return { kind: "command" };
  }
  const paramMatch = /^param\s*\((.+)\)$/i.exec(trimmed);
  if (paramMatch) {
    const parts = splitTopLevelCommas(paramMatch[1]);
    if (parts.length === 2) {
      return { kind: "parametric", paramExprs: [parts[0].trim(), parts[1].trim()] };
    }
  }
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    const inner = trimmed.slice(1, -1);
    const parts = splitTopLevelCommas(inner);
    if (parts.length === 2) {
      return { kind: "parametric", paramExprs: [parts[0].trim(), parts[1].trim()] };
    }
  }

  const eqIdx = trimmed.indexOf("=");
  if (eqIdx === -1) {
    if (/\btheta\b/i.test(trimmed)) {
      return { kind: "polar", lhsVar: "r", rhs: trimmed };
    }
    if (/\bx\b/i.test(trimmed) && /\by\b/i.test(trimmed)) {
      return { kind: "surface3d", lhsVar: "z", rhs: trimmed };
    }
    return { kind: "explicit", rhs: trimmed };
  }

  const lhs = trimmed.slice(0, eqIdx).trim();
  const rhs = trimmed.slice(eqIdx + 1).trim();

  if (/^r(\(theta\))?$/i.test(lhs)) {
    return { kind: "polar", lhsVar: "r", rhs };
  }
  if (/^z(\(x,y\))?$/i.test(lhs)) {
    return { kind: "surface3d", lhsVar: "z", rhs };
  }
  if (/^(y|[fgh]\(x\))$/i.test(lhs)) {
    if (/\by\b/i.test(rhs)) {
      return { kind: "implicit" };
    }
    return { kind: "explicit", lhsVar: lhs, rhs };
  }
  if (/^x$/i.test(lhs) && !/\bx\b/i.test(rhs) && !/\by\b/i.test(rhs)) {
    return { kind: "vertical", lhsVar: "x", rhs };
  }
  if (/\by\b/i.test(lhs) || /\by\b/i.test(rhs)) {
    return { kind: "implicit" };
  }
  return { kind: "equation" };
}

export function splitTopLevelCommas(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

export function sanitizeMathInput(raw: string): SanitizeResult {
  const original = raw;
  const repairs: string[] = [];
  let s = raw.trim();

  const ddxMatch = /^d\/d([a-zA-Z])\s+(.+)$/i.exec(s);
  if (ddxMatch) {
    s = `diff(${ddxMatch[2]}, ${ddxMatch[1]})`;
    repairs.push(`Notación d/d${ddxMatch[1]} → diff(...)`);
  }

  const unicodePairs: Array<[RegExp, string, string]> = [
    [/[−–—]/g, "-", "Guion tipográfico → -"],
    [/[×·⋅]/g, "*", "Símbolo multiplicación → *"],
    [/÷/g, "/", "Símbolo división → /"],
    [/π/g, "pi", "π → pi"],
    [/τ/g, "tau", "τ → tau"],
    [/∞/g, "inf", "∞ → inf"],
    [/θ/g, "theta", "θ → theta"],
    [/√/g, "sqrt", "√ → sqrt"]
  ];
  for (const [re, rep, note] of unicodePairs) {
    if (re.test(s)) {
      s = s.replace(re, rep);
      repairs.push(note);
    }
  }

  s = replaceSuperscripts(s, repairs);

  const aliasRules: Array<[RegExp, string, string]> = [
    [/(?<=^|[^a-zA-Z_])(arcsen|asen)(?=[^a-zA-Z_]|$)/gi, "asin", "arcsen → asin"],
    [/(?<=^|[^a-zA-Z_])(arccos)(?=[^a-zA-Z_]|$)/gi, "acos", "arccos → acos"],
    [/(?<=^|[^a-zA-Z_])(arctg|atg|arctan)(?=[^a-zA-Z_]|$)/gi, "atan", "arctg/arctan → atan"],
    [/(?<=^|[^a-zA-Z_])(seno|sen)(?=[^a-zA-Z_]|$)/gi, "sin", "sen/seno → sin"],
    [/(?<=^|[^a-zA-Z_])(tg)(?=[^a-zA-Z_]|$)/gi, "tan", "tg → tan"],
    [/(?<=^|[^a-zA-Z_])(cotg|ctg)(?=[^a-zA-Z_]|$)/gi, "cot", "cotg → cot"],
    [/(?<=^|[^a-zA-Z_])(cosec)(?=[^a-zA-Z_]|$)/gi, "csc", "cosec → csc"],
    [/(?<=^|[^a-zA-Z_])(ra[ií]z)(?=[^a-zA-Z_]|$)/gi, "sqrt", "raiz → sqrt"],
    [/(?<=^|[^a-zA-Z_])(sh)(?=[^a-zA-Z_]|$)/gi, "sinh", "sh → sinh"],
    [/(?<=^|[^a-zA-Z_])(ch)(?=[^a-zA-Z_]|$)/gi, "cosh", "ch → cosh"],
    [/(?<=^|[^a-zA-Z_])(th)(?=[^a-zA-Z_]|$)/gi, "tanh", "th → tanh"],
    [/(?<=^|[^a-zA-Z_])(lim)(?=[^a-zA-Z_]|$)/gi, "limit", "lim → limit"]
  ];
  for (const [re, rep, note] of aliasRules) {
    if (re.test(s)) {
      s = s.replace(re, rep);
      repairs.push(note);
    }
  }

  s = normalizeDecimalCommas(s, repairs);
  s = replaceAbsoluteBars(s, repairs);
  s = replaceTrigPowers(s, repairs);
  s = wrapBareFunctionCalls(s, repairs);

  let openP = 0;
  let closeP = 0;
  for (const ch of s) {
    if (ch === "(") openP += 1;
    else if (ch === ")") closeP += 1;
  }
  if (openP > closeP) {
    const missing = openP - closeP;
    s += ")".repeat(missing);
    repairs.push(`Cerrado${missing > 1 ? "s" : ""} ${missing} paréntesis faltante${missing > 1 ? "s" : ""}`);
  }

  const info = classifyKind(s);
  if (info.kind !== "command" && info.kind !== "matrix") {
    s = insertImplicitMultiplication(s, repairs);
  } else {
    const firstParen = s.indexOf("(");
    if (firstParen > 0) {
      const head = s.slice(0, firstParen + 1);
      const tail = s.slice(firstParen + 1);
      const innerParts = splitTopLevelCommas(tail.endsWith(")") ? tail.slice(0, -1) : tail);
      const repairedParts = innerParts.map((part) => insertImplicitMultiplication(part.trim(), repairs));
      s = `${head}${repairedParts.join(", ")}${tail.endsWith(")") ? ")" : ""}`;
    }
  }

  const finalInfo = classifyKind(s);
  return {
    original,
    normalized: s,
    repairs: Array.from(new Set(repairs)),
    kind: finalInfo.kind,
    lhsVar: finalInfo.lhsVar,
    rhs: finalInfo.rhs,
    paramExprs: finalInfo.paramExprs
  };
}
