/* 新武器 EM-1 电磁脉冲雷验证（纯 Node，不依赖浏览器）：
 * 配置完整性 → 获取/装备 → 空爆范围与衰减 → 激光压制 → AI 实战使用 → 既有武器配置未改动。 */
'use strict';
var fs = require('fs'), vm = require('vm'), path = require('path');
var root = path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
});

var results = [];
function check(name, cond, detail) {
  results.push({ name: name, ok: !!cond });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail ? ' · ' + detail : ''));
}

// ---------- 1. 配置完整性 ----------
var W = CONFIG.WEAPONS['EMP-1'];
var G = CONFIG.GUID['EMP-1'];
check('EM-1 已写入 WEAPONS 并具备名称/定位', !!(W && W.name === 'EM-1 电磁脉冲雷' && W.role));
check('核心属性完整（伤害/射程/冷却/弹药上限）',
  W && W.damage === 95 && W.range === 36000 && W.cooldown === 26 && W.maxStock === 8,
  W ? ('伤害 ' + W.damage + ' · 射程 ' + W.range + ' · 冷却 ' + W.cooldown + 's · 上限 ' + W.maxStock) : '');
check('空爆属性完整（范围/破盾/压制时长）',
  W && W.emp === true && W.blastRadius === 6500 && W.shieldStrip === 180 && W.empDuration === 35 && W.pdResist === 0.35);
check('装备表（长矛/磐石 ×2，剃刀 ×1）',
  W && W.equip && W.equip['长矛级'] === 2 && W.equip['磐石级'] === 2 && W.equip['剃刀级'] === 1);
check('制导配置已登记', !!(G && G.lateralAccel > 0 && G.fuse > 0));
check('既有武器配置未被改动',
  CONFIG.WEAPONS['SR-1'].damage === 210 && CONFIG.WEAPONS['SR-1'].range === 42000 &&
  CONFIG.WEAPONS['LR-1'].damage === 460 && CONFIG.WEAPONS['LR-1'].range === 120000 &&
  CONFIG.WEAPONS['RG-1'].damage === 260 && CONFIG.WEAPONS['RG-1'].range === 34000 &&
  CONFIG.WEAPONS['PL-1'].damage === 320 && CONFIG.WEAPONS['PL-1'].range === 18000);

// ---------- 2. 获取 / 装备 ----------
var sim = new Simulation(20261211);
var shooter = sim.ships.find(function (s) { return s.cls === '长矛级' && s.side === 'blue'; });
check('初始不携带 EM-1（不影响既有对局基线）', !shooter.stock['EMP-1'] && !shooter.loadout.some(function (x) { return x.type === 'EMP-1'; }));
var add1 = sim.equipWeapon(shooter, 'EMP-1', 2, W.cooldown);
check('equipWeapon 装备 2 枚成功写入库存与挂载表',
  add1 === 2 && shooter.stock['EMP-1'] === 2 && shooter.loadout.some(function (x) { return x.type === 'EMP-1'; }) && shooter.cooldown['EMP-1'] === 0);
var order = shooter.loadout.map(function (x) { return x.type; }).join(',');
check('EM-1 排在近程收尾弹之前，AI 中距即会用', order.indexOf('EMP-1') < order.indexOf('RG-1') && order.indexOf('EMP-1') < order.indexOf('PL-1'), order);
var add2 = sim.equipWeapon(shooter, 'EMP-1', 20, W.cooldown);
var add3 = sim.equipWeapon(shooter, 'EMP-1', 5, W.cooldown);
check('单舰库存受 maxStock=8 限制', add2 === 6 && shooter.stock['EMP-1'] === 8 && add3 === 0);

