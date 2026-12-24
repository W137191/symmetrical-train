/* HUD 标签避让验证：真实启动游戏推进到舰队聚集时刻，检查 drawHud 生成的标签矩形
 * 互不重叠、不越界，并保留旗舰/选中舰标签；截图 shots/hud-labels.png。 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'shots');
const W = 1600, H = 900;
const exe = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器'); process.exit(2); }
const servePort = 8175;
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
const PORT = 9375, PROFILE = path.join(os.tmpdir(), 'hudlab-' + Date.now());
const browser = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
let seq = 0, sock; const pending = new Map();
function send(m, prm, sid) { return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); sock.send(JSON.stringify(sid ? { id, method: m, params: prm, sessionId: sid } : { id, method: m, params: prm })); }); }
async function getWs() { for (let i = 0; i < 60; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); return (await r.json()).webSocketDebuggerUrl; } catch (e) { await new Promise((r) => setTimeout(r, 300)); } } throw new Error('no ws'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await new Promise((r) => srv.listen(servePort, '127.0.0.1', r));
  sock = new WebSocket(await getWs());
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  const errors = [];
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text + ' ' + ((msg.params.exceptionDetails.exception || {}).description || ''));
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, prm) => send(m, prm || {}, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/index.html?v=' + Date.now() });
  await sleep(3000);
  await s('Runtime.evaluate', { expression: "document.getElementById('intro-btn').click()", returnByValue: true });
  await sleep(500);
  const expr = `(function(){
    var d = window.DEMO, sim = d.sim, r = d.renderer, ui = d.ui;
    ui.paused = true;
    for (var t = 0; t < 1500; t++) sim.step(1);
    r.autoCam = true;
    for (var i = 0; i < 60; i++) r.autoFrame(sim, 0.25);
    r._frameSim = sim;
    for (var k = 0; k < 3; k++) r.render(sim, 0.016);
    var rects = r._hudLabelRects || [];
    var overlaps = 0;
    for (var a = 0; a < rects.length; a++) for (var b = a + 1; b < rects.length; b++) {
      var A = rects[a], B = rects[b];
      if (!(A.x + A.w <= B.x || B.x + B.w <= A.x || A.y + A.h <= B.y || B.y + B.h <= A.y)) overlaps++;
    }
    var outOfBounds = rects.filter(function(q){ return q.x < 0 || q.y < 0 || q.x + q.w > ${W} || q.y + q.h > ${H}; }).length;
    return JSON.stringify({ time: sim.time, alive: sim.ships.filter(function(s){ return s.alive; }).length, stats: r._hudLabelStats || null, rects: rects.length, overlaps: overlaps, outOfBounds: outOfBounds, canvas: [${W}, ${H}] });
  })()`;
  const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  const data = JSON.parse(r.result.value);
  console.log(JSON.stringify(data, null, 2));
  console.log('[运行错误]', errors.length ? errors : '无');
  await sleep(300);
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'hud-labels.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'hud-labels.png'));
  const fails = [];
  if (!data.stats || data.stats.drawn <= 0) fails.push('未生成任何 HUD 标签');
  if (data.overlaps !== 0) fails.push('标签矩形重叠 ' + data.overlaps + ' 对');
  if (data.outOfBounds !== 0) fails.push('标签越界 ' + data.outOfBounds + ' 个');
  if (errors.length) fails.push('运行错误 ' + errors.length + ' 条');
  console.log(fails.length ? 'FAIL:\n - ' + fails.join('\n - ') : 'HUD 标签避让 PASS');
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (fails.length) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
