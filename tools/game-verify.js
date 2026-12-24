/* 游戏玩法验证：开场进入战役、指挥点、4 个技能、全舰指令、击毁奖励、胜负评级与关卡推进。
 * 用法：node tools/game-verify.js */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const W = 1600, H = 900;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CAND = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const exe = CAND.find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器可执行文件'); process.exit(2); }

const http = require('http');
const servePort = 8132;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const fp = path.join(ROOT, p);
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
      const ext = path.extname(fp);
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(servePort, '127.0.0.1', () => resolve(srv));
  });
}

const PORT = 9343;
const PROFILE = path.join(os.tmpdir(), 'game-' + Date.now());
const browser = cp.spawn(exe, [
  '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu-sandbox',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/json/version');
      return (await r.json()).webSocketDebuggerUrl;
    } catch (e) { await new Promise((r) => setTimeout(r, 300)); }
  }
  throw new Error('浏览器调试端口未就绪');
}

let seq = 0, sock;
const pending = new Map();
function send(method, params, sessionId) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    sock.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

const EXPR = `(function(){
  var D=window.DEMO, G=D.game, S=D.sim, U=D.ui;
  var r={};
  document.getElementById('intro-btn').click();
  r.open = { active:G.active, level:G.levelIndex, cp:G.cp,
    bar:!!document.getElementById('gamebar').textContent.trim(),
    skillBtns:document.querySelectorAll('#skills [data-skill]').length,
    orderBtns:document.querySelectorAll('#skills [data-order]').length };

  // 预热探测，让过载齐射有可锁定敌舰
  S.detectMap = S.detectMap || {};
  S.ships.forEach(function(b){
    if(b.side!=='blue') return;
    S.ships.forEach(function(f){ if(f.side==='red') S.detectMap[b.id+'>'+f.id]=999; });
  });

  // 新武器获取与装备：军械补给为全舰队配发 EM-1
  G.cp=100; G.cd={};
  var empSum=function(){ return S.ships.filter(function(s){return s.alive&&s.side==='blue';}).reduce(function(n,s){return n+(s.stock['EMP-1']||0);},0); };
  var emp0=empSum();
  var okA=G.useSkill('armory');
  var lsUp=S.ships.filter(function(s){return s.alive&&s.side==='blue'&&s.laserSpecKey==='LS-1';});
  r.armory = { ok:okA, added:empSum()-emp0, cd:G.cd.armory>0,
    laserUp:lsUp.length, laserName:lsUp.length?lsUp[0].laserName:'',
    laserGw:lsUp.length?lsUp[0].laser.powerGW:0,
    log:S.events.some(function(e){return e.text.indexOf('军械补给')>=0;}) };

  G.cp=100; G.cd={};
  var m0=S.missiles.length, heat0=S.ships.filter(function(s){return s.alive&&s.side==='blue';})[0].heat;
  var okO=G.useSkill('overload');
  r.overload = { ok:okO, cp:G.cp, cd:G.cd.overload>0,
    missiles:S.missiles.length-m0, empMissiles:S.missiles.filter(function(m){return m.type==='EMP-1';}).length,
    log:S.events.some(function(e){return e.text.indexOf('过载齐射')>=0;}) };
  r.overloadCdBlocks = G.useSkill('overload')===false;

  G.cp=100; G.cd={};
  var okOrd=G.orderAll('HOLD');
  var blues=S.ships.filter(function(s){return s.alive&&s.side==='blue';});
  r.order = { ok:okOrd, allHold:blues.every(function(s){return s.order==='HOLD';}), cd:G.orderCd>0 };

  G.cp=100; G.cd={};
  var n0=blues.length;
  var okR=G.useSkill('reinforce');
  r.reinforce = { ok:okR, added:S.ships.filter(function(s){return s.alive&&s.side==='blue';}).length-n0 };

  G.cp=100; G.cd={};
  var hurt=S.ships.filter(function(s){return s.alive&&s.side==='blue';})[0];
  hurt.hull=100; hurt.heat=80; hurt.radHp=0.3;
  var okRep=G.useSkill('repair');
  r.repair = { ok:okRep, hull:hurt.hull>100, heatReduced:hurt.heat<80, radRestored:hurt.radHp>0.3 };

  G.cp=100; G.cd={};
  var red=S.ships.find(function(s){return s.alive&&s.side==='red';});
  S.launchMissile(red, S.base, 'SR-1');
  var d0=S.decoys.length;
  var okJ=G.useSkill('jam');
  r.jam = { ok:okJ, decoys:S.decoys.length-d0 };

  G.cp=10;
  G.onStep(1.0);
  r.cpRegen = G.cp>10;
  r.killRewardStat = G.stats.kills;

  S.finish('联盟获胜：劫掠编队全灭');
  G.onStep(0.016);
  var grade=document.querySelector('#game-end-extra .ge-grade');
  r.finish = { grade:grade?grade.textContent:'', nextBtn:!!document.getElementById('game-next'),
    extraVisible:!document.getElementById('game-end-extra').classList.contains('hidden') };
  document.getElementById('game-next').click();
  r.next = { level:G.levelIndex, active:G.active, cp:G.cp, redCount:S.ships.filter(function(s){return s.alive&&s.side==='red';}).length };
  return JSON.stringify(r);
})()`;

