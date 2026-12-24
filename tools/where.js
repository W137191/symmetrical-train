/* 终局定位：打印每艘存活舰的位置、状态与燃料，找出漂出战场的是谁
 * 用法：node tools/where.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
global.window = global;
const root = path.join(__dirname, '..', 'js');
['config.js', 'flight-control.js', 'ai.js', 'sim.js'].forEach((f) =>
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));

const s = new Simulation(20261211);
for (let i = 0; i < CONFIG.MAX_DURATION && !s.finished; i++) s.step(CONFIG.TICK);

console.log('结束时刻 T+' + Math.round(s.time) + ' 结果: ' + (s.result || '未结算') + '\n');
console.log('舰名            阵营  类别      距基地   X        Y        Z        速度   燃料%  状态');
const rows = s.ships.filter((x) => x.alive).map((x) => {
  const d = Math.hypot(x.pos.x - s.base.pos.x, x.pos.y - s.base.pos.y, x.pos.z - s.base.pos.z);
  return { x, d };
}).sort((a, b) => b.d - a.d);
rows.forEach(({ x, d }) => {
  console.log(
    x.name.padEnd(15) + x.side.padEnd(6) + x.cls.padEnd(10) +
    String(Math.round(d)).padStart(7) + '  ' +
    String(Math.round(x.pos.x)).padStart(8) + ' ' +
    String(Math.round(x.pos.y)).padStart(8) + ' ' +
    String(Math.round(x.pos.z)).padStart(8) + ' ' +
    String(x.speed.toFixed(1)).padStart(6) + '  ' +
    String(Math.round(x.fuel / x.maxFuel * 100)).padStart(5) + '  ' + x.state);
});
const st = {};
rows.forEach(({ x }) => { st[x.state] = (st[x.state] || 0) + 1; });
console.log('\n状态分布: ' + JSON.stringify(st));
const over = rows.filter((r) => r.d > CONFIG.DIRECTOR.battlefieldRadius);
console.log('超出空域(' + CONFIG.DIRECTOR.battlefieldRadius + ' km)的舰数: ' + over.length);
console.log('\n弹药消耗: ' + JSON.stringify(s.stats.launches) + ' 发射 / ' + s.stats.hits + ' 命中 / 拦截 ' + s.stats.mIntercepted);
const stock = {};
s.ships.forEach((x) => { if (!x.alive) return; for (const k in x.stock) { stock[k] = (stock[k] || 0) + x.stock[k]; } });
console.log('存活舰剩余弹药: ' + JSON.stringify(stock));
