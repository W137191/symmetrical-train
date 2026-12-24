/* 交战距离验证：用无副作用探针统计首次确认/交战时刻与交战距离分布，
   同时复核战斗基线 7 项，确保只放宽了触发与维持距离，没有改动伤害/冷却/武器规则。 */
'use strict';
var fs = require('fs'), vm = require('vm'), path = require('path');
var root = path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
});

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
function q(a, p) { return a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))]) : 0; }

// 探针只记录 sense 的返回值，不额外调用 detectedEnemies（那会累加 detectMap 改变推演）
var _sense = Simulation.prototype.sense;
Simulation.prototype.sense = function (o, t) {
  var ok = _sense.call(this, o, t);
  if (ok && !o._probeSeen) {
    o._probeSeen = true;
    if (this._probeFirstConf == null) this._probeFirstConf = { t: this.time, d: Math.round(dist(o.pos, t.pos)) };
  }
  return ok;
};

var sim = new Simulation(20261211);
var eng = [];
var byRole = {};
var firstEng = null;
for (var t = 1; t <= 3000; t++) {
  sim.step(CONFIG.TICK);
  sim.ships.forEach(function (s) {
    if (!s.alive || s.state !== '交战' || !s.targetId) return;
    var o = sim.getTarget(s.targetId);
    if (!o || !o.alive) return;
    var d = dist(s.pos, o.pos);
    eng.push(d);
    if (firstEng == null) firstEng = sim.time;
    var k = s.side + '/' + s.cls;
    (byRole[k] = byRole[k] || []).push(d);
  });
}
eng.sort(function (a, b) { return a - b; });
var stat = { firstConf: sim._probeFirstConf, firstEng: firstEng, n: eng.length,
  min: q(eng, 0), p10: q(eng, 0.1), med: q(eng, 0.5), p90: q(eng, 0.9) };

console.log('[交战距离] 首次确认', JSON.stringify(stat.firstConf), '首次交战', stat.firstEng);
console.log('[交战距离] 采样', stat.n, '最小', stat.min, 'P10', stat.p10, '中位', stat.med, 'P90', stat.p90);
Object.keys(byRole).sort().forEach(function (k) {
  var a = byRole[k].sort(function (x, y) { return x - y; });
  console.log('  ' + k.padEnd(22) + ' n=' + String(a.length).padEnd(5) +
    ' 最小 ' + q(a, 0) + ' 中位 ' + q(a, 0.5) + ' P90 ' + q(a, 0.9));
});
console.log('[改前基线] 首次交战 2427  交战采样 1342  中位 21707  P10 17013  最小 14461');

// 战斗基线（与 eval.js 同口径）
var seeds = [20261211, 20261212, 20261213, 20261214, 20261215];
var rows = seeds.map(function (seed) {
  var s = new Simulation(seed);
  for (var i = 0; i < CONFIG.MAX_DURATION && !s.finished; i++) s.step(CONFIG.TICK);
  var st = s.stats, total = st.turretDamage + st.missileDamage + st.laserDamage;
  return {
    seed: seed, endT: Math.round(s.time), turretsKilled: st.turretsKilled,
    hitRate: st.launches ? st.hits / st.launches * 100 : 0,
    turretShare: total ? st.turretDamage / total * 100 : 0,
    baseDamage: st.baseDamage, pumps: st.pumps
  };
});
var a = seeds.map(function (seed) {
  var s = new Simulation(seed);
  for (var i = 0; i < CONFIG.MAX_DURATION && !s.finished; i++) s.step(CONFIG.TICK);
  return JSON.stringify({ t: s.time, r: s.result, st: s.stats });
});
var b = seeds.map(function (seed) {
  var s = new Simulation(seed);
  for (var i = 0; i < CONFIG.MAX_DURATION && !s.finished; i++) s.step(CONFIG.TICK);
  return JSON.stringify({ t: s.time, r: s.result, st: s.stats });
});
var same = JSON.stringify(a) === JSON.stringify(b);

var checks = [
  ['首次交战提前（<2427 s）', stat.firstEng != null && stat.firstEng < 2427],
  ['交战距离中位提高（>21707 km）', stat.med > 21707],
  ['交战距离最小值提高（>14461 km）', stat.min > 14461],
  ['维持交战采样不减少（>1342）', stat.n > 1342],
  ['每局至少压制 1 座炮台', rows.every(function (r) { return r.turretsKilled >= 1; })],
  ['多数局压制全部 3 座', rows.filter(function (r) { return r.turretsKilled === 3; }).length >= 3],
  ['导弹能突防命中（命中率 >5%）', rows.every(function (r) { return r.hitRate > 5; })],
  ['炮台伤害占比 <50%', rows.every(function (r) { return r.turretShare < 50; })],
  ['基地受创 >500', rows.every(function (r) { return r.baseDamage > 500; })],
  ['每局至少 1 次泵注', rows.every(function (r) { return r.pumps > 0; })],
  ['同种子可复现', same]
];
console.log('\n[验收]');
checks.forEach(function (c) { console.log('  ' + (c[1] ? 'PASS' : 'FAIL') + '  ' + c[0]); });
if (checks.some(function (c) { return !c[1]; })) process.exitCode = 1;