// ---------- 3. 空爆范围 / 衰减 / 破盾 ----------
var s2 = new Simulation(20261211);
s2.ships = []; s2.missiles = []; s2.decoys = [];
function addShip(cls, side, x) {
  var u = s2.spawnShip(cls, side, { x: x, y: 0, z: 0 }, cls + '-' + side);
  u.pointDefense = 0; u.pdRange = 0; u.vel = { x: 0, y: 0, z: 0 };
  return u;
}
var atk = addShip('剃刀级', 'blue', -1000);
var target = addShip('长矛级', 'red', 500);   // 主目标
var near = addShip('剃刀级', 'red', 2500);    // 距主目标 2000 km，在 6500 km 内
var far = addShip('剃刀级', 'red', 9500);     // 距主目标 9000 km，在范围外
s2.equipWeapon(atk, 'EMP-1', 1, W.cooldown);
var before = {
  ts: target.shield, th: target.hull,
  ns: near.shield, nh: near.hull,
  fs: far.shield, fh: far.hull
};
s2.launchMissile(atk, target, 'EMP-1');
check('发射后扣除库存并写入 26s 冷却', atk.stock['EMP-1'] === 0 && atk.cooldown['EMP-1'] === 26);
for (var step = 0; step < 80 && s2.missiles.length; step++) s2.updateMissiles(1);
var tdS = before.ts - target.shield, tdH = before.th - target.hull;
var ndS = before.ns - near.shield, ndH = before.nh - near.hull;
check('命中触发一次空爆并计入统计', s2.stats.empBursts === 1 && s2.stats.hits === 1 && s2.missiles.length === 0);
check('主目标：先剥离 180 护盾再吃 95 毁伤',
  Math.abs(tdS - 248.4) < 0.3 && Math.abs(tdH - 26.6) < 0.3,
  '护盾 -' + tdS.toFixed(1) + ' · 舰体 -' + tdH.toFixed(1));
check('范围内友邻：按距离衰减并同样被压制',
  near.empUntil === 35 && ndS === 120 && Math.abs(ndH - 77.45) < 0.4,
  '护盾 -' + ndS.toFixed(1) + ' · 舰体 -' + ndH.toFixed(1));
check('范围外目标不受影响', far.empUntil === undefined && far.shield === before.fs && far.hull === before.fh);
check('额外剥离护盾统计正确（180 + 120 = 300）', Math.abs(s2.stats.empShield - 300) < 0.5, String(Math.round(s2.stats.empShield)));

// ---------- 4. 电磁压制：激光输出 ×0.75 ----------
function laserDrop(emp) {
  var s = new Simulation(20261211); s.ships = []; s.missiles = []; s.decoys = []; s.time = 100;
  var a = s.spawnShip('长矛级', 'blue', { x: 12000, y: 0, z: 0 }, '射手');
  var t = s.spawnShip('长矛级', 'red', { x: 20000, y: 0, z: 0 }, '靶');
  a.fireIntent = true; a.targetId = t.id; a.heat = 0; a.radHp = 1; a.laserAlive = 1;
  a.weaponDisabled = false; a.powerCap = 1; a.throttle = 0;
  s.detectMap = {}; s.detectMap[a.id + '>' + t.id] = 999; t.stealthPhase = 'BURN';
  if (emp) a.empUntil = s.time + 100;   // 压制施加在开火方（射手）身上
  var h0 = t.hull;
  s.updateShip(a, 1);
  return { hull: h0 - t.hull, beam: !!a.beam };
}
var d0 = laserDrop(false), d1 = laserDrop(true);
var ratio = d1.hull / d0.hull;
check('被压制舰的激光伤害降至 75%', d0.beam && d1.beam && Math.abs(ratio - 0.75) < 0.01, '伤害比 ' + ratio.toFixed(4));

// ---------- 5. AI 实战使用 ----------
var s4 = new Simulation(20261211);
s4.ships.filter(function (s) { return s.side === 'blue'; }).forEach(function (s) {
  var n = W.equip[s.cls] || 0;
  if (n) s4.equipWeapon(s, 'EMP-1', n, W.cooldown);
});
var empBefore = s4.ships.reduce(function (n, s) { return n + (s.stock['EMP-1'] || 0); }, 0);
var shots = 0, origLaunch = Simulation.prototype.launchMissile;
Simulation.prototype.launchMissile = function (ship, tgt, type) {
  if (type === 'EMP-1') shots++;
  return origLaunch.call(this, ship, tgt, type);
};
for (var k = 0; k < CONFIG.MAX_DURATION && !s4.finished; k++) s4.step(1);
Simulation.prototype.launchMissile = origLaunch;
var empLeft = s4.ships.reduce(function (n, s) { return n + (s.stock['EMP-1'] || 0); }, 0);
check('战斗中 AI 会实际发射 EM-1', shots > 0 && empLeft < empBefore, '发射 ' + shots + ' 枚 · 剩余 ' + empLeft + '/' + empBefore);
check('实战中至少产生一次空爆', s4.stats.empBursts > 0, '空爆 ' + s4.stats.empBursts + ' 次 · 波及 ' + s4.stats.empHits + ' 艘');
check('对局正常结束', s4.finished && !!s4.result, 'T+' + Math.round(s4.time) + ' · ' + s4.result);

var fail = results.filter(function (r) { return !r.ok; }).length;
console.log('\n' + (fail ? 'FAIL ' + fail + ' 项' : '全部检查通过（' + results.length + ' 项）'));
if (fail) process.exitCode = 1;
