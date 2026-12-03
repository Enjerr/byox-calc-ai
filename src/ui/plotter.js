(function () {
  "use strict";
  const PC = window.CalcAIPlotterCore;
  if (!PC) return;
  const {
    getThemeColors,
    parseCurveAst,
    worldToScreen,
    screenToWorld,
    drawGrid2D,
    drawMarchingSquares,
    draw3DSurface
  } = PC;

  function drawCanvas(state) {
    const E = window.CalcAIEngine;
    const canvas = document.getElementById("graph-canvas");
    if (!canvas || !E) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = getThemeColors();
    if (state.viewMode === "3d") {
      draw3DSurface(ctx, w, h, colors, state);
      return;
    }

    const vp = state.viewport;
    drawGrid2D(ctx, w, h, vp, colors);

    if (state.shadedIntegral && state.shadedIntegral.ast) {
      const { ast, a, b } = state.shadedIntegral;
      const lo = Math.min(a, b), hi = Math.max(a, b), steps = 120;
      const [sx0, sy0] = worldToScreen(lo, 0, w, h, vp);
      ctx.save();
      ctx.fillStyle = colors.primary;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      for (let i = 0; i <= steps; i += 1) {
        const x = lo + ((hi - lo) * i) / steps;
        const y = E.evalReal(ast, { ...state.params, x }, state.angleMode).value;
        if (Number.isFinite(y)) {
          const [sx, sy] = worldToScreen(x, y, w, h, vp);
          ctx.lineTo(sx, sy);
        }
      }
      const [sx1] = worldToScreen(hi, 0, w, h, vp);
      ctx.lineTo(sx1, sy0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const ySpan = vp.yMax - vp.yMin;
    const keyMarkers = [];

    for (const curve of state.curves) {
      if (!curve.visible || !curve.expr.trim()) continue;
      const color = colors.series[curve.colorIdx % colors.series.length];
      const parsed = parseCurveAst(curve);

      if (state.viewMode === "complex" && parsed.ast) {
        const modes = [
          { dash: [], extract: (c) => Math.hypot(c.re, c.im), col: color },
          { dash: [6, 4], extract: (c) => c.re, col: colors.success },
          { dash: [2, 3], extract: (c) => c.im, col: colors.warn }
        ];
        for (const m of modes) {
          ctx.save();
          ctx.strokeStyle = m.col;
          ctx.lineWidth = 2;
          ctx.setLineDash(m.dash);
          ctx.beginPath();
          let penDown = false;
          for (let px = 0; px <= w; px += 2) {
            const [wx] = screenToWorld(px, 0, w, h, vp);
            const c = E.evalComplex(parsed.ast, { ...state.params, x: wx }, state.angleMode);
            const yVal = m.extract(c);
            if (!Number.isFinite(yVal) || Math.abs(yVal) > 1e6) { penDown = false; continue; }
            const [, sy] = worldToScreen(wx, yVal, w, h, vp);
            if (!penDown) { ctx.moveTo(px, sy); penDown = true; } else { ctx.lineTo(px, sy); }
          }
          ctx.stroke();
          ctx.restore();
        }
        continue;
      }

      if (parsed.san.kind === "parametric" && parsed.astX && parsed.astY) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i <= 700; i += 1) {
          const t = -10 + (20 * i) / 700;
          const x = E.evalReal(parsed.astX, { ...state.params, t }, state.angleMode).value;
          const y = E.evalReal(parsed.astY, { ...state.params, t }, state.angleMode).value;
          if (!Number.isFinite(x) || !Number.isFinite(y)) { pen = false; continue; }
          const [sx, sy] = worldToScreen(x, y, w, h, vp);
          if (!pen) { ctx.moveTo(sx, sy); pen = true; } else { ctx.lineTo(sx, sy); }
        }
        ctx.stroke();
        continue;
      }

      if (!parsed.ast) continue;

      if (parsed.san.kind === "polar") {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        let pen = false;
        const maxTheta = state.angleMode === "deg" ? 720 : 4 * Math.PI;
        for (let i = 0; i <= 800; i += 1) {
          const th = (maxTheta * i) / 800;
          const r = E.evalReal(parsed.ast, { ...state.params, theta: th }, state.angleMode).value;
          if (!Number.isFinite(r)) { pen = false; continue; }
          const rad = state.angleMode === "deg" ? (th * Math.PI) / 180 : th;
          const [sx, sy] = worldToScreen(r * Math.cos(rad), r * Math.sin(rad), w, h, vp);
          if (!pen) { ctx.moveTo(sx, sy); pen = true; } else { ctx.lineTo(sx, sy); }
        }
        ctx.stroke();
        continue;
      }

      if (parsed.san.kind === "vertical") {
        const xv = E.evalReal(parsed.ast, state.params, state.angleMode).value;
        if (Number.isFinite(xv)) {
          const [sx] = worldToScreen(xv, 0, w, h, vp);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
          ctx.stroke();
        }
        continue;
      }

      if (parsed.san.kind === "implicit") {
        drawMarchingSquares(ctx, parsed.ast, color, w, h, vp, state);
        continue;
      }

      const evalNode = parsed.ast.type === "equation"
        ? { type: "binary", op: "-", left: parsed.ast.left, right: parsed.ast.right }
        : parsed.ast;

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      let pen = false, prevY = NaN, prevX = NaN;

      for (let px = 0; px <= w; px += 1.5) {
        const [wx] = screenToWorld(px, 0, w, h, vp);
        const y = E.evalReal(evalNode, { ...state.params, x: wx }, state.angleMode).value;
        if (!Number.isFinite(y)) { pen = false; prevY = NaN; prevX = wx; continue; }
        const jump = Number.isFinite(prevY) ? Math.abs(y - prevY) : 0;
        if (Number.isFinite(prevY) && jump > ySpan * 6 && prevY * y < 0) {
          const [ax] = worldToScreen((prevX + wx) / 2, 0, w, h, vp);
          ctx.save();
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.35;
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(ax, 0);
          ctx.lineTo(ax, h);
          ctx.stroke();
          ctx.restore();
          ctx.beginPath();
          pen = false;
        }
        const [, sy] = worldToScreen(wx, y, w, h, vp);
        if (sy < -h * 3 || sy > h * 4) pen = false;
        else if (!pen) { ctx.moveTo(px, sy); pen = true; }
        else ctx.lineTo(px, sy);
        prevY = y;
        prevX = wx;
      }
      ctx.stroke();

      if (state.showKeyPoints && curve.id === state.selectedCurveId && parsed.san.kind === "explicit") {
        const derivAst = E.differentiate(evalNode, "x").derivative;
        const probes = 140;
        let pX = vp.xMin;
        let pY = E.evalReal(evalNode, { ...state.params, x: pX }, state.angleMode).value;
        let pD = E.evalReal(derivAst, { ...state.params, x: pX }, state.angleMode).value;
        for (let k = 1; k <= probes; k += 1) {
          const cX = vp.xMin + ((vp.xMax - vp.xMin) * k) / probes;
          const cY = E.evalReal(evalNode, { ...state.params, x: cX }, state.angleMode).value;
          const cD = E.evalReal(derivAst, { ...state.params, x: cX }, state.angleMode).value;
          if (Number.isFinite(pY) && Number.isFinite(cY) && pY * cY <= 0 && Math.abs(cY - pY) < ySpan * 2) {
            const rx = Math.abs(cY - pY) < 1e-12 ? cX : pX - (pY * (cX - pX)) / (cY - pY);
            if (!keyMarkers.some((m) => Math.abs(m.x - rx) < (vp.xMax - vp.xMin) * 0.03)) {
              keyMarkers.push({ x: rx, y: 0, col: colors.success });
            }
          }
          if (Number.isFinite(pD) && Number.isFinite(cD) && pD * cD <= 0 && Math.abs(cD - pD) < ySpan * 4) {
            const ex = Math.abs(cD - pD) < 1e-12 ? cX : pX - (pD * (cX - pX)) / (cD - pD);
            const ey = E.evalReal(evalNode, { ...state.params, x: ex }, state.angleMode).value;
            if (Number.isFinite(ey) && !keyMarkers.some((m) => Math.abs(m.x - ex) < (vp.xMax - vp.xMin) * 0.03)) {
              keyMarkers.push({ x: ex, y: ey, col: colors.warn });
            }
          }
          pX = cX; pY = cY; pD = cD;
        }
      }
    }

    for (const mk of keyMarkers.slice(0, 12)) {
      const [sx, sy] = worldToScreen(mk.x, mk.y, w, h, vp);
      if (sy < 0 || sy > h) continue;
      ctx.fillStyle = mk.col;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = colors.bg;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = colors.text;
      ctx.font = "11px ui-monospace, monospace";
      ctx.fillText(`(${Number(mk.x.toFixed(2))}, ${Number(mk.y.toFixed(2))})`, sx + 7, sy - 6);
    }

    if (state.scatterPoints && state.scatterPoints.length) {
      for (const [px, py] of state.scatterPoints) {
        const [sx, sy] = worldToScreen(px, py, w, h, vp);
        ctx.fillStyle = colors.warn;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (state.showTangent && state.mouse.inside) {
      const sel = state.curves.find((c) => c.id === state.selectedCurveId && c.visible) || state.curves[0];
      if (sel) {
        const parsed = parseCurveAst(sel);
        if (parsed.ast && parsed.san.kind === "explicit") {
          const x0 = state.mouse.wx;
          const y0 = E.evalReal(parsed.ast, { ...state.params, x: x0 }, state.angleMode).value;
          const dAst = E.differentiate(parsed.ast, "x").derivative;
          const slope = E.evalReal(dAst, { ...state.params, x: x0 }, state.angleMode).value;
          if (Number.isFinite(y0) && Number.isFinite(slope)) {
            const dx = (vp.xMax - vp.xMin) * 0.25;
            const [s1x, s1y] = worldToScreen(x0 - dx, y0 - slope * dx, w, h, vp);
            const [s2x, s2y] = worldToScreen(x0 + dx, y0 + slope * dx, w, h, vp);
            const [cx, cy] = worldToScreen(x0, y0, w, h, vp);
            ctx.save();
            ctx.strokeStyle = colors.warn;
            ctx.lineWidth = 1.8;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(s1x, s1y);
            ctx.lineTo(s2x, s2y);
            ctx.stroke();
            ctx.restore();
            ctx.fillStyle = colors.warn;
            ctx.beginPath();
            ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
            ctx.fill();
            const infoEl = document.getElementById("cursor-readout");
            if (infoEl) infoEl.textContent = `x=${x0.toFixed(3)} · f(x)=${y0.toFixed(3)} · f'(x)=${slope.toFixed(3)}`;
          }
        }
      }
    }
  }

  window.CalcAIPlotter = {
    getThemeColors,
    parseCurveAst,
    worldToScreen,
    screenToWorld,
    drawCanvas
  };
})();
