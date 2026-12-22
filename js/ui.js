/* ============================================================
   ui.js — 选舰菜单、SVG 战术海图、态势面板、指令面板、战报日志
   ============================================================ */
(function (SN) {
'use strict';

const E = SN.engine;
const G = SN.game;
SN.ui = SN.ui || {};
const U = SN.ui;

const SVGNS = 'http://www.w3.org/2000/svg';
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s).replace(/[&<>]/g, function (c) {
  return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c];
}); }

/* ---------- 弹层 ---------- */
function showOverlay(html) {
  const ov = $('overlay');
  ov.innerHTML = html;
  ov.hidden = false;
}
function hideOverlay() { const ov = $('overlay'); ov.hidden = true; ov.innerHTML = ''; }
U.hideOverlay = hideOverlay;

/* ---------- 选舰菜单 ---------- */
U.renderShipMenu = function (onPick) {
  const cards = SN.PLAYABLE.map(function (s) {
    return '<button class="ship-card" data-id="' + s.id + '" type="button">' +
      '<div class="ship-card-top">' +
        '<span class="ship-tag">' + s.type + '</span>' +
        '<span class="ship-name">' + esc(s.name) + '</span>' +
        '<span class="ship-klass">' + esc(s.klass) + '</span>' +
      '</div>' +
      '<svg class="ship-sil" viewBox="0 0 60 26" aria-hidden="true">' + SN.silhouette(s.type) + '</svg>' +
      '<div class="ship-desc">' + esc(s.desc) + '</div>' +
      '<div class="ship-stats">' +
        '<span>航速 ' + s.maxSpeed + '节</span>' +
        '<span>主炮 ' + s.guns + '门/' + s.caliberName + '</span>' +
        '<span>雷管 ' + s.torpTubes + '具</span>' +
      '</div>' +
      '<div class="ship-trait">' + esc(s.trait) + '</div>' +
    '</button>';
  }).join('');
  showOverlay(
    '<div class="ov-panel ov-select">' +
      '<div class="ov-head"><div class="ov-eyebrow">FIRST BATTLE OF SOLOMON IS. / 1942-08-09</div>' +
      '<h1>第八舰队 · 旗舰选定</h1>' +
      '<p>铁底湾，01:35。选择座舰，向南方摸进。</p></div>' +
      '<div class="ship-grid">' + cards + '</div>' +
      '<div class="ov-foot">点击舰船卡片进入战术指挥台 · 全舰数据以夜战配置为准</div>' +
    '</div>'
  );
  Array.prototype.forEach.call(document.querySelectorAll('.ship-card'), function (btn) {
    btn.addEventListener('click', function () {
      hideOverlay();
      onPick(btn.getAttribute('data-id'));
    });
  });
};

/* ---------- 规则弹层 ---------- */
U.renderRules = function () {
  showOverlay(
    '<div class="ov-panel ov-rules">' +
      '<div class="ov-head"><div class="ov-eyebrow">DOCTRINE / 规则速览</div><h1>裁判规则</h1></div>' +
      '<div class="rules-body">' +
        '<section><h3>机动</h3><p>车钟（停车/微速/半速/全速）定航速，舵令（左/右舵15°、30°）改航向。速度越高舵效越强。单纵阵 / 轮形阵 / 丁字战法（T字头）影响火控。</p></section>' +
        '<section><h3>索敌与火控</h3><p>初始仅为雷达接触，数量未知。开启探照灯可目视确认并大幅提升火控（+4），但敌军获得+3命中修正——探照灯照射即成靶。水侦投掷照明弹可照亮目标区（+2）而不暴露自身方位。抵近至2000米内自动目视确认。</p></section>' +
        '<section><h3>炮战判定</h3><p>判定值 = 2d6 + 火控修正。≥9 命中，7–8 夹叉（跨射），≤6 未中。命中后另掷穿透表：跳弹（未击穿）/ 水线击穿 / 炮塔卡死 / 火控塔受损 / 殉爆。</p></section>' +
        '<section><h3>九三式酸素鱼雷</h3><p>隐蔽性极高，命中前敌舰无预警。可在射程内雷击齐射，须预判航向（直航/左偏/右偏）；预判正确+2，偏差-3。命中造成水线击穿、侧舷进水、航速下降，重则鱼雷发射管殉爆。</p></section>' +
        '<section><h3>损管</h3><p>注排水可减轻侧舷进水、放宽航速限制。规避运动降低被弹概率但牺牲本舰火控精度。战损以具体条目呈现，无血量概念。</p></section>' +
      '</div>' +
      '<button class="btn btn-primary ov-close" type="button">返回指挥台</button>' +
    '</div>'
  );
  $('overlay').querySelector('.ov-close').addEventListener('click', hideOverlay);
};

