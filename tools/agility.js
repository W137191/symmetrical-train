/* 机动诊断：量化舰船机动的两个核心质量指标
 * 1) 横漂角：航向 heading 与速度 vel 方向的夹角（度）。真空里主推只能沿舰艏喷，
 *    舰船应该"面朝哪往哪飞"，横漂角长期偏大说明舰船在"横着漂"，不真实。
 * 2) 掉头跳变：连续两帧 heading 夹角的最大值（度/秒），用于捕捉方向归零/抽动。
 * 用法：node tools/agility.js */
'use strict';
var fs = require('fs'), vm = require('vm'), path = require('path');
var root = path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
});

function deg(v) { return Math.atan2(Math.sqrt(v.y * v.y + v.z * v.z), v.x) * 180 / Math.PI; }
function angleBetween(a, b) {
  var d = a.x * b.x + a.y * b.y + a.z * b.z;
  var la = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) || 1;
  var lb = Math.sqrt(b.x * b.x + b.y * b.y + b.z * b.z) || 1;
  return Math.acos(Math.max(-1, Math.min(1, d / (la * lb)))) * 180 / Math.PI;
}

var s = new Simulation(CONFIG.SEED);
var drift = {};   // 每舰累计横漂角
var driftN = {};
var maxTurn = {}; // 每舰最大单帧转向角
var prevHead = {};

function run(until) {
  for (var i = 0; i < until && !s.finished; i++) {
    s.step(CONFIG.TICK);
    s.ships.forEach(function (x) {
      if (!x.alive) return;
      if (x.speed > 1) { // 有实际速度才统计横漂
        var ang = angleBetween(x.heading, x.vel);
        drift[x.cls] = (drift[x.cls] || 0) + ang;
        driftN[x.cls] = (driftN[x.cls] || 0) + 1;
      }
      if (prevHead[x.id]) {
        var t = angleBetween(prevHead[x.id], x.heading);
        maxTurn[x.cls] = Math.max(maxTurn[x.cls] || 0, t);
      }
      prevHead[x.id] = { x: x.heading.x, y: x.heading.y, z: x.heading.z };
    });
  }
}

run(4000);
console.log('=== 前 4000 推演秒（点火→压制→主攻） ===');
console.log('舰级        平均横漂角  最大单帧转向');
Object.keys(drift).sort().forEach(function (k) {
  var avg = drift[k] / (driftN[k] || 1);
  console.log(
    k.padEnd(10) +
    (avg.toFixed(1) + '°').padEnd(11) +
    (maxTurn[k].toFixed(1) + '°')
  );
});

// 掉头跳变检测：单帧转向角超过物理上限（turnRate×dt）即为异常
console.log('\n[说明] 横漂角>20° 表示舰船长时间"横着漂"；单帧转向角>40° 表示方向跳变/抽动。');
console.log('[turnRate 参考] 长矛级 '+ (0.55/Math.max(0.5,1.55)).toFixed(3) +' rad/s = '+ (0.55/Math.max(0.5,1.55)*57.3).toFixed(1) +'°/s 上限');
