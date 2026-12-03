(function (globalScope) {
"use strict";
const M = globalScope.__CalcAI || (globalScope.__CalcAI = {});

// --- src/core/linalg.ts ---
function transposeMatrix(m            )             {
  if (m.length === 0) return [];
  const rows = m.length;
  const cols = m[0].length;
  const out = Array.from({ length: cols }, () => Array(rows).fill(0));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      out[c][r] = m[r][c];
    }
  }
  return out;
}
function multiplyMatrices(a            , b            )             {
  if (a.length === 0 || b.length === 0 || a[0].length !== b.length) {
    throw new Error("Dimensiones incompatibles para multiplicación de matrices");
  }
  const rows = a.length;
  const inner = b.length;
  const cols = b[0].length;
  const out = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let sum = 0;
      for (let k = 0; k < inner; k += 1) {
        sum += a[r][k] * b[k][c];
      }
      out[r][c] = Math.abs(sum) < 1e-12 ? 0 : sum;
    }
  }
  return out;
}
function rrefMatrix(m            )                                                        {
  const mat = m.map((row) => [...row]);
  const rows = mat.length;
  const cols = rows > 0 ? mat[0].length : 0;
  const steps = [];
  let lead = 0;
  let rank = 0;
  for (let r = 0; r < rows; r += 1) {
    if (lead >= cols) break;
    let i = r;
    while (Math.abs(mat[i][lead]) < 1e-11) {
      i += 1;
      if (i === rows) {
        i = r;
        lead += 1;
        if (lead === cols) {
          return { matrix: mat, steps, rank };
        }
      }
    }
    if (i !== r) {
      const tmp = mat[i];
      mat[i] = mat[r];
      mat[r] = tmp;
      steps.push(`F${r + 1} ↔ F${i + 1}`);
    }
    const lv = mat[r][lead];
    if (Math.abs(lv) > 1e-11) {
      rank += 1;
      if (Math.abs(lv - 1) > 1e-11) {
        for (let j = 0; j < cols; j += 1) {
          mat[r][j] /= lv;
        }
        steps.push(`F${r + 1} ← F${r + 1} / ${Number(lv.toPrecision(5))}`);
      }
      for (let k = 0; k < rows; k += 1) {
        if (k !== r && Math.abs(mat[k][lead]) > 1e-11) {
          const factor = mat[k][lead];
          for (let j = 0; j < cols; j += 1) {
            mat[k][j] -= factor * mat[r][j];
            if (Math.abs(mat[k][j]) < 1e-12) mat[k][j] = 0;
          }
          steps.push(`F${k + 1} ← F${k + 1} - (${Number(factor.toPrecision(5))})·F${r + 1}`);
        }
      }
    }
    lead += 1;
  }
  return { matrix: mat, steps, rank };
}
function determinantMatrix(m            )         {
  const n = m.length;
  if (n === 0 || m.some((r) => r.length !== n)) {
    throw new Error("El determinante requiere una matriz cuadrada (n×n)");
  }
  const mat = m.map((r) => [...r]);
  let det = 1;
  for (let i = 0; i < n; i += 1) {
    let pivot = i;
    for (let r = i + 1; r < n; r += 1) {
      if (Math.abs(mat[r][i]) > Math.abs(mat[pivot][i])) pivot = r;
    }
    if (Math.abs(mat[pivot][i]) < 1e-12) return 0;
    if (pivot !== i) {
      const tmp = mat[i];
      mat[i] = mat[pivot];
      mat[pivot] = tmp;
      det *= -1;
    }
    det *= mat[i][i];
    for (let r = i + 1; r < n; r += 1) {
      const factor = mat[r][i] / mat[i][i];
      for (let c = i; c < n; c += 1) {
        mat[r][c] -= factor * mat[i][c];
      }
    }
  }
  return Math.abs(det) < 1e-11 ? 0 : Number(det.toPrecision(10));
}
function inverseMatrix(m            )             {
  const n = m.length;
  if (n === 0 || m.some((r) => r.length !== n)) {
    throw new Error("La inversa requiere una matriz cuadrada (n×n)");
  }
  const det = determinantMatrix(m);
  if (Math.abs(det) < 1e-11) {
    throw new Error("La matriz es singular (det = 0) y no tiene inversa");
  }
  const aug = m.map((row, r) => [
    ...row,
    ...Array.from({ length: n }, (_v, c) => (r === c ? 1 : 0))
  ]);
  const { matrix } = rrefMatrix(aug);
  return matrix.map((row) => row.slice(n).map((v) => (Math.abs(v) < 1e-12 ? 0 : Number(v.toPrecision(8)))));
}
function linearRegression(points                         )
  {
  if (points.length < 2) {
    throw new Error("Se necesitan al menos 2 puntos (x, y) para regresión lineal");
  }
  const n = points.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of points) {
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
    syy += y * y;
  }
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-12) {
    throw new Error("Los valores de x son constantes (pendiente vertical infinita)");
  }
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  const meanY = sy / n;
  let ssRes = 0;
  let ssTot = 0;
  for (const [x, y] of points) {
    const pred = slope * x + intercept;
    ssRes += (y - pred) ** 2;
    ssTot += (y - meanY) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  const mStr = Number(slope.toPrecision(6));
  const bStr = Number(Math.abs(intercept).toPrecision(6));
  const sign = intercept >= 0 ? "+" : "-";
  return {
    slope,
    intercept,
    r2,
    equation: `${mStr}*x ${sign} ${bStr}`
  };
}
M.transposeMatrix = transposeMatrix;
M.multiplyMatrices = multiplyMatrices;
M.rrefMatrix = rrefMatrix;
M.determinantMatrix = determinantMatrix;
M.inverseMatrix = inverseMatrix;
M.linearRegression = linearRegression;
})(typeof globalThis !== "undefined" ? globalThis : window);
