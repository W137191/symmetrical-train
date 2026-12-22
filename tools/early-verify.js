/* 草创纪元展页验证：CDP 加载每艘舰、检查网格数与报错、逐舰截图。
 * 用法：node tools/early-verify.js */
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
const servePort = 8125;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/early/index.html';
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

const PORT = 9336;
const PROFILE = path.join(os.tmpdir(), 'early-verify-' + Date.now());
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

  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/early/index.html?v=' + Date.now() });
  await new Promise((r) => setTimeout(r, 2500));

  const keys = ['forge', 'sable', 'hauler', 'spark'];
  for (const key of keys) {
    const r = await s('Runtime.evaluate', {
      expression: `(function(){
        var v = window.EARLY_VIEWER;
        if(!v) return JSON.stringify({error:'EARLY_VIEWER undefined'});
        v.loadShip('${key}');
        var meshes = 0, verts = 0;
        v.scene.traverse(function(o){ if(o.isMesh){ meshes++; verts += o.geometry.attributes.position.count; } });
        return JSON.stringify({ key:'${key}', name:document.getElementById('ship-name').textContent,
          meshes:meshes, verts:verts, code:document.getElementById('ship-code').textContent });
      })()`,
      returnByValue: true
    });
    console.log('[' + key + ']', r.result && r.result.value);
    await new Promise((res) => setTimeout(res, 700));
    const shot = await s('Page.captureScreenshot', { format: 'png' });
    const outFile = path.join(OUT, '早期-' + key + '.png');
    fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
  }
  console.log('[运行错误] ' + (errs.length ? errs.slice(0, 10).join('\n---\n') : '无'));

  browser.kill('SIGKILL');
  fs.rmSync(PROFILE, { recursive: true, force: true });
  srv.close();
  process.exit(0);
})().catch((e) => { console.error('失败:', e.message); browser.kill('SIGKILL'); process.exit(1); });
