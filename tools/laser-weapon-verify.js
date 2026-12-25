/* LS-1 光矛舰载激光炮验证（纯 Node）：
 * 配置 → 初始不换装 → equipLaser 换装 → 射程/伤害公式 → 过热锁死与恢复 → AI 实战使用。 */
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

// ---------- 1. 配置 ----------
var LS = CONFIG.LASER_WEAPONS && CONFIG.LASER_WEAPONS['LS-1'];
check('LS-1 已写入 LASER_WEAPONS 并具备名称/定位',
  !!(LS && LS.name === 'LS-1 光矛舰载激光炮' && LS.role));
check('核心参数完整（功率/口径/射程/热量/过热阈值）',
  LS && LS.powerGW === 12 && LS.apertureM === 22 && LS.count === 1 &&
  LS.range === 30000 && LS.heatPerSec === 0.8 && LS.overheatAt === 92 && LS.unlockHeat === 45 && LS.lockTime === 10);
check('装备表（长矛/磐石/剃刀各 1 门）',
  LS && LS.equip && LS.equip['长矛级'] === 1 && LS.equip['磐石级'] === 1 && LS.equip['剃刀级'] === 1);
check('原有 CLASSES 默认激光配置未改动',
  CONFIG.CLASSES['长矛级'].laser.powerGW === 10 && CONFIG.CLASSES['长矛级'].laser.range === 26000 &&
  CONFIG.CLASSES['磐石级'].laser.count === 2 && CONFIG.CLASSES['剃刀级'].laser.range === 12000);

// ---------- 2. 初始状态 & 换装 ----------
var sim = new Simulation(20261211);
var blueLance = sim.ships.find(function (s) { return s.cls === '长矛级' && s.side === 'blue'; });
var otherLance = sim.ships.find(function (s) { return s.cls === '长矛级' && s.side === 'red'; });
check('初始舰只沿用舰级默认激光，未自动换装',
  blueLance.laserSpecKey === null && blueLance.laserName === '标准主激光' &&
  blueLance.laser.powerGW === 10 && blueLance.laser.range === 26000 && blueLance.laserOverheated === false);
var okEquip = sim.equipLaser(blueLance, 'LS-1');
check('equipLaser 换装成功并写入实例副本',
  okEquip && blueLance.laserSpecKey === 'LS-1' && blueLance.laserName === 'LS-1 光矛舰载激光炮' &&
  blueLance.laser.powerGW === 12 && blueLance.laser.apertureM === 22 &&
  blueLance.laser.range === 30000 && blueLance.laserAlive === 1);
check('换装不影响其他舰与全局类配置',
  otherLance.laserSpecKey === null && otherLance.laser.powerGW === 10 &&
  CONFIG.CLASSES['长矛级'].laser.powerGW === 10);
check('冷却剂/热量初始化至可立即使用', blueLance.laserOverheated === false && blueLance.heat <= 44);

// ---------- 3. 射程与伤害公式（复用 PHYS） ----------
function laserTick(equip, distKm, dt, setup) {
  var s = new Simulation(20261211);
  s.ships = []; s.missiles = []; s.decoys = []; s.time = 100;
  // 偏离旗舰/主炮组原点，避免被旗舰舰体遮挡
  var a = s.spawnShip('长矛级', 'blue', { x: 1000, y: 3000, z: 0 }, '射手');
  var t = s.spawnShip('长矛级', 'red', { x: 1000 + distKm, y: 3000, z: 0 }, '靶');
  // 测试只观察主激光：清空导弹库存，避免 AI 齐射额外 +5 热干扰热量断言
  Object.keys(a.stock).forEach(function (k) { a.stock[k] = 0; });
  a.radHp = 1; a.laserAlive = 1; a.weaponDisabled = false; a.powerCap = 1;
  a.fireIntent = true; a.targetId = t.id; a.throttle = 0;
  s.detectMap = {}; s.detectMap[a.id + '>' + t.id] = 999; t.stealthPhase = 'BURN';
  if (equip) s.equipLaser(a, 'LS-1');
  if (setup) setup(s, a, t);
  var h0 = t.hull, sh0 = t.shield;
  s.updateShip(a, dt);
  return { s: s, a: a, t: t, hullDrop: h0 - t.hull, shieldDrop: sh0 - t.shield, beam: !!a.beam };
}
var baseHit = laserTick(false, 20000, 1);
var lsHit = laserTick(true, 20000, 1);
check('20,000 km 命中并产生光束', lsHit.beam && (lsHit.hullDrop + lsHit.shieldDrop) > 0,
  '总伤害 ' + (lsHit.hullDrop + lsHit.shieldDrop).toFixed(3));
