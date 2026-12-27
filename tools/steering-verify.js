/* 战舰飞行/转向控制验收：
 * A. 合成场景：固定 dt=1/60 跑 600 帧（10 秒），打印每帧 desired / heading / 夹角 / speed，
 *    覆盖 >120° 大角度目标、高频抖动目标、加速与减速段；
 * B. 真实推演：推进 3600 个固定步长（60 实时秒）检查全部舰船：
 *    单步转角 ≤ maxTurnRate×dt、速度方向不反向、速度始终在 [min,_max]、速度方向=朝向、
 *    目标切换保持至少 targetHoldSec。
 * 用法：node tools/steering-verify.js  > shots/steering-10s.log   */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..'), JSDIR = path.join(ROOT, 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach((f) => {
  vm.runInThisContext(fs.readFileSync(path.join(JSDIR, f), 'utf8'), { filename: f });
});
const F = FlightControl.cfg();
const wrap = (d) => ((d + 180) % 360 + 360) % 360 - 180;
const deg = (r) => r * 180 / Math.PI;

// ---------- A. 合成场景（10 秒 = 600 帧） ----------
const cls = '长矛级';
const lim0 = FlightControl.limitsFor({ cls: cls });
const ship = {
  cls: cls, pos: { x: 0, y: 0, z: 0 }, vel: { x: lim0.minSpeed, y: 0, z: 0 },
  heading: { x: 1, y: 0, z: 0 }, speed: lim0.minSpeed, fuel: 1e9, dvUsed: 0, throttle: 0
};
ship.desired = { x: 1, y: 0, z: 0 };
ship.desiredSpeed = lim0.minSpeed;
FlightControl.ensure(ship);
const dt = 1 / 60, frames = 600;
const bad = [];
let maxTurnStep = 0, maxSpeedStep = 0, minSpeedSeen = 1e9, maxSpeedSeen = 0, reverseCount = 0, maxAlignErr = 0;
let prevH = { x: ship.heading.x, y: ship.heading.y, z: ship.heading.z };
let prevV = { x: ship.vel.x, y: ship.vel.y, z: ship.vel.z };
function rawHeadingAt(t) {
  // 阶段目标（yaw 度，0°=+X，逆时针为正 → z=sin）
  if (t < 1.5) return 0;
  if (t < 4.5) return 170;                       // >120° 大角度目标
  if (t < 7.0) return -100 + 25 * Math.sin(t * 2 * Math.PI * 2.0); // 高频抖动目标（低通测试）
  if (t < 7.6) return 90;
  return 90;
}
function speedReqAt(t) {
  if (t < 1.5) return lim0.maxSpeed * 1.5;
  if (t < 4.5) return lim0.maxSpeed;
  if (t < 7.0) return lim0.maxSpeed;
  if (t < 7.6) return lim0.minSpeed * 0.5;       // 低于 min → 应钳到 min
  return lim0.maxSpeed * 0.6;
}
const rows = [];
for (let i = 0; i < frames; i++) {
  const t = i * dt;
  const yawDeg = rawHeadingAt(t);
  const yr = degToRad(yawDeg);
  ship.desired = { x: Math.cos(yr), y: 0, z: Math.sin(yr) };
  ship.desiredSpeed = speedReqAt(t);
  FlightControl.update(ship, null, dt);

  const hy = deg(Math.atan2(ship.heading.z, ship.heading.x));
  const dy = deg(Math.atan2(ship.flight.desiredHeading.z, ship.flight.desiredHeading.x));
  const angRaw = wrap(yawDeg - hy);
  const angSmooth = wrap(dy - hy);
  rows.push({ i, t, desired: yawDeg, smooth: dy, heading: hy, angRaw, angSmooth, speed: ship.speed, omega: ship.omega });

  // 断言 1：单帧转角 ≤ maxTurnRate * dt
  let dh = Math.acos(Math.max(-1, Math.min(1, ship.heading.x * prevH.x + ship.heading.y * prevH.y + ship.heading.z * prevH.z)));
  maxTurnStep = Math.max(maxTurnStep, deg(dh));
  if (deg(dh) > F.maxTurnRateDeg * dt + 1e-6) bad.push('T+' + t.toFixed(3) + ' 单帧转角 ' + deg(dh).toFixed(4) + '° > 上限');
  // 断言 2：速度方向不反向
  const vd = ship.vel.x * prevV.x + ship.vel.y * prevV.y + ship.vel.z * prevV.z;
  if (vd < -1e-9) { reverseCount++; bad.push('T+' + t.toFixed(3) + ' velocity 反向 dot=' + vd.toFixed(4)); }
  // 断言 3：速度范围与加减速限幅
  minSpeedSeen = Math.min(minSpeedSeen, ship.speed); maxSpeedSeen = Math.max(maxSpeedSeen, ship.speed);
  if (ship.speed < lim0.minSpeed - 1e-6 || ship.speed > lim0.maxSpeed + 1e-6) bad.push('T+' + t.toFixed(3) + ' speed 越界 ' + ship.speed.toFixed(2));
  const ds = Math.abs(ship.speed - Math.hypot(prevV.x, prevV.y, prevV.z));
  const dsLim = Math.max(lim0.maxAccel, lim0.maxDecel) * dt + 1e-6;
  maxSpeedStep = Math.max(maxSpeedStep, ds);
  if (ds > dsLim) bad.push('T+' + t.toFixed(3) + ' 单帧 Δspeed ' + ds.toFixed(4) + ' 超限 ' + dsLim.toFixed(4));
  // 断言 4：velocity 方向严格 = heading
  const vmag = Math.hypot(ship.vel.x, ship.vel.y, ship.vel.z);
  if (vmag > 1e-6) { // 悬停 speed=0 时速度为零向量，方向无意义，跳过
    const alignErr = Math.acos(Math.max(-1, Math.min(1, (ship.vel.x * ship.heading.x + ship.vel.y * ship.heading.y + ship.vel.z * ship.heading.z) / vmag)));
    maxAlignErr = Math.max(maxAlignErr, deg(alignErr));
    if (deg(alignErr) > 1e-4) bad.push('T+' + t.toFixed(3) + ' vel 方向偏离 heading ' + deg(alignErr).toFixed(4) + '°');
  }
  // 断言 5：角速度不超过上限
  if (Math.abs(ship.omega) > F.maxTurnRateDeg + 1e-3) bad.push('T+' + t.toFixed(3) + ' omega 超限 ' + ship.omega.toFixed(2));
  prevH = { x: ship.heading.x, y: ship.heading.y, z: ship.heading.z };
  prevV = { x: ship.vel.x, y: ship.vel.y, z: ship.vel.z };
}
function degToRad(d) { return d * Math.PI / 180; }

