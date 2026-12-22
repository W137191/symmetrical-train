/* 界面层：SVG 海图 / 舰船表 / 双盲指令面板 / 日志 / 弹窗 */
window.IB = window.IB || {};
(function (IB) {
  'use strict';

  var H = IB.hex, R = IB.rules, G = IB.game, C = IB.CONFIG;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // 原版双面算子的剪影：view = 'side' 侧视 / 'top' 俯视，实心填充
  function silIcon(sheet, view) {
    var s = IB.SILHOUETTE[sheet] || IB.SILHOUETTE[IB.SILHOUETTE_DEFAULT];
    return '<svg viewBox="0 0 60 26" preserveAspectRatio="xMidYMid meet" fill="currentColor" ' +
      'width="100%" height="100%" aria-hidden="true">' + s[view || 'top'] + '</svg>';
  }
  function hpClass(u) {
    var r = u.hull / u.maxHull;
    return r < 0.5 ? 'low' : (r < 0.75 ? 'mid' : '');
  }
  function statusChips(u) {
    var out = '';
    if (u.damage.fire) out += '<span class="chip fire">起火</span>';
    if (u.damage.flood) out += '<span class="chip flood">进水</span>';
    if (u.damage.bridge) out += '<span class="chip bad">火控损坏</span>';
    if (u.damage.rudder) out += '<span class="chip bad">舵机受损</span>';
    if (u.damage.engine) out += '<span class="chip bad">机关室 ×' + u.damage.engine + '</span>';
    if (u.damage.turretDown.length) out += '<span class="chip bad">主炮损坏 ×' + u.damage.turretDown.length + '</span>';
    if (u.searchlight) out += '<span class="chip">探照灯</span>';
    return out ? '<div class="chips">' + out + '</div>' : '';
  }

  var ui = IB.ui = {
    sel: null, mode: null, msg: '', hoverKey: null,
    counterView: 'top',   // 'top' 俯视 / 'side' 侧视，对应原版双面算子
    humanSide: function (state) { return state.playerSide; },
    canCommand: function (state, u) {
      return !!u && !state.over && state.phase === 'orders' && u.side === state.playerSide && u.alive;
    },
    selectedUnit: function (state) {
      return state.units.find(function (u) { return u.id === ui.sel && u.alive; }) || null;
    },
    setMsg: function (m) { ui.msg = m || ''; },
    clearMsg: function () { ui.msg = ''; },
    reset: function () { ui.sel = null; ui.mode = null; ui.msg = ''; ui.hoverKey = null; }
  };

  function visibleTo(state, u, vs) {
    return u.side === vs || state.vis[vs].has(u.id);
  }

  /* ---------- 顶栏 ---------- */
  function renderTop(state) {
    $('brandTitle').textContent = state.scenarioName;
    $('turnNo').textContent = String(Math.min(state.turn, state.maxTurn)).padStart(2, '0');
    $('turnMax').textContent = '/ ' + state.maxTurn;
    $('scaleBox').textContent = '1 格 ' + C.SCALE.hex + ' · 1 回合 ' + C.SCALE.turn;
    $('weatherBox').innerHTML = '夜况 <b>' + esc(state.weather.name) + '</b>　目视 ' + state.weather.vis + ' 格';
    $('weatherBox').title = state.weather.desc;
    var total = Math.max(1, state.vp.us + state.vp.ij);
    var pct = state.vp.us / total * 100;
    $('scoreBox').innerHTML =
      '<div class="score-line"><span class="us-n">美军 ' + state.vp.us + '</span><span>战果 VP</span>' +
      '<span class="ij-n">' + state.vp.ij + ' 日军</span></div>' +
      '<div class="score-bar"><i style="width:' + (state.vp.us + state.vp.ij === 0 ? 50 : pct) + '%"></i></div>';
    var scSel = $('scenarioSel');
    if (scSel && scSel.getAttribute('data-built') !== '1') {
      scSel.innerHTML = IB.scenarioList().map(function (x) {
        return '<option value="' + x.id + '">' + esc(x.name) + '</option>';
      }).join('');
      scSel.setAttribute('data-built', '1');
    }
    if (scSel) scSel.value = state.scenarioId;
    $('sideSel').value = state.playerSide;
    $('aiSel').value = state.aiLevel;
    var vb = $('btnView');
    if (vb) {
      vb.textContent = '视图：' + (ui.counterView === 'top' ? '俯视' : '侧视');
      vb.title = '切换原版双面算子：当前' + (ui.counterView === 'top' ? '俯视' : '侧视') + '，点击换另一面';
    }
    $('phaseStrip').innerHTML = C.PHASES.map(function (p, i) {
      var on = state.phase === 'orders' ? i === 1 : i === 6;
      return '<i class="' + (on ? 'on' : '') + '" title="' + esc(p.name + ' · ' + p.hint) + '">' +
        p.key.toUpperCase() + '</i>';
    }).join('');
  }

  /* ---------- 左栏 ---------- */
  function fleetRow(u) {
    return '<div class="fleet-row ' + u.side + (ui.sel === u.id ? ' sel' : '') + '" data-sel="' + u.id + '">' +
      '<div class="fleet-glyph">' + silIcon(u.sheet, 'top') + '</div>' +
      '<div class="fleet-main">' +
        '<div class="fleet-name">' + esc(u.name) + (u.flag ? '<span class="flag">◆ 旗舰</span>' : '') + '</div>' +
        '<div class="fleet-sub">' + esc(u.code) + ' · ' + u.cls + ' · 航向 ' + H.DIR_NAME[u.heading] + '</div>' +
        '<div class="hp"><i class="' + hpClass(u) + '" style="width:' +
          (Math.max(0, u.hull) / u.maxHull * 100).toFixed(0) + '%"></i></div>' + statusChips(u) +
      '</div>' +
      '<div class="fleet-hp">' + Math.max(0, u.hull) + '/' + u.maxHull + '</div></div>';
  }
  function renderLeft(state) {
    var vs = state.playerSide, other = vs === 'us' ? 'ij' : 'us';
    var html = '<div class="sec"><div class="sec-title">舰队编成 <em>人机对战 · AI ' +
      (state.aiLevel === 'hard' ? '困难' : '普通') + '</em></div>';
    [vs, other].forEach(function (side) {
      var F = IB.FACTIONS[side], own = side === vs;
      var all = state.units.filter(function (u) { return u.side === side; });
      var live = all.filter(function (u) { return u.alive; });
      var shown = own ? live : live.filter(function (u) { return state.vis[vs].has(u.id); });
      html += '<div class="fleet-head ' + side + '"><i class="dot"></i>' + esc(F.short) +
        '<span class="cnt">' + live.length + '/' + all.length + '</span></div>';
      shown.forEach(function (u) { html += fleetRow(u); });
      var hidden = live.length - shown.length;
      if (!own && hidden > 0) html += '<div class="unknown-row">？ 未接触敌舰 × ' + hidden + '</div>';
      if (!shown.length && own) html += '<div class="unknown-row">无存活单位</div>';
    });
    var sunk = state.units.filter(function (u) { return !u.alive; });
    if (sunk.length) {
      html += '<div class="fleet-head"><i class="dot"></i>战损名册<span class="cnt">' + sunk.length + '</span></div>';
      sunk.forEach(function (u) {
        html += '<div class="fleet-row dead ' + u.side + '"><div class="fleet-glyph">' + silIcon(u.sheet, 'top') +
          '</div><div class="fleet-main"><div class="fleet-name">' + esc(u.name) +
          '</div><div class="fleet-sub">沉没</div></div><div class="fleet-hp">—</div></div>';
      });
    }
    html += '</div>';
    html += '<div class="sec"><div class="sec-title">阵营特性</div><div class="hint">' +
      '◆ 美军「' + esc(IB.FACTIONS.us.trait) + '」<br>' + esc(IB.FACTIONS.us.desc) + '<br><br>' +
      '◆ 日军「' + esc(IB.FACTIONS.ij.trait) + '」<br>' + esc(IB.FACTIONS.ij.desc) + '<br><br>' +
      '◆ 岛屿不可通行，并遮挡视线与炮击。<br>' +
      '◆ 双方<b>同时写指令、同时结算</b>：本回合被击沉的舰仍能完成已下达的齐射。</div></div>';
    $('leftPanel').innerHTML = html;
  }

  /* ---------- 中栏海图 ---------- */
  function unitSvg(u, state, vs) {
    var c = H.center(u.col, u.row);
    var pct = Math.max(0, u.hull) / u.maxHull;
    var cls = 'unit ' + u.side + (ui.sel === u.id ? ' selected' : '');
    var sil = IB.SILHOUETTE[u.sheet] || IB.SILHOUETTE[IB.SILHOUETTE_DEFAULT];
    var view = ui.counterView === 'side' ? 'side' : 'top';
    var ang = H.DIR_ANGLE[u.heading];
    var s = '<g class="' + cls + '" data-unit="' + u.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    if (ui.sel === u.id) s += '<rect class="sel-frame" x="-25" y="-25" width="50" height="50" rx="3"/>';
    if (u.searchlight) s += '<circle class="lamp" r="26" stroke-dasharray="4 3"/>';
    // 算子本体：方形纸算子，整体按航向旋转，舰艏即剪影尖端
    s += '<g class="counter" transform="rotate(' + ang + ')">';
    s += '<rect class="counter-box ' + u.side + '" x="-22" y="-13" width="44" height="26" rx="1.5"/>';
    s += '<rect class="counter-band ' + u.side + '" x="-22" y="-13" width="2.8" height="26" rx="1"/>';
    s += '<g class="counter-sil" transform="translate(-18,-5.2) scale(0.6)">' + sil[view] + '</g>';
    s += '</g>';
    // 不随算子旋转的电子化 HUD：左上舰种缩写、右上三段速度，任何航向都水平可读
    s += '<text class="counter-tag" x="-18.5" y="-7.4">' + u.cls + '</text>';
    s += '<text class="counter-tag spd" x="18.5" y="-7.4" text-anchor="end">' + u.speeds.join('·') + '</text>';
    s += '<text class="heading-t" y="-22">' + H.DIR_ARROW[u.heading] + '</text>';
    if (u.flag) s += '<text class="unit-cls" x="25" y="-19" fill="var(--gold)">◆</text>';
    if (u.damage.fire) s += '<circle class="status-dot fire" cx="-26" cy="-18" r="2.6"/>';
    if (u.damage.flood) s += '<circle class="status-dot flood" cx="-26" cy="-12" r="2.6"/>';
    s += '<rect class="hp-bg" x="-18" y="22" width="36" height="2.5"/>';
    s += '<rect class="hp-fill ' + hpClass(u) + '" x="-18" y="22" width="' + (36 * pct).toFixed(1) + '" height="2.5"/>';
    s += '<text class="unit-name" y="35">' + esc(u.name) + '</text>';
    s += '</g>';
    return s;
  }
  function renderMap(state) {
    var vs = state.playerSide, b = H.BOUNDS;
    var land = R.landSet(state);
    var illum = new Set();
    state.illum.forEach(function (x) {
      H.within(x, C.ILLUM_RADIUS).forEach(function (h) { illum.add(H.key(h.col, h.row)); });
    });
    var aim = new Set();
    if (ui.mode === 'illum' && ui.hoverKey) {
      H.within(H.parse(ui.hoverKey), C.ILLUM_RADIUS).forEach(function (h) { aim.add(H.key(h.col, h.row)); });
    }
    var s = '<svg id="mapSvg" viewBox="0 0 ' + b.w + ' ' + b.h + '" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">';
    // 原版硬板海图：深蓝夜海 + 双层图廓；岛屿是另附的模切纸片，用投影表现「放在板上」
    s += '<defs><linearGradient id="seaGrad" x1="0" y1="0" x2="0.7" y2="1">' +
      '<stop offset="0%" stop-color="#173b57"/><stop offset="55%" stop-color="#112f49"/><stop offset="100%" stop-color="#0c243a"/>' +
      '</linearGradient>' +
      '<pattern id="landHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">' +
      '<line x1="0" y1="0" x2="0" y2="6" stroke="rgba(93,79,56,0.26)" stroke-width="1"/></pattern>' +
      '<filter id="islandDrop" x="-25%" y="-25%" width="150%" height="150%">' +
      '<feDropShadow dx="2" dy="3" stdDeviation="2.6" flood-color="#02080e" flood-opacity="0.72"/></filter></defs>';
    s += '<rect width="' + b.w + '" height="' + b.h + '" fill="url(#seaGrad)"/>';

    // 印刷底纹层：图廓、参考线、行列索引与格号（不吃点击）
    s += '<g class="chart-deco" pointer-events="none">';
    s += '<rect class="chart-frame-outer" x="4" y="4" width="' + (b.w - 8) + '" height="' + (b.h - 8) + '"/>';
    s += '<rect class="chart-frame-inner" x="11" y="11" width="' + (b.w - 22) + '" height="' + (b.h - 22) + '"/>';
    [[4, 4, 1, 1], [b.w - 4, 4, -1, 1], [4, b.h - 4, 1, -1], [b.w - 4, b.h - 4, -1, -1]].forEach(function (p) {
      s += '<path class="chart-tick" d="M' + (p[0] + 15 * p[2]) + ' ' + p[1] + ' H' + p[0] +
        ' V' + (p[1] + 15 * p[3]) + '"/>';
    });
    [140, 280, 420].forEach(function (y) {
      s += '<line class="grid-line" x1="12" y1="' + y + '" x2="' + (b.w - 12) + '" y2="' + y + '"/>';
    });
    [245, 490, 735].forEach(function (x) {
      s += '<line class="grid-line" x1="' + x + '" y1="12" x2="' + x + '" y2="' + (b.h - 12) + '"/>';
    });
    for (var c = 0; c < H.COLS; c++) {
      s += '<text class="coord col" x="' + H.center(c, 0).x + '" y="25" text-anchor="middle">' +
        String.fromCharCode(65 + c) + '</text>';
    }
    for (var r = 0; r < H.ROWS; r++) {
      s += '<text class="coord row" x="17" y="' + (H.center(0, r).y + 3) + '">' + (r + 1) + '</text>';
    }
    H.allHexes().forEach(function (h) {
      var p = H.center(h.col, h.row);
      s += '<text class="hex-id" x="' + (p.x - 19) + '" y="' + (p.y - 17) + '">' +
        String.fromCharCode(65 + h.col) + (h.row + 1) + '</text>';
    });
    s += '</g>';

    // 六角格：唯一接收点击的层
    H.allHexes().forEach(function (h) {
      var k = H.key(h.col, h.row), cls = 'hex';
      if (land.has(k)) cls += ' land';
      if (illum.has(k)) cls += ' illum';
      if (aim.has(k)) cls += ' aim';
      s += '<polygon class="' + cls + '" data-hex="' + k + '" points="' + H.polygon(h.col, h.row) + '"/>';
    });

    // 岛屿纸片：沿陆地格外轮廓描出，白色裁切边 + 投影，像放在板图上的模切卡
    s += '<g class="chart-deco" pointer-events="none">';
    var islandPaths = H.landOutline(state.land);
    if (islandPaths.length) {
      s += '<g filter="url(#islandDrop)">';
      islandPaths.forEach(function (d) {
        s += '<path class="island-paper" d="' + d + '"/>';
        s += '<path class="island-hatch" d="' + d + '" fill="url(#landHatch)"/>';
        s += '<path class="island-coast" d="' + d + '"/>';
      });
      s += '</g>';
    }
    var il = state.islandLabel;
    if (il) {
      var ic = H.center(il.col, il.row);
      s += '<text class="island-label" x="' + ic.x + '" y="' + (ic.y + 1) + '">' + esc(il.text) + '</text>';
      s += '<text class="island-sub" x="' + ic.x + '" y="' + (ic.y + 13) + '">' + esc(state.islandSub || '') + '</text>';
    }
    // 比例尺（一格 600 码）
    var sy = b.h - 34, sx = 30, sw = H.W, q, t;
    s += '<g class="scale-bar">';
    for (q = 0; q < 3; q++) {
      s += '<rect x="' + (sx + sw * q) + '" y="' + sy + '" width="' + sw + '" height="6"/>';
    }
    for (t = 0; t <= 3; t++) {
      s += '<text class="scale-t" x="' + (sx + sw * t) + '" y="' + (sy - 4) + '">' + (t * 600) + '</text>';
    }
    s += '<text class="scale-cap" x="' + sx + '" y="' + (sy + 17) + '">YARDS · 1 HEX = 600 YDS</text></g>';
    // 八角罗盘玫瑰
    s += '<g class="compass-g" transform="translate(' + (b.w - 48) + ',52)">' +
      '<circle r="15"/><circle r="9.5"/>' +
      '<path class="compass-star" d="M0 -17 L3 -3 L17 0 L3 3 L0 17 L-3 3 L-17 0 L-3 -3 Z"/>' +
      '<path d="M0 -23 V-18 M0 18 V23 M-23 0 H-18 M18 0 H23"/>' +
      '<text class="compass-n" y="-26">N</text></g>';
    // 图名条
    s += '<text class="chart-title-t" x="' + (b.w - 24) + '" y="' + (b.h - 36) + '">IRON BOTTOM SOUND · 战术海图</text>';
    s += '<text class="chart-title-sub" x="' + (b.w - 24) + '" y="' + (b.h - 23) + '">600 YDS / HEX　·　3 MIN / TURN　·　' +
      esc(state.scenarioName) + '</text>';
    s += '<rect class="sea-frame" x="4" y="4" width="' + (b.w - 8) + '" height="' + (b.h - 8) + '"/>';
    s += '</g>';
    // 失去接触的舰影
    state.units.forEach(function (u) {
      if (!u.alive || u.side === vs || visibleTo(state, u, vs)) return;
      var g = u.lastSeen[vs];
      if (!g || state.turn - g.turn > C.GHOST_TURNS) return;
      var p = H.center(g.col, g.row);
      s += '<g class="ghost" transform="translate(' + p.x + ',' + p.y + ')">' +
        '<circle class="g-ring" r="16"/><text class="g-mark" y="5">?</text>' +
        '<text class="g-label" y="29">失去接触</text></g>';
    });
    // 在航鱼雷
    state.torpedoes.forEach(function (tp) {
      var p = H.center(tp.col, tp.row);
      s += '<g class="torp" transform="translate(' + p.x + ',' + p.y + ')">' +
        '<path class="torp-mark" d="M-5 3 L0 -4 L5 3 Z"/>' +
        '<text class="torp-label" y="14">' + tp.warhead + '</text></g>';
    });
    // 算子
    state.units.forEach(function (u) {
      if (!u.alive || !visibleTo(state, u, vs)) return;
      s += unitSvg(u, state, vs);
    });
    s += '</svg>';
    $('mapStage').innerHTML = s;

    $('mapHint').textContent = ui.mode === 'illum' ? '◆ 照明弹模式：点击海图选择照亮中心' : '';
    $('mapTip').textContent = ui.mode === 'illum'
      ? '照亮 2 格半径、持续 ' + C.ILLUM_TURNS + ' 回合；消耗 1 指挥点 · Esc 取消'
      : (state.over ? '战役结束' : '点击舰艇 → 右侧舰船表与指令面板 · 空格 = 执行回合');
  }

  /* ---------- 右栏：舰船表 + 指令面板 + 日志 ---------- */
  function attr(k, v, hl) {
    return '<div class="attr"><span class="attr-k">' + k + '</span><span class="attr-v' +
      (hl ? ' hl' : '') + '">' + esc(v) + '</span></div>';
  }
  function detailHtml(state, u) {
    var F = IB.FACTIONS[u.side];
    var s = '<div class="detail-head ' + u.side + '"><div class="detail-glyph">' + silIcon(u.sheet, 'side') + '</div><div>' +
      '<div class="detail-name">' + esc(u.name) + (u.flag ? '<span class="flag">◆ 旗舰</span>' : '') + '</div>' +
      '<div class="detail-sub">' + esc(F.name) + ' · ' + esc(u.code) + ' · ' + esc(u.className) + '</div></div></div>';
    s += '<div class="detail-hp"><div class="hp"><i class="' + hpClass(u) + '" style="width:' +
      (Math.max(0, u.hull) / u.maxHull * 100).toFixed(0) + '%"></i></div><span>船体格 ' +
      Math.max(0, u.hull) + ' / ' + u.maxHull + '</span></div>';
    s += '<div class="attr-grid">' +
      attr('浮力等级', u.float.toFixed(1)) +
      attr('本回合航速', R.speedFor(state, u) + ' 格 / ' + u.speeds[(state.turn - 1) % 3]) +
      attr('速度序列', u.speeds.join(' · ')) +
      attr('舰艏航向', H.DIR_NAME[u.heading] + ' ' + H.DIR_ARROW[u.heading]) +
      attr('水线 / 炮塔装甲', u.armor.belt + ' / ' + u.armor.turret) +
      attr('甲板 / 舰桥装甲', u.armor.deck + ' / ' + u.armor.bridge) +
      attr('雷达', u.radar ? 'SG ×' + u.radar : '—', !!u.radar) +
      attr('夜视训练', '+' + u.nightVision) +
      (u.torp ? attr('鱼雷', u.torp.ammo + '/' + u.torp.maxAmmo + ' 枚 · 装药 ' + u.torp.warhead)
              : attr('鱼雷', '—')) +
      (u.torp ? attr('雷速 / 航程', u.torp.speed + ' 格 / ' + u.torp.range + ' 格')
              : attr('发射管', '—')) +
      '</div>';
    s += '<div class="turret-list"><div class="sec-title" style="margin:10px 0 5px">炮塔分组 / 射界 <em>相对舰艏</em></div>';
    u.turrets.forEach(function (g) {
      var arcs = g.arcs.map(function (a) { return ['艏', '右前', '右后', '艉', '左后', '左前'][a]; }).join('·');
      s += '<div class="turret-row' + (g.ok ? '' : ' broken') + '"><span>' + esc(g.name) +
        ' <span style="color:var(--text-3)">' + esc(arcs) + '</span></span><span>' + g.cal + '″ / ' + g.fire + '</span></div>';
    });
    s += '</div>';
    var chips = statusChips(u);
    if (chips) s += '<div style="margin-top:8px">' + chips + '</div>';
    if (u.note) s += '<div class="detail-note">※ ' + esc(u.note) + '</div>';
    if (u.side !== state.playerSide) s += '<div class="detail-note">※ 敌情推定：仅显示已接触目标的基础数据。</div>';
    return s;
  }
  function miniBtn(field, val, label, on, disabled) {
    return '<button class="mini' + (on ? ' on' : '') + '" data-ord="' + field + '" data-val="' + val + '"' +
      (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
  }
  function ordersHtml(state, u) {
    var o = state.orders[u.id] || G.defaultOrders(state, u);
    var maxS = R.speedFor(state, u);
    var s = '<div class="sec"><div class="sec-title">本回合指令 <em>双盲 · 敌指令不可见</em></div>';
    s += '<div class="ord-row"><span class="ord-label">航速</span><div class="ord-btns">';
    for (var v = 0; v <= maxS; v++) s += miniBtn('speed', v, v, o.speed === v, false);
    s += '<span style="font-size:9px;color:var(--text-3);align-self:center;margin-left:4px">格 / 回合</span></div></div>';
    s += '<div class="ord-row"><span class="ord-label">转向</span><div class="ord-btns">';
    [[-2, '左 120°'], [-1, '左 60°'], [0, '保持'], [1, '右 60°'], [2, '右 120°']].forEach(function (p) {
      s += miniBtn('turn', p[0], p[1], o.turn === p[0], false);
    });
    s += '</div></div>';
    var foes = R.alive(state).filter(function (t) {
      return t.side !== u.side && state.vis[u.side].has(t.id);
    });
    s += '<div class="ord-row"><span class="ord-label">炮击目标</span><select class="ord-select" data-ord="fireTarget">' +
      '<option value="">— 不开火 —</option>' +
      foes.map(function (t) {
        return '<option value="' + t.id + '"' + (o.fireTarget === t.id ? ' selected' : '') + '>' +
          esc(t.name) + '（' + H.dist(u, t) + ' 格）</option>';
      }).join('') + '</select></div>';
    if (u.torp && u.torp.ammo > 0) {
      s += '<div class="ord-row"><span class="ord-label">鱼雷方向</span><div class="ord-btns">' +
        miniBtn('torpDir', '', '不发', o.torpDir == null, false);
      for (var d = 0; d < 6; d++) {
        s += miniBtn('torpDir', d, H.DIR_ARROW[d] + ' ' + H.DIR_NAME[d], o.torpDir === d, false);
      }
      s += '</div><span class="ord-note">绝对航向 · 扇面 ±60°/±120°</span></div>';
      s += '<div class="ord-row"><span class="ord-label">发射枚数</span><div class="ord-btns">';
      for (var n = 0; n <= Math.min(u.torp.tubes, u.torp.ammo); n++) {
        s += miniBtn('torpCount', n, n, (o.torpCount || 0) === n, false);
      }
      s += '<span style="font-size:9px;color:var(--text-3);align-self:center;margin-left:4px">备雷 ' +
        u.torp.ammo + ' 枚 / ' + u.torp.tubes + ' 管</span></div></div>';
    }
    s += '<div class="ord-row"><span class="ord-label">战术动作</span><div class="ord-btns">' +
      miniBtn('searchlight', 'toggle', '探照灯', !!o.searchlight, false) +
      miniBtn('dc', 'toggle', '紧急损管', !!o.dc, false) + '</div></div>';
    var turnTxt = o.turn === 0 ? '保持航向' : (o.turn > 0 ? '右转 ' : '左转 ') + Math.abs(o.turn) * 60 + '°';
    var torpTxt = o.torpCount
      ? '，向' + (o.torpDir == null ? '未指定方向' : H.DIR_NAME[o.torpDir]) + '发射 ' + o.torpCount + ' 枚鱼雷'
      : '';
    s += '<div class="ord-summary">◆ ' + esc(u.name) + '：航速 <b>' + o.speed + '</b> 格，' + turnTxt +
      '，' + (o.fireTarget ? '齐射 ' + esc((R.unitBy(state, o.fireTarget) || {}).name || '目标') : '不开火') +
      torpTxt +
      (o.searchlight ? '，开探照灯（暴露）' : '') + (o.dc ? '，损管（1 指挥点）' : '') + '。</div>';
    s += '</div>';
    return s;
  }
  function renderRight(state) {
    var sel = ui.selectedUnit(state);
    var html = '<div class="sec"><div class="sec-title">舰船表 / SHIP LOG</div>';
    html += sel ? detailHtml(state, sel) :
      '<div class="hint">点击海图算子或左侧舰队列表，查看船体格、装甲、炮塔射界与三段速度序列。</div>';
    html += '</div>';
    if (sel && ui.canCommand(state, sel)) html += ordersHtml(state, sel);
    var items = state.log.slice(-90).reverse();
    html += '<div class="sec"><div class="sec-title">战斗日志 <em>最近 ' + items.length + ' 条</em></div><div class="log">';
    items.forEach(function (e) {
      html += '<div class="log-item ' + e.kind + '"><span class="log-t">' + String(e.turn).padStart(2, '0') +
        '</span><span class="log-x">' + esc(e.text) + '</span></div>';
    });
    html += '</div></div>';
    $('rightPanel').innerHTML = html;
  }

  /* ---------- 底栏 ---------- */
  function renderBottom(state) {
    var p = C.PHASES[state.phase === 'orders' ? 1 : 6];
    var F = IB.FACTIONS[state.playerSide];
    $('phaseInfo').innerHTML = '<b>第 ' + Math.min(state.turn, state.maxTurn) + ' 回合 · ' + esc(p.name) + '</b><p>' +
      (ui.msg ? '<span class="msg">' + esc(ui.msg) + '</span>' : esc(p.hint)) + '</p>';
    var cp = state.cp[state.playerSide], dots = '';
    for (var i = 0; i < C.CP_BASE; i++) dots += '<i class="cp-dot' + (i < cp ? ' on' : '') + '"></i>';
    $('cpInfo').innerHTML = '<span>' + esc(F.short) + '指挥点</span><span class="cp-dots">' + dots + '</span><span>' + cp + ' / ' + C.CP_BASE + '</span>';
    $('btnExecute').disabled = state.over;
    $('btnExecute').textContent = state.over ? '战役结束' : '执行回合 →';
    $('btnSuggest').disabled = state.over;
    $('btnIllum').disabled = state.over || cp < 1;
    $('btnIllum').classList.toggle('on', ui.mode === 'illum');
  }
  function render(state) {
    renderTop(state); renderLeft(state); renderMap(state); renderRight(state); renderBottom(state);
  }

  /* ---------- 弹窗 ---------- */
  function openModal(kind, state, opts) {
    opts = opts || {};
    var L = $('modalLayer'), body = '';
    if (kind === 'brief') {
      body = '<h3>作战简报 / OPERATION BRIEF</h3>' + IB.BRIEF_HTML +
        '<div class="modal-actions">' +
        (opts.hasSave ? '<button class="tbtn" data-mact="load">继续上次对局</button>' : '') +
        '<button class="tbtn" data-mact="rules">规则速查</button>' +
        '<button class="btn-primary" data-mact="close">进入战场</button></div>';
    } else if (kind === 'rules') {
      body = '<h3>规则速查 / RULES</h3>' + IB.RULES_HTML +
        '<div class="modal-actions"><button class="btn-primary" data-mact="close">关闭</button></div>';
    } else if (kind === 'result') {
      var w = state.winner;
      var title = w === 'us' ? '美军 · 决定性胜利' : (w === 'ij' ? '日军 · 决定性胜利' : '战役未分胜负');
      body = '<h3>战役结算 / AFTER ACTION</h3>' +
        '<div class="result-title ' + (w || 'draw') + '">' + title + '</div>' +
        '<p>' + esc(state.reason) + '</p>' +
        '<div class="result-score">战果 VP　美军 ' + state.vp.us + '　:　' + state.vp.ij +
        ' 日军　｜　历时 ' + Math.min(state.turn, state.maxTurn) + ' 回合（约 ' +
        Math.min(state.turn, state.maxTurn) * 3 + ' 分钟）</div>' +
        '<p>可以换一个阵营、换一个剧本或提高 AI 难度，再打一次同一个夜晚。</p>' +
        '<div class="modal-actions"><button class="tbtn" data-mact="close">查看战场</button>' +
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

  ui.render = render; ui.openModal = openModal; ui.closeModal = closeModal;
  ui.toast = toast; ui.esc = esc; ui.visibleTo = visibleTo;
})(window.IB);
