/* 批量评估：Node 环境直接加载三个核心模块，输出可核对的指标，不依赖浏览器 */
'use strict';
var fs = require('fs'), vm = require('vm'), path = require('path');
var root = path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
});

function evaluate(seed) {
  var s = new Simulation(seed), hp = {};
  for (var i = 0; i < CONFIG.MAX_DURATION && !s.finished; i++) {
    s.step(CONFIG.TICK);
    s.ships.forEach(function (x) { if (x.alive && x.heat > hp.max) hp.max = x.heat; });
  }
  var st = s.stats;
  var total = st.turretDamage + st.missileDamage + st.laserDamage;
  return {
    seed: seed,
    endT: Math.round(s.time),
    result: s.result,
    phase: s.director.phase,
    hitRate: st.launches ? +(st.hits / st.launches * 100).toFixed(1) : 0,
    launches: st.launches,
    turretShare: total ? +(st.turretDamage / total * 100).toFixed(1) : 0,
    missileDamage: Math.round(st.missileDamage),
    baseDamage: Math.round(st.baseDamage),
    pumps: st.pumps,
    pumpTonnes: Math.round(st.pumpTonnes),
    overheat: st.overheat,
    boilDry: st.boilDry,
    killsTurret: st.killsTurret,
    killsMissile: st.killsMissile,
    killsLaser: st.killsLaser,
    turretsKilled: st.turretsKilled,
    suppressionVolleys: st.suppressionVolleys,
    suppressed: s.director.suppressed,
    suppressEndT: Math.round(s.director.suppressAt + CONFIG.DIRECTOR.suppressTimeout),
    maxHeat: Math.round(hp.max || 0),
    // 弹药归因 + 舰队是否留在战场
    mIntercepted: st.mIntercepted, mExpired: st.mExpired, mTargetLost: st.mTargetLost, mHitDecoy: st.mHitDecoy,
    minMissRange: st.minMissRange,
    fuelLeft: +simFuel(s).toFixed(0),
    spread: spread(s),
    inFlightEnd: s.missiles.length
  };
}

function simFuel(s) {
  return s.ships.reduce(function (a, x) { return a + (x.alive ? x.fuel : 0); }, 0);
}
// 存活舰到基地的最大距离：舰队漂出战场时这个值会爆掉
function spread(s) {
  var mx = 0;
  s.ships.forEach(function (x) {
    if (!x.alive) return;
    var d = Math.sqrt(x.pos.x * x.pos.x + x.pos.y * x.pos.y + x.pos.z * x.pos.z);
    if (d > mx) mx = d;
  });
  return Math.round(mx);
}

var seeds = [20261211, 20261212, 20261213, 20261214, 20261215];
var rows = seeds.map(evaluate);
console.log('seed       endT  phase  turretKill volleys  hit%  turret%  baseDmg pumps overheat boilDry  拦截 过期 失的 诱饵  残油      散布');
rows.forEach(function (r) {
  console.log(
    String(r.seed).padEnd(10) +
    String(r.endT).padEnd(6) +
    String(r.phase).padEnd(7) +
    (r.turretsKilled + '/3').padEnd(11) +
    String(r.suppressionVolleys).padEnd(8) +
    String(r.hitRate).padEnd(6) +
    String(r.turretShare).padEnd(9) +
    String(r.baseDamage).padEnd(9) +
    String(r.pumps).padEnd(6) +
    String(r.overheat).padEnd(9) +
    String(r.boilDry).padEnd(8) +
    String(r.mIntercepted).padEnd(5) +
    String(r.mExpired).padEnd(5) +
    String(r.mTargetLost).padEnd(5) +
    String(r.mHitDecoy).padEnd(5) +
    String(r.fuelLeft).padEnd(8) +
    String(r.spread)
  );
});
var anyRow = rows[0];
console.log('\n[脱靶距离] ' + JSON.stringify(anyRow.minMissRange) + '  终局在飞 ' + anyRow.inFlightEnd);

// 可复现性：同种子两次运行必须逐帧一致
var a = evaluate(seeds[0]), b = evaluate(seeds[0]);
var same = JSON.stringify(a) === JSON.stringify(b);
console.log('\n[可复现性] 同种子两次运行一致: ' + (same ? '通过' : '失败'));

// 验收基线
var checks = [
  ['每局至少压制 1 座炮台', rows.every(function (r) { return r.turretsKilled >= 1; })],
  ['多数局压制全部 3 座', rows.filter(function (r) { return r.turretsKilled === 3; }).length >= Math.ceil(rows.length / 2)],
  ['导弹能突防命中（命中率 >5%）', rows.every(function (r) { return r.hitRate > 5; })],
  ['炮台伤害占比 <50%', rows.every(function (r) { return r.turretShare < 50; })],
  ['基地受创 >500', rows.every(function (r) { return r.baseDamage > 500; })],
  ['每局至少 1 次泵注', rows.every(function (r) { return r.pumps > 0; })],
  ['同种子可复现', same]
];
console.log('\n[验收基线]');
checks.forEach(function (c) { console.log('  ' + (c[1] ? 'PASS' : 'FAIL') + '  ' + c[0]); });
