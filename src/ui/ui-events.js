(function () {
  'use strict';
  const E = window.CalcAIEngine;
  const P = window.CalcAIPlotter;
  const U = window.CalcAIUI;
  if (!E || !P || !U) return;
  const { PRESETS, STEP_PRESETS, state, $, escHtml, redraw, renderCurveList, renderDiagnostics, renderSliders, renderTable, applyFixAction, runStepCheckerUI, runCasAction, runMatrixAction, renderChat, askTutor, addCurveExpr, updateHeaderButtons, switchTab } = U;

  function bindEvents() {
    $("preset-select").onchange = (ev) => {
      const p = PRESETS[ev.target.value];
      if (!p) return;
      state.viewMode = p.viewMode;
      state.angleMode = p.angleMode;
      state.viewport = { ...p.viewport };
      state.curves = p.curves.map((c) => ({ ...c }));
      state.selectedCurveId = state.curves[0]?.id || "";
      state.shadedIntegral = null;
      state.scatterPoints = null;
      updateHeaderButtons();
      renderCurveList();
      renderDiagnostics();
      renderSliders();
      renderTable();
      redraw();
    };

    $("angle-btn").onclick = () => {
      state.angleMode = state.angleMode === "rad" ? "deg" : "rad";
      updateHeaderButtons();
      renderDiagnostics();
      renderTable();
      redraw();
    };

    document.querySelectorAll(".view-btn").forEach((b) => {
      b.onclick = () => {
        state.viewMode = b.getAttribute("data-view");
        updateHeaderButtons();
        redraw();
      };
    });

    document.querySelectorAll(".left-tab-btn").forEach((b) => {
      b.onclick = () => switchTab(b.getAttribute("data-tab"));
    });

    $("add-curve-btn").onclick = () => addCurveExpr("");

    $("curves-list").addEventListener("input", (ev) => {
      const inp = ev.target.closest(".curve-input");
      if (!inp) return;
      const id = inp.getAttribute("data-id");
      const curve = state.curves.find((c) => c.id === id);
      if (!curve) return;
      curve.expr = inp.value;
      state.selectedCurveId = id;
      renderDiagnostics();
      renderSliders();
      renderTable();
      redraw();
    });

    $("curves-list").addEventListener("focusin", (ev) => {
      const row = ev.target.closest(".curve-row");
      if (!row) return;
      const id = row.getAttribute("data-id");
      if (id && id !== state.selectedCurveId) {
        state.selectedCurveId = id;
        renderDiagnostics();
        renderTable();
        redraw();
      }
    });

    $("curves-list").addEventListener("change", (ev) => {
      const chk = ev.target.closest(".curve-vis");
      if (chk) {
        const curve = state.curves.find((c) => c.id === chk.getAttribute("data-id"));
        if (curve) curve.visible = chk.checked;
        redraw();
      }
    });

    $("curves-list").addEventListener("click", (ev) => {
      const del = ev.target.closest(".curve-del");
      if (del) {
        const id = del.getAttribute("data-id");
        state.curves = state.curves.filter((c) => c.id !== id);
        if (state.selectedCurveId === id) state.selectedCurveId = state.curves[0]?.id || "";
        renderCurveList();
        renderDiagnostics();
        renderSliders();
        redraw();
      }
    });

    $("diag-panel").addEventListener("click", (ev) => {
      const btn = ev.target.closest(".diag-fix-btn");
      if (!btn) return;
      const idx = Number(btn.getAttribute("data-didx"));
      const diag = $("diag-panel")._lastDiags?.[idx];
      if (diag?.fixAction) applyFixAction(diag.fixAction);
    });

    $("sliders-box").addEventListener("input", (ev) => {
      const r = ev.target.closest(".param-range");
      if (!r) return;
      const v = r.getAttribute("data-var");
      state.params[v] = Number(r.value);
      r.nextElementSibling.textContent = Number(r.value).toFixed(1);
      renderDiagnostics();
      redraw();
    });

    $("sliders-box").addEventListener("click", (ev) => {
      const btn = ev.target.closest(".slider-play");
      if (!btn) return;
      const v = btn.getAttribute("data-var");
      if (state.animTimers[v]) {
        clearInterval(state.animTimers[v]);
        delete state.animTimers[v];
      } else {
        let dir = 1;
        state.animTimers[v] = setInterval(() => {
          let next = (state.params[v] ?? 1) + 0.15 * dir;
          if (next >= 8) dir = -1;
          if (next <= -8) dir = 1;
          state.params[v] = Number(next.toFixed(2));
          renderSliders();
          redraw();
        }, 70);
      }
      renderSliders();
    });

    $("toggle-keypad-btn").onclick = () => {
      state.showKeypad = !state.showKeypad;
      $("keypad-grid").style.display = state.showKeypad ? "grid" : "none";
    };

    $("keypad-grid").addEventListener("click", (ev) => {
      const b = ev.target.closest("button[data-ins]");
      if (!b) return;
      const ins = b.getAttribute("data-ins");
      const curve = state.curves.find((c) => c.id === state.selectedCurveId) || state.curves[0];
      if (!curve) return;
      curve.expr += ins;
      renderCurveList();
      renderDiagnostics();
      redraw();
    });

    $("toggle-table-btn").onclick = () => {
      state.showTable = !state.showTable;
      renderTable();
    };

    $("zoom-in-btn").onclick = () => {
      const cx = (state.viewport.xMin + state.viewport.xMax) / 2;
      const cy = (state.viewport.yMin + state.viewport.yMax) / 2;
      const rx = (state.viewport.xMax - state.viewport.xMin) * 0.35;
      const ry = (state.viewport.yMax - state.viewport.yMin) * 0.35;
      state.viewport = { xMin: cx - rx, xMax: cx + rx, yMin: cy - ry, yMax: cy + ry };
      renderDiagnostics();
      redraw();
    };

    $("zoom-out-btn").onclick = () => {
      const cx = (state.viewport.xMin + state.viewport.xMax) / 2;
      const cy = (state.viewport.yMin + state.viewport.yMax) / 2;
      const rx = (state.viewport.xMax - state.viewport.xMin) * 0.72;
      const ry = (state.viewport.yMax - state.viewport.yMin) * 0.72;
      state.viewport = { xMin: cx - rx, xMax: cx + rx, yMin: cy - ry, yMax: cy + ry };
      renderDiagnostics();
      redraw();
    };

    $("reset-vp-btn").onclick = () => {
      state.viewport = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
      state.rot3d = { yaw: 0.65, pitch: 0.55 };
      renderDiagnostics();
      redraw();
    };

    $("kp-btn").onclick = () => {
      state.showKeyPoints = !state.showKeyPoints;
      $("kp-btn").style.opacity = state.showKeyPoints ? "1" : "0.55";
      redraw();
    };

    $("tan-btn").onclick = () => {
      state.showTangent = !state.showTangent;
      $("tan-btn").style.opacity = state.showTangent ? "1" : "0.55";
      redraw();
    };

    $("export-png-btn").onclick = () => {
      const link = document.createElement("a");
      link.download = "calcai-graph.png";
      link.href = $("graph-canvas").toDataURL("image/png");
      link.click();
    };

    const canvas = $("graph-canvas");
    canvas.addEventListener("mousedown", (ev) => {
      state.dragging = true;
      state.dragStart = { px: ev.clientX, py: ev.clientY, vp: { ...state.viewport }, rot: { ...state.rot3d } };
    });

    window.addEventListener("mouseup", () => {
      state.dragging = false;
    });

    window.addEventListener("mousemove", (ev) => {
      const rect = canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      state.mouse.inside = px >= 0 && px <= rect.width && py >= 0 && py <= rect.height;
      state.mouse.px = px;
      state.mouse.py = py;
      if (rect.width > 0 && rect.height > 0) {
        const [wx, wy] = P.screenToWorld(px, py, rect.width, rect.height, state.viewport);
        state.mouse.wx = wx;
        state.mouse.wy = wy;
        if (!state.showTangent && state.mouse.inside && $("cursor-readout")) {
          $("cursor-readout").textContent = `x=${wx.toFixed(2)}, y=${wy.toFixed(2)}`;
        }
      }
      if (state.dragging) {
        const dxPx = ev.clientX - state.dragStart.px;
        const dyPx = ev.clientY - state.dragStart.py;
        if (state.viewMode === "3d") {
          state.rot3d.yaw = state.dragStart.rot.yaw + dxPx * 0.01;
          state.rot3d.pitch = Math.max(-1.4, Math.min(1.4, state.dragStart.rot.pitch + dyPx * 0.01));
          redraw();
        } else {
          const vp0 = state.dragStart.vp;
          const dxW = (dxPx / Math.max(1, rect.width)) * (vp0.xMax - vp0.xMin);
          const dyW = (dyPx / Math.max(1, rect.height)) * (vp0.yMax - vp0.yMin);
          state.viewport = { xMin: vp0.xMin - dxW, xMax: vp0.xMax - dxW, yMin: vp0.yMin + dyW, yMax: vp0.yMax + dyW };
          redraw();
        }
      } else if (state.showTangent && state.mouse.inside) {
        redraw();
      }
    });

    canvas.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const factor = ev.deltaY > 0 ? 1.15 : 0.87;
        const [wx, wy] = P.screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top, rect.width, rect.height, state.viewport);
        state.viewport = {
          xMin: wx + (state.viewport.xMin - wx) * factor,
          xMax: wx + (state.viewport.xMax - wx) * factor,
          yMin: wy + (state.viewport.yMin - wy) * factor,
          yMax: wy + (state.viewport.yMax - wy) * factor
        };
        renderDiagnostics();
        redraw();
      },
      { passive: false }
    );

    $("step-check-btn").onclick = runStepCheckerUI;
    document.querySelectorAll(".step-preset-btn").forEach((b) => {
      b.onclick = () => {
        const p = STEP_PRESETS[b.getAttribute("data-sp")];
        if (!p) return;
        $("step-mode").value = p.mode;
        $("step-problem").value = p.problem;
        $("step-lines").value = p.steps;
        runStepCheckerUI();
      };
    });

    document.querySelectorAll(".cas-op-btn").forEach((b) => {
      b.onclick = () => runCasAction(b.getAttribute("data-op"));
    });
    document.querySelectorAll(".mat-op-btn").forEach((b) => {
      b.onclick = () => runMatrixAction(b.getAttribute("data-mop"));
    });

    $("chat-send-btn").onclick = () => {
      const inp = $("chat-input");
      const val = inp.value;
      inp.value = "";
      void askTutor(val);
    };
    $("chat-input").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        $("chat-send-btn").click();
      }
    });

    if ($("settings-btn")) {
      $("settings-btn").onclick = () => {
        const box = $("settings-drawer");
        box.style.display = box.style.display === "none" ? "block" : "none";
        $("set-provider").value = state.settings.provider;
        $("set-key").value = state.settings.apiKey;
      };
    }
    if ($("save-settings-btn")) {
      $("save-settings-btn").onclick = () => {
        state.settings.provider = $("set-provider").value;
        state.settings.apiKey = $("set-key").value;
        try {
          localStorage.setItem("calcai_byok_settings", JSON.stringify(state.settings));
        } catch {
        }
        $("settings-drawer").style.display = "none";
      };
    }

    if ($("theme-toggle-btn")) {
      $("theme-toggle-btn").onclick = () => {
        const cur = document.documentElement.getAttribute("data-theme") || "dark";
        document.documentElement.setAttribute("data-theme", cur === "dark" ? "light" : "dark");
        redraw();
      };
    }

    window.addEventListener("resize", redraw);
    window.addEventListener("themechange", redraw);
  }

  function init() {
    bindEvents();
    updateHeaderButtons();
    switchTab("plot");
    renderCurveList();
    renderDiagnostics();
    renderSliders();
    renderChat();
    runStepCheckerUI();
    redraw();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
