/* 界面层：SVG 海图 / 算子 / 迷雾 / 三栏面板 / 日志 / 弹窗 */
window.NW = window.NW || {};
(function (NW) {
  'use strict';

  var H = NW.hex, R = NW.rules, G = NW.game, C = NW.CONFIG;
  var MODE_NAME = { move: '机动', gun: '炮击', torp: '雷击', air: '航空攻击', scout: '航空侦察' };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function glyphPaths(g) { return NW.GLYPH[g] || NW.GLYPH.CA; }
  function glyphSvg(g) {
    return '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" ' +
      'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + glyphPaths(g) + '</svg>';
  }
  function hpClass(u) {
    var r = u.hp / u.maxHp;
    return r < C.HP_CRIT ? 'low' : (r < C.HP_WARN ? 'mid' : '');
  }
  function statusChips(u) {
    var out = '';
    if (u.submerged) out += '<span class="chip sub">潜航</span>';
    if (u.exposed) out += '<span class="chip">暴露</span>';
    if (u.status.indexOf('fire') >= 0) out += '<span class="chip fire">起火</span>';
    if (u.status.indexOf('flood') >= 0) out += '<span class="chip flood">进水</span>';
    if (u.smoke) out += '<span class="chip smoke">烟幕</span>';
    if (u.focus) out += '<span class="chip focus">集中</span>';
    return out ? '<div class="chips">' + out + '</div>' : '';
  }

  var ui = NW.ui = {
    sel: null, mode: null, msg: '', hoverKey: null,
    humanSide: function (state) {
      return state.mode === 'hotseat' ? (state.phase === 'ij' ? 'ij' : 'us') : 'us';
    },
    viewSide: function (state) {
      return state.mode === 'hotseat' ? (state.phase === 'ij' ? 'ij' : 'us') : 'us';
    },
    canCommand: function (state, u) {
      return !!u && !state.over && state.phase === u.side && u.side === ui.humanSide(state) && u.alive;
    },
    selectedUnit: function (state) {
      return state.units.find(function (u) { return u.id === ui.sel && u.alive; }) || null;
    },
    setMsg: function (m) { ui.msg = m || ''; },
    clearMsg: function () { ui.msg = ''; },
    reset: function () { ui.sel = null; ui.mode = null; ui.msg = ''; ui.hoverKey = null; }
  };

  function visibleTo(state, u, vs) {
    if (u.side === vs) return true;
    if (state.vis[vs].has(u.id)) return true;
    // 敌方行动阶段：其舰队因开火/机动而临战显现，便于玩家观察
    if (state.mode === 'ai' && state.phase === 'ij' && u.side === 'ij') return true;
    return false;
  }

  /* ---------- 顶栏 ---------- */
  function renderTop(state) {
    var maxT = state.maxTurn || C.MAX_TURN;
    $('brandTitle').textContent = state.scenarioName || '中途岛 1942 · AF 缺口';
    $('turnNo').textContent = String(Math.min(state.turn, maxT)).padStart(2, '0');
    $('turnMax').textContent = '/ ' + maxT;
    var scSel = $('scenarioSel');
    if (scSel) {
      if (scSel.getAttribute('data-built') !== '1') {
        scSel.innerHTML = NW.scenarioList().map(function (x) {
          return '<option value="' + x.id + '">' + esc(x.name) + '</option>';
        }).join('');
        scSel.setAttribute('data-built', '1');
      }
      scSel.value = state.scenarioId || 'midway';
      scSel.title = NW.SCENARIO.subtitle || '';
    }
    var idx = G.phaseIndex(state);
    $('phaseTrack').innerHTML = C.PHASES.map(function (p, i) {
      return '<div class="phase-chip ' + (i < idx ? 'done' : '') + (i === idx ? ' active' : '') + '">' + p.name + '</div>';
    }).join('');
    var w = state.weather;
    $('weatherBox').innerHTML = '气象 <b>' + esc(w.name) + '</b>';
    $('weatherBox').title = w.desc;
    var total = Math.max(1, state.vp.us + state.vp.ij);
    var pct = state.vp.us / total * 100;
    $('scoreBox').innerHTML =
      '<div class="score-line"><span class="us-n">美军 ' + state.vp.us + '</span><span>战果 VP</span>' +
      '<span class="ij-n">' + state.vp.ij + ' 日军</span></div>' +
      '<div class="score-bar"><i style="width:' + (state.vp.us + state.vp.ij === 0 ? 50 : pct) + '%"></i></div>';
  }

  /* ---------- 左栏：舰队编成 ---------- */
  function fleetRow(u) {
    var pct = Math.max(0, u.hp / u.maxHp);
    return '<div class="fleet-row ' + u.side + (ui.sel === u.id ? ' sel' : '') + '" data-sel="' + u.id + '">' +
      '<div class="fleet-glyph">' + glyphSvg(u.glyph) + '</div>' +
      '<div class="fleet-main">' +
        '<div class="fleet-name">' + esc(u.name) + (u.flag ? '<span class="flag">◆ 旗舰</span>' : '') + '</div>' +
        '<div class="fleet-sub">' + esc(u.code) + ' · ' + esc(u.className) + '</div>' +
        '<div class="hp"><i class="' + hpClass(u) + '" style="width:' + (pct * 100).toFixed(0) + '%"></i></div>' +
        statusChips(u) +
      '</div>' +
      '<div class="fleet-hp">' + u.hp + '/' + u.maxHp + '</div>' +
    '</div>';
  }
  function renderLeft(state) {
    var vs = ui.viewSide(state);
    var order = [vs, vs === 'us' ? 'ij' : 'us'];
    var html = '<div class="sec"><div class="sec-title">舰队编成 <em>' +
      (state.mode === 'ai' ? 'AI 对战' : '双人热座') + '</em></div>';
    order.forEach(function (side) {
      var F = NW.FACTIONS[side], own = side === vs;
      var all = state.units.filter(function (u) { return u.side === side; });
      var aliveList = all.filter(function (u) { return u.alive; });
      var shown = own ? aliveList : aliveList.filter(function (u) { return visibleTo(state, u, vs); });
      html += '<div class="fleet-group"><div class="fleet-head ' + side + '"><i class="dot"></i>' +
        esc(F.short) + '　' + esc(F.name) + '<span class="cnt">' + aliveList.length + '/' + all.length + '</span></div>';
      shown.forEach(function (u) { html += fleetRow(u); });
      var hidden = aliveList.length - shown.length;
      if (!own && hidden > 0) html += '<div class="unknown-row">？ 未接触敌舰 × ' + hidden + '</div>';
      if (!shown.length && own) html += '<div class="unknown-row">无存活单位</div>';
      html += '</div>';
    });
    var sunk = state.units.filter(function (u) { return !u.alive; });
    if (sunk.length) {
      html += '<div class="fleet-group"><div class="fleet-head"><i class="dot" style="background:var(--text-3)"></i>战损名册<span class="cnt">' + sunk.length + '</span></div>';
      sunk.forEach(function (u) {
        html += '<div class="fleet-row dead ' + u.side + '"><div class="fleet-glyph">' + glyphSvg(u.glyph) +
          '</div><div class="fleet-main"><div class="fleet-name">' + esc(u.name) + '</div>' +
          '<div class="fleet-sub">' + esc(u.code) + ' · 沉没</div></div><div class="fleet-hp">—</div></div>';
      });
      html += '</div>';
    }
    html += '</div>';
    html += '<div class="sec"><div class="sec-title">阵营特性</div><div class="hint">' +
      '◆ 美军「雷达与密码破译」：' + esc(NW.FACTIONS.us.trait) + '<br>' +
      '◆ 日军「精锐航空队」：' + esc(NW.FACTIONS.ij.trait) + '<br>' +
      '◆ 中途岛陆地不可通行，并遮挡炮击视线。</div></div>';
    $('leftPanel').innerHTML = html;
  }

  /* ---------- 中栏：SVG 海图 ---------- */
  function highlightSets(state, sel) {
    var sets = { reach: new Map(), range: new Set(), scout: new Set(), targets: new Set() };
    if (!sel || !ui.canCommand(state, sel)) return sets;
    if (ui.mode === 'move') {
      sets.reach = R.reachable(state, sel);
    } else if (ui.mode === 'gun' || ui.mode === 'torp' || ui.mode === 'air') {
      R.inAttackRange(state, sel, ui.mode).forEach(function (h) { sets.range.add(H.key(h.col, h.row)); });
      R.targetsFor(state, sel, ui.mode).forEach(function (t) { sets.targets.add(t.id); });
    } else if (ui.mode === 'scout' && ui.hoverKey) {
      H.within(H.parse(ui.hoverKey), C.SCOUT_RADIUS).forEach(function (h) { sets.scout.add(H.key(h.col, h.row)); });
    }
    return sets;
  }
  function unitSvg(u, state, sets, vs) {
    var c = H.center(u.col, u.row);
    var pct = Math.max(0, u.hp / u.maxHp);
    var cls = 'unit ' + u.side + (u.side === vs ? ' own' : ' foe') + ' ' + hpClass(u);
    if (ui.sel === u.id) cls += ' selected';
    if (sets.targets.has(u.id)) cls += ' targetable';
    if (u.moved && u.fired) cls += ' done';
    var s = '<g class="' + cls + '" data-unit="' + u.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    if (sets.targets.has(u.id)) s += '<circle class="tgt-ring" r="26"/>';
    if (ui.sel === u.id) s += '<circle class="sel-ring" r="27"/>';
    if (u.smoke) s += '<circle class="fire-badge" r="24" stroke-dasharray="2 3"/>';
    s += '<circle class="chit" r="21"/>';
    s += '<circle class="chit-ring" r="17"/>';
    s += '<g class="glyph" transform="translate(-12,-12)">' + glyphPaths(u.glyph) + '</g>';
    if (u.flag) s += '<path class="flag" d="M15 -19 l3 3 -3 3 -3 -3 z"/>';
    if (u.focus) s += '<path class="flag" d="M-19 -19 l3 3 -3 3 -3 -3 z"/>';
    if (u.status.indexOf('fire') >= 0) s += '<circle class="status-dot fire" cx="-17" cy="-14" r="3"/>';
    if (u.status.indexOf('flood') >= 0) s += '<circle class="status-dot flood" cx="-17" cy="-7" r="3"/>';
    if (u.submerged) s += '<text class="sub-badge" x="0" y="-25">SUB</text>';
    else s += '<text class="unit-cls" y="-25">' + u.cls + '</text>';
    s += '<rect class="hp-bg" x="-18" y="23" width="36" height="3"/>';
    s += '<rect class="hp-fill" x="-18" y="23" width="' + (36 * pct).toFixed(1) + '" height="3"/>';
    s += '<text class="unit-name" y="36">' + esc(u.name) + '</text>';
    s += '</g>';
    return s;
  }
  function compass() {
    return '<g transform="translate(955,44)">' +
      '<circle class="compass" r="15"/>' +
      '<path class="compass" d="M0 -19 V19 M-19 0 H19"/>' +
      '<path class="compass" d="M0 -14 L3.5 0 L0 14 L-3.5 0 Z"/>' +
      '<text class="compass-t" x="0" y="-22" text-anchor="middle">N</text></g>';
  }
  function renderMap(state) {
    var vs = ui.viewSide(state), sel = ui.selectedUnit(state);
    var sets = highlightSets(state, sel), land = R.landSet(state), b = H.BOUNDS;
    var s = '<svg id="mapSvg" viewBox="0 0 ' + b.w + ' ' + b.h + '" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">';
    s += '<defs>' +
      '<linearGradient id="seaGrad" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0%" stop-color="#10202c"/><stop offset="55%" stop-color="#0c1922"/><stop offset="100%" stop-color="#091219"/>' +
      '</linearGradient>' +
      '<pattern id="landHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">' +
        '<line x1="0" y1="0" x2="0" y2="6" stroke="rgba(222,236,250,0.10)" stroke-width="1"/>' +
      '</pattern></defs>';
    s += '<rect x="0" y="0" width="' + b.w + '" height="' + b.h + '" fill="url(#seaGrad)"/>';
    [110, 250, 390, 530].forEach(function (y) {
      s += '<line class="grid-line" x1="0" y1="' + y + '" x2="' + b.w + '" y2="' + y + '"/>';
    });
    [250, 500, 750].forEach(function (x) {
      s += '<line class="grid-line" x1="' + x + '" y1="0" x2="' + x + '" y2="' + b.h + '"/>';
    });
    for (var c = 0; c < H.COLS; c++) {
      s += '<text class="coord" x="' + H.center(c, 0).x + '" y="14" text-anchor="middle">' + String.fromCharCode(65 + c) + '</text>';
    }
    for (var r = 0; r < H.ROWS; r++) {
      s += '<text class="coord" x="10" y="' + (H.center(0, r).y + 3) + '">' + (r + 1) + '</text>';
    }
    H.allHexes().forEach(function (h) {
      var k = H.key(h.col, h.row), cls = 'hex';
      if (land.has(k)) cls += ' land';
      if (sets.reach.has(k)) cls += ' reach';
      if (sets.range.has(k)) cls += ' range';
      if (sets.scout.has(k)) cls += ' scout';
      if (sel && sel.col === h.col && sel.row === h.row) cls += ' sel';
      s += '<polygon class="' + cls + '" data-hex="' + k + '" points="' + H.polygon(h.col, h.row) + '"/>';
    });
    state.land.forEach(function (k) {
      var h = H.parse(k);
      s += '<polygon points="' + H.polygon(h.col, h.row) + '" fill="url(#landHatch)" pointer-events="none"/>';
    });
    var il = state.islandLabel;
    if (il) {
      var ic = H.center(il.col, il.row);
      s += '<text class="island-label" x="' + ic.x + '" y="' + (ic.y + 3) + '" text-anchor="middle">' + esc(il.text) + '</text>';
      s += '<text class="island-sub" x="' + ic.x + '" y="' + (ic.y + 15) + '" text-anchor="middle">' + esc(state.islandSub || '') + '</text>';
    }

    var hint = state.intelHint;
    if (ui.humanSide(state) === 'us' && state.turn <= hint.turns && !state.over) {
      var hc = H.center(hint.col, hint.row), rr = H.W * 1.55;
      s += '<circle class="intel-ring" cx="' + hc.x + '" cy="' + hc.y + '" r="' + rr + '"/>';
      s += '<text class="intel-text" x="' + hc.x + '" y="' + (hc.y - rr - 8) + '" text-anchor="middle">推定敌军方位 · 密码破译</text>';
    }
    // 失去接触的舰影
    state.units.forEach(function (u) {
      if (!u.alive || u.side === vs || visibleTo(state, u, vs)) return;
      var g = u.lastSeen[vs];
      if (!g || state.turn - g.turn > C.GHOST_TURNS) return;
      var p = H.center(g.col, g.row);
      s += '<g class="ghost" transform="translate(' + p.x + ',' + p.y + ')">' +
        '<circle class="g-ring" r="18"/><text class="g-mark" y="5">?</text>' +
        '<text class="g-label" y="31">失去接触</text></g>';
    });
    // 算子
    state.units.forEach(function (u) {
      if (!u.alive || !visibleTo(state, u, vs)) return;
      s += unitSvg(u, state, sets, vs);
    });
    s += compass();
    s += '<rect class="sea-frame" x="6" y="6" width="' + (b.w - 12) + '" height="' + (b.h - 12) + '"/>';
    s += '</svg>';
    $('mapStage').innerHTML = s;

    var hintTxt = ui.mode === 'scout' ? '◆ 侦察模式：点击海图选择搜索中心'
      : ui.mode ? '◆ ' + MODE_NAME[ui.mode] + '模式：点击高亮格或目标舰'
      : (state.phase === 'ij' && state.mode === 'ai' ? '敌方行动中 · 临战接触' : '');
    $('mapHint').textContent = hintTxt;
    $('mapTip').textContent = ui.mode === 'scout' ? '点击任意海图格，揭示其 3 格半径内的敌军。'
      : ui.mode === 'move' ? '点击蓝色高亮格机动；Esc 取消。'
      : ui.mode ? '点击红色高亮格内的敌舰开火；Esc 取消。'
      : '点击己方舰艇选中 · 再点高亮格执行动作';
    $('modeSwitch').innerHTML =
      '<button data-mode="ai" class="' + (state.mode === 'ai' ? 'on' : '') + '">AI 对战</button>' +
      '<button data-mode="hotseat" class="' + (state.mode === 'hotseat' ? 'on' : '') + '">双人热座</button>';
  }

  /* ---------- 右栏：详情 / 行动 / 指令 / 日志 ---------- */
  function attr(k, v, hl) {
    return '<div class="attr"><span class="attr-k">' + k + '</span><span class="attr-v' + (hl ? ' hl' : '') + '">' + v + '</span></div>';
  }
  function detailHtml(state, u) {
    var F = NW.FACTIONS[u.side];
    var s = '<div class="detail-head ' + u.side + '"><div class="detail-glyph">' + glyphSvg(u.glyph) + '</div><div>' +
      '<div class="detail-name">' + esc(u.name) + (u.flag ? '<span class="flag">◆ 旗舰</span>' : '') + '</div>' +
      '<div class="detail-sub">' + esc(F.name) + ' · ' + esc(u.code) + ' · ' + esc(u.className) + '</div></div></div>';
    s += '<div class="detail-hp"><div class="hp"><i class="' + hpClass(u) + '" style="width:' +
      (u.hp / u.maxHp * 100).toFixed(0) + '%"></i></div><span>' + u.hp + ' / ' + u.maxHp + '</span></div>';
    s += '<div class="attr-grid">' +
      attr('装甲', u.armor) +
      attr('炮击 / 射程', u.fire + ' / ' + u.gunRange) +
      attr('命中', u.acc) +
      attr('规避', u.eva + (u.smoke ? ' +20' : '')) +
      attr('机动点', R.effMp(u) + ' / ' + u.mp) +
      attr('索敌', u.detect) +
      attr('对空', u.aa) +
      attr('雷击 / 射程', u.torp + ' / ' + u.torpRange) +
      attr('鱼雷备弹', u.maxAmmo ? u.ammo + ' / ' + u.maxAmmo : '—') +
      attr('舰载机 / 航程', u.maxAir ? u.air + ' / ' + u.maxAir + ' · ' + u.airRange : '—') +
      (u.maxAir ? attr('航空威力', u.airPower) : attr('反潜', u.asw)) +
      attr('本回合', (u.moved ? '已机动' : '可机动') + ' / ' + (u.fired ? '已开火' : '可开火')) +
      '</div>';
    var chips = statusChips(u);
    if (chips) s += '<div style="margin-top:8px">' + chips + '</div>';
    if (u.note) s += '<div class="detail-note">※ ' + esc(u.note) + '</div>';
    if (u.side !== ui.viewSide(state)) s += '<div class="detail-note">※ 敌情判断：接触目标，属性为情报推定值。</div>';
    return s;
  }
  function actBtn(k, name, hot, disabled, on) {
    return '<button class="act-btn' + (on ? ' on' : '') + '" data-act="' + k + '"' + (disabled ? ' disabled' : '') +
      '>' + name + '<span class="k">' + hot + '</span></button>';
  }
  function renderRight(state) {
    var sel = ui.selectedUnit(state), can = ui.canCommand(state, sel), human = ui.humanSide(state);
    var html = '<div class="sec"><div class="sec-title">单位详情</div>';
    html += sel ? detailHtml(state, sel) : '<div class="hint">点击海图算子或左侧舰队列表中的舰艇，查看属性与可用行动。</div>';
    html += '</div>';

    html += '<div class="sec"><div class="sec-title">行动 <em>' + (ui.mode ? MODE_NAME[ui.mode] : '未选择') + '</em></div><div class="act-grid">';
    html += actBtn('move', '机动', '1', !can || sel.moved || sel.immobile, ui.mode === 'move');
    html += actBtn('gun', '炮击', '2', !can || !R.canFire(state, sel, 'gun'), ui.mode === 'gun');
    html += actBtn('torp', '雷击', '3', !can || !R.canFire(state, sel, 'torp'), ui.mode === 'torp');
    html += actBtn('air', '航空攻击', '4', !can || !R.canFire(state, sel, 'air'), ui.mode === 'air');
    if (sel && sel.sub) html += actBtn('sub', sel.submerged ? '上浮' : '下潜', '·', !can, false);
    else html += actBtn('wait', '待机', '·', !can, false);
    html += actBtn('cancel', '取消选择', 'Esc', !sel && !ui.mode, false);
    html += '</div></div>';

    var cp = state.cp[human];
    html += '<div class="sec"><div class="sec-title">战术指令 <em>指挥点 ' + cp + ' / ' + (C.CP_BASE + NW.FACTIONS[human].cp) + '</em></div><div class="cmd-grid">';
    var cmdDisabled = state.over || state.phase !== human || cp < 1;
    html += '<button class="cmd-btn" data-cmd="scout"' + (cmdDisabled ? ' disabled' : '') + '>航空侦察<span class="cost">1</span></button>';
    html += '<button class="cmd-btn" data-cmd="dc"' + (cmdDisabled || !can || (sel && sel.hp >= sel.maxHp && !sel.status.length) ? ' disabled' : '') + '>紧急损管<span class="cost">1</span></button>';
    html += '<button class="cmd-btn" data-cmd="smoke"' + (cmdDisabled || !can || (sel && sel.smoke) ? ' disabled' : '') + '>施放烟幕<span class="cost">1</span></button>';
    html += '<button class="cmd-btn" data-cmd="focus"' + (cmdDisabled || !can || (sel && (sel.fired || sel.focus)) ? ' disabled' : '') + '>集中射击<span class="cost">1</span></button>';
    html += '</div></div>';

    var items = state.log.slice(-90).reverse();
    html += '<div class="sec"><div class="sec-title">战斗日志 <em>最近 ' + items.length + ' 条</em></div><div class="log" id="logBox">';
    items.forEach(function (e) {
      html += '<div class="log-item ' + e.kind + '"><span class="log-t">' + String(e.turn).padStart(2, '0') +
        '</span><span class="log-x">' + esc(e.text) + '</span></div>';
    });
    html += '</div></div>';
    $('rightPanel').innerHTML = html;
  }

  /* ---------- 底栏 ---------- */
  function renderBottom(state) {
    var p = C.PHASES[Math.min(3, G.phaseIndex(state))];
    var human = ui.humanSide(state), F = NW.FACTIONS[state.phase === 'ij' ? 'ij' : 'us'];
    $('phaseInfo').innerHTML = '<b>第 ' + state.turn + ' 回合 · ' + esc(p.name) + '</b><p>' +
      (ui.msg ? '<span class="msg">' + esc(ui.msg) + '</span>' : esc(p.hint)) + '</p>';
    var cp = state.cp[human], max = C.CP_BASE + NW.FACTIONS[human].cp, dots = '';
    for (var i = 0; i < max; i++) dots += '<i class="cp-dot' + (i < cp ? ' on' : '') + '"></i>';
    $('cpInfo').innerHTML = '<span>' + esc(NW.FACTIONS[human].short) + '指挥点</span><span class="cp-dots">' + dots + '</span><span>' + cp + ' / ' + max + '</span>';
    var btn = $('btnEnd');
    btn.disabled = state.over;
    btn.textContent = state.over ? '战役结束' : (state.phase === 'ij' ? '结束日军行动 →' : '结束' + F.short + '行动 →');
  }

  function render(state) {
    renderTop(state); renderLeft(state); renderMap(state); renderRight(state); renderBottom(state);
  }

  /* ---------- 弹窗与提示 ---------- */
  function openModal(kind, state, opts) {
    opts = opts || {};
    var L = $('modalLayer'), body = '';
    if (kind === 'brief') {
      body = '<h3>作战简报 / OPERATION BRIEF</h3>' + ((state && state.briefHtml) || NW.BRIEF_HTML) +
        '<div class="modal-actions">' +
        (opts.hasSave ? '<button class="tbtn" data-mact="load">继续上次对局</button>' : '') +
        '<button class="tbtn" data-mact="scenarios">全部战役</button>' +
        '<button class="tbtn" data-mact="rules">规则速查</button>' +
        '<button class="btn-primary" data-mact="start">进入战场</button></div>';
    } else if (kind === 'rules') {
      var note = (state && state.rulesNote) ? '<h4>本剧本胜利条件</h4><p>' + esc(state.rulesNote) + '</p>' : '';
      body = '<h3>规则速查 / RULES</h3>' + note + NW.RULES_HTML +
        '<div class="modal-actions"><button class="btn-primary" data-mact="close">关闭</button></div>';
    } else if (kind === 'scenarios') {
      var cards = NW.scenarioList().map(function (x, i) {
        var on = state && x.id === state.scenarioId;
        return '<button class="sc-card' + (on ? ' on' : '') + '" data-scenario-start="' + x.id + '">' +
          '<span class="sc-num">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="sc-body">' +
            '<span class="sc-top"><b>' + esc(x.name) + '</b><em>' + esc(x.era) + '</em></span>' +
            '<span class="sc-sub">' + esc(x.subtitle) + '</span>' +
            '<span class="sc-desc">' + esc(x.tagline) + '</span>' +
            '<span class="sc-meta">' + esc(x.forces) + '　·　' + x.units + ' 个单位　·　' + x.maxTurn + ' 回合　·　难度 ' + esc(x.difficulty) + '</span>' +
          '</span>' +
          '<span class="sc-go">' + (on ? '进行中' : '开始 →') + '</span>' +
        '</button>';
      }).join('');
      body = '<h3>战役剧本 / SCENARIOS</h3>' +
        '<p>太平洋战争 1942 年的四场航母战役，共用同一套战术规则与舰种表；每场有独立的地图、兵力、情报、史实旁白与胜利线。选择一场即可开始新战局。</p>' +
        '<div class="sc-list">' + cards + '</div>' +
        '<div class="modal-actions"><button class="tbtn" data-mact="close">返回战场</button></div>';
    } else if (kind === 'result') {
      var w = state.winner;
      var title = w === 'us' ? '美军 · 决定性胜利' : (w === 'ij' ? '日军 · 作战目标达成' : '战役未分胜负');
      body = '<h3>战役结算 / AFTER ACTION</h3>' +
        '<div class="result-title ' + (w || 'draw') + '">' + title + '</div>' +
        '<p>' + esc(state.reason) + '</p>' +
        '<div class="result-score">战果 VP　美军 ' + state.vp.us + '　:　' + state.vp.ij + ' 日军　｜　历时 ' + Math.min(state.turn, state.maxTurn || C.MAX_TURN) + ' 回合</div>' +
        '<p>本场战役就此定局。你可以重开这一局，或换一场战役改写另一段历史。</p>' +
        '<div class="modal-actions">' +
        '<button class="tbtn" data-mact="close">查看战场</button>' +
        '<button class="tbtn" data-mact="scenarios">切换战役</button>' +
        '<button class="btn-primary" data-mact="restart">重开本局</button></div>';
    }
    L.innerHTML = '<div class="modal">' + body + '</div>';
    L.hidden = false;
  }
  function closeModal() { var L = $('modalLayer'); L.hidden = true; L.innerHTML = ''; }
  var toastTimer = null;
  function toast(text) {
    var t = $('toast');
    t.textContent = text; t.hidden = false; t.style.opacity = '1';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.style.opacity = '0';
      setTimeout(function () { t.hidden = true; }, 260);
    }, 1900);
  }

  ui.render = render;
  ui.openModal = openModal;
  ui.closeModal = closeModal;
  ui.toast = toast;
  ui.esc = esc;
  ui.MODE_NAME = MODE_NAME;
  ui.visibleTo = visibleTo;
})(window.NW);