check('LS-1（12 GW/22 m）伤害高于原装（10 GW/20 m）',
  (lsHit.hullDrop + lsHit.shieldDrop) > (baseHit.hullDrop + baseHit.shieldDrop) * 1.5,
  'LS-1 ' + (lsHit.hullDrop + lsHit.shieldDrop).toFixed(3) + ' vs 原装 ' + (baseHit.hullDrop + baseHit.shieldDrop).toFixed(3));
var lsFar = laserTick(true, 31000, 1);
check('超出 30,000 km 射程不命中', lsFar.hullDrop === 0 && lsFar.shieldDrop === 0 && lsFar.beam === false);

// ---------- 4. 过热锁死与冷却恢复 ----------
// 将舰艏对准靶舰以授权推进：v0.38 起「朝向不匹配被拒」严格停推，
// 过热测试需要合法推力与激光废热共同升温，不能用被拒态的非法油门凑阈值
var lockRes = laserTick(true, 20000, 12, function (s, a) {
  a.heat = 83.5; a.heading = { x: 1, y: 0, z: 0 };
});
check('热量达到 92 触发过热锁死并停止光束',
  lockRes.a.laserOverheated === true && lockRes.beam === false && lockRes.a.laserLockUntil > lockRes.s.time,
  'heat=' + lockRes.a.heat.toFixed(1) + ' · lockUntil=' + lockRes.a.laserLockUntil);
var recRes = laserTick(true, 20000, 0.1, function (s, a) { a.heat = 44; a.laserOverheated = true; a.laserLockUntil = 0; });
check('热量降到 45 以下提前解除锁死并恢复照射',
  recRes.a.laserOverheated === false && recRes.beam === true,
  'heat=' + recRes.a.heat.toFixed(1));
var midRes = laserTick(true, 20000, 0.1, function (s, a) { a.heat = 60; a.laserOverheated = true; a.laserLockUntil = 200; });
check('未冷却到 45 且未满 10 秒时保持过热锁死', midRes.a.laserOverheated === true && midRes.beam === false);
var timeRes = laserTick(true, 20000, 0.1, function (s, a) { a.heat = 70; a.laserOverheated = true; a.laserLockUntil = 90; });
check('满 10 秒强制冷却结束（即使热量仍高于 45）恢复照射', timeRes.a.laserOverheated === false && timeRes.beam === true);

// ---------- 5. 既有子系统规则仍生效 ----------
var radRes = laserTick(true, 20000, 1, function (s, a) { a.radHp = 0; a.weaponDisabled = true; });
check('散热翼全毁（weaponDisabled）时 LS-1 同样哑火', radRes.beam === false && radRes.hullDrop === 0);
var empRes = laserTick(true, 20000, 1, function (s, a) { a.empUntil = 999; });
check('电磁压制下 LS-1 伤害仍按 75% 折减',
  Math.abs((empRes.hullDrop + empRes.shieldDrop) / ((lsHit.hullDrop + lsHit.shieldDrop) || 1) - 0.75) < 0.02);

// ---------- 6. 全舰队换装后的实战使用 ----------
var battle = new Simulation(20261211);
battle.ships.filter(function (s) { return s.side === 'blue'; }).forEach(function (s) {
  if (LS.equip[s.cls]) battle.equipLaser(s, 'LS-1');
});
var lsShips = battle.ships.filter(function (s) { return s.laserSpecKey === 'LS-1'; }).length;
var lsBeamTicks = 0, overheatEvents = 0, prevOver = {};
for (var k = 0; k < CONFIG.MAX_DURATION && !battle.finished; k++) {
  battle.step(1);
  battle.ships.forEach(function (s) {
    if (s.laserSpecKey !== 'LS-1') return;
    if (s.beam) lsBeamTicks++;
    if (s.laserOverheated && !prevOver[s.id]) overheatEvents++;
    prevOver[s.id] = s.laserOverheated;
  });
}
check('AI 舰队换装 LS-1 后正常对局并实际开火', lsShips === 7 && lsBeamTicks > 0,
  '换装 ' + lsShips + ' 艘 · 光束帧 ' + lsBeamTicks);
check('对局正常结束且产生激光伤害', battle.finished && battle.stats.laserDamage > 0,
  'T+' + Math.round(battle.time) + ' · 激光伤害 ' + Math.round(battle.stats.laserDamage));

var fail = results.filter(function (r) { return !r.ok; }).length;
console.log('\n' + (fail ? 'FAIL ' + fail + ' 项' : '全部检查通过（' + results.length + ' 项）'));
if (fail) process.exitCode = 1;
