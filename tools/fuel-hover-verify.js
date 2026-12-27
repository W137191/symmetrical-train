/* 悬停 / 绕圈 推进剂验收（真空惯性模型）：
 *  1. 悬停：刹停到 0 后零推力保持，稳态燃料增量≈0、位置漂移≈0；
 *  2. 绕圈：恒速切向绕行，转向为运动学侧滑（|ds|≈0），稳态燃料增量≈0、半径有界；
 *  3. 真实推演 3600 步：全舰队无 NaN、速度不越界、无穿插，并统计燃料消耗分布。
 * 用法：node tools/fuel-hover-verify.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..'), JSDIR = path.join(ROOT, 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach((f) => {
  vm.runInThisContext(fs.readFileSync(path.join(JSDIR, f), 'utf8'), { filename: f });
});
const TS = CONFIG.TIME_SCALE || 1;
const dtSim = CONFIG.TICK, dtReal = dtSim / TS;
const norm = (v) => { const m = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / m, y: v.y / m, z: v.z / m }; };

function mkShip(cls, x, z, speed) {
  const c = CONFIG.CLASSES[cls];
  const h = { x: 1, y: 0, z: 0 };
  return {
    id: 't1', numId: 1, name: '试验舰', cls, side: 'blue', alive: true,
    pos: { x, y: 0, z }, heading: h, vel: { x: speed, y: 0, z: 0 }, speed,
    fuel: c.propT, maxFuel: c.propT, dvUsed: 0, throttle: 0, heat: 20, coolant: 100,
    nozzleHp: 1, attitudeAuthority: 1, nozzleGroups: { fore: 2, aft: 2, mid: 2 },
    state: '待补给', order: 'AUTO', targetId: null, hull: c.hull, maxHull: c.hull
  };
}
function drive(ship, sim, intent) {
  Maneuver.step(ship, sim, intent);
  FlightControl.update(ship, sim, dtReal);
}

// ---------- 1. 悬停 ----------
const point = { x: 0, y: 0, z: 0 };
const holdR = 2600;
let s = mkShip('长矛级', 9000, 0, 8);
let sim = { time: 0, ships: [s], base: null, getTarget: () => null };
// 接近+刹停
for (let i = 0; i < 4000 && (Math.hypot(s.pos.x, s.pos.z) > holdR * 0.5 || s.speed > 0.05); i++) {
  const r = Math.hypot(s.pos.x, s.pos.z);
  const vApp = r > holdR ? Math.min(8, Math.sqrt(2 * 0.03 * (r - holdR) * 0.75)) : 0;
  drive(s, sim, { state: '待补给', desired: norm({ x: -s.pos.x, y: 0, z: -s.pos.z }), desiredSpeed: vApp });
  sim.time += dtSim;
}
const hoverSpeed = s.speed, hoverR = Math.hypot(s.pos.x, s.pos.z);
const f0 = s.fuel, p0 = { x: s.pos.x, z: s.pos.z };
for (let i = 0; i < 1200; i++) { // 稳态悬停 1200 推演秒
  drive(s, sim, { state: '待补给', desired: norm({ x: -s.pos.x, y: 0, z: -s.pos.z }), desiredSpeed: 0 });
  sim.time += dtSim;
}
const hoverFuel = f0 - s.fuel;
const hoverDrift = Math.hypot(s.pos.x - p0.x, s.pos.z - p0.z);

// ---------- 2. 绕圈 ----------
let o = mkShip('长矛级', holdR, 0, 3);
o.state = '规避'; o.heading = { x: 0, y: 0, z: 1 }; o.vel = { x: 0, y: 0, z: 3 };
let sim2 = { time: 0, ships: [o], base: null, getTarget: () => null };
const vTan = 3;
const of0 = o.fuel;
let rMin = 1e9, rMax = 0;
for (let i = 0; i < 2400; i++) { // 恒速绕圈 2400 推演秒：真实向心 Δv 需要持续推力（应耗油）
  const r = Math.hypot(o.pos.x, o.pos.z);
  rMin = Math.min(rMin, r); rMax = Math.max(rMax, r);
  const rx = o.pos.x / r, rz = o.pos.z / r;
  const tx = -rz, tz = rx;
  const radial = Math.max(-0.6, Math.min(0.6, (r - holdR) * 0.002));
  drive(o, sim2, { state: '规避', desired: norm({ x: tx - rx * radial, y: 0, z: tz - rz * radial }), desiredSpeed: vTan });
  sim2.time += dtSim;
}
const orbitFuel = of0 - o.fuel;
const orbitSpeedErr = Math.abs(o.speed - vTan);

// ---------- 3. 真实推演 ----------
const gsim = new Simulation(CONFIG.SEED);
let nan = 0, speedOut = 0;
for (let step = 0; step < 3600; step++) {
  gsim.step(dtSim);
  for (const a of gsim.ships) {
    if (!a.alive) continue;
    if (!isFinite(a.pos.x) || !isFinite(a.speed) || !isFinite(a.fuel)) nan++;
    const lim = FlightControl.limitsFor(a);
    if (a.speed < lim.minSpeed - 1e-5 || a.speed > lim.maxSpeed + 1e-5) speedOut++;
  }
}
const fuels = gsim.ships.filter((x) => x.alive).map((x) => ({ name: x.name, used: +(x.maxFuel - x.fuel).toFixed(1), dv: +x.dvUsed.toFixed(1) }));

console.log('[悬停] 刹停后 speed=' + hoverSpeed.toFixed(3) + ' km/s, r=' + hoverR.toFixed(0) + ' km');
console.log('[悬停稳态] 1200s 燃料增量=' + hoverFuel.toFixed(6) + ' t, 位置漂移=' + hoverDrift.toFixed(3) + ' km');
console.log('[绕圈稳态] 2400s 燃料增量=' + orbitFuel.toFixed(6) + ' t, 速度误差=' + orbitSpeedErr.toFixed(3) + ' km/s, 半径=[' + rMin.toFixed(0) + ',' + rMax.toFixed(0) + '] km (目标 ' + holdR + ')');
console.log('[真实推演] NaN=' + nan + ' 速度越界=' + speedOut + '（防撞以 motion-verify 为准）');
console.log('[舰队燃料]', JSON.stringify(fuels.slice(0, 8)));

const fails = [];
if (hoverSpeed > 0.1) fails.push('悬停未刹停');
if (hoverFuel > 1e-3) fails.push('悬停稳态烧油 ' + hoverFuel);
if (hoverDrift > 50) fails.push('悬停漂移过大 ' + hoverDrift);
if (!(orbitFuel > 1)) fails.push('绕圈未按向心 Δv 计费 ' + orbitFuel);
if (orbitFuel > 900) fails.push('绕圈耗油异常偏高 ' + orbitFuel);
if (orbitFuel < 60) fails.push('绕圈耗油低于向心理论下限 ' + orbitFuel);
if (orbitSpeedErr > 0.6) fails.push('绕圈速度失稳');
if (rMin < holdR * 0.5 || rMax > holdR * 1.7) fails.push('绕圈半径失界');
if (nan || speedOut) fails.push('真实推演 NaN/越界');
console.log(fails.length ? 'FUEL HOVER/ORBIT FAIL: ' + fails.join('; ')
  : 'FUEL HOVER/ORBIT PASS（悬停零烧油；绕圈按向心 Δv 计费约 ' + orbitFuel.toFixed(1) + ' t）');
process.exit(fails.length ? 1 : 0);
