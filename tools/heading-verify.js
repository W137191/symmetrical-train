/* 朝向数值验证：确认舰艏世界方向 = heading，推进光点 / 喷流实例位于 -heading（舰艉）。
 * 用法：node tools/heading-verify.js */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const W = 1280, H = 720;
const ROOT = path.join(__dirname, '..');
const CAND = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const exe = CAND.find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器可执行文件'); process.exit(2); }

const http = require('http');
const servePort = 8130;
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

const PORT = 9341;
const PROFILE = path.join(os.tmpdir(), 'heading-' + Date.now());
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
  var D=window.DEMO, R=D.renderer, S=D.sim, T=window.THREE;
  document.getElementById('intro').classList.add('is-hidden');
  D.ui.paused=true; R.introActive=false;
  S.reset();
  for(var i=0;i<2500;i++) S.step(1);
  R.camTarget.set(-24,0,0); R.radius=235; R.autoCam=false; R.snapCamera();
  for(var k=0;k<4;k++) R.render(S,0.016);

  // 记录一帧 plumes.add 的调用参数，用于和实例矩阵比对
  var calls=[];
  var orig=R.plumes.add;
  R.plumes.add=function(p,heading,len,rad,thr,seed,side,minPx){
    calls.push({p:p.clone(),h:heading.clone()});
    return orig.apply(this,arguments);
  };
  R.render(S,0.016);
  R.plumes.add=orig;

  var rows=[];
  for(var j=0;j<S.ships.length;j++){
    var sh=S.ships[j];
    if(!sh.alive || sh.throttle<=0.01) continue;
    var e=R.shipMeshes[sh.id];
    if(!e) continue;
    var hv=new T.Vector3(sh.heading.x,sh.heading.y,sh.heading.z).normalize();
    var q=e.group.getWorldQuaternion(new T.Quaternion());
    var fwd=new T.Vector3(0,0,1).applyQuaternion(q).normalize();
    var ctr=e.group.getWorldPosition(new T.Vector3());
    var gw=e.glow.getWorldPosition(new T.Vector3());
    var gd=gw.clone().sub(ctr).normalize();
    rows.push({
      id:sh.id, side:sh.side, thr:+sh.throttle.toFixed(3),
      bowDot:+fwd.dot(hv).toFixed(6),
      glowDot:+gd.dot(hv).toFixed(6)
    });
  }

  // 内层模型轴补偿：inner(+X 舰艏) 经 -90° 应指向 wrapper 的 +Z
  var sample=R.shipMeshes[S.ships[0].id];
  var inner=sample.group.children[0];
  var modelBow=new T.Vector3(1,0,0).applyEuler(inner.rotation).normalize();
  var innerBowDot=+modelBow.dot(new T.Vector3(0,0,1)).toFixed(6);

  // 喷流实例：本地 +X 变换后应 ≈ heading，平移应与传入的 tail 一致
  var jets=[];
  var arr=R.plumes.mesh.instanceMatrix.array;
  var n=R.plumes.mesh.count;
  for(var m=0;m<n;m++){
    var b=m*16;
    var ax=new T.Vector3(arr[b],arr[b+1],arr[b+2]);
    var al=ax.length();
    ax.normalize();
    var rec=calls[m];
    if(!rec){jets.push({err:'无调用记录'});continue;}
    var tail=new T.Vector3(arr[b+12],arr[b+13],arr[b+14]);
    var pErr=+tail.distanceTo(rec.p).toFixed(4);
    jets.push({dirDot:+ax.dot(rec.h).toFixed(6), posErr:pErr, len:+al.toFixed(2)});
  }
  return JSON.stringify({rows:rows, innerBowDot:innerBowDot, jets:jets, calls:calls.length, plumeCount:n});
})()`;

(async () => {
  const srv = await startServer();
  const wsUrl = await getWs();
  sock = new WebSocket(wsUrl);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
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
  const d = JSON.parse(r.result.value);
  console.log('内层模型轴补偿（模型 +X 舰艏 → wrapper +Z），点积应 = 1 :', d.innerBowDot);
  console.log('plumes.add 调用 / 实例数:', d.calls, '/', d.plumeCount);
  console.table(d.rows);
  console.table(d.jets.slice(0, 12));
  const bowOk = d.rows.length > 0 && d.rows.every((x) => x.bowDot > 0.9999);
  const glowOk = d.rows.length > 0 && d.rows.every((x) => x.glowDot < -0.99);
  const jetOk = d.jets.length > 0 && d.jets.every((x) => x.dirDot > 0.9999 && x.posErr < 0.01);
  const innerOk = Math.abs(d.innerBowDot - 1) < 1e-4;
  console.log('[判定]', JSON.stringify({ innerOk, bowOk, glowOk, jetOk }));
  console.log(innerOk && bowOk && glowOk && jetOk
    ? '全部通过：模型舰艏 / 世界朝向 / 推进光点 / 喷流方向一致'
    : '存在朝向不一致，需修正');
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