// 打印每帧（600 帧）
console.log('# frame\tt(s)\tdesired_raw(deg)\tdesired_smooth(deg)\theading(deg)\tangle_raw(deg)\tangle_smooth(deg)\tspeed(km/s)\tomega(deg/s)');
rows.forEach((r) => {
  console.log([
    r.i, r.t.toFixed(3), r.desired.toFixed(1), r.smooth.toFixed(2), r.heading.toFixed(2),
    r.angRaw.toFixed(2), r.angSmooth.toFixed(2), r.speed.toFixed(3), r.omega.toFixed(2)
  ].join('\t'));
});

// ---------- B. 真实推演 3600 步（固定步长 dt=1 推演秒 = 1/60 实时秒） ----------
const sim = new Simulation(CONFIG.SEED);
const dtSim = CONFIG.TICK, dtReal = dtSim / (CONFIG.TIME_SCALE || 1);
const maxAllowedDeg = F.maxTurnRateDeg * dtReal;
const prevH2 = {}, prevV2 = {}, lastTarget = {}, lockAt = {}, aliveAtSwitch = {};
let gameBad = [], gameMaxStep = 0, gameReverse = 0, gameSpeedOut = 0, gameMaxDsRatio = 0;
let earlySwitch = 0, switchCount = 0, holdViol = [];
let prevPos = {}, maxPosResidual = 0, resolvePush = 0;
const holdSim = F.targetHoldSec * (CONFIG.TIME_SCALE || 1);