/* ---------- 结算弹层 ---------- */
U.renderResult = function (state, onRestart) {
  const win = state.result === 'win';
  showOverlay(
    '<div class="ov-panel ov-result ' + (win ? 'is-win' : 'is-lose') + '">' +
      '<div class="ov-eyebrow">' + (win ? 'TACTICAL VICTORY' : 'TACTICAL LOSS') + '</div>' +
      '<h1>' + (win ? '制海权确立' : '旗舰丧失战斗力') + '</h1>' +
      '<p class="result-sub">' + (win
        ? '美军巡逻舰队失去战斗力，第八舰队控制铁底湾。'
        : '本舰结构完整度归零，下达弃舰命令。') + '</p>' +
      '<div class="result-stats"><span>击沉 <b>' + state.kills + '</b> 艘</span>' +
      '<span>历时 <b>' + (state.turn - 1) + '</b> 回合</span>' +
      '<span>终止时刻 <b>' + G.fmtClock(state.clockMin) + '</b></span></div>' +
      '<button class="btn btn-primary ov-restart" type="button">重新推演</button>' +
    '</div>'
  );
  $('overlay').querySelector('.ov-restart').addEventListener('click', onRestart);
};

/* ============================================================
   战术海图（SVG）
   ============================================================ */
const CHART_R = 13000; // 海图最大显示半径（米）
function svg(tag, attrs) {
  const el = document.createElementNS(SVGNS, tag);
  if (attrs) Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
  return el;
}

