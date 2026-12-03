(function () {
  "use strict";
  const E = window.CalcAIEngine;
  const U = window.CalcAIUI;
  if (!E || !U) return;
  const { state, $, escHtml, redraw, updateHeaderButtons } = U;

  function runStepCheckerUI() {
    const mode = $("step-mode").value;
    const prob = $("step-problem").value;
    const lines = $("step-lines").value;
    const report = E.checkSolutionSteps(mode, prob, lines, state.angleMode);
    const out = $("step-results");
    if (!out) return;

    const sumColor = report.allValid ? "var(--success,#34d399)" : "var(--error,#f87171)";
    const compareBtn = report.plotCompare
      ? `<button type="button" id="step-plot-cmp" style="margin-top:8px;padding:6px 12px;border-radius:8px;border:none;background:var(--primary,#38bdf8);color:#06101c;font-weight:700;font-size:12px;cursor:pointer;">📈 Ver comparación gráfica (Real vs Tu paso)</button>`
      : "";

    out.innerHTML = `
      <div style="padding:10px 12px;border-radius:10px;border:1px solid ${sumColor};background:var(--card,var(--surface-2));margin-bottom:10px;font-size:13px;">
        <strong style="color:${sumColor};">${report.allValid ? "✅ Verificación superada" : "❌ Error localizado"}</strong>
        <div style="margin-top:4px;">${escHtml(report.summary)}</div>
        ${compareBtn}
      </div>
      ${report.steps
        .map((st) => {
          const stCol = st.status === "error" ? "var(--error,#f87171)" : st.status === "valid" ? "var(--success,#34d399)" : "var(--primary,#38bdf8)";
          const ico = st.status === "error" ? "❌" : st.status === "valid" ? "✅" : "🚩";
          return `
            <div style="border-left:3px solid ${stCol};padding:8px 10px;border-radius:0 8px 8px 0;background:var(--card,var(--surface-2));margin-bottom:8px;font-size:12px;">
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <code>Paso ${st.index + 1}: ${escHtml(st.raw)}</code>
                <span style="color:${stCol};font-weight:700;">${ico} ${st.status.toUpperCase()}</span>
              </div>
              <div style="margin-top:4px;">${escHtml(st.diagnosis)}</div>
              ${st.ruleHint ? `<div style="margin-top:3px;color:var(--muted-foreground,var(--muted));">📘 Regla: ${escHtml(st.ruleHint)}</div>` : ""}
              ${st.counterexample ? `<div style="margin-top:3px;color:var(--warning,#fbbf24);">🔎 Contraejemplo: ${escHtml(st.counterexample)}</div>` : ""}
              ${st.expected && st.status === "error" ? `<div style="margin-top:3px;color:var(--success,#34d399);">✓ Esperado: <code>${escHtml(st.expected)}</code></div>` : ""}
            </div>
          `;
        })
        .join("")}
    `;

    const cmpBtn = $("step-plot-cmp");
    if (cmpBtn && report.plotCompare) {
      cmpBtn.onclick = () => {
        state.viewMode = "2d";
        state.curves = [
          { id: "cmpA", expr: report.plotCompare.exprA, visible: true, colorIdx: 1 },
          { id: "cmpB", expr: report.plotCompare.exprB, visible: true, colorIdx: 3 }
        ];
        state.selectedCurveId = "cmpA";
        state.shadedIntegral = null;
        updateHeaderButtons();
        U.renderCurveList();
        U.renderDiagnostics();
        redraw();
      };
    }
  }

  function runCasAction(op) {
    const raw = $("cas-input").value.trim();
    const out = $("cas-output");
    if (!raw || !out) return;
    const san = E.sanitizeMathInput(raw);
    const exprStr = san.rhs || san.normalized;
    try {
      const ast = E.parseExpression(exprStr);
      if (op === "diff") {
        const res = E.differentiate(ast, "x");
        const dStr = E.astToString(res.derivative);
        out.innerHTML = `
          <div><strong>Derivada:</strong> <code>${escHtml(dStr)}</code></div>
          <div style="margin-top:6px;font-size:12px;color:var(--muted-foreground,var(--muted));">${res.steps.map((s) => "• " + escHtml(s)).join("<br>")}</div>
          <button type="button" id="cas-plot-btn" style="margin-top:8px;padding:5px 10px;border-radius:6px;border:none;background:var(--primary,#38bdf8);color:#06101c;font-weight:700;font-size:12px;cursor:pointer;">Añadir f'(x) a gráfica</button>
        `;
        $("cas-plot-btn").onclick = () => U.addCurveExpr(dStr);
      } else if (op === "int") {
        const a = Number($("cas-a").value || 0);
        const b = Number($("cas-b").value || 3);
        const sym = E.integrateSymbolic(ast, "x");
        const num = E.integrateNumeric(ast, "x", a, b, state.params, state.angleMode);
        const symText = sym.antiderivative ? `${E.astToString(sym.antiderivative)} + C` : "Sin primitiva elemental cerrada (calculada numéricamente)";
        out.innerHTML = `
          <div><strong>Primitiva simbólica:</strong> <code>${escHtml(symText)}</code></div>
          <div style="margin-top:4px;"><strong>Integral definida [${a}, ${b}]:</strong> <code>${Number.isFinite(num.value) ? Number(num.value.toPrecision(8)) : escHtml(num.warning || "Indefinida")}</code></div>
          <button type="button" id="cas-shade-btn" style="margin-top:8px;padding:5px 10px;border-radius:6px;border:none;background:var(--success,#34d399);color:#06101c;font-weight:700;font-size:12px;cursor:pointer;">Sombrear área en gráfica</button>
        `;
        $("cas-shade-btn").onclick = () => {
          state.viewMode = "2d";
          state.shadedIntegral = { ast, a, b };
          if (!state.curves.some((c) => E.sanitizeMathInput(c.expr).normalized === san.normalized)) {
            U.addCurveExpr(exprStr);
          } else {
            redraw();
          }
        };
      } else if (op === "solve") {
        const lhs = ast.type === "equation" ? ast.left : ast;
        const rhs = ast.type === "equation" ? ast.right : { type: "number", value: 0 };
        const sol = E.solveEquation(lhs, rhs, "x", state.params, state.angleMode);
        out.innerHTML = `
          <div><strong>Soluciones:</strong> <code>${escHtml(sol.exactText.join(", ") || "Ninguna encontrada")}</code></div>
          <div style="margin-top:6px;font-size:12px;color:var(--muted-foreground,var(--muted));">${sol.steps.map((s) => "• " + escHtml(s)).join("<br>")}</div>
        `;
      } else if (op === "limit") {
        const tStr = ($("cas-lim-target").value || "0").trim().toLowerCase();
        const target = tStr === "inf" || tStr === "+inf" ? Infinity : tStr === "-inf" ? -Infinity : Number(tStr);
        const lim = E.computeLimit(ast, "x", target, state.params, state.angleMode);
        out.innerHTML = `
          <div><strong>Límite (x → ${escHtml(tStr)}):</strong> <code>${lim.exists ? lim.value : "No existe"}</code> (${escHtml(lim.classification)})</div>
          <div style="margin-top:4px;font-size:12px;">${escHtml(lim.explanation)}</div>
        `;
      } else if (op === "taylor") {
        const order = Number($("cas-taylor-order").value || 4);
        const center = Number($("cas-a").value || 0);
        const tay = E.taylorSeries(ast, "x", center, order, state.angleMode);
        const pStr = E.astToString(tay.polynomial);
        out.innerHTML = `
          <div><strong>Polinomio de Taylor (orden ${order} en x₀=${center}):</strong></div>
          <code style="display:block;margin-top:4px;">${escHtml(pStr)}</code>
          <button type="button" id="cas-tay-plot" style="margin-top:8px;padding:5px 10px;border-radius:6px;border:none;background:var(--primary,#38bdf8);color:#06101c;font-weight:700;font-size:12px;cursor:pointer;">Comparar con f(x) en gráfica</button>
        `;
        $("cas-tay-plot").onclick = () => {
          state.viewMode = "2d";
          state.curves = [
            { id: "tayF", expr: exprStr, visible: true, colorIdx: 0 },
            { id: "tayP", expr: pStr, visible: true, colorIdx: 3 }
          ];
          state.selectedCurveId = "tayF";
          U.renderCurveList();
          U.renderDiagnostics();
          redraw();
        };
      }
    } catch (err) {
      out.innerHTML = `<span style="color:var(--error,#f87171);">Error: ${escHtml(err instanceof Error ? err.message : String(err))}</span>`;
    }
  }

  function runMatrixAction(op) {
    const raw = $("matrix-input").value.trim();
    const out = $("matrix-output");
    if (!raw || !out) return;
    try {
      const data = JSON.parse(raw);
      if (op === "linreg") {
        const reg = E.linearRegression(data);
        out.innerHTML = `
          <div><strong>Recta:</strong> <code>y = ${escHtml(reg.equation)}</code> · <strong>R² = ${reg.r2.toFixed(6)}</strong></div>
          <button type="button" id="linreg-plot" style="margin-top:6px;padding:5px 10px;border-radius:6px;border:none;background:var(--success,#34d399);color:#06101c;font-weight:700;font-size:12px;cursor:pointer;">Graficar puntos + recta</button>
        `;
        $("linreg-plot").onclick = () => {
          state.viewMode = "2d";
          state.scatterPoints = data;
          state.curves = [{ id: "reg", expr: reg.equation, visible: true, colorIdx: 0 }];
          state.selectedCurveId = "reg";
          U.renderCurveList();
          redraw();
        };
        return;
      }
      if (op === "det") out.innerHTML = `<strong>Determinante:</strong> <code>${E.determinantMatrix(data)}</code>`;
      else if (op === "inv") out.innerHTML = `<strong>Inversa:</strong> <pre style="margin:4px 0 0;">${escHtml(JSON.stringify(E.inverseMatrix(data)))}</pre>`;
      else if (op === "trans") out.innerHTML = `<strong>Transpuesta:</strong> <pre style="margin:4px 0 0;">${escHtml(JSON.stringify(E.transposeMatrix(data)))}</pre>`;
      else if (op === "rref") {
        const rr = E.rrefMatrix(data);
        out.innerHTML = `
          <div><strong>Rango = ${rr.rank}</strong> · RREF:</div>
          <pre style="margin:4px 0;">${escHtml(rr.matrix.map((r) => "[ " + r.map((v) => Number(v.toPrecision(5))).join(", ") + " ]").join("\n"))}</pre>
          <div style="font-size:11px;color:var(--muted-foreground,var(--muted));">${rr.steps.map((s) => "• " + escHtml(s)).join("<br>")}</div>
        `;
      }
    } catch (err) {
      out.innerHTML = `<span style="color:var(--error,#f87171);">Error: ${escHtml(err instanceof Error ? err.message : String(err))}</span>`;
    }
  }

  Object.assign(U, {
    runStepCheckerUI,
    runCasAction,
    runMatrixAction
  });
})();
