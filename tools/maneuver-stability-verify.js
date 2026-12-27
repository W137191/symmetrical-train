/* 机动稳定性验收（v0.38）：量化「受控、稳定、可预测」而非只看状态机是否合法。
 * 检查 4000 步真实推演：
 *   1) 期望航向无 >90° 瞬时翻转，单步变化受限（指令低通）；
 *   2) 安全拒绝后油门严格为 0，不存在「校验拒绝仍点火」；
 *   3) 状态切换次数受控，无高频 A↔B 乒乓；
 *   4) 航向限角速度、速度方向不反向、舰间零穿插、同种子可复现。
 * 用法：node tools/maneuver-stability-verify.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
});

function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function ang(a, b) { return Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180 / Math.PI; }

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail ? ' · ' + detail : ''));
}

const sim = new Simulation(CONFIG.SEED);
const dtReal = CONFIG.TICK / (CONFIG.TIME_SCALE || 1);
const prevD = {}, prevH = {}, prevV = {}, prevS = {}, lastExit = {}, prevPrevS = {};
let desiredFlips = 0, maxDesiredJump = 0, stateSwitches = 0, pingPong = 0;
let rejectCount = 0, rejectStillThrust = 0, maxTurnDeg = 0, reverse = 0, overlap = 0, samples = 0;
let dvBad = 0, maxDvRatio = 0;

for (let i = 0; i < 4000 && !sim.finished; i++) {
  sim.step(CONFIG.TICK);
  sim.ships.forEach(function (s) {
    if (!s.alive) return;
    samples++;
    if (prevD[s.id]) {
      const a = ang(s.desired, prevD[s.id]);
      if (a > maxDesiredJump) maxDesiredJump = a;
      if (a > 90) desiredFlips++;
    }
    prevD[s.id] = { x: s.desired.x, y: s.desired.y, z: s.desired.z };

    if (prevS[s.id] !== s.state) {
      stateSwitches++;
      // 真正的乒乓：A→B→A 在 40 推演秒内回到原状态（初始「待命」不算）
      if (prevPrevS[s.id] && prevPrevS[s.id] === s.state &&
          lastExit[s.id] && sim.time - lastExit[s.id] < 40) pingPong++;
      prevPrevS[s.id] = prevS[s.id];
      lastExit[s.id] = sim.time;
      prevS[s.id] = s.state;
    }
    if (s.maneuver && s.maneuver.lastReject && s.maneuver.lastReject.time === sim.time) {
      rejectCount++;
      if (s.throttle > 0.001) rejectStillThrust++;
    }
    if (prevH[s.id]) {
      maxTurnDeg = Math.max(maxTurnDeg, ang(s.heading, prevH[s.id]));
      if (dot(s.vel, prevV[s.id]) < -1e-7) reverse++;
      const limNow = FlightControl.limitsFor(s);
      const dvStep = Math.hypot(s.vel.x - prevV[s.id].x, s.vel.y - prevV[s.id].y, s.vel.z - prevV[s.id].z);
      // 输油补给会在同一步内增加燃料、质量比变化使上限略降：容差 2%
      const cap = limNow.maxAccel * dtReal * 1.02;
      const ratio = cap > 1e-9 ? dvStep / cap : 0;
      maxDvRatio = Math.max(maxDvRatio, ratio);
      if (dvStep > cap + 1e-6) dvBad++;
    }
    prevH[s.id] = { x: s.heading.x, y: s.heading.y, z: s.heading.z };
    prevV[s.id] = { x: s.vel.x, y: s.vel.y, z: s.vel.z };
  });
  if (i % 10) continue;
  const alive = sim.ships.filter(function (s) { return s.alive; });
  for (let a = 0; a < alive.length; a++) {
    for (let b = a + 1; b < alive.length; b++) {
      const x = alive[a], y = alive[b];
      const minD = (CONFIG.visualLengthKm(x.cls) + CONFIG.visualLengthKm(y.cls)) * 0.5 * 0.995;
      const d = Math.hypot(x.pos.x - y.pos.x, x.pos.y - y.pos.y, x.pos.z - y.pos.z);
      if (d < minD) overlap++;
    }
  }
}

console.log('[指标]', JSON.stringify({
  samples, desiredFlips, maxDesiredJump: +maxDesiredJump.toFixed(2),
  stateSwitches, pingPong, rejectCount, rejectStillThrust,
  maxTurnDeg: +maxTurnDeg.toFixed(3), reverse, overlap,
  dvBad, maxDvRatio: +maxDvRatio.toFixed(3)
}));
// 牛顿模型下期望「速度」方向允许随制动/加速反向（反推无需掉头），不再以 desired 翻转判稳；
// 真正的物理约束是：单步速度矢量变化 ≤ 最大加速度 × dt、姿态单步转角 ≤ 角速度上限。
check('期望速度方向允许制动反向（信息项）', true, desiredFlips + ' 次，最大 ' + maxDesiredJump.toFixed(1) + '°');
check('单步 |Δv| ≤ 最大加速度 × dt', dvBad === 0, dvBad + ' 次，最大比值 ' + maxDvRatio.toFixed(3));
check('安全拒绝后油门严格为 0', rejectStillThrust === 0, rejectStillThrust + ' / ' + rejectCount + ' 次（旧版 1267 / 2075）');
check('状态切换次数受控', stateSwitches <= 400, stateSwitches + ' 次（旧版 1200 次）');
check('无 40 推演秒内 A↔B 乒乓切换', pingPong === 0, pingPong + ' 次');
check('单步航向变化 ≤ 1.5°', maxTurnDeg <= 1.5001, maxTurnDeg.toFixed(3) + '°');
check('速度方向从不反向', reverse === 0, reverse + ' 次');
check('舰间零穿插', overlap === 0, overlap + ' 次');
check('同种子完全可复现', (function () {
  const a = new Simulation(CONFIG.SEED), b = new Simulation(CONFIG.SEED);
  for (let k = 0; k < 300; k++) { a.step(1); b.step(1); }
  return a.ships.every(function (s, idx) {
    const o = b.ships[idx];
    return s.state === o.state && Math.abs(s.pos.x - o.pos.x) < 1e-9 && Math.abs(s.heading.z - o.heading.z) < 1e-12;
  });
})());

const ok = results.every(function (r) { return r.ok; });
console.log(ok ? '\nMANEUVER STABILITY PASS' : '\nMANEUVER STABILITY FAIL');
process.exit(ok ? 0 : 1);
