/* 拍 T+00:26:09（与用户截图同一时刻）的实战画面，目视核对顺航向反推与防重叠。
 * 用法：node tools/maneuver-shot.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const W = 1600, H = 900, ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots');
const exe = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器'); process.exit(2); }
const http = require('http'), servePort = 8141;
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
  res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
const PORT = 9352, PROFILE = path.join(os.tmpdir(), 'mshot-' + Date.now());
const browser = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
let seq = 0, sock; const pending = new Map();
function send(m, prm, sid) { return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); sock.send(JSON.stringify(sid ? { id, method: m, params: prm, sessionId: sid } : { id, method: m, params: prm })); }); }
async function getWs() { for (let i = 0; i < 60; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); return (await r.json()).webSocketDebuggerUrl; } catch (e) { await new Promise((r) => setTimeout(r, 300)); } } throw new Error('no ws'); }
const EXPR = `(function(){
  var D=window.DEMO, R=D.renderer, S=D.sim;
  document.getElementById('intro').style.display='none';
  D.game.startCampaign();
  D.ui.paused=true; R.introActive=false;
  for(var i=0;i<1569;i++) S.step(1);
  D.game.render(true);
  for(var k=0;k<8;k++){ R.render(S,0.016); D.ui.update(S,0,60,1); }
  return JSON.stringify({time:S.time,hash:(((S.seed>>>0)^(Math.floor(S.time)*2654435761))>>>0).toString(16).padStart(8,'0'),turrets:S.aliveTurrets().length});
})()`;
(async () => {
  await new Promise((r) => srv.listen(servePort, '127.0.0.1', r));
  sock = new WebSocket(await getWs());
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
  console.log('[状态]', r.result.value);
  await new Promise((r) => setTimeout(r, 400));
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'maneuver-fixed.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'maneuver-fixed.png'));
  srv.close(); browser.kill('SIGKILL');
})().catch((e) => { console.error(e); srv.close(); browser.kill('SIGKILL'); process.exit(1); });
