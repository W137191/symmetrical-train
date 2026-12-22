/* 启动与交互：事件绑定、动作派发、AI 演示循环、本地存档 */
(function (NW) {
  'use strict';

  var H = NW.hex, R = NW.rules, G = NW.game, ui = NW.ui;
  var SAVE_KEY = 'nw_midway_1942_save_v1';
  var state = null, aiRunning = false, aiToken = 0, resultShown = false;

  function $(id) { return document.getElementById(id); }
  function save() {
    try { if (state) localStorage.setItem(SAVE_KEY, G.serialize(state)); } catch (e) { /* 无痕模式忽略 */ }
  }
  function hasSave() {
    try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  }
  function loadSave() {
    try {
      var s = localStorage.getItem(SAVE_KEY);
      if (!s) return false;
      var restored = G.restore(s);
      if (!restored) return false;
      cancelAi();
      state = restored; ui.reset(); resultShown = false;
      refresh();
      ui.toast('已载入上次对局 · 第 ' + state.turn + ' 回合');
      return true;
    } catch (e) { return false; }
  }
  function newGame(mode, scenarioId) {
    cancelAi();
    state = G.create({
      mode: mode || 'ai',
      scenario: scenarioId || (state ? state.scenarioId : 'midway')
    });
    ui.reset(); resultShown = false;
    refresh();
    ui.toast('《' + state.scenarioName + '》· 新战局开始');
  }

  function refresh() {
    if (!state) return;
    ui.render(state);
    save();
    if (state.over) {
      if (!resultShown) { resultShown = true; ui.openModal('result', state); }
      return;
    }
    if (state.phase === 'ij' && state.mode === 'ai' && !aiRunning) startAi();
  }

  function applyResult(r, note) {
    if (!r.ok) {
      ui.setMsg(r.msg);
      ui.toast(r.msg);
    } else {
      ui.clearMsg();
      ui.mode = null;
      ui.hoverKey = null;
      if (note) ui.toast(note);
    }
    refresh();
  }

  /* ---------- AI 阶段演示 ---------- */
  function cancelAi() { aiToken++; aiRunning = false; }
  function startAi() {
    if (aiRunning) return;
    aiRunning = true;
    var my = ++aiToken;
    function step() {
      if (!state || my !== aiToken || state.phase !== 'ij' || state.over) { aiRunning = false; return; }
      var acted = NW.ai.nextAction(state);
      if (acted) {
        ui.render(state);
        save();
        setTimeout(step, 360);
      } else {
        aiRunning = false;
        G.advance(state);
        ui.clearMsg();
        refresh();
        if (!state.over) ui.toast('第 ' + state.turn + ' 回合开始');
      }
    }
    setTimeout(step, 460);
  }

  /* ---------- 选择与动作 ---------- */
  function selectUnit(id) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive) return;
    if (!ui.visibleTo(state, u, ui.viewSide(state))) { ui.toast('该目标尚未接触'); return; }
    ui.sel = id;
    ui.clearMsg();
    ui.mode = (ui.canCommand(state, u) && !u.moved && !u.immobile) ? 'move' : null;
    refresh();
  }
  function checkControl() {
    if (state.over) { ui.toast('战役已结束'); return false; }
    if (state.phase !== ui.humanSide(state)) { ui.toast('当前不是你的行动阶段'); return false; }
    return true;
  }
  function doAction(k) {
    if (!checkControl()) return;
    var sel = ui.selectedUnit(state);
    if (k === 'cancel') { ui.reset(); refresh(); return; }
    if (!sel) { ui.toast('请先选择己方舰艇'); return; }
    if (!ui.canCommand(state, sel)) { ui.toast('只能指挥己方舰艇'); return; }
    if (k === 'move') {
      if (sel.immobile) { ui.toast('固定设施无法机动'); return; }
      if (sel.moved) { ui.toast('本回合已机动'); return; }
      ui.mode = 'move'; ui.clearMsg(); refresh(); return;
    }
    if (k === 'gun' || k === 'torp' || k === 'air') {
      if (!R.canFire(state, sel, k)) { ui.toast('该武器不可用或本回合已开火'); return; }
      ui.mode = k; ui.clearMsg(); refresh(); return;
    }
    if (k === 'sub') { applyResult(G.toggleSubmerge(state, sel.id)); return; }
    if (k === 'wait') { applyResult(G.finishUnit(state, sel.id), sel.name + ' 待机'); return; }
  }
  function doCmd(k) {
    if (!checkControl()) return;
    var human = ui.humanSide(state), sel = ui.selectedUnit(state);
    if (k === 'scout') {
      ui.mode = 'scout'; ui.hoverKey = null; ui.clearMsg();
      refresh(); ui.toast('点击海图格，揭示其 3 格半径内的敌军');
      return;
    }
    if (!sel || !ui.canCommand(state, sel)) { ui.toast('请先选择己方舰艇'); return; }
    if (k === 'dc') applyResult(G.damageControl(state, human, sel.id), sel.name + ' 损管完成');
    else if (k === 'smoke') applyResult(G.smoke(state, human, sel.id), sel.name + ' 已施放烟幕');
    else if (k === 'focus') applyResult(G.focusFire(state, human, sel.id), sel.name + ' 已标定集中射击');
  }
  function onMapClick(e) {
    if (!state || state.over) return;
    var unitEl = e.target.closest ? e.target.closest('[data-unit]') : null;
    var hexEl = e.target.closest ? e.target.closest('[data-hex]') : null;
    var key = hexEl ? hexEl.getAttribute('data-hex') : null;
    var id = unitEl ? unitEl.getAttribute('data-unit') : null;
    var human = ui.humanSide(state);

    if (ui.mode === 'scout') {
      if (!checkControl() || !key) return;
      var h = H.parse(key);
      applyResult(G.scout(state, human, h.col, h.row), '侦察机已出动');
      return;
    }
    if (id) {
      var u = state.units.find(function (x) { return x.id === id; });
      var attackMode = (ui.mode === 'gun' || ui.mode === 'torp' || ui.mode === 'air');
      if (u && u.side !== human && attackMode) {
        if (!checkControl()) return;
        var sel = ui.selectedUnit(state);
        if (!sel) { ui.toast('请先选择己方舰艇'); return; }
        applyResult(G.attack(state, sel.id, u.id, ui.mode));
        return;
      }
      selectUnit(id);
      return;
    }
    if (key && ui.mode === 'move') {
      if (!checkControl()) return;
      var sel2 = ui.selectedUnit(state);
      if (!sel2) { ui.toast('请先选择己方舰艇'); return; }
      var p = H.parse(key);
      applyResult(G.moveUnit(state, sel2.id, p.col, p.row));
      return;
    }
    if (key && (ui.mode === 'gun' || ui.mode === 'torp' || ui.mode === 'air')) {
      ui.toast('该格没有可攻击的已接触敌舰');
    }
  }
  var hoverRaf = null;
  function onMapMove(e) {
    if (!state || ui.mode !== 'scout') return;
    var hexEl = e.target.closest ? e.target.closest('[data-hex]') : null;
    if (!hexEl) return;
    var k = hexEl.getAttribute('data-hex');
    if (k === ui.hoverKey) return;
    ui.hoverKey = k;
    if (hoverRaf) cancelAnimationFrame(hoverRaf);
    hoverRaf = requestAnimationFrame(function () { ui.render(state); });
  }
  function endPhase() {
    if (!state || state.over) return;
    if (state.phase === 'ij' && state.mode === 'ai') { ui.toast('日军正在行动…'); return; }
    ui.mode = null; ui.hoverKey = null; ui.clearMsg();
    G.advance(state);
    refresh();
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    $('leftPanel').addEventListener('click', function (e) {
      var el = e.target.closest('[data-sel]');
      if (el) selectUnit(el.getAttribute('data-sel'));
    });
    $('mapStage').addEventListener('click', onMapClick);
    $('mapStage').addEventListener('mousemove', onMapMove);
    $('rightPanel').addEventListener('click', function (e) {
      var a = e.target.closest('[data-act]');
      var c = e.target.closest('[data-cmd]');
      if (a) doAction(a.getAttribute('data-act'));
      else if (c) doCmd(c.getAttribute('data-cmd'));
    });
    $('modeSwitch').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]');
      if (!b || !state) return;
      var m = b.getAttribute('data-mode');
      if (m === state.mode) return;
      cancelAi();
      state.mode = m;
      ui.reset();
      refresh();
      ui.toast(m === 'ai' ? '已切换为 AI 对战' : '已切换为双人热座');
    });
    $('scenarioSel').addEventListener('change', function (e) {
      var id = e.target.value;
      if (!state || id === state.scenarioId) return;
      newGame(state.mode, id);
    });
    $('btnEnd').addEventListener('click', endPhase);
    $('btnScenarios').addEventListener('click', function () { ui.openModal('scenarios', state); });
    $('btnBrief').addEventListener('click', function () { ui.openModal('brief', state, { hasSave: hasSave() }); });
    $('btnRules').addEventListener('click', function () { ui.openModal('rules', state); });
    $('btnSave').addEventListener('click', function () { save(); ui.toast('战局已保存到本机'); });
    $('btnLoad').addEventListener('click', function () {
      if (!loadSave()) ui.toast('没有找到有效的存档');
    });
    $('btnReset').addEventListener('click', function () {
      if (window.confirm('重开战局将覆盖当前进度，确定吗？')) newGame(state ? state.mode : 'ai', state ? state.scenarioId : 'midway');
    });
    $('modalLayer').addEventListener('click', function (e) {
      var sc = e.target.closest('[data-scenario-start]');
      if (sc) {
        ui.closeModal();
        newGame(state.mode, sc.getAttribute('data-scenario-start'));
        return;
      }
      var b = e.target.closest('[data-mact]');
      if (!b) return;
      var act = b.getAttribute('data-mact');
      if (act === 'close') ui.closeModal();
      else if (act === 'scenarios') ui.openModal('scenarios', state);
      else if (act === 'rules') ui.openModal('rules', state);
      else if (act === 'start') ui.closeModal();
      else if (act === 'load') { ui.closeModal(); if (!loadSave()) newGame('ai'); }
      else if (act === 'restart') { ui.closeModal(); newGame(state ? state.mode : 'ai', state ? state.scenarioId : 'midway'); }
    });
    document.addEventListener('keydown', function (e) {
      if (!$('modalLayer').hidden) return;
      if (!state || state.over) return;
      if (e.key === 'Escape') { ui.reset(); refresh(); }
      else if (e.key === ' ') { e.preventDefault(); endPhase(); }
      else if (e.key >= '1' && e.key <= '4') doAction(['move', 'gun', 'torp', 'air'][Number(e.key) - 1]);
    });
  }

  /* ---------- 启动 ---------- */
  function boot() {
    state = G.create({ mode: 'ai' });
    bind();
    refresh();
    ui.openModal('brief', state, { hasSave: hasSave() });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.NW);
