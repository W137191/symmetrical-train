/* 聚焦特写截图探针：验证舰船在近距离下是否"占满画面、装甲板/炮塔细节可见"。
 * 用法：node tools/closeup.js [宽度] [高度] [聚焦距离] */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const W = +(process.argv[2] || 1600);
const H = +(process.argv[3] || 900);
const R = +(process.argv[4] || 14);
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

// 本地静态服务器
const http = require('http');
const servePort = 8123;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/' ) p = '/index.html';
      const fp = path.join(ROOT, p);
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
      const ext = path.extname(fp);
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(servePort, '127.0.0.1', () => resolve(srv));
  });
}

const PORT = 9334;
const PROFILE = path.join(os.tmpdir(), 'qwen-closeup-' + Date.now());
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

(async () => {
  const srv = await startServer();
  const wsUrl = await getWs();
  sock = new WebSocket(wsUrl);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
  };

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, prm) => send(m, prm || {}, sessionId);

  await s('Network.enable');
  await s('Network.setCacheDisabled', { cacheDisabled: true });
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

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

  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/index.html?v=' + Date.now() });
  await new Promise((r) => setTimeout(r, 3500));

  // 暂停推演，选一艘长矛级主力舰并聚焦，返回诊断信息
  const r = await s('Runtime.evaluate', {
    expression: `(function(){
      document.getElementById('intro').classList.add('is-hidden');
      var demo = window.DEMO;
      demo.ui.paused = true;
      demo.renderer.introActive = false;
      demo.renderer.clearDynamic();
      demo.sim.reset();
      demo.renderer.render(demo.sim, 0.016);
      // 找一艘长矛级（capital）存活舰
      var ship = demo.sim.ships.find(function(x){ return x.alive && x.cls === '长矛级'; });
      if (!ship) ship = demo.sim.ships.find(function(x){ return x.alive; });
      // 强制设定聚焦距离并聚焦
      demo.renderer.radius = ${R};
      demo.renderer.radiusTarget = ${R};
      demo.renderer.focus(ship);
      demo.renderer.render(demo.sim, 0.016);
      // 诊断：舰船在屏幕上的投影尺寸（像素）
      var cam = demo.renderer.camera;
      var entry = demo.renderer.shipMeshes[ship.id];
      var pos = entry.group.position.clone();
      var dist = pos.distanceTo(cam.position);
      var fovRad = cam.fov * Math.PI / 180;
      var pxPerUnit = (cam.viewport && cam.viewport.height) || ${H};
      // 舰体长度换算屏幕像素：投影近似
      var vfov = 2 * Math.atan(Math.tan(fovRad/2));
      var halfH = dist * Math.tan(vfov/2);
      var worldLen = 7.0 * (CONFIG.CLASSES[ship.cls] ? CONFIG.CLASSES[ship.cls].size : 1);
      var screenH = worldLen / halfH * (${H}/2);
      return JSON.stringify({
        ship: ship.name, cls: ship.cls, size: CONFIG.CLASSES[ship.cls].size,
        worldLen: worldLen, dist: dist.toFixed(2),
        screenHeightPx: screenH.toFixed(0),
        camPos: cam.position.toArray().map(function(v){return v.toFixed(1);}),
        radius: demo.renderer.radius
      });
    })()`,
    returnByValue: true
  });
  console.log('[诊断]', r.result && r.result.value);

  await new Promise((res) => setTimeout(res, 800));
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  const outFile = path.join(OUT, '特写-' + R + '距离.png');
  fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
  console.log('[截图] ' + outFile);
  console.log('[运行错误] ' + (errs.length ? errs.slice(0, 12).join('\n---\n') : '无'));

  browser.kill('SIGKILL');
  fs.rmSync(PROFILE, { recursive: true, force: true });
  srv.close();
  process.exit(0);
})().catch((e) => { console.error('失败:', e.message); browser.kill('SIGKILL'); process.exit(1); });
