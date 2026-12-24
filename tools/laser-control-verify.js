/* 光矛手控验证：启动现有游戏 → 开始战役 → 开启手控 → 对准敌舰 → 锁定并开火
 * 检查：锁定进度、旗舰主炮伤害、命中反馈、面板状态、零运行错误，并截图 shots/laser-control.png */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http');
const W = 1600, H = 900, ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots');
const exe = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器'); process.exit(2); }
const servePort = 8147;
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
const PORT = 9361, PROFILE = path.join(os.tmpdir(), 'lctl-' + Date.now());
const browser = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run',
  '--disable-gpu-sandbox', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
let seq = 0, sock; const pending = new Map();
function send(m, prm, sid) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    sock.send(JSON.stringify(sid ? { id, method: m, params: prm, sessionId: sid } : { id, method: m, params: prm }));
  });
}
async function getWs() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); return (await r.json()).webSocketDebuggerUrl; }
    catch (e) { await new Promise((r) => setTimeout(r, 300)); }
  }
  throw new Error('no ws');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => srv.listen(servePort, '127.0.0.1', r));
  sock = new WebSocket(await getWs());
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  const errors = [];
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception || {}).description);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value).join(' '));
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
    }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, prm) => send(m, prm || {}, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/index.html?v=' + Date.now() });
  await sleep(3500);

  const ev = async (expr) => {
    const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  // 启动游戏
  const boot = await ev(`(function(){
    document.getElementById('intro-btn').click();
    return JSON.stringify({demo: !!window.DEMO, base: window.DEMO && DEMO.sim.base.name, ships: window.DEMO && DEMO.sim.ships.length,
      red: window.DEMO && DEMO.sim.ships.filter(function(s){return s.side==='red';}).length});
  })()`);
  console.log('[启动]', boot);
  console.log('[调试]', await ev("JSON.stringify({intro:document.getElementById('intro').className, ctl:typeof window.LaserControl, dbg: LaserControl.__debug()})"));
  await sleep(800);

  // 开启手控
  console.log('[点击后]', await ev(`(function(){ document.getElementById('btn-laser').click(); return JSON.stringify({active:LaserControl.isActive(), clicks:window.__lcClicks||0, demoSeen:window.__lcDemo, cls:document.body.className, panelHidden:document.getElementById('laser-panel').classList.contains('hidden')}); })()`));
  await sleep(400);

  // 页面内自动把鼠标移到屏幕内最近的敌舰上
  await ev(`(function(){
    window.__laserAuto = setInterval(function(){
      var d=window.DEMO; if(!d||!window.LaserControl||!LaserControl.isActive()) return;
      var best=null,bd=1e9;
      d.sim.ships.forEach(function(s){
        if(!s.alive||s.side!=='red') return;
        var e=d.renderer.shipMeshes[s.id]; if(!e) return;
        var p=e.group.position.clone().project(d.renderer.camera);
        if(p.z>1) return;
        var x=(p.x*0.5+0.5)*innerWidth, y=(-p.y*0.5+0.5)*innerHeight;
        if(x<70||x>innerWidth-70||y<90||y>innerHeight-90) return;
        var dist=Math.hypot(x-innerWidth*0.5,y-innerHeight*0.45);
        if(dist<bd){bd=dist;best={x:x,y:y};}
      });
      if(best){
        window.__aim=best;
        var c=document.getElementById('laserfx');
        c.dispatchEvent(new PointerEvent('pointermove',{clientX:best.x,clientY:best.y,bubbles:true}));
        if(!window.__down){
          window.__down=true;
          c.dispatchEvent(new PointerEvent('pointerdown',{clientX:best.x,clientY:best.y,button:0,bubbles:true,cancelable:true}));
        }
      }
    }, 40);
    return 1;
  })()`);
  await sleep(5200);

  const snap = JSON.parse(await ev(`JSON.stringify({
    active: window.LaserControl && LaserControl.isActive(),
    bodyClass: document.body.className,
    panelVisible: !document.getElementById('laser-panel').classList.contains('hidden'),
    lockState: document.getElementById('laser-state').textContent,
    heatText: document.getElementById('laser-heat-val').textContent,
    beam: !!(window.DEMO && DEMO.sim.manualBeam),
    ctl: window.LaserControl ? LaserControl.snapshot() : null,
    laserDamage: window.DEMO ? Math.round(DEMO.sim.stats.laserDamage) : 0,
    redAlive: window.DEMO ? DEMO.sim.ships.filter(function(s){return s.alive&&s.side==='red';}).length : -1
  })`));
  console.log('[手控状态]', JSON.stringify(snap));

  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'laser-control.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'laser-control.png'));

  // 全部三座炮组被毁后，脊线光矛主炮仍应可用（独立于炮组）
  await ev(`(function(){ DEMO.sim.base.turrets.forEach(function(t){ t.alive=false; t.hull=0; }); return 1; })()`);
  let snap2 = null;
  for (let i = 0; i < 20; i++) {
    await sleep(300);
    snap2 = JSON.parse(await ev(`JSON.stringify({ state: document.getElementById('laser-state').textContent,
      beam: !!DEMO.sim.manualBeam, turrets: DEMO.sim.aliveTurrets().length, ctl: LaserControl.snapshot() })`));
    if (snap2.turrets === 0 && snap2.ctl.firing && snap2.beam) break;
  }
  console.log('[炮组全毁后]', JSON.stringify(snap2));

  // 1080×930 窄屏布局：时间条不溢出、按钮不竖排、手控面板不压住战局顶栏
  await s('Emulation.setDeviceMetricsOverride', { width: 1080, height: 930, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  const layout = JSON.parse(await ev(`JSON.stringify((function(){
    function r(id){ var e=document.getElementById(id); var b=e.getBoundingClientRect(); return {l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width,h:b.height}; }
    var tb=r('timebar'), bl=r('btn-laser'), bb=r('btn-bullet'), gm=r('gamebar'), lp=r('laser-panel'), hint=r('hint'), sk=r('skills');
    return { vw: innerWidth, vh: innerHeight, tb: tb, btnLaser: bl, btnBullet: bb,
      overflowX: tb.l < -1 || tb.r > innerWidth + 1,
      verticalLaser: bl.h > 40 || bl.w < 64, verticalBullet: bb.h > 40 || bb.w < 58,
      panelOverlapsGamebar: !(lp.t >= gm.b - 1 || lp.b <= gm.t + 1),
      hintOverlapsSkills: !(hint.b <= sk.t + 1 || hint.t >= sk.b - 1),
      skillsOverflowX: sk.l < -1 || sk.r > innerWidth + 1,
      skillsOverlapTimebar: !(sk.b <= tb.t + 1 || sk.t >= tb.b - 1) };
  })())`));
  console.log('[1080×930 布局]', JSON.stringify(layout));
  const shot2 = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'laser-control-1080.png'), Buffer.from(shot2.data, 'base64'));

  // 自动退出检查：推演结束应关闭手控
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  await ev(`(function(){ DEMO.sim.finished = true; return 1; })()`);
  await sleep(350);
  const autoExit = await ev(`JSON.stringify({ active: LaserControl.isActive(), beam: !!DEMO.sim.manualBeam, cls: document.body.className })`);
  await ev(`(function(){ DEMO.sim.finished = false; return 1; })()`);
  console.log('[自动退出]', autoExit);

  // 关闭手控并核对清理
  await ev(`(function(){ clearInterval(window.__laserAuto); window.__down=false;
    window.dispatchEvent(new PointerEvent('pointerup',{button:0,bubbles:true}));
    if (LaserControl.isActive()) document.getElementById('btn-laser').click(); return 1; })()`);
  await sleep(250);
  const after = JSON.parse(await ev(`JSON.stringify({ active: LaserControl.isActive(), bodyClass: document.body.className,
    panelHidden: document.getElementById('laser-panel').classList.contains('hidden'), beam: !!DEMO.sim.manualBeam })`));
  console.log('[关闭后]', JSON.stringify(after));

  const checks = [
    ['游戏正常启动并进入战役', JSON.parse(boot).demo === true],
    ['旗舰已替换基地', JSON.parse(boot).base.indexOf('旗舰') >= 0],
    ['手控模式开启', snap.active === true && snap.panelVisible === true],
    ['锁定并开始照射', snap.ctl && snap.ctl.lockId != null && snap.ctl.lock >= 0.99],
    ['主炮光束已产生', snap.beam === true],
    ['敌舰承受主炮伤害', snap.ctl && snap.ctl.damageDealt > 0],
    ['命中反馈已生成', snap.ctl && snap.ctl.fx.sparks > 0 && snap.ctl.fx.texts >= 0],
    ['炮组全毁后光矛主炮仍可用', snap2.turrets === 0 && snap2.beam === true && snap2.ctl.firing === true && snap2.ctl.damageDealt > snap.ctl.damageDealt],
    ['1080 宽度时间条不溢出、按钮不竖排', layout.overflowX === false && layout.verticalLaser === false && layout.verticalBullet === false],
    ['手控面板不遮挡战局顶栏、提示不与技能栏重叠', layout.panelOverlapsGamebar === false && layout.hintOverlapsSkills === false],
    ['1080 宽度技能栏不溢出、不压时间条', layout.skillsOverflowX === false && layout.skillsOverlapTimebar === false],
    ['推演结束自动退出手控', JSON.parse(autoExit).active === false && JSON.parse(autoExit).beam === false],
    ['关闭后清理光束与面板', after.active === false && after.panelHidden === true && after.beam === false],
    ['零运行错误', errors.length === 0]
  ];
  console.log('\n[验收]');
  let fail = 0;
  checks.forEach((c) => { if (!c[1]) fail++; console.log('  ' + (c[1] ? 'PASS' : 'FAIL') + '  ' + c[0]); });
  if (errors.length) console.log('[错误]', errors.slice(0, 3).join(' | '));

  srv.close(); browser.kill('SIGKILL');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); srv.close(); browser.kill('SIGKILL'); process.exit(1); });
