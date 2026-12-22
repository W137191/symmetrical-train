/* 启动与交互：事件绑定、双盲指令派发、回合执行、本地存档 */
(function (IB) {
  'use strict';

  var H = IB.hex, G = IB.game, ui = IB.ui, C = IB.CONFIG;
  var SAVE_KEY = 'ib_ironbottom_human_vs_ai_v1';
  var state = null, resultShown = false;

  function $(id) { return document.getElementById(id); }
  function save() {
    try { if (state) localStorage.setItem(SAVE_KEY, G.serialize(state)); } catch (e) { /* 无痕模式忽略 */ }
  }
  function hasSave() {
    try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  }
  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      var s = G.restore(raw);
      if (!s) return false;
      state = s; ui.reset(); resultShown = false;
      refresh();
      ui.toast('已载入上次对局 · 第 ' + state.turn + ' 回合');
      return true;
    } catch (e) { return false; }
  }
  function newGame(opts) {
    opts = opts || {};
    state = G.create({
      scenario: opts.scenario || (state ? state.scenarioId : 'guadalcanal'),
      playerSide: opts.playerSide || (state ? state.playerSide : 'us'),
      aiLevel: opts.aiLevel || (state ? state.aiLevel : 'normal'),
      seed: opts.seed
    });
    ui.reset(); resultShown = false;
    refresh();
    ui.toast('《' + state.scenarioName + '》· 执' + IB.FACTIONS[state.playerSide].short + ' 对 AI 开局');
  }
  function refresh() {
    if (!state) return;
    ui.render(state);
    save();
    if (state.over) {
      if (!resultShown) { resultShown = true; ui.openModal('result', state); }
    }
  }

  /* ---------- 选择与指令 ---------- */
  function selectUnit(id) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive) return;
    if (!ui.visibleTo(state, u, state.playerSide)) { ui.toast('该目标尚未接触'); return; }
    ui.sel = id;
    ui.clearMsg();
    refresh();
  }
  function applyOrder(field, val) {
    if (!state || state.over || state.phase !== 'orders') return;
    var sel = ui.selectedUnit(state);
    if (!sel || !ui.canCommand(state, sel)) { ui.toast('请先选择己方存活舰艇'); return; }
    var patch = {};
    if (field === 'speed' || field === 'turn' || field === 'torpCount') {
      patch[field] = Number(val);
      // 直接选发射枚数时，自动把扇面中线指向最近的已接触敌舰
      if (field === 'torpCount' && patch.torpCount > 0 && (state.orders[sel.id] || {}).torpDir == null) {
        var foes = state.units.filter(function (x) {
          return x.alive && x.side !== sel.side && state.vis[sel.side].has(x.id);
        }).sort(function (a, b) { return H.dist(sel, a) - H.dist(sel, b); });
        patch.torpDir = foes.length ? H.dirTo(sel, foes[0]) : sel.heading;
      }
    } else if (field === 'fireTarget') patch.fireTarget = val || null;
    else if (field === 'torpDir') {
      if (val === '' || val == null) { patch.torpDir = null; patch.torpCount = 0; }
      else {
        patch.torpDir = Number(val);   // 0 是合法的「东」，不能再被当作空值
        if (!(state.orders[sel.id] || {}).torpCount) patch.torpCount = 1;
      }
    } else if (field === 'searchlight' || field === 'dc') {
      var o = state.orders[sel.id] || {};
      patch[field] = !o[field];
      if (patch[field] === true && field === 'dc' && state.cp[state.playerSide] < 1) {
        ui.toast('指挥点不足，无法安排紧急损管'); return;
      }
    }
    G.setOrders(state, sel.id, patch);
    refresh();
  }
  function execute() {
    if (!state || state.over) return;
    ui.mode = null; ui.hoverKey = null; ui.clearMsg();
    G.executeTurn(state);
    refresh();
    if (!state.over) ui.toast('第 ' + state.turn + ' 回合 · 指令阶段');
  }

  /* ---------- 地图交互 ---------- */
  function onMapClick(e) {
    if (!state || state.over) return;
    var unitEl = e.target.closest ? e.target.closest('[data-unit]') : null;
    var hexEl = e.target.closest ? e.target.closest('[data-hex]') : null;
    var key = hexEl ? hexEl.getAttribute('data-hex') : null;
    if (ui.mode === 'illum') {
      if (!key) return;
      var h = H.parse(key);
      var r = G.addIllumination(state, state.playerSide, h.col, h.row);
      if (!r.ok) { ui.toast(r.msg); return; }
      ui.mode = null; ui.hoverKey = null;
      refresh();
      ui.toast('照明弹已发射，当前接触 ' + state.vis[state.playerSide].size + ' 个目标');
      return;
    }
    if (unitEl) { selectUnit(unitEl.getAttribute('data-unit')); return; }
  }
  var hoverRaf = null;
  function onMapMove(e) {
    if (!state || ui.mode !== 'illum') return;
    var hexEl = e.target.closest ? e.target.closest('[data-hex]') : null;
    if (!hexEl) return;
    var k = hexEl.getAttribute('data-hex');
    if (k === ui.hoverKey) return;
    ui.hoverKey = k;
    if (hoverRaf) cancelAnimationFrame(hoverRaf);
    hoverRaf = requestAnimationFrame(function () { ui.render(state); });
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
      var b = e.target.closest('[data-ord]');
      if (b && b.tagName === 'BUTTON') applyOrder(b.getAttribute('data-ord'), b.getAttribute('data-val'));
    });
    $('rightPanel').addEventListener('change', function (e) {
      var b = e.target.closest('select[data-ord]');
      if (b) applyOrder(b.getAttribute('data-ord'), b.value);
    });
    $('scenarioSel').addEventListener('change', function (e) {
      if (!state || e.target.value === state.scenarioId) return;
      newGame({ scenario: e.target.value });
    });
    $('sideSel').addEventListener('change', function (e) {
      if (!state || e.target.value === state.playerSide) return;
      newGame({ playerSide: e.target.value });
    });
    $('aiSel').addEventListener('change', function (e) {
      if (!state || e.target.value === state.aiLevel) return;
      newGame({ aiLevel: e.target.value });
    });
    $('btnBrief').addEventListener('click', function () { ui.openModal('brief', state, { hasSave: hasSave() }); });
    $('btnRules').addEventListener('click', function () { ui.openModal('rules', state); });
    $('btnView').addEventListener('click', function () {
      // 翻面只改 UI 呈现，不写入对局状态，因此不影响存档与双盲指令
      ui.counterView = ui.counterView === 'top' ? 'side' : 'top';
      refresh();
      ui.toast('算子翻面：' + (ui.counterView === 'top' ? '俯视轮廓' : '侧视轮廓'));
    });
    $('btnSave').addEventListener('click', function () { save(); ui.toast('战局已保存到本机'); });
    $('btnLoad').addEventListener('click', function () { if (!loadSave()) ui.toast('没有找到有效的存档'); });
    $('btnReset').addEventListener('click', function () {
      if (window.confirm('重开战局将覆盖当前进度，确定吗？')) newGame();
    });
    $('btnSuggest').addEventListener('click', function () {
      if (!state || state.over) return;
      var n = G.suggestOrders(state);
      refresh();
      ui.toast('已为 ' + n + ' 艘舰生成建议指令，可再逐舰微调');
    });
    $('btnIllum').addEventListener('click', function () {
      if (!state || state.over || state.cp[state.playerSide] < 1) return;
      ui.mode = ui.mode === 'illum' ? null : 'illum';
      ui.hoverKey = null;
      refresh();
      if (ui.mode === 'illum') ui.toast('点击海图格选择照明中心');
    });
    $('btnExecute').addEventListener('click', execute);
    $('modalLayer').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mact]');
      if (!b) return;
      var act = b.getAttribute('data-mact');
      if (act === 'close') ui.closeModal();
      else if (act === 'rules') ui.openModal('rules', state);
      else if (act === 'load') { ui.closeModal(); if (!loadSave()) newGame(); }
      else if (act === 'restart') { ui.closeModal(); newGame(); }
    });
    document.addEventListener('keydown', function (e) {
      if (!$('modalLayer').hidden) return;
      if (e.target && e.target.tagName === 'SELECT') return;
      if (!state || state.over) return;
      if (e.key === 'Escape') { ui.reset(); refresh(); }
      else if (e.key === ' ') { e.preventDefault(); execute(); }
    });
  }

  function boot() {
    state = G.create({ mode: 'ai' });
    bind();
    refresh();
    ui.openModal('brief', state, { hasSave: hasSave() });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.IB);