(async () => {
  const srv = await startServer();
  const wsUrl = await getWs();
  sock = new WebSocket(wsUrl);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  const errs = [];
  sock.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errs.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errs.push(msg.params.args.map((a) => a.value || a.description || a.type).join(' '));
    }
  });
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
    }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, prm) => send(m, prm || {}, sessionId);
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/index.html?v=' + Date.now() });
  await new Promise((r) => setTimeout(r, 3000));

  const r = await s('Runtime.evaluate', { expression: EXPR, returnByValue: true });
  if (r.exceptionDetails) console.log('[页面异常]', JSON.stringify(r.exceptionDetails, null, 2));
  if (errs.length) console.log('[运行错误]', errs);
  if (!r.result || r.result.value == null) { console.log('[原始结果]', JSON.stringify(r)); try { srv.close(); } catch (_) {} browser.kill('SIGKILL'); process.exit(1); }
  const d = JSON.parse(r.result.value);
  console.log(JSON.stringify(d, null, 2));

  const checks = [
    ['开场进入战役', d.open.active && d.open.level === 0 && d.open.cp === 55],
    ['游戏 HUD 就位', d.open.bar && d.open.skillBtns === 5 && d.open.orderBtns === 4],
    ['军械补给获取并装备 EM-1', d.armory.ok && d.armory.added === 10 && d.armory.cd && d.armory.log],
    ['军械补给换装 LS-1 激光炮（7 艘作战舰）', d.armory.laserUp === 7 && d.armory.laserName.indexOf('LS-1') >= 0 && d.armory.laserGw === 12],
    ['过载齐射生效（优先发射 EM-1）', d.overload.ok && d.overload.missiles > 0 && d.overload.empMissiles > 0 && d.overload.cd && d.overload.log],
    ['技能冷却拦截', d.overloadCdBlocks],
    ['全舰指令生效', d.order.ok && d.order.allHold && d.order.cd],
    ['呼叫增援 +2 舰', d.reinforce.ok && d.reinforce.added === 2],
    ['紧急修复生效', d.repair.ok && d.repair.hull && d.repair.heatReduced && d.repair.radRestored],
    ['电子干扰 +3 诱饵', d.jam.ok && d.jam.decoys === 3],
    ['指挥点随时间恢复', d.cpRegen],
    ['胜利评级与下一关按钮', /^[SAB]$/.test(d.finish.grade) && d.finish.nextBtn && d.finish.extraVisible],
    ['进入第 2 关并追加兵力', d.next.level === 1 && d.next.active && d.next.cp === 65 && d.next.redCount > 14],
    ['零运行错误', errs.length === 0]
  ];
  let fail = 0;
  checks.forEach(([name, ok]) => { console.log((ok ? '  PASS  ' : '  FAIL  ') + name); if (!ok) fail++; });
  if (errs.length) console.log('[错误]', errs);

  await new Promise((r) => setTimeout(r, 800));
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'game-play.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'game-play.png'));
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
