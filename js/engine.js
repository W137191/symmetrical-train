/* ============================================================
   engine.js — 判定引擎（纯计算，不写 state）
   所有 2d6 + 修正 结算集中于此，便于复盘与无头自测。
   rng 由外部（game.js）持有并传入，engine 只调用、不写游戏状态。
   ============================================================ */
(function (SN) {
'use strict';

/* ---------- 可复现随机数（mulberry32） ---------- */
SN.engine = SN.engine || {};
const E = SN.engine;

E.makeRng = function (seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/* 掷 2d6，返回两颗骰与点数和 */
E.roll2d6 = function (rng) {
  const d1 = Math.floor(rng() * 6) + 1;
  const d2 = Math.floor(rng() * 6) + 1;
  return { d1: d1, d2: d2, sum: d1 + d2 };
};

/* ---------- 几何 ---------- */
/* 方位：0 北、90 东、180 南、270 西（顺时针）；坐标 x 东、y 北 */
E.bearing = function (x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  let d = Math.atan2(dx, dy) * 180 / Math.PI;
  return (d + 360) % 360;
};
E.distance = function (x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  return Math.sqrt(dx * dx + dy * dy);
};
/* 由原点、方位、距离求坐标 */
E.polar = function (x0, y0, brg, dist) {
  const r = brg * Math.PI / 180;
  return { x: x0 + dist * Math.sin(r), y: y0 + dist * Math.cos(r) };
};
/* 角度归一到 0..360 */
E.normDeg = function (d) { return ((d % 360) + 360) % 360; };
/* 两方位最小夹角绝对值 0..180 */
E.angleDiff = function (a, b) {
  const d = Math.abs(E.normDeg(a) - E.normDeg(b));
  return Math.min(d, 360 - d);
};

/* 按航向与航速推进一定秒数，返回新坐标 */
E.advance = function (pos, heading, speedKnots, seconds) {
  const r = heading * Math.PI / 180;
  const meters = speedKnots * SN.KNOT_MPS * seconds;
  return {
    x: pos.x + meters * Math.sin(r),
    y: pos.y + meters * Math.cos(r)
  };
};

/* 舵令转向：rudder 为期望转向角（左负右正，正舵 0），速度越高舵效越强 */
E.turnTo = function (heading, rudder, speedKnots) {
  if (!rudder) return E.normDeg(heading);
  const maxTurn = Math.max(5, 8 + speedKnots * 0.9); // 舵效上限（度/回合）
  const delta = Math.max(-maxTurn, Math.min(maxTurn, rudder));
  return E.normDeg(heading + delta);
};

/* ---------- 索敌 ----------
   o: 观察方 { radar:int, searchlight:bool, nightVision:int }
   dist: 到目标距离（米）；targetLight: 目标是否开探照灯
   返回 { level:'visual'|'radar'|'shadow', rangeReport:number|null, note:string } */
E.detect = function (o, dist, targetLight) {
  let level = 'radar';
  let note = '雷达荧光屏出现回波';
  if (dist <= SN.VISUAL_RANGE) {
    level = 'visual'; note = '抵近至极近距离，目视确认';
  } else if (o.searchlight && dist <= 12000) {
    level = 'visual'; note = '探照灯照射，目视确认';
  } else if (targetLight && dist <= 14000) {
    level = 'visual'; note = '捕捉敌探照灯光源，目视确认';
  } else if (!o.radar) {
    level = 'shadow'; note = '无雷达回波，仅见模糊暗影';
  }
  let rangeReport = null;
  if (o.radar && dist <= SN.MAX_RANGE) {
    // 测距仪报数：越近越准，夜战有固定误差带
    const err = Math.max(30, Math.round(dist * 0.03));
    const jitter = (typeof o._jitter === 'function') ? o._jitter() : 0.5;
    rangeReport = Math.round((dist + (jitter - 0.5) * 2 * err) / 10) * 10;
  }
  return { level: level, rangeReport: rangeReport, note: note };
};

/* ---------- 火控解算 / 命中链 ----------
   p: {
     rng, fcBonus, visual:bool, searchlight:bool, illum:bool,
     formation:'column'|'circle'|'crossT', fireMode:'ranging'|'salvo',
     range:int, ownEvasive:bool, targetEvasive:bool, fcDamaged:bool,
     targetLight:bool
   }
   返回 { d1,d2,sum,mods:[{label,val}],total,result:'hit'|'straddle'|'miss' } */
E.fireSolution = function (p) {
  const r = E.roll2d6(p.rng);
  const mods = [];
  function add(label, val) { if (val) mods.push({ label: label, val: val }); }

  add('火控素质', p.fcBonus || 0);
  if (p.visual) add('目视确认', 2);
  else add('雷达接触（夜战精度低）', -2);
  if (p.searchlight) add('探照灯照射', 4);
  if (p.illum) add('照明弹照明', 2);
  if (p.formation === 'crossT') add('丁字战法（T字头）', 2);
  else if (p.formation === 'circle') add('轮形阵（火力分散）', -1);
  if (p.fireMode === 'ranging') add('试射', -1);
  if (p.range > 8000) add('远距离', -2);
  else if (p.range < 4000) add('近距离', 2);
  if (p.ownEvasive) add('本舰规避运动', -2);
  if (p.targetEvasive) add('目标规避运动', -1);
  if (p.fcDamaged) add('火控塔受损', -2);

  const total = r.sum + mods.reduce(function (s, m) { return s + m.val; }, 0);
  let result = 'miss';
  if (total >= 9) result = 'hit';
  else if (total >= 7) result = 'straddle';
  return {
    d1: r.d1, d2: r.d2, sum: r.sum, mods: mods, total: total, result: result
  };
};

/* ---------- 九三式鱼雷命中解算 ----------
   p: { rng, torpBonus, leadMatch:bool, range:int, targetEvasive:bool,
        targetSpeed:int, night:bool }
   命中前敌舰无预警（隐蔽性极高） */
E.torpedoSolution = function (p) {
  const r = E.roll2d6(p.rng);
  const mods = [];
  function add(label, val) { if (val) mods.push({ label: label, val: val }); }

  add('九三式隐蔽 + 夜战', 3);
  add('雷击素质', p.torpBonus || 0);
  if (p.leadMatch) add('预判航向正确', 2);
  else add('预判航向偏差', -3);
  if (p.range < 6000) add('近距离雷击', 2);
  else if (p.range > 7500) add('远距雷击', -1);
  if (p.targetEvasive) add('目标规避运动', -2);
  if (p.targetSpeed >= 20) add('目标高速', -1);

  const total = r.sum + mods.reduce(function (s, m) { return s + m.val; }, 0);
  return {
    d1: r.d1, d2: r.d2, sum: r.sum, mods: mods, total: total,
    hit: total >= 8, near: total >= 6 && total < 8
  };
};

/* ---------- 穿透判定 ----------
   命中后 2d6 + 口径/距离修正，查 SN.HIT_TABLE
   p: { rng, caliber:int, range:int } */
E.penetration = function (p) {
  const r = E.roll2d6(p.rng);
  const mods = [];
  function add(label, val) { if (val) mods.push({ label: label, val: val }); }
  if (p.caliber >= 200) add('重口径', 1);
  else if (p.caliber < 140) add('轻口径', -1);
  if (p.range < 5000) add('近距离穿深', 1);
  else if (p.range > 10000) add('远距离穿深衰减', -1);
  const total = r.sum + mods.reduce(function (s, m) { return s + m.val; }, 0);
  const row = SN.HIT_TABLE.find(function (h) { return total >= h.min && total <= h.max; })
              || SN.HIT_TABLE[SN.HIT_TABLE.length - 1];
  return {
    d1: r.d1, d2: r.d2, sum: r.sum, mods: mods, total: total,
    key: row.key, text: row.text
  };
};

/* 提前量建议：根据目标航向与方位估算"直航/左偏/右偏"
   目标相对本舰的方位 targetBrg，目标航向 targetHeading */
E.suggestLead = function (targetBrg, targetHeading) {
  const diff = E.angleDiff(targetBrg + 90, targetHeading); // 横向穿行时提前量大
  if (diff <= 30) return 'straight';
  return (E.normDeg(targetHeading - targetBrg) <= 180) ? 'left' : 'right';
};

})(window.SN);