U.renderChart = function (state) {
  const host = $('chart');
  const own = state.own;
  const W = host.clientWidth || 760, H = host.clientHeight || 560;
  const cx = W / 2, cy = H / 2;
  const scale = Math.min(W, H) / 2 / CHART_R * 0.94;
  // 世界坐标 y 向北 -> 屏幕 y 向上
  function sx(x) { return cx + (x - own.x) * scale; }
  function sy(y) { return cy - (y - own.y) * scale; }

  const root = svg('svg', { width: '100%', height: '100%', viewBox: '0 0 ' + W + ' ' + H,
    preserveAspectRatio: 'xMidYMid meet' });
  root.appendChild(svg('rect', { x: 0, y: 0, width: W, height: H, fill: 'var(--sea)' }));

  // 装饰层不拦截点击
  const deco = svg('g', { 'pointer-events': 'none' });

  // 距离环
  [2000, 4000, 6000, 8000, 10000, 12000].forEach(function (r) {
    deco.appendChild(svg('circle', { cx: cx, cy: cy, r: r * scale,
      fill: 'none', stroke: 'var(--grid)', 'stroke-width': 1,
      'stroke-dasharray': r % 4000 === 0 ? '2 5' : '1 6' }));
  });
  // 方位刻度
  for (let a = 0; a < 360; a += 30) {
    const r = a % 90 === 0 ? 13 : 8;
    const rad = a * Math.PI / 180;
    const p1 = { x: cx + Math.sin(rad) * (CHART_R * scale - r), y: cy - Math.cos(rad) * (CHART_R * scale - r) };
    const p2 = { x: cx + Math.sin(rad) * (CHART_R * scale), y: cy - Math.cos(rad) * (CHART_R * scale) };
    deco.appendChild(svg('line', { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
      stroke: 'var(--grid-strong)', 'stroke-width': a % 90 === 0 ? 1.5 : 1 }));
    if (a % 30 === 0) {
      const t = svg('text', { x: cx + Math.sin(rad) * (CHART_R * scale - 26),
        y: cy - Math.cos(rad) * (CHART_R * scale - 26) + 4,
        fill: 'var(--txt-mute)', 'font-size': 10, 'text-anchor': 'middle' });
      t.textContent = String(a).padStart(3, '0');
      deco.appendChild(t);
    }
  }
  // 十字基准
  deco.appendChild(svg('line', { x1: cx, y1: 0, x2: cx, y2: H, stroke: 'var(--grid)', 'stroke-width': 1 }));
  deco.appendChild(svg('line', { x1: 0, y1: cy, x2: W, y2: cy, stroke: 'var(--grid)', 'stroke-width': 1 }));
  root.appendChild(deco);

  // 照明区
  state.illum.forEach(function (z) {
    root.appendChild(svg('circle', { cx: sx(z.x), cy: sy(z.y), r: z.r * scale,
      fill: 'var(--illum-fill)', stroke: 'var(--illum)', 'stroke-width': 1,
      'stroke-dasharray': '4 4', 'pointer-events': 'none' }));
  });

  // 僚舰（友军剪影）
  (state.allies || []).forEach(function (a) {
    if (!a.alive) return;
    const x = sx(a.x), y = sy(a.y);
    const g = svg('g', { transform: 'translate(' + x + ',' + y + ') rotate(' + (-a.heading) + ')',
      'pointer-events': 'none' });
    const sil = svg('g', { class: 'chart-sil ally-sil' });
    sil.innerHTML = SN.silhouette(a.type);
    g.appendChild(sil);
    root.appendChild(g);
    const t = svg('text', { x: x, y: y - 18, fill: 'var(--ally)', 'font-size': 10,
      'text-anchor': 'middle', 'pointer-events': 'none' });
    t.textContent = a.name;
    root.appendChild(t);
  });

  // 敌舰
  state.enemies.forEach(function (en) {
    if (!en.alive) return;
    const x = sx(en.x), y = sy(en.y);
    if (en.contact === 'radar') {
      root.appendChild(svg('circle', { cx: x, cy: y, r: 7,
        fill: 'var(--radar-fill)', stroke: 'var(--foe)', 'stroke-width': 1,
        'stroke-dasharray': '2 2', 'pointer-events': 'none' }));
      root.appendChild(svg('circle', { cx: x, cy: y, r: 2, fill: 'var(--foe)', 'pointer-events': 'none' }));
    } else {
      const g = svg('g', { transform: 'translate(' + x + ',' + y + ') rotate(' + (-en.heading) + ')',
        'pointer-events': 'none' });
      const sil = svg('g', { class: 'chart-sil foe-sil' });
      sil.innerHTML = SN.silhouette(en.type);
      g.appendChild(sil);
      root.appendChild(g);
      const t = svg('text', { x: x, y: y - 18, fill: 'var(--foe)', 'font-size': 11,
        'text-anchor': 'middle', 'pointer-events': 'none' });
      t.textContent = en.name + ' · ' + en.typeName;
      root.appendChild(t);
    }
  });

  // 在航鱼雷
  state.torps.forEach(function (t) {
    const x = sx(t.x), y = sy(t.y);
    const rad = t.heading * Math.PI / 180;
    const tail = 9;
    root.appendChild(svg('line', {
      x1: x - Math.sin(rad) * tail, y1: y + Math.cos(rad) * tail,
      x2: x, y2: y,
      stroke: t.from === 'own' ? 'var(--own)' : 'var(--foe)',
      'stroke-width': 2, 'pointer-events': 'none' }));
  });

  // 本舰
  const ox = cx, oy = cy;
  const og = svg('g', { transform: 'translate(' + ox + ',' + oy + ') rotate(' + (-own.heading) + ')' });
  og.appendChild(svg('circle', { cx: 0, cy: 0, r: 20, fill: 'var(--own-halo)' }));
  const sil = svg('g', { class: 'chart-sil own-sil' });
  sil.innerHTML = SN.silhouette(own.type);
  og.appendChild(sil);
  root.appendChild(og);
  const ownLabel = svg('text', { x: ox, y: oy + 34, fill: 'var(--own)', 'font-size': 12,
    'text-anchor': 'middle', 'pointer-events': 'none' });
  ownLabel.textContent = own.name + ' · 航向' + Math.round(own.heading) + '° · ' + own.speed + '节';
  root.appendChild(ownLabel);

  host.innerHTML = '';
  host.appendChild(root);
};

