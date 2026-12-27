/* 飞行平滑度验收：量化「轨迹/朝向/速度节奏」是否稳定连贯。
 * 指标：姿态单步转角与均值、速度大小反向（顿挫）次数、油门开/关抖动、
 *       期望速度方向翻转次数、舰间穿插；并打印 PASS/FAIL。
 * 用法：node tools/flight-smooth-verify.js [js目录]（默认 ../js，可用于新旧对比） */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const JSDIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach((f) => {
  vm.runInThisContext(fs.readFileSync(path.join(JSDIR, f), 'utf8'), { filename: f });
});
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / ((Math.hypot(a.x, a.y, a.z) || 1) * (Math.hypot(b.x, b.y, b.z) || 1))))) * 180 / Math.PI;
const sim = new Simulation(CONFIG.SEED);
const P = {};
let samples = 0, maxStep = 0, sumStep = 0, stepCount = 0;
let speedRev = 0, throttleChatter = 0, desiredJump = 0, overlap = 0;
const STEPS = 3200;
for (let i = 0; i < STEPS && !sim.finished; i++) {
  sim.step(CONFIG.TICK);
  if (i % 10) continue;
  samples++;
  const alive = sim.ships.filter((s) => s.alive);
  for (const s of alive) {
    const p = P[s.id];
    if (p) {
      const d = ang(s.heading, p.h);
      maxStep = Math.max(maxStep, d);
      sumStep += d; stepCount++;
      const sp0 = Math.hypot(p.v.x, p.v.y, p.v.z), sp1 = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
      const ds = sp1 - sp0;
      if (p.ds != null && Math.abs(ds) > 1e-3 && p.ds * ds < -1e-6) speedRev++;
      p.ds = ds;
      if (p.thr != null) {
        const a = p.thr > 0.1, b = s.throttle > 0.1;
        if (a !== b) throttleChatter++;
      }
      p.thr = s.throttle;
      if (ang(s.desired, p.d) > 45) desiredJump++;
    }
    P[s.id] = { h: { x: s.heading.x, y: s.heading.y, z: s.heading.z }, v: { x: s.vel.x, y: s.vel.y, z: s.vel.z }, d: { x: s.desired.x, y: s.desired.y, z: s.desired.z }, thr: s.throttle, ds: null };
  }
  for (let a = 0; a < alive.length; a++) for (let b = a + 1; b < alive.length; b++) {
    const x = alive[a], y = alive[b];
    const minD = (CONFIG.visualLengthKm(x.cls) + CONFIG.visualLengthKm(y.cls)) * 0.5 * 0.995;
    if (Math.hypot(x.pos.x - y.pos.x, x.pos.y - y.pos.y, x.pos.z - y.pos.z) < minD) overlap++;
  }
}
const meanStep = stepCount ? sumStep / stepCount : 0;
// 采样间隔为 10 推演步，换算成「每推演步」姿态转角
const out = {
  samples,
  maxAttStepDeg: +(maxStep / 10).toFixed(3), meanAttStepDeg: +(meanStep / 10).toFixed(3),
  speedReversals: speedRev, throttleChatter, desiredJump45: desiredJump, overlap
};
console.log(JSON.stringify(out));
const ok = out.maxAttStepDeg <= 0.65 && out.meanAttStepDeg <= 0.35 && out.overlap === 0 &&
  out.speedReversals <= 30 && out.throttleChatter <= 320;
console.log(ok ? 'FLIGHT SMOOTH PASS' : 'FLIGHT SMOOTH FAIL');
process.exit(ok ? 0 : 1);
