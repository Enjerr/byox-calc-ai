(function () {
  "use strict";
  const E = window.CalcAIEngine;
  const P = window.CalcAIPlotter;
  if (!E || !P) return;

  const PRESETS = {
    classic: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -8, xMax: 8, yMin: -6, yMax: 6 },
      curves: [
        { id: "c1", expr: "x^3 - 3*x", visible: true, colorIdx: 0 },
        { id: "c2", expr: "2sen x", visible: true, colorIdx: 1 }
      ]
    },
    out_x: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
      curves: [{ id: "c1", expr: "sqrt(x - 50)", visible: true, colorIdx: 0 }]
    },
    complex_only: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
      curves: [{ id: "c1", expr: "sqrt(-x^2 - 1)", visible: true, colorIdx: 2 }]
    },
    missing_params: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
      curves: [{ id: "c1", expr: "a*x^2 + b*x + c", visible: true, colorIdx: 0 }]
    },
    impossible_implicit: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
      curves: [{ id: "c1", expr: "x^2 + y^2 = -4", visible: true, colorIdx: 3 }]
    },
    asymptote: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -8, xMax: 10, yMin: -10, yMax: 10 },
      curves: [{ id: "c1", expr: "1/(x - 2)", visible: true, colorIdx: 0 }]
    },
    implicit_lemniscate: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -6, xMax: 6, yMin: -4.5, yMax: 4.5 },
      curves: [{ id: "c1", expr: "(x^2 + y^2)^2 = 16*(x^2 - y^2)", visible: true, colorIdx: 4 }]
    },
    polar_rose: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -5.5, xMax: 5.5, yMin: -5.5, yMax: 5.5 },
      curves: [{ id: "c1", expr: "r = 4*sin(2*theta)", visible: true, colorIdx: 1 }]
    },
    parametric: {
      viewMode: "2d",
      angleMode: "rad",
      viewport: { xMin: -6, xMax: 6, yMin: -6, yMax: 6 },
      curves: [{ id: "c1", expr: "param(4*sin(3*t), 4*cos(2*t))", visible: true, colorIdx: 5 }]
    },
    surface3d: {
      viewMode: "3d",
      angleMode: "rad",
      viewport: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
      curves: [{ id: "c1", expr: "z = 3*sin(sqrt(x^2+y^2))/(0.6 + 0.15*(x^2+y^2))", visible: true, colorIdx: 0 }]
    }
  };

  const STEP_PRESETS = {
    freshman: { mode: "algebra", problem: "(x + 3)^2", steps: "x^2 + 9" },
    lost_root: { mode: "algebra", problem: "x^2 = 9", steps: "x = 3" },
    sign_error: { mode: "algebra", problem: "2x + 4 = 10", steps: "2x = 14\nx = 7" },
    chain_rule: { mode: "derivative", problem: "sin(2*x)", steps: "cos(2*x)" },
    integral_factor: { mode: "integral", problem: "cos(3*x)", steps: "sin(3*x) + C" }
  };

  let nextId = 3;
  function allocCurveId() {
    return "c" + nextId++;
  }

  const state = {
    angleMode: "rad",
    viewMode: "2d",
    activeTab: "plot",
    showKeyPoints: true,
    showTangent: false,
    showTable: false,
    showKeypad: false,
    viewport: { xMin: -8, xMax: 8, yMin: -6, yMax: 6 },
    rot3d: { yaw: 0.65, pitch: 0.55 },
    curves: [
      { id: "c1", expr: "x^3 - 3*x", visible: true, colorIdx: 0 },
      { id: "c2", expr: "2sen x", visible: true, colorIdx: 1 }
    ],
    selectedCurveId: "c1",
    params: { a: 1, b: 0, c: 0, k: 1 },
    activeSliders: [],
    animTimers: {},
    shadedIntegral: null,
    scatterPoints: null,
    mouse: { inside: false, px: 0, py: 0, wx: 0, wy: 0 },
    dragging: false,
    dragStart: { px: 0, py: 0, vp: null, rot: null },
    chatMessages: [
      {
        role: "ai",
        html: "Hola, soy <strong>CalcAI</strong>. Puedo explicarte por qué falla una gráfica, revisar paso a paso dónde te equivocaste al derivar/integrar/despejar, o calcular derivadas, integrales y límites. Prueba a preguntarme o carga uno de los casos con error."
      }
    ],
    settings: { provider: "local", apiKey: "" }
  };

  try {
    const saved = localStorage.getItem("calcai_byok_settings");
    if (saved) state.settings = JSON.parse(saved);
  } catch {
  }

  function $(id) {
    return document.getElementById(id);
  }

  function escHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function redraw() {
    P.drawCanvas(state);
  }

  function updateHeaderButtons() {
    if ($("angle-btn")) $("angle-btn").textContent = state.angleMode.toUpperCase();
    document.querySelectorAll(".view-btn").forEach((b) => {
      const m = b.getAttribute("data-view");
      const active = m === state.viewMode;
      b.style.background = active ? "var(--primary,#38bdf8)" : "transparent";
      b.style.color = active ? "#06101c" : "var(--foreground,var(--text))";
    });
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".left-tab-btn").forEach((b) => {
      const active = b.getAttribute("data-tab") === tab;
      b.style.background = active ? "var(--primary,#38bdf8)" : "transparent";
      b.style.color = active ? "#06101c" : "var(--muted-foreground,var(--muted))";
    });
    document.querySelectorAll(".tab-pane").forEach((p) => {
      p.style.display = p.getAttribute("data-pane") === tab ? "block" : "none";
    });
  }

  function renderChat() {
    const box = $("chat-log");
    if (!box) return;
    box.innerHTML = state.chatMessages
      .map(
        (m) => `
          <div style="margin-bottom:8px;padding:8px 10px;border-radius:10px;font-size:12px;background:${m.role === "user" ? "var(--primary,#38bdf8)" : "var(--card,var(--surface-2))"};color:${m.role === "user" ? "#06101c" : "var(--foreground,var(--text))"};align-self:${m.role === "user" ? "flex-end" : "flex-start"};max-width:92%;">
            ${m.html}
          </div>
        `
      )
      .join("");
    box.scrollTop = box.scrollHeight;
  }

  async function askTutor(promptText) {
    const q = promptText.trim();
    if (!q) return;
    state.chatMessages.push({ role: "user", html: escHtml(q) });
    renderChat();

    const low = q.toLowerCase();
    let localHtml = "";
    const activeCurve = state.curves.find((c) => c.id === state.selectedCurveId) || state.curves[0];

    if (low.includes("grafic") || low.includes("gráfic") || low.includes("ve") || low.includes("falla") || low.includes("dominio")) {
      const targetExpr = activeCurve ? activeCurve.expr : "x^2";
      const diags = E.diagnoseExpressionForPlot(targetExpr, state.viewport, state.params, state.angleMode);
      localHtml = `<strong>Diagnóstico de <code>${escHtml(targetExpr)}</code>:</strong><br>` + diags.map((d) => `• <strong>${escHtml(d.title)}:</strong> ${escHtml(d.message)}`).join("<br>");
    } else if (low.includes("deriv")) {
      const exprText = q.replace(/.*?(?:deriva|derivada\s+de)\s+/i, "").trim() || (activeCurve ? activeCurve.expr : "x^2");
      try {
        const san = E.sanitizeMathInput(exprText);
        const res = E.differentiate(E.parseExpression(san.rhs || san.normalized), "x");
        localHtml = `<strong>d/dx [${escHtml(san.normalized)}] = <code>${escHtml(E.astToString(res.derivative))}</code></strong><br>${res.steps.map((s) => "• " + escHtml(s)).join("<br>")}`;
      } catch (e) {
        localHtml = `No pude derivar "${escHtml(exprText)}": ${escHtml(e instanceof Error ? e.message : String(e))}`;
      }
    } else if (low.includes("integr")) {
      const exprText = q.replace(/.*?(?:integra|integral\s+de)\s+/i, "").trim() || (activeCurve ? activeCurve.expr : "x^2");
      try {
        const san = E.sanitizeMathInput(exprText);
        const res = E.integrateSymbolic(E.parseExpression(san.rhs || san.normalized), "x");
        localHtml = res.antiderivative
          ? `<strong>∫ ${escHtml(san.normalized)} dx = <code>${escHtml(E.astToString(res.antiderivative))} + C</code></strong>`
          : `No tiene primitiva elemental cerrada; puedes evaluarla numéricamente en la pestaña CAS.`;
      } catch (e) {
        localHtml = `Error al integrar: ${escHtml(e instanceof Error ? e.message : String(e))}`;
      }
    } else if (low.includes("resuelv") || q.includes("=")) {
      const exprText = q.replace(/.*?(?:resuelve|soluciona)\s+/i, "").trim();
      try {
        const san = E.sanitizeMathInput(exprText);
        const ast = E.parseExpression(san.normalized);
        const lhs = ast.type === "equation" ? ast.left : ast;
        const rhs = ast.type === "equation" ? ast.right : { type: "number", value: 0 };
        const sol = E.solveEquation(lhs, rhs, "x", state.params, state.angleMode);
        localHtml = `<strong>Soluciones de <code>${escHtml(san.normalized)}</code>:</strong> <code>${escHtml(sol.exactText.join(", "))}</code><br>${sol.steps.map((s) => "• " + escHtml(s)).join("<br>")}`;
      } catch (e) {
        localHtml = `No pude resolver: ${escHtml(e instanceof Error ? e.message : String(e))}`;
      }
    } else {
      try {
        const san = E.sanitizeMathInput(q);
        const ast = E.parseExpression(san.rhs || san.normalized);
        const val = E.evalReal(ast, state.params, state.angleMode);
        if (Number.isFinite(val.value)) {
          localHtml = `Resultado de <code>${escHtml(san.normalized)}</code> = <strong>${Number(val.value.toPrecision(10))}</strong>`;
        } else {
          const diags = E.diagnoseExpressionForPlot(q, state.viewport, state.params, state.angleMode);
          localHtml = diags.map((d) => `• <strong>${escHtml(d.title)}:</strong> ${escHtml(d.message)}`).join("<br>");
        }
      } catch {
        localHtml = `Puedo analizar tu fórmula actual (<code>${escHtml(activeCurve ? activeCurve.expr : "")}</code>), derivar (ej. "deriva sin(2x)"), integrar (ej. "integra cos(3x)") o resolver ecuaciones (ej. "x^2 - 5x + 6 = 0").`;
      }
    }

    if (state.settings.provider !== "local" && state.settings.apiKey.trim()) {
      const apiKey = state.settings.apiKey.trim();
      try {
        const systemCtx = `Eres CalcAI, tutor matemático en español. Expresión activa: "${activeCurve ? activeCurve.expr : ""}". Análisis simbólico exacto del motor local: ${localHtml.replace(/<[^>]+>/g, " ")}`;
        let llmText = "";
        if (state.settings.provider === "gemini") {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: systemCtx + "\n\nPregunta del usuario: " + q }] }] })
          });
          const data = await r.json();
          llmText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        } else if (state.settings.provider === "openai") {
          const r = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
              model: "gpt-4o-mini",
              messages: [{ role: "system", content: systemCtx }, { role: "user", content: q }]
            })
          });
          const data = await r.json();
          llmText = data?.choices?.[0]?.message?.content || "";
        }
        if (llmText) {
          localHtml += `<hr style="border-color:var(--border,var(--card-border));margin:6px 0;"><div>${escHtml(llmText).replace(/\n/g, "<br>")}</div>`;
        }
      } catch {
      }
    }

    state.chatMessages.push({ role: "ai", html: localHtml });
    renderChat();
  }

  window.CalcAIUI = {
    PRESETS,
    STEP_PRESETS,
    state,
    allocCurveId,
    $,
    escHtml,
    redraw,
    updateHeaderButtons,
    switchTab,
    renderChat,
    askTutor
  };
})();