/* ---------- 态势面板（严格格式） ---------- */
U.renderStatus = function (state) {
  const s = G.snapshot(state);
  const own = s.own;
  const dmg = own.damage.length
    ? own.damage.map(function (d) { return d.name; }).join('、')
    : '无';
  const gunState = own.gunsState === 'jam' ? '炮塔卡死' : '正常';
  const torpState = own.torpState === 'ready' ? '待发'
    : own.torpState === 'reloading' ? '装填中' : '丧失';
  const lightState = own.searchlight ? '开启' : '关闭';
  const host = $('statusBlock');
  host.innerHTML =
    '<div class="panel-label">态势面板 / SITREP</div>' +
    '<div class="sitrep">' +
      '<div class="sit-line"><span class="sit-k">[时间]</span> <b>' + s.clock + '</b>' +
        ' <span class="sit-sep">|</span> <span class="sit-k">[能见度]</span> <b>' + s.visibility + '</b></div>' +
      '<div class="sit-line"><span class="sit-k">[本舰]</span> <b>' + esc(own.name) + '</b>' +
        ' <span class="sit-sep">|</span> 航速：<b>' + own.speed + '</b>' +
        ' <span class="sit-sep">|</span> 主炮：<b>' + gunState + '</b>' +
        ' <span class="sit-sep">|</span> 鱼雷：<b>' + torpState + '</b>' +
        ' <span class="sit-sep">|</span> 探照灯：<b>' + lightState + '</b>' +
        ' <span class="sit-sep">|</span> 战损：<b class="' + (own.damage.length ? 'dmg-on' : '') + '">' + esc(dmg) + '</b></div>' +
      '<div class="sit-line"><span class="sit-k">[敌情]</span> 方位 <b>' + s.bearingTxt + '</b>' +
        ' <span class="sit-sep">|</span> 距离：<b>' + s.distTxt + '</b>' +
        ' <span class="sit-sep">|</span> 状态：<b class="' + (s.statusTxt === '目视确认' ? 'vis-on' : '') + '">' + s.statusTxt + '</b>' +
        ' <span class="sit-sep">|</span> 数量：<b>' + s.countTxt + '</b></div>' +
      (s.rangeTxt ? '<div class="sit-sub">测距仪报数：' + s.rangeTxt + ' 米（夜战测距存在误差带）</div>' : '') +
      '<div class="sit-sub">结构完整度：' + Math.max(0, own.struct) + ' / ' + own.maxStruct +
        '　进水舱：' + (own.flooded || 0) + '　回合：' + s.turn + (s.result ? '　推演终止' : '') + '</div>' +
      allyLine(state) +
    '</div>';
};

function allyLine(state) {
  if (!state.allies || !state.allies.length) return '';
  const alive = state.allies.filter(function (a) { return a.alive; });
  const parts = state.allies.map(function (a) {
    return a.name + (a.alive ? '(' + Math.max(0, a.struct) + ')' : '<span class="ally-sunk">已沉</span>');
  });
  return '<div class="sit-sub ally-line"><span class="ally-tag">僚舰 ' + alive.length + '/' + state.allies.length + '</span> ' +
    parts.join('、') + '</div>';
}

/* ---------- 指令面板 ---------- */
const OPT = {
  throttle: [['stop', '停车'], ['slow', '微速'], ['half', '半速'], ['full', '全速']],
  rudder: [[-30, '左舵30°'], [-15, '左舵15°'], [0, '正舵'], [15, '右舵15°'], [30, '右舵30°']],
  formation: [['column', '单纵阵'], ['circle', '轮形阵'], ['crossT', '丁字战法']],
  search: [['silent', '雷达静默'], ['light', '探照灯照射'], ['flare', '投照明弹']],
  fire: [['none', '主炮不发'], ['ranging', '试射'], ['salvo', '齐射']],
  torp: [['none', '鱼雷不发'], ['fire', '雷击齐射']],
  lead: [['straight', '直航'], ['left', '左偏'], ['right', '右偏']]
};
function selectHtml(name, opts, cur) {
  return '<select data-order="' + name + '">' + opts.map(function (o) {
    const val = o[0] === cur || String(o[0]) === String(cur) ? ' selected' : '';
    return '<option value="' + esc(o[0]) + '"' + val + '>' + esc(o[1]) + '</option>';
  }).join('') + '</select>';
}

