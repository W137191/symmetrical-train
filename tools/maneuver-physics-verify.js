/* 机动物理可见指标验证：不以状态机 PASS 代替实际飞行表现。
 * 检查：顺航向反推（无倒飞）、多舰防重叠、推力方向与喷流一致、截图时刻 T+00:26:09 状态。
 * 用法：node tools/maneuver-physics-verify.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
});

function norm(a) { var m = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / m, y: a.y / m, z: a.z / m }; }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function dotUnit(a, b) { return dot(norm(a), norm(b)); }

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail ? ' · ' + detail : ''));
}

// 1. 规划器：制动保持顺航向 + fore 反推组；推进朝 Δv + aft 助推组
const mock = { heading: { x: -1, y: 0, z: 0 }, vel: { x: 20, y: 0, z: 0 }, speed: 20 };
const brake = Maneuver.plan(mock, { x: 1, y: 0, z: 0 }); // Δv 与速度同向 = 顺向加速
const retro = Maneuver.plan(mock, { x: -1, y: 0, z: 0 }); // Δv 与速度反向 = 制动
check('制动时舰艏保持顺航向', dotUnit(retro.attitude, mock.vel) > 0.999, 'attitude=' + JSON.stringify(retro.attitude));
check('制动使用 fore 反推组且推力沿 -heading', retro.group === 'fore' && retro.thrustSign === -1);
check('加速使用 aft 助推组且推力沿 +heading', brake.group === 'aft' && brake.thrustSign === 1);

// 2. 3000 步真实推演可见指标
const sim = new Simulation(20261211);
let headVelNeg = 0, thrustWrong = 0, close = 0, minPair = Infinity, samples = 0, brakeTicks = 0;
let at1569 = null;
for (let t = 1; t <= 3000; t++) {
  sim.step(1);
  const alive = sim.ships.filter((s) => s.alive);
  for (let i = 0; i < alive.length; i++) {
    const s = alive[i]; samples++;
    const hv = dotUnit(s.heading, s.vel);
    if (s.speed > 2 && hv < -0.5) headVelNeg++;
    if (s.speed > 2 && s.throttle > 0.5 && s.thrustDir && dotUnit(s.heading, s.vel) > 0.5) {
      const tv = dotUnit(s.thrustDir, s.vel);
      if (s.maneuver.thrustSign === -1) {
        brakeTicks++;
        if (tv > -0.15) thrustWrong++;   // 顺航向反推必须实际减速
      } else if (tv < -0.5) thrustWrong++;
    }
    for (let j = i + 1; j < alive.length; j++) {
      const o = alive[j], d = Math.hypot(s.pos.x - o.pos.x, s.pos.y - o.pos.y, s.pos.z - o.pos.z);
      if (d < minPair) minPair = d;
      if (d < 1500) close++;
    }
  }
  if (t === 1569) {
    at1569 = {
      alive: alive.length,
      retro: alive.filter((s) => s.speed > 2 && dotUnit(s.heading, s.vel) < 0).length,
      turrets: sim.aliveTurrets().length
    };
  }
}
console.log('[可见指标]', JSON.stringify({ headVelNeg, brakeTicks, thrustWrong, close, minPairKm: Math.round(minPair), samples, at1569 }));
check('倒飞帧数（舰艏·速度<-0.5）大幅消除', headVelNeg <= 50, headVelNeg + ' / ' + samples);
check('反推推力方向正确（fore 组实际减速）', brakeTicks > 0 && thrustWrong === 0, thrustWrong + ' 次错误 / ' + brakeTicks + ' 次反推');
check('多舰贴身对数大幅下降（<1500km）', close < 20000, close + ' 对（基线 61781）');
check('最小舰间距显著抬升', minPair > 250, Math.round(minPair) + ' km（基线 30 km）');
check('截图时刻 T+00:26:09 无倒飞舰', at1569 && at1569.retro <= 1, JSON.stringify(at1569));
check('同种子可复现', (function () {
  const a = new Simulation(20261211), b = new Simulation(20261211);
  for (let i = 0; i < 200; i++) { a.step(1); b.step(1); }
  return a.ships.every((s, i) => Math.abs(s.pos.x - b.ships[i].pos.x) < 1e-9 && s.state === b.ships[i].state);
})());

const ok = results.every((x) => x.ok);
console.log(ok ? '\n全部检查通过' : '\n存在机动物理异常');
process.exit(ok ? 0 : 1);
