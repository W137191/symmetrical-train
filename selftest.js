/* 无头自测脚本：node selftest.js —— 不写入项目运行时，仅验证判定链与整局不变量
   依赖：仅 Node 内置模块，无外部库 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Date: Date, Math: Math, window: {} };
ctx.window = ctx;
vm.createContext(ctx);
['js/data.js', 'js/engine.js', 'js/game.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
});
const SN = ctx.SN, E = SN.engine, G = SN.game;

function assert(cond, msg) { if (!cond) throw new Error('断言失败：' + msg); }
let pass = 0;
function ok(msg) { pass++; console.log('  ✓ ' + msg); }

console.log('== 1. 掷骰与几何 ==');
const rng = E.makeRng(12345);
let seen = {};
for (let i = 0; i < 6000; i++) { const r = E.roll2d6(rng); assert(r.sum >= 2 && r.sum <= 12, '2d6范围'); seen[r.sum] = 1; }
assert(Object.keys(seen).length === 11, '2..12全覆盖');
ok('2d6 分布覆盖 2..12');
assert(Math.round(E.bearing(0,0,0,100)) === 0, '正北=0');
assert(Math.round(E.bearing(0,0,100,0)) === 90, '正东=90');
assert(Math.round(E.bearing(0,0,0,-100)) === 180, '正南=180');
assert(Math.round(E.bearing(0,0,-100,0)) === 270, '正西=270');
ok('方位几何正确（北0/东90/南180/西270）');
const adv = E.advance({x:0,y:0}, 90, 10, 60);
assert(adv.x > 30 && Math.abs(adv.y) < 0.01, '向东推进');
ok('航向推进几何正确');

console.log('== 2. 火控命中链 ==');
function mkRng(){ let a=999; return function(){ a=(a*1664525+1013904223)>>>0; return a/4294967296; }; }
const hi = E.fireSolution({rng:mkRng(),fcBonus:2,visual:true,searchlight:true,illum:true,
  formation:'crossT',fireMode:'salvo',range:3000,ownEvasive:false,targetEvasive:false,fcDamaged:false,targetLight:false});
const lo = E.fireSolution({rng:mkRng(),fcBonus:-2,visual:false,searchlight:false,illum:false,
  formation:'circle',fireMode:'ranging',range:12000,ownEvasive:true,targetEvasive:true,fcDamaged:true,targetLight:false});
assert(hi.total > lo.total, '探照灯+丁字头应高于纯雷达远距');
ok('火控修正方向正确：探照灯/丁字/近距提升，雷达/远距/规避下降');
let hitCnt=0;
for(let i=0;i<500;i++){ const s=E.fireSolution({rng:mkRng(),fcBonus:99,visual:true,searchlight:true,
  illum:true,formation:'crossT',fireMode:'salvo',range:1000,ownEvasive:false,targetEvasive:false,fcDamaged:false,targetLight:false});
  if(s.result==='hit') hitCnt++; }
assert(hitCnt===500, '极高修正必命中');
ok('命中阈值判定正确');

console.log('== 3. 穿透表 ==');
const pen = E.penetration({rng:mkRng(),caliber:203,range:3000});
assert(SN.DAMAGE_TABLE[pen.key], '穿透结果映射到战损');
ok('穿透判定映射到战损条目：' + pen.key);

console.log('== 4. 鱼雷解算 ==');
const tGood = E.torpedoSolution({rng:mkRng(),torpBonus:4,leadMatch:true,range:4000,targetEvasive:false,targetSpeed:15,night:true});
const tBad = E.torpedoSolution({rng:mkRng(),torpBonus:0,leadMatch:false,range:8500,targetEvasive:true,targetSpeed:25,night:true});
assert(tGood.total > tBad.total, '预判正确应高于偏差');
ok('九三式预判航向修正正确');

console.log('== 5. 建局与整局模拟（4舰 × 2策略）==');
['chokai','kako','yubari','yunagi'].forEach(function (id) {
  [0,1].forEach(function (mode) {
    const st = G.newGame(id);
    st._rng = E.makeRng(20260809 + id.length * 7 + mode);
    let turns = 0;
    while (st.phase !== 'over' && turns < 45) {
      const enemies = G.aliveEnemies(st);
      // 选最近敌舰为目标
      let tgt = null, bd = Infinity;
      enemies.forEach(function (e) {
        const d = E.distance(st.own.x, st.own.y, e.x, e.y);
        if (d < bd) { bd = d; tgt = e; }
      });
      const range = bd;
      const o = G.defaultOrders(st);
      o.targetId = tgt ? tgt.id : null;
      // 转向接敌：把舵令指向目标方位与当前航向之差
      if (tgt) {
        const brg = E.bearing(st.own.x, st.own.y, tgt.x, tgt.y);
        const diff = ((brg - st.own.heading + 540) % 360) - 180;
        o.rudder = Math.max(-30, Math.min(30, Math.round(diff)));
      }
      o.throttle = 'full';
      // mode 0：隐蔽鱼雷流（静默接近，抵近雷击，极少开炮）
      // mode 1：炮战流（抵近后开灯齐射）
      if (mode === 0) {
        o.search = 'silent';
        o.torp = (range < 8000) ? 'fire' : 'none';
        o.lead = tgt ? G.expectedLead(E.bearing(st.own.x, st.own.y, tgt.x, tgt.y), tgt.heading) : 'straight';
        o.fire = (range < 3500 && turns % 3 === 0) ? 'salvo' : 'none';
        o.evade = range < 5000;
      } else {
        o.search = (range < 6000) ? 'light' : 'silent';
        o.torp = (range < 8000 && turns % 2 === 1) ? 'fire' : 'none';
        o.lead = tgt ? G.expectedLead(E.bearing(st.own.x, st.own.y, tgt.x, tgt.y), tgt.heading) : 'straight';
        o.fire = (range < 10000) ? 'salvo' : 'none';
        o.evade = false;
      }
      o.formation = 'column';
      G.issueOrders(st, o);
      G.resolveTurn(st);
      assert(Number.isFinite(st.own.x) && Number.isFinite(st.own.y), '本舰坐标有限');
      assert(Number.isFinite(st.own.struct), '结构完整度有效');
      st.enemies.forEach(function(e){ assert(Number.isFinite(e.x) && Number.isFinite(e.y), '敌舰坐标有限'); });
      st.torps.forEach(function(t){ assert(Number.isFinite(t.x) && Number.isFinite(t.y), '鱼雷坐标有限'); });
      turns++;
    }
    assert(st.phase === 'over', '整局可终止：' + id + '/' + mode);
    assert(st.logs.length > 0, '战报非空');
    assert(!st.logs.some(function(l){ return /HP|血量|生命值/.test(l.text); }), '战报无HP字样');
    ok(id + ' ' + (mode?'规避全速':'常规') + ' → ' + st.result + '（' + turns + '回合，击沉' + st.kills + '）');
  });
});

console.log('== 6. 僚舰序列 ==');
const sa = G.newGame('chokai');
assert(sa.allies && sa.allies.length === 7, '鸟海为旗舰时有7艘僚舰');
assert(sa.allies.every(function(a){ return a.alive && a.struct > 0; }), '僚舰初始存活');
assert(!sa.allies.some(function(a){ return a.id === 'chokai'; }), '玩家座舰不作为僚舰');
const sy = G.newGame('yubari');
assert(!sy.allies.some(function(a){ return a.id === 'yubari'; }), '选夕张时夕张不作为僚舰');
assert(sy.allies.some(function(a){ return a.id === 'chokai'; }), '选夕张时鸟海成为僚舰');
// 僚舰确实参战：跑数回合后战报应出现僚舰开火/雷击记录
sa._rng = E.makeRng(777);
for (let i=0;i<8 && sa.phase!=='over';i++){
  const o = G.defaultOrders(sa);
  const en = G.aliveEnemies(sa)[0];
  if (en) {
    o.targetId = en.id;
    o.rudder = Math.max(-30,Math.min(30,Math.round(((E.bearing(sa.own.x,sa.own.y,en.x,en.y)-sa.own.heading+540)%360)-180)));
    o.throttle = 'full'; o.search = 'light'; o.fire = 'salvo';
  }
  G.issueOrders(sa, o); G.resolveTurn(sa);
}
assert(sa.logs.some(function(l){ return l.tag === 'ally' || l.tag === 'allygun' || l.tag === 'allytorp'; }),
       '僚舰参与战报');
ok('僚舰序列：7艘存活、座舰去重、战报中有僚舰行动');

console.log('== 7. 快照与判定边界 ==');
const st2 = G.newGame('chokai');
G.issueOrders(st2, G.defaultOrders(st2));
const snap = G.snapshot(st2);
assert(snap.clock === '01:35', '初始时钟01:35');
assert(snap.visibility === '极暗', '初始能见度极暗');
assert(snap.statusTxt === '雷达接触', '初始敌情为雷达接触');
assert(snap.countTxt.indexOf('未知') >= 0, '初始数量未知');
ok('初始态势面板符合规格：01:35/极暗/雷达接触/数量未知');

console.log('\n全部通过：' + pass + ' 项断言组通过。');
