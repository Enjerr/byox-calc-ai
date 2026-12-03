(function () {
  "use strict";
  const E = window.CalcAIEngine;
  const P = window.CalcAIPlotter;
  const U = window.CalcAIUI;
  if (!E || !P || !U) return;
  const { state, allocCurveId, $, escHtml, redraw, updateHeaderButtons } = U;

  function renderCurveList() {
    const listEl = $("curves-list");
    if (!listEl) return;
    const colors = P.getThemeColors();
    listEl.innerHTML = state.curves
      .map((c) => {
        const san = E.sanitizeMathInput(c.expr);
        const col = colors.series[c.colorIdx % colors.series.length];
        const isSel = c.id === state.selectedCurveId;
        const repairedBadge =
          san.repairs.length > 0 && c.expr.trim()
            ? `<div style="font-size:11px;color:var(--success,#34d399);margin-top:4px;">✓ Auto-interpretado: <code>${escHtml(san.normalized)}</code></div>`
            : "";
        return `
          <div class="curve-row ${isSel ? "selected" : ""}" data-id="${c.id}" style="padding:8px;border:1px solid ${isSel ? col : "var(--border,var(--card-border))"};border-radius:10px;background:var(--card,var(--surface-2));margin-bottom:8px;">
            <div style="display:flex;align-items:center;gap:8px;">
              <input type="checkbox" class="curve-vis" data-id="${c.id}" ${c.visible ? "checked" : ""} title="Mostrar/Ocultar" />
              <span style="width:10px;height:10px;border-radius:999px;background:${col};display:inline-block;flex-shrink:0;"></span>
              <input type="text" class="curve-input" data-id="${c.id}" value="${escHtml(c.expr)}" placeholder="Ej: 2sen x + x², sqrt(x-50), x^2+y^2=16..." style="flex:1;min-width:0;font-family:ui-monospace,monospace;font-size:13px;padding:6px 8px;border-radius:6px;border:1px solid var(--border,var(--card-border));background:var(--background,var(--bg));color:var(--foreground,var(--text));" />
              <button type="button" class="curve-del" data-id="${c.id}" title="Eliminar" style="padding:4px 8px;border-radius:6px;border:1px solid var(--border,var(--card-border));background:transparent;color:var(--muted-foreground,var(--muted));cursor:pointer;">✕</button>
            </div>
            ${repairedBadge}
          </div>
        `;
      })
      .join("");
  }

  function renderDiagnostics() {
    const box = $("diag-panel");
    if (!box) return;
    const sel = state.curves.find((c) => c.id === state.selectedCurveId) || state.curves[0];
    if (!sel) {
      box.innerHTML = "";
      return;
    }
    const diags = E.diagnoseExpressionForPlot(sel.expr, state.viewport, state.params, state.angleMode);
    box.innerHTML = diags
      .map((d, idx) => {
        const badgeColor =
          d.severity === "error"
            ? "var(--error,#f87171)"
            : d.severity === "warning"
            ? "var(--warning,#fbbf24)"
            : d.severity === "ok"
            ? "var(--success,#34d399)"
            : "var(--primary,#38bdf8)";
        const icon = d.severity === "error" ? "⛔" : d.severity === "warning" ? "⚠️" : d.severity === "ok" ? "✅" : "💡";
        const fixBtn = d.fixAction
          ? `<button type="button" class="diag-fix-btn" data-didx="${idx}" style="margin-top:8px;padding:5px 10px;border-radius:6px;border:none;background:${badgeColor};color:#06101c;font-weight:700;font-size:12px;cursor:pointer;">✨ ${escHtml(d.fixAction.label)}</button>`
          : "";
        return `
          <div style="border-left:3px solid ${badgeColor};padding:8px 10px;background:var(--card,var(--surface-2));border-radius:0 8px 8px 0;margin-bottom:8px;font-size:12px;">
            <div style="font-weight:700;color:${badgeColor};">${icon} ${escHtml(d.title)}</div>
            <div style="margin-top:3px;color:var(--foreground,var(--text));">${escHtml(d.message)}</div>
            ${d.suggestion ? `<div style="margin-top:3px;color:var(--muted-foreground,var(--muted));">👉 ${escHtml(d.suggestion)}</div>` : ""}
            ${fixBtn}
          </div>
        `;
      })
      .join("");
    box._lastDiags = diags;
  }

  function renderSliders() {
    const el = $("sliders-box");
    if (!el) return;
    const usedVars = new Set(state.activeSliders);
    for (const c of state.curves) {
      const parsed = P.parseCurveAst(c);
      if (parsed.ast) {
        for (const v of E.collectVariables(parsed.ast)) {
          if (!["x", "y", "t", "theta"].includes(v) && state.params[v] !== undefined) {
            usedVars.add(v);
          }
        }
      }
    }
    const list = Array.from(usedVars);
    if (list.length === 0) {
      el.innerHTML = "";
      return;
    }
    el.innerHTML = `
      <div style="font-size:12px;font-weight:700;margin:8px 0 6px;color:var(--muted-foreground,var(--muted));">DESLIZADORES DE PARÁMETROS</div>
      ${list
        .map((v) => {
          const val = state.params[v] ?? 1;
          const anim = Boolean(state.animTimers[v]);
          return `
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12px;">
              <button type="button" class="slider-play" data-var="${escHtml(v)}" style="padding:2px 7px;border-radius:6px;border:1px solid var(--border,var(--card-border));background:transparent;color:var(--foreground,var(--text));cursor:pointer;">${anim ? "⏸" : "▶"}</button>
              <strong style="min-width:24px;font-family:ui-monospace,monospace;">${escHtml(v)}</strong>
              <input type="range" class="param-range" data-var="${escHtml(v)}" min="-10" max="10" step="0.1" value="${val}" style="flex:1;" />
              <span style="min-width:38px;text-align:right;font-family:ui-monospace,monospace;">${Number(val).toFixed(1)}</span>
            </div>
          `;
        })
        .join("")}
    `;
  }

  function renderTable() {
    const box = $("table-box");
    if (!box) return;
    if (!state.showTable) {
      box.innerHTML = "";
      return;
    }
    const sel = state.curves.find((c) => c.id === state.selectedCurveId) || state.curves[0];
    const parsed = sel ? P.parseCurveAst(sel) : null;
    if (!parsed || !parsed.ast) {
      box.innerHTML = `<div style="font-size:12px;color:var(--muted-foreground,var(--muted));">Selecciona una función f(x) válida para ver la tabla de valores.</div>`;
      return;
    }
    const dAst = E.differentiate(parsed.ast, "x").derivative;
    const rows = [];
    for (let x = -5; x <= 5; x += 1) {
      const fy = E.evalReal(parsed.ast, { ...state.params, x }, state.angleMode);
      const dy = E.evalReal(dAst, { ...state.params, x }, state.angleMode);
      rows.push(
        `<tr><td style="padding:4px 8px;">${x}</td><td style="padding:4px 8px;">${Number.isFinite(fy.value) ? Number(fy.value.toPrecision(5)) : (fy.domainIssue || "undef")}</td><td style="padding:4px 8px;">${Number.isFinite(dy.value) ? Number(dy.value.toPrecision(5)) : "—"}</td></tr>`
      );
    }
    box.innerHTML = `
      <table style="width:100%;border-collapse:collapse;font-family:ui-monospace,monospace;font-size:12px;margin-top:8px;">
        <thead><tr style="border-bottom:1px solid var(--border,var(--card-border));color:var(--muted-foreground,var(--muted));"><th style="text-align:left;padding:4px 8px;">x</th><th style="text-align:left;padding:4px 8px;">f(x)</th><th style="text-align:left;padding:4px 8px;">f'(x)</th></tr></thead>
        <tbody>${rows.join("")}</tbody>
      </table>
    `;
  }

  function applyFixAction(fix) {
    if (!fix) return;
    if (fix.type === "auto-fit" && fix.payload) {
      state.viewport = { ...fix.payload };
      if (state.viewMode !== "2d") state.viewMode = "2d";
    } else if (fix.type === "add-sliders" && Array.isArray(fix.payload)) {
      for (const v of fix.payload) {
        if (state.params[v] === undefined) state.params[v] = 1;
        if (!state.activeSliders.includes(v)) state.activeSliders.push(v);
      }
      renderSliders();
    } else if (fix.type === "switch-rad") {
      state.angleMode = "rad";
      updateHeaderButtons();
    } else if (fix.type === "switch-complex") {
      state.viewMode = "complex";
      updateHeaderButtons();
    } else if (fix.type === "switch-3d") {
      state.viewMode = "3d";
      updateHeaderButtons();
    } else if (fix.type === "set-expr" && typeof fix.payload === "string") {
      const sel = state.curves.find((c) => c.id === state.selectedCurveId);
      if (sel) sel.expr = fix.payload;
      renderCurveList();
    }
    renderDiagnostics();
    renderTable();
    redraw();
  }

  function addCurveExpr(expr) {
    const id = allocCurveId();
    state.curves.push({ id, expr, visible: true, colorIdx: state.curves.length % 6 });
    state.selectedCurveId = id;
    renderCurveList();
    renderDiagnostics();
    renderSliders();
    renderTable();
    redraw();
  }

  Object.assign(U, {
    renderCurveList,
    renderDiagnostics,
    renderSliders,
    renderTable,
    applyFixAction,
    addCurveExpr
  });
})();