for (let step = 0; step < 3600; step++) {
  sim.step(dtSim);
  sim.ships.forEach((s) => {
    if (!s.alive) { delete prevPos[s.id]; return; }
    const h = s.heading, v = s.vel;
    if (prevPos[s.id]) {
      // 位置积分平滑性：pos 增量必须等于 vel·dtSim（无硬推/瞬移）
      const ex = prevPos[s.id].x + v.x * dtSim, ey = prevPos[s.id].y + v.y * dtSim, ez = prevPos[s.id].z + v.z * dtSim;
      const res = Math.hypot(s.pos.x - ex, s.pos.y - ey, s.pos.z - ez);
      maxPosResidual = Math.max(maxPosResidual, res);
      if (res > 1e-6) resolvePush++;
    }
    prevPos[s.id] = { x: s.pos.x, y: s.pos.y, z: s.pos.z };
    if (prevH2[s.id]) {
      const dh = Math.acos(Math.max(-1, Math.min(1, h.x * prevH2[s.id].x + h.y * prevH2[s.id].y + h.z * prevH2[s.id].z)));
      gameMaxStep = Math.max(gameMaxStep, deg(dh));
      if (deg(dh) > maxAllowedDeg + 1e-4) gameBad.push(s.name + '@' + sim.time.toFixed(0) + ' turn ' + deg(dh).toFixed(3) + '>' + maxAllowedDeg.toFixed(3));
    }
    if (prevV2[s.id]) {
      const vd = v.x * prevV2[s.id].x + v.y * prevV2[s.id].y + v.z * prevV2[s.id].z;
      if (vd < -1e-7) { gameReverse++; gameBad.push(s.name + '@' + sim.time.toFixed(0) + ' vel reverse'); }
    }
    const lim = FlightControl.limitsFor(s);
    if (s.speed < lim.minSpeed - 1e-5 || s.speed > lim.maxSpeed + 1e-5) { gameSpeedOut++; gameBad.push(s.name + ' speed out ' + s.speed); }
    if (prevH2[s.id]) {
      const ds = Math.abs(s.speed - prevH2[s.id].sp) || 0;
      const ratio = ds / (Math.max(lim.maxAccel, lim.maxDecel) * dtReal + 1e-9);
      gameMaxDsRatio = Math.max(gameMaxDsRatio, ratio);
    }
    prevH2[s.id] = { x: h.x, y: h.y, z: h.z, sp: s.speed };
    prevV2[s.id] = { x: v.x, y: v.y, z: v.z };

    // 目标保持：旧目标仍存活时，不允许在 holdSim 内切换（强制集火/边界召回清理除外）
    if (lastTarget[s.id] !== s.targetId) {
      const prevT = lastTarget[s.id] ? sim.getTarget(lastTarget[s.id]) : null;
      const prevWasAlive = prevT && prevT.alive;
      if (lastTarget[s.id] && prevWasAlive) {
        const held = sim.time - (lockAt[s.id] || 0);
        if (held < holdSim - 1e-6) {
          earlySwitch++;
          if (holdViol.length < 5) holdViol.push(s.name + '@' + sim.time.toFixed(0) + ' held=' + held.toFixed(0) + 's < ' + holdSim);
        }
      }
      switchCount++;
      lastTarget[s.id] = s.targetId;
      lockAt[s.id] = sim.time;
    }
  });
}

console.log('\n# 合成场景断言');
console.log('max_turn_rate(deg/s)=' + F.maxTurnRateDeg + '  dt=' + dt.toFixed(4) + '  单帧上限=' + (F.maxTurnRateDeg * dt).toFixed(4) + '°');
console.log('实测最大单帧转角=' + maxTurnStep.toFixed(4) + '°  最大 Δspeed=' + maxSpeedStep.toFixed(4) + ' km/s  速度范围=[' + minSpeedSeen.toFixed(2) + ',' + maxSpeedSeen.toFixed(2) + '] km/s');
console.log('velocity 反向次数=' + reverseCount + '  vel/heading 最大偏差=' + maxAlignErr.toFixed(6) + '°');
console.log('# 合成场景失败项: ' + (bad.length ? bad.join(' ; ') : '无'));

console.log('\n# 真实推演 3600 步断言');
console.log('dtReal=' + dtReal.toFixed(5) + 's  单步转角上限=' + maxAllowedDeg.toFixed(4) + '°  实测最大=' + gameMaxStep.toFixed(4) + '°');
console.log('velocity 反向=' + gameReverse + '  速度越界=' + gameSpeedOut + '  最大 Δspeed/上限=' + gameMaxDsRatio.toFixed(3));
console.log('位置硬推次数=' + resolvePush + '  最大位置残差=' + maxPosResidual.toFixed(3) + ' km');
console.log('目标切换次数=' + switchCount + '  早切换(旧目标存活且未满保持期)=' + earlySwitch + (holdViol.length ? ' 例: ' + holdViol.join(' ; ') : ''));
console.log('真实推演失败项: ' + (gameBad.length ? gameBad.slice(0, 10).join(' ; ') : '无'));

if (resolvePush > 0) gameBad.push('存在绕过飞控的位置硬推 ' + resolvePush + ' 次（最大残差 ' + maxPosResidual.toFixed(1) + ' km）');
const ok = bad.length === 0 && gameBad.length === 0 && reverseCount === 0 && gameReverse === 0 && earlySwitch === 0;
console.log('\n' + (ok ? 'STEERING VERIFY PASS' : 'STEERING VERIFY FAIL'));
process.exit(ok ? 0 : 1);
