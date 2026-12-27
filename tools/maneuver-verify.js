/* 机动控制验证：喷嘴执行部件、朝向/状态约束校验、拒绝原因返回、真实推演中无违规迁移。
 * 用法：node tools/maneuver-verify.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..', 'js');
global.window = global;
['config.js', 'flight-control.js', 'maneuver.js', 'ai.js', 'sim.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
});

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: detail || '' });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail ? ' · ' + detail : ''));
}

const sim = new Simulation(20261211);
const s = sim.ships.find((x) => x.cls === '长矛级');
const d = sim.ships.find((x) => x.cls === '盾蜂') || sim.spawnShip('盾蜂', 'blue', { x: -10000, y: 0, z: 0 }, '校验-盾蜂');
const h = { x: 1, y: 0, z: 0 };

// 1. 喷嘴执行部件：与建模 v2 的 4~6 个一致
check('大型舰 6 喷嘴（前/后/侧各 2）', s.nozzleCount === 6 && s.nozzleGroups.fore === 2 && s.nozzleGroups.aft === 2 && s.nozzleGroups.mid === 2);
check('无人机 4 喷嘴（前/后各 2，无侧组）', d.nozzleCount === 4 && d.nozzleGroups.fore === 2 && d.nozzleGroups.aft === 2 && d.nozzleGroups.mid === 0);

// 2. 朝向匹配放行
let r = Maneuver.validate(s, sim, '推进', h);
check('朝向一致放行推进', r.ok && r.group === 'aft', r.reason);

// 3. 朝向不匹配（牛顿模型）：所需 Δv 与 ±舰艏垂直时无法用主推/反推执行，拒绝并先做姿态调整
s.state = '推进'; s.throttle = 0.8;
s.heading = { x: 1, y: 0, z: 0 }; s.vel = { x: 0, y: 0, z: 0 }; s.speed = 0; s.desiredSpeed = 10;
r = Maneuver.request(s, sim, '减速占位', { x: 0, y: 0, z: 1 });
check('朝向垂直不匹配拒绝切换（需先转向）', !r.ok && r.code === 'HEADING_MISMATCH' && s.state === '姿态调整' && s.throttle === 0,
  r.reason + ' / safe=' + s.state);
check('拒绝原因写入 lastReject', s.maneuver.lastReject && s.maneuver.lastReject.code === 'HEADING_MISMATCH' && !!s.maneuver.lastReject.reason);

// 4. 减速占位的顺向微调：不硬拦，改由 aft 组执行并返回 advisory
s.state = '接近'; s.heading = { x: 1, y: 0, z: 0 }; s.vel = { x: 20, y: 0, z: 0 }; s.speed = 20;
r = Maneuver.request(s, sim, '减速占位', { x: 1, y: 0, z: 0 });
check('减速占位顺向微调自动切换 aft 组', r.ok && r.group === 'aft' && !!r.advisory && s.state === '减速占位', r.advisory || r.reason);
check('反推制动使用 fore 组', (function () {
  s.state = '接近'; s.heading = { x: -1, y: 0, z: 0 }; s.vel = { x: 20, y: 0, z: 0 }; s.speed = 20;
  var rr = Maneuver.request(s, sim, '减速占位', { x: -1, y: 0, z: 0 });
  return rr.ok && rr.group === 'fore';
})());
s.vel = { x: 0, y: 0, z: 0 }; s.speed = 0;

// 5. 喷嘴失能 / 降级
s.state = '推进'; s.nozzleHp = 0; s.attitudeAuthority = 0;
r = Maneuver.request(s, sim, '交战', h);
check('喷嘴失能拒绝推进类机动', !r.ok && r.code === 'NOZZLES_OFFLINE' && s.state === '喷嘴失能 · 冷漂', r.reason);
r = Maneuver.validate(s, sim, '喷嘴失能 · 冷漂', h);
check('喷嘴失能仍允许冷漂安全态', r.ok);
s.nozzleHp = 0.5; s.attitudeAuthority = 0.4;
s.state = '姿态调整';
r = Maneuver.request(s, sim, '交战', h);
check('喷嘴降级拒绝高要求机动', !r.ok && r.code === 'NOZZLES_DEGRADED' && s.state === '姿态调整', r.reason);
s.nozzleHp = 1; s.attitudeAuthority = 1;

// 6. 状态迁移约束
s.state = '失超'; s.heat = 100;
r = Maneuver.validate(s, sim, '交战', h);
check('失超锁定禁止进入交战', !r.ok && r.code === 'OVERHEAT_LOCK', r.reason);
s.heat = 20;
s.state = '脱离战场';
r = Maneuver.validate(s, sim, '交战', h);
check('脱离战场禁止直接接敌', !r.ok && r.code === 'RETREAT_LOCK', r.reason);
s.state = '受令撤退';
r = Maneuver.validate(s, sim, '推进', h);
check('撤退令生效中禁止推进', !r.ok && r.code === 'ORDER_LOCK', r.reason);
s.state = '交战'; sim.director.ignited = true;
r = Maneuver.validate(s, sim, '静默滑行', h);
check('点火暴露后禁止静默滑行', !r.ok && r.code === 'SILENCE_EXPIRED', r.reason);
sim.director.ignited = false;

// 7. 非法朝向 / 未知状态 / 无人机侧向降级
r = Maneuver.validate(s, sim, '推进', { x: NaN, y: 0, z: 0 });
check('非法目标朝向被拒', !r.ok && r.code === 'INVALID_HEADING', r.reason);
r = Maneuver.validate(s, sim, '超光速跃迁', h);
check('未知机动状态被拒', !r.ok && r.code === 'UNKNOWN_STATE', r.reason);
d.state = '交战'; d.heading = { x: 1, y: 0, z: 0 }; d.vel = { x: 0, y: 0, z: 0 }; d.speed = 0;
r = Maneuver.request(d, sim, '规避', { x: 1, y: 0, z: 0 });
check('无人机无侧喷嘴时降级为前后组', r.ok && r.group === 'aft', r.reason);

// 8. 真实长时推演：统计拒绝原因与违规迁移
const run = new Simulation(20261211);
const blocks = Maneuver.TRANSITION_BLOCKS;
const counts = {}, illegal = [];
let switches = 0;
for (let i = 0; i < 4000 && !run.finished; i++) {
  const before = run.ships.map((x) => x.state);
  run.step(CONFIG.TICK);
  run.ships.forEach((x, idx) => {
    if (!x.alive) return;
    if (x.state !== before[idx]) {
      switches++;
      for (const b of blocks) {
        if (b.when && !b.when(x, run)) continue;
        if ((!b.from || b.from === before[idx]) && (!b.to || b.to.indexOf(x.state) >= 0)) {
          illegal.push({ t: Math.round(run.time), id: x.id, from: before[idx], to: x.state, code: b.code });
        }
      }
    }
    if (x.maneuver && x.maneuver.lastReject) {
      const c = x.maneuver.lastReject.code;
      counts[c] = (counts[c] || 0) + 1;
    }
  });
}
check('4000 步真实推演零违规状态迁移', illegal.length === 0, '状态切换 ' + switches + ' 次，违规 ' + illegal.length + ' 次');
check('真实推演产生朝向/状态拒绝记录', Object.keys(counts).length > 0, JSON.stringify(counts));
console.log('\n[拒绝原因统计]', JSON.stringify(counts));
if (illegal.length) console.log('[违规样本]', illegal.slice(0, 8));

const ok = results.every((x) => x.ok);
console.log(ok ? '\n全部检查通过' : '\n存在机动控制异常');
process.exit(ok ? 0 : 1);
