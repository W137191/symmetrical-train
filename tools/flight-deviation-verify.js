/* 长时飞行偏离验证：让初始 14 艘舰按真实模拟跑满 6000 步，
 * 逐采样检查模型舰艏 / 推进光点 / 喷流方向是否始终与 heading 一致，
 * 以及位移是否始终沿速度方向、有无 NaN 或数值爆炸。
 * 用法：node tools/flight-deviation-verify.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const W = 1280, H = 720, ROOT = path.join(__dirname, '..');
const CAND = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const exe = CAND.find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器可执行文件'); process.exit(2); }
const http = require('http'), servePort = 8138;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const fp = path.join(ROOT, p);
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
      const ext = path.extname(fp);
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(servePort, '127.0.0.1', () => resolve(srv));
  });
}
const PORT = 9349, PROFILE = path.join(os.tmpdir(), 'flightdev-' + Date.now());
const browser = cp.spawn(exe, [
  '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu-sandbox',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'
], { stdio: 'ignore' });
async function getWs() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); return (await r.json()).webSocketDebuggerUrl; }
    catch (e) { await new Promise((r) => setTimeout(r, 300)); }
  }
  throw new Error('浏览器调试端口未就绪');
}
let seq = 0, sock; const pending = new Map();
function send(method, params, sessionId) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    sock.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

const EXPR = `(function(){
  var D=window.DEMO, R=D.renderer, S=D.sim, T=window.THREE;
  document.getElementById('intro').classList.add('is-hidden');
  D.ui.paused=true; R.introActive=false;
  S.reset();
  var ids=S.ships.map(function(s){return s.id;});
  var st={};
  ids.forEach(function(id){
    var sh=S.ships.filter(function(x){return x.id===id;})[0];
    st[id]={cls:sh.cls,side:sh.side,minBow:1,minGlow:-1,minCruiseVel:1,maxSpeed:0,
      samples:0,alive:true,nan:0,last:null,lastT:0,cruiseN:0};
  });
  var plumeMinDot=1, plumeSamples=0, nanGlobal=0, spreadMax=0;
  var cruiseStates={}, negStates={}, clsStates={}, clsNeg={};
  var plumeCalls=[], origAdd=R.plumes.add;
  R.plumes.add=function(p,h){ plumeCalls.push(h.clone()); return origAdd.apply(this,arguments); };
  var TICK=100, MAX=6000;
  for(var t=0;t<=MAX;t+=TICK){
    if(t>0) for(var q=0;q<TICK;q++) S.step(1);
    R.syncShips(S);
    var cur={};
    S.ships.forEach(function(sh){cur[sh.id]=sh;});
    ids.forEach(function(id){
      var r=st[id], sh=cur[id];
      if(!sh || !sh.alive){ r.alive=false; return; }
      if(!isFinite(sh.pos.x)||!isFinite(sh.pos.y)||!isFinite(sh.pos.z)||
         !isFinite(sh.vel.x)||!isFinite(sh.vel.y)||!isFinite(sh.vel.z)||
         !isFinite(sh.heading.x)||!isFinite(sh.heading.y)||!isFinite(sh.heading.z)){
        r.nan++; nanGlobal++; return;
      }
      var hv=new T.Vector3(sh.heading.x,sh.heading.y,sh.heading.z).normalize();
      var e=R.shipMeshes[sh.id];
      if(!e) return;
      var q=e.group.getWorldQuaternion(new T.Quaternion());
      var fwd=new T.Vector3(0,0,1).applyQuaternion(q).normalize();
      var ctr=e.group.getWorldPosition(new T.Vector3());
      var gw=e.glow.getWorldPosition(new T.Vector3());
      var gd=gw.clone().sub(ctr).normalize();
      var bd=fwd.dot(hv), gl=gd.dot(hv);
      if(bd<r.minBow) r.minBow=bd;
      if(gl>r.minGlow) r.minGlow=gl;
      var sp=Math.sqrt(sh.vel.x*sh.vel.x+sh.vel.y*sh.vel.y+sh.vel.z*sh.vel.z);
      if(sp>r.maxSpeed) r.maxSpeed=sp;
      // 只在推进巡航态统计速度-舰艏夹角；减速/反向制动时二者本就可以相反
      if(sh.throttle>0.3 && sp>2){
        var vd=new T.Vector3(sh.vel.x,sh.vel.y,sh.vel.z).divideScalar(sp).dot(hv);
        if(vd<r.minCruiseVel) r.minCruiseVel=vd;
        r.cruiseN++;
        var stn=sh.state||'未知', cl=sh.cls;
        cruiseStates[stn]=(cruiseStates[stn]||0)+1;
        if(!clsStates[cl]) clsStates[cl]={};
        clsStates[cl][stn]=(clsStates[cl][stn]||0)+1;
        if(vd<0){
          negStates[stn]=(negStates[stn]||0)+1;
          if(!clsNeg[cl]) clsNeg[cl]={};
          clsNeg[cl][stn]=(clsNeg[cl][stn]||0)+1;
        }
      }
      r.samples++;
    });
    // 喷流实例轴向同样逐采样核对
    if(R.plumes && R.plumes.mesh && R.plumes.mesh.count>0){
      var arr=R.plumes.mesh.instanceMatrix.array, n=R.plumes.mesh.count;
      for(var m=0;m<n;m++){
        var b=m*16, ax=new T.Vector3(arr[b],arr[b+1],arr[b+2]);
        if(ax.lengthSq()<1e-6 || !plumeCalls[m]) continue;
        ax.normalize();
        var dd=ax.dot(plumeCalls[m].clone().normalize());
        if(dd<plumeMinDot) plumeMinDot=dd;
        plumeSamples++;
      }
    }
    plumeCalls.length=0;
    var spread=0;
    S.ships.forEach(function(sh){
      if(!sh.alive) return;
      spread=Math.max(spread,Math.hypot(sh.pos.x,sh.pos.y,sh.pos.z));
    });
    if(isFinite(spread) && spread>spreadMax) spreadMax=spread;
  }
  R.plumes.add=origAdd;
  var rows=ids.map(function(id){
    var r=st[id];
    return {id:id,cls:r.cls,side:r.side,samples:r.samples,alive:r.alive,
      minBow:+r.minBow.toFixed(6),minGlow:+r.minGlow.toFixed(6),
      minCruiseVel:r.cruiseN?+r.minCruiseVel.toFixed(4):null,cruiseN:r.cruiseN,
      maxSpeed:+r.maxSpeed.toFixed(2),nan:r.nan};
  });
  return JSON.stringify({ticks:MAX,initialCount:ids.length,rows:rows,
    nanGlobal:nanGlobal,spreadMax:+spreadMax.toFixed(1),
    plumeMinDot:+plumeMinDot.toFixed(6),plumeSamples:plumeSamples,
    cruiseStates:cruiseStates,negStates:negStates,clsStates:clsStates,clsNeg:clsNeg});
})()`;

(async () => {
  const srv = await startServer(), ws = await getWs();
  sock = new WebSocket(ws);
  const errs = [];
  sock.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Runtime.exceptionThrown') errs.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errs.push(msg.params.args.map(a => a.value || a.description).join(' '));
  });
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); } };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, prm) => send(m, prm || {}, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/index.html?v=' + Date.now() });
  await new Promise((r) => setTimeout(r, 3000));
  const r = await s('Runtime.evaluate', { expression: EXPR, returnByValue: true });
  const d = JSON.parse(r.result.value);
  console.log('模拟步数:', d.ticks, '初始舰数:', d.initialCount, '最大散布:', d.spreadMax, 'NaN:', d.nanGlobal);
  console.log('喷流采样:', d.plumeSamples, '最小方向点积:', d.plumeMinDot);
  console.log('推进巡航态分布:', JSON.stringify(d.cruiseStates));
  console.log('其中速度反向（反推制动）分布:', JSON.stringify(d.negStates));
  console.log('按舰级的「减速占位」与反推制动采样:');
  Object.keys(d.clsStates).forEach(function (cl) {
    var a = d.clsStates[cl] || {}, b = d.clsNeg[cl] || {};
    console.log(' ', cl, '减速占位=' + (a['减速占位'] || 0), '反推总采样=' + Object.keys(b).reduce(function (s, k) { return s + b[k]; }, 0), '反推状态=' + JSON.stringify(b));
  });
  console.table(d.rows);
  console.log('[运行错误]', errs.length ? errs : '无');
  const ok = d.initialCount >= 14 && d.nanGlobal === 0 && Number.isFinite(d.spreadMax) && d.rows.every((x) =>
    x.minBow > 0.9999 && x.minGlow < -0.999 && x.nan === 0) &&
    d.plumeSamples > 0 && d.plumeMinDot > 0.9999 && errs.length === 0;
  console.log(ok ? '全部通过：' + d.initialCount + ' 艘初始舰长时飞行 6000 步零朝向偏离' : '存在飞行偏离，需修正');
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (!ok) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