U.renderOrders = function (state) {
  const o = state.orders || G.defaultOrders(state);
  const targets = G.aliveEnemies(state);
  const targetOpts = targets.map(function (e) {
    return [e.id, e.contact === 'visual' ? e.name + '（目视）' : e.name + '（雷达）'];
  });
  if (!targetOpts.length) targetOpts.push(['', '无目标']);
  const suggest = state._suggestLead || 'straight';
  const host = $('ordersBlock');
  host.innerHTML =
    '<div class="panel-label">旗舰指令 / ORDERS <span class="turn-chip">回合 ' + state.turn + '</span></div>' +
    '<div class="orders-grid">' +
      '<div class="ord"><label>车钟</label>' + selectHtml('throttle', OPT.throttle, o.throttle) + '</div>' +
      '<div class="ord"><label>舵令</label>' + selectHtml('rudder', OPT.rudder, o.rudder) + '</div>' +
      '<div class="ord"><label>阵型</label>' + selectHtml('formation', OPT.formation, o.formation) + '</div>' +
      '<div class="ord"><label>索敌</label>' + selectHtml('search', OPT.search, o.search) + '</div>' +
      '<div class="ord"><label>主炮</label>' + selectHtml('fire', OPT.fire, o.fire) + '</div>' +
      '<div class="ord"><label>目标</label>' + selectHtml('targetId', targetOpts, o.targetId) + '</div>' +
      '<div class="ord"><label>鱼雷</label>' + selectHtml('torp', OPT.torp, o.torp) + '</div>' +
      '<div class="ord"><label>预判航向 <span class="hint-inline">建议' + esc(LEAD_CN[suggest]) + '</span></label>' +
        selectHtml('lead', OPT.lead, o.lead) + '</div>' +
    '</div>' +
    '<div class="ord-flags">' +
      '<label class="flag"><input type="checkbox" data-order="damageCtrl"' + (o.damageCtrl ? ' checked' : '') + '> 注排水（损管）</label>' +
      '<label class="flag"><input type="checkbox" data-order="evade"' + (o.evade ? ' checked' : '') + '> 规避运动</label>' +
    '</div>' +
    '<button class="btn-execute" id="btnExecute" type="button">执行回合 <span>→</span></button>' +
    '<div class="ord-warn">探照灯照射使本舰成为靶标（敌火控 +3）。九三式雷击须选对预判航向。</div>';

  host.querySelectorAll('[data-order]').forEach(function (el) {
    el.addEventListener('change', function () {
      const key = el.getAttribute('data-order');
      let val = el.value;
      if (key === 'rudder') val = parseInt(val, 10);
      if (key === 'damageCtrl' || key === 'evade') val = el.checked;
      o[key] = val;
      state.orders = o;
      if (key === 'targetId' || key === 'torp' || key === 'fire') {
        // 目标或攻击方式变化时刷新提前量建议
        U.updateSuggest(state);
      }
    });
  });
  $('btnExecute').addEventListener('click', function () {
    if (SN.main && SN.main.executeTurn) SN.main.executeTurn();
  });
};
const LEAD_CN = { straight: '直航', left: '左偏', right: '右偏' };

U.updateSuggest = function (state) {
  const o = state.orders;
  if (!o) return;
  const t = state.enemies.find(function (e) { return e.id === o.targetId && e.alive; });
  if (!t) { state._suggestLead = 'straight'; U.renderOrders(state); return; }
  const brg = E.bearing(state.own.x, state.own.y, t.x, t.y);
  state._suggestLead = G.expectedLead(brg, t.heading);
  U.renderOrders(state);
};

/* ---------- 战报日志 ---------- */
const TAG_LABEL = {
  sys: '系统', info: '机动', radar: '雷达', visual: '目视', gun: '炮战',
  ally: '僚舰', allygun: '僚炮', allytorp: '僚雷',
  enemyradar: '敌雷达', enemygun: '敌炮', torp: '雷击', enemytorp: '敌雷',
  damage: '战损'
};
U.renderLog = function (state) {
  const body = $('logBody');
  body.innerHTML = state.logs.map(function (l) {
    return '<div class="log-row tag-' + l.tag + '">' +
      '<span class="log-t">[' + l.clock + ']</span>' +
      '<span class="log-tag">' + (TAG_LABEL[l.tag] || '情报') + '</span>' +
      '<span class="log-text">' + esc(l.text) + '</span></div>';
  }).join('');
  body.scrollTop = body.scrollHeight;
  $('logPhase').textContent = state.phase === 'over' ? '推演终止' : '第 ' + state.turn + ' 回合 · 待令';
};

/* ---------- 顶栏时钟 ---------- */
U.renderClock = function (state) {
  $('clockBox').innerHTML =
    '<span class="clock-time">' + G.fmtClock(state.clockMin) + '</span>' +
    '<span class="clock-turn">T' + SN.pad2(state.turn) + '</span>';
  $('chartHint').textContent = '中心 = ' + state.own.name + '　外圈 = 13000米';
  $('chartScale').textContent = '1 格环 = 2000米 · 1 回合 = 60秒';
};

/* ---------- 全量渲染 ---------- */
U.renderAll = function (state) {
  U.renderClock(state);
  U.renderChart(state);
  U.renderStatus(state);
  U.renderOrders(state);
  U.renderLog(state);
};

})(window.SN);
