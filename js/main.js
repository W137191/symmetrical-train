/* ============================================================
   main.js — 启动、事件绑定、回合派发
   ============================================================ */
(function (SN) {
'use strict';

const G = SN.game;
const U = SN.ui;
SN.main = SN.main || {};
const M = SN.main;

let state = null;

function start(shipId) {
  state = G.newGame(shipId);
  state._suggestLead = 'straight';
  U.renderAll(state);
}

M.executeTurn = function () {
  if (!state || state.phase === 'over') return;
  G.resolveTurn(state);
  // 更新提前量建议
  const o = state.orders;
  if (o) {
    const t = state.enemies.find(function (e) { return e.id === o.targetId && e.alive; });
    if (t) {
      const E = SN.engine;
      const brg = E.bearing(state.own.x, state.own.y, t.x, t.y);
      state._suggestLead = G.expectedLead(brg, t.heading);
    }
  }
  U.renderAll(state);
  if (state.phase === 'over') {
    setTimeout(function () { U.renderResult(state, function () { U.hideOverlay(); start(state.own.id); }); }, 400);
  }
};

M.boot = function () {
  $('btnRules').addEventListener('click', U.renderRules);
  $('btnRestart').addEventListener('click', function () {
    if (state) start(state.own.id);
    else U.renderShipMenu(start);
  });
  window.addEventListener('resize', function () { if (state) U.renderChart(state); });
  U.renderShipMenu(start);
};

function $(id) { return document.getElementById(id); }

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', M.boot);
} else {
  M.boot();
}

})(window.SN);
