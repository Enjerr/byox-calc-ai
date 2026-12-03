(function () {
  "use strict";

  function getThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const pick = (names, fallback) => {
      for (const n of names) {
        const v = cs.getPropertyValue(n).trim();
        if (v) return v;
      }
      return fallback;
    };
    return {
      bg: pick(["--canvas-bg", "--card", "--background"], "#0f172a"),
      grid: pick(["--border", "--card-border"], "#24324d"),
      text: pick(["--foreground", "--text"], "#e2e8f0"),
      muted: pick(["--muted-foreground", "--muted"], "#94a3b8"),
      primary: pick(["--primary", "--accent"], "#38bdf8"),
      success: pick(["--success"], "#34d399"),
      warn: pick(["--warning"], "#fbbf24"),
      error: pick(["--error"], "#f87171"),
      series: [
        pick(["--chart-1", "--primary"], "#38bdf8"),
        pick(["--chart-2", "--success"], "#34d399"),
        pick(["--chart-3"], "#f472b6"),
        pick(["--chart-4", "--warning"], "#fbbf24"),
        pick(["--chart-5"], "#a78bfa"),
        pick(["--chart-6"], "#fb7185")
      ]
    };
  }

  function parseCurveAst(curve) {
    const E = window.CalcAIEngine;
    const san = E.sanitizeMathInput(curve.expr);
    if (!curve.expr.trim() || san.kind === "command" || san.kind === "matrix") {
      return { san, ast: null };
    }
    if (san.kind === "parametric" && san.paramExprs) {
      try {
        return {
          san,
          astX: E.parseExpression(san.paramExprs[0]),
          astY: E.parseExpression(san.paramExprs[1]),
          ast: null
        };
      } catch {
        return { san, ast: null };
      }
    }
    const target = san.kind === "explicit" || san.kind === "polar" || san.kind === "surface3d" || san.kind === "vertical"
      ? (san.rhs || san.normalized)
      : san.normalized;
    try {
      const ast = E.parseExpression(target);
      return { san, ast };
    } catch {
      return { san, ast: null };
    }
  }

  function worldToScreen(wx, wy, w, h, vp) {
    const sx = ((wx - vp.xMin) / (vp.xMax - vp.xMin)) * w;
    const sy = h - ((wy - vp.yMin) / (vp.yMax - vp.yMin)) * h;
    return [sx, sy];
  }

  function screenToWorld(px, py, w, h, vp) {
    const wx = vp.xMin + (px / w) * (vp.xMax - vp.xMin);
    const wy = vp.yMax - (py / h) * (vp.yMax - vp.yMin);
    return [wx, wy];
  }

  function niceStep(span) {
    const raw = span / 8;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-12, raw))));
    const norm = raw / mag;
    if (norm < 1.5) return 1 * mag;
    if (norm < 3.5) return 2 * mag;
    if (norm < 7.5) return 5 * mag;
    return 10 * mag;
  }

  function drawGrid2D(ctx, w, h, vp, colors) {
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, w, h);

    const xStep = niceStep(vp.xMax - vp.xMin);
    const yStep = niceStep(vp.yMax - vp.yMin);

    ctx.lineWidth = 1;
    ctx.font = "11px ui-monospace, monospace";
    ctx.strokeStyle = colors.grid;
    ctx.globalAlpha = 0.55;

    const xStart = Math.ceil(vp.xMin / xStep) * xStep;
    for (let x = xStart; x <= vp.xMax; x += xStep) {
      const [sx] = worldToScreen(x, 0, w, h, vp);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }

    const yStart = Math.ceil(vp.yMin / yStep) * yStep;
    for (let y = yStart; y <= vp.yMax; y += yStep) {
      const [, sy] = worldToScreen(0, y, w, h, vp);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 1.5;
    if (vp.xMin <= 0 && vp.xMax >= 0) {
      const [ax] = worldToScreen(0, 0, w, h, vp);
      ctx.beginPath();
      ctx.moveTo(ax, 0);
      ctx.lineTo(ax, h);
      ctx.stroke();
    }
    if (vp.yMin <= 0 && vp.yMax >= 0) {
      const [, ay] = worldToScreen(0, 0, w, h, vp);
      ctx.beginPath();
      ctx.moveTo(0, ay);
      ctx.lineTo(w, ay);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.85;
    ctx.fillStyle = colors.muted;
    const labelY = vp.yMin <= 0 && vp.yMax >= 0 ? Math.min(h - 16, Math.max(12, worldToScreen(0, 0, w, h, vp)[1] + 13)) : h - 8;
    for (let x = xStart; x <= vp.xMax; x += xStep) {
      if (Math.abs(x) < xStep * 1e-4) continue;
      const [sx] = worldToScreen(x, 0, w, h, vp);
      ctx.fillText(String(Number(x.toPrecision(4))), sx + 3, labelY);
    }
    const labelX = vp.xMin <= 0 && vp.xMax >= 0 ? Math.max(6, Math.min(w - 38, worldToScreen(0, 0, w, h, vp)[0] + 5)) : 6;
    for (let y = yStart; y <= vp.yMax; y += yStep) {
      if (Math.abs(y) < yStep * 1e-4) continue;
      const [, sy] = worldToScreen(0, y, w, h, vp);
      ctx.fillText(String(Number(y.toPrecision(4))), labelX, sy - 4);
    }
    ctx.globalAlpha = 1;
  }

  function drawMarchingSquares(ctx, ast, color, w, h, vp, state) {
    const E = window.CalcAIEngine;
    const diffNode = ast.type === "equation" ? { type: "binary", op: "-", left: ast.left, right: ast.right } : ast;
    const cols = 88;
    const rows = 88;
    const field = [];
    for (let iy = 0; iy <= rows; iy += 1) {
      const row = [];
      const y = vp.yMax - (iy / rows) * (vp.yMax - vp.yMin);
      for (let ix = 0; ix <= cols; ix += 1) {
        const x = vp.xMin + (ix / cols) * (vp.xMax - vp.xMin);
        row.push(E.evalReal(diffNode, { ...state.params, x, y }, state.angleMode).value);
      }
      field.push(row);
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();

    const interp = (p1, p2, v1, v2) => {
      const denom = v2 - v1;
      if (Math.abs(denom) < 1e-12) return [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
      const t = Math.max(0, Math.min(1, -v1 / denom));
      return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
    };

    for (let iy = 0; iy < rows; iy += 1) {
      const sy0 = (iy / rows) * h;
      const sy1 = ((iy + 1) / rows) * h;
      for (let ix = 0; ix < cols; ix += 1) {
        const sx0 = (ix / cols) * w;
        const sx1 = ((ix + 1) / cols) * w;
        const vTL = field[iy][ix];
        const vTR = field[iy][ix + 1];
        const vBR = field[iy + 1][ix + 1];
        const vBL = field[iy + 1][ix];
        if (![vTL, vTR, vBR, vBL].every(Number.isFinite)) continue;
        const code = (vTL > 0 ? 8 : 0) | (vTR > 0 ? 4 : 0) | (vBR > 0 ? 2 : 0) | (vBL > 0 ? 1 : 0);
        if (code === 0 || code === 15) continue;

        const top = interp([sx0, sy0], [sx1, sy0], vTL, vTR);
        const right = interp([sx1, sy0], [sx1, sy1], vTR, vBR);
        const bottom = interp([sx0, sy1], [sx1, sy1], vBL, vBR);
        const left = interp([sx0, sy0], [sx0, sy1], vTL, vBL);

        const segs = [];
        switch (code) {
          case 1: case 14: segs.push([left, bottom]); break;
          case 2: case 13: segs.push([bottom, right]); break;
          case 3: case 12: segs.push([left, right]); break;
          case 4: case 11: segs.push([top, right]); break;
          case 5: segs.push([left, top], [bottom, right]); break;
          case 6: case 9: segs.push([top, bottom]); break;
          case 7: case 8: segs.push([left, top]); break;
          case 10: segs.push([top, right], [left, bottom]); break;
        }
        for (const [pA, pB] of segs) {
          ctx.moveTo(pA[0], pA[1]);
          ctx.lineTo(pB[0], pB[1]);
        }
      }
    }
    ctx.stroke();
  }

  function draw3DSurface(ctx, w, h, colors, state) {
    const E = window.CalcAIEngine;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, w, h);

    const active = state.curves.find((c) => c.visible && (c.id === state.selectedCurveId || E.sanitizeMathInput(c.expr).kind === "surface3d")) || state.curves[0];
    let ast = null;
    if (active) {
      ast = parseCurveAst(active).ast || null;
    }
    if (!ast) {
      ctx.fillStyle = colors.muted;
      ctx.font = "14px sans-serif";
      ctx.fillText("Escribe una superficie como z = sin(x)*cos(y)", 24, 40);
      return;
    }

    const vp = state.viewport;
    const N = 26;
    const grid = [];
    let zMin = Infinity;
    let zMax = -Infinity;

    for (let i = 0; i <= N; i += 1) {
      const row = [];
      const x = vp.xMin + (i / N) * (vp.xMax - vp.xMin);
      for (let j = 0; j <= N; j += 1) {
        const y = vp.yMin + (j / N) * (vp.yMax - vp.yMin);
        const z = E.evalReal(ast, { ...state.params, x, y }, state.angleMode).value;
        if (Number.isFinite(z)) {
          zMin = Math.min(zMin, z);
          zMax = Math.max(zMax, z);
        }
        row.push({ x, y, z });
      }
      grid.push(row);
    }

    const xMid = (vp.xMin + vp.xMax) / 2;
    const yMid = (vp.yMin + vp.yMax) / 2;
    const xyScale = 2 / Math.max(1e-4, vp.xMax - vp.xMin);
    const zSpan = Math.max(1e-4, Number.isFinite(zMax - zMin) ? zMax - zMin : 2);
    const zMid = Number.isFinite(zMin) && Number.isFinite(zMax) ? (zMin + zMax) / 2 : 0;
    const zScale = 1.2 / zSpan;

    const cy = Math.cos(state.rot3d.yaw);
    const sy = Math.sin(state.rot3d.yaw);
    const cp = Math.cos(state.rot3d.pitch);
    const sp = Math.sin(state.rot3d.pitch);
    const scalePx = Math.min(w, h) * 0.34;

    function project(pt) {
      const nx = (pt.x - xMid) * xyScale;
      const ny = (pt.y - yMid) * xyScale;
      const nz = (pt.z - zMid) * zScale;
      const x1 = nx * cy - ny * sy;
      const y1 = nx * sy + ny * cy;
      const y2 = y1 * cp - nz * sp;
      const z2 = y1 * sp + nz * cp;
      const persp = 3.6 / (3.6 - y2 * 0.6);
      return {
        sx: w / 2 + x1 * scalePx * persp,
        sy: h / 2 - z2 * scalePx * persp,
        depth: y2
      };
    }

    const quads = [];
    for (let i = 0; i < N; i += 1) {
      for (let j = 0; j < N; j += 1) {
        const p00 = grid[i][j], p10 = grid[i + 1][j], p11 = grid[i + 1][j + 1], p01 = grid[i][j + 1];
        if (![p00.z, p10.z, p11.z, p01.z].every(Number.isFinite)) continue;
        const avgZ = (p00.z + p10.z + p11.z + p01.z) / 4;
        const q00 = project(p00), q10 = project(p10), q11 = project(p11), q01 = project(p01);
        quads.push({
          pts: [q00, q10, q11, q01],
          depth: (q00.depth + q10.depth + q11.depth + q01.depth) / 4,
          normZ: (avgZ - zMin) / zSpan
        });
      }
    }

    quads.sort((a, b) => a.depth - b.depth);
    for (const q of quads) {
      const hue = 215 - q.normZ * 170;
      ctx.fillStyle = `hsla(${hue}, 82%, 52%, 0.72)`;
      ctx.strokeStyle = `hsla(${hue}, 85%, 72%, 0.45)`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(q.pts[0].sx, q.pts[0].sy);
      ctx.lineTo(q.pts[1].sx, q.pts[1].sy);
      ctx.lineTo(q.pts[2].sx, q.pts[2].sy);
      ctx.lineTo(q.pts[3].sx, q.pts[3].sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = colors.muted;
    ctx.font = "12px ui-monospace, monospace";
    ctx.fillText(`Vista 3D (arrastra para rotar) · z ∈ [${Number(zMin.toPrecision(4))}, ${Number(zMax.toPrecision(4))}]`, 14, 22);
  }

  window.CalcAIPlotterCore = {
    getThemeColors,
    parseCurveAst,
    worldToScreen,
    screenToWorld,
    drawGrid2D,
    drawMarchingSquares,
    draw3DSurface
  };
})();
