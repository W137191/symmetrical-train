/* 日志阵营着色 + 结算面板对齐验证（照参考作品 #log / #end）。
 * 用法：node tools/log-end-verify.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http');
const ROOT = path.join(__dirname, '..'), PORT = 9353, SPORT = 8135;
const PROFILE = path.join(os.tmpdir(), 'logend-' + Date.now());
const exe = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find(function (p) { return fs.existsSync(p); });
if (!exe) { console.error('找不到浏览器'); process.exit(2); }

const srv = http.createServer(function (req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const ext = path.extname(fp);
  res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' }[ext] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
const browser = cp.spawn(exe, [
  '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu-sandbox',
  '--enable-unsafe-swiftshader', '--window-size=1600,900', 'about:blank'
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 60; i++) {
    try { return (await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json()).webSocketDebuggerUrl; }
    catch (e) { await new Promise(function (r) { setTimeout(r, 300); }); }
  }
  throw new Error('调试端口未就绪');
}
let seq = 0, sock; const pending = new Map();
function send(m, p, sid) {
  return new Promise(function (res, rej) {
    const id = ++seq; pending.set(id, { res, rej });
    sock.send(JSON.stringify(sid ? { id, method: m, params: p, sessionId: sid } : { id, method: m, params: p }));
  });
}

(async () => {
  await new Promise(function (r) { srv.listen(SPORT, '127.0.0.1', r); });
  const wsUrl = await getWs();
  sock = new WebSocket(wsUrl);
  await new Promise(function (res, rej) { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = function (m) {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
    }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = function (m, p) { return send(m, p || {}, sessionId); };
  await s('Runtime.enable');
  await s('Network.enable');
  await s('Network.setCacheDisabled', { cacheDisabled: true });
  await s('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const errs = [];
  sock.addEventListener('message', function (m) {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errs.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
  });
  await s('Page.navigate', { url: 'http://127.0.0.1:' + SPORT + '/index.html?v=' + Date.now() });
  await new Promise(function (r) { setTimeout(r, 3500); });

  const res = await s('Runtime.evaluate', {
    expression: `(function(){
      var out = {}, d = window.DEMO, sim = d.sim, ui = d.ui;
      d.ui.paused = true;

      // 造几条带阵营的事件，验证 log() 自动推断 side
      var blue = sim.ships.find(function(x){return x.side==='blue'&&x.alive;});
      var red = sim.ships.find(function(x){return x.side==='red'&&x.alive;});
      sim.events.length = 0;
      sim.log('hit', blue.name + ' 主激光命中 ' + red.name);
      sim.log('kill', red.name + ' 结构解体');
      sim.log('warn', '导演相位 5：刺蜂群抵近');
      ui.renderLog();
      var lines = document.querySelectorAll('#log .log-line');
      out.lineCount = lines.length;
      out.sides = sim.events.map(function(e){return e.side;});
      out.aCount = document.querySelectorAll('#log .log-line .a').length;
      out.bCount = document.querySelectorAll('#log .log-line .b').length;
      out.lv2Count = document.querySelectorAll('#log .log-line .lv2').length;
      out.timeTag = document.querySelectorAll('#log .log-line i').length;

      // CSS 生效性：阵营色应与 --a/--b 一致
      var cs = getComputedStyle(document.querySelector('#log .log-line .a'));
      out.aColor = cs.color;

      // 结算面板：置 finished 后走真实 renderEnd 触发链
      sim.finished = true;
      sim.result = '结局 A · 测试';
      ui.renderEnd();
      var end = document.getElementById('end');
      var card = end.querySelector('.end-card');
      var verdict = document.getElementById('end-verdict');
      out.end = {
        visible: !end.classList.contains('hidden'),
        cardWidth: card ? Math.round(card.getBoundingClientRect().width) : -1,
        verdictTracking: verdict ? getComputedStyle(verdict).letterSpacing : ''
      };
      return JSON.stringify(out);
    })()`,
    returnByValue: true
  });
  const out = JSON.parse(res.result.value);
  console.log('[诊断]', JSON.stringify(out));

  const fail = [];
  if (out.lineCount !== 3) fail.push('日志行数不符');
  if (!out.sides || out.sides[0] !== 'blue' || out.sides[1] !== 'red' || out.sides[2] !== null) fail.push('阵营推断错误');
  if (out.aCount < 1 || out.bCount < 1) fail.push('阵营着色未渲染');
  if (out.lv2Count < 2) fail.push('lv2 强调未渲染');
  if (out.timeTag !== 3) fail.push('时间戳 i 标签缺失');
  if (!out.aColor || out.aColor === 'rgb(0, 0, 0)') fail.push('阵营色未生效');
  if (!out.end || !out.end.visible || out.end.cardWidth < 400) fail.push('结算面板异常');
  if (errs.length) fail.push('JS 报错: ' + errs.slice(0, 2).join(' / '));

  console.log('[运行错误]', errs.length ? errs.slice(0, 4).join('\n---\n') : '无');
  console.log(fail.length ? '失败: ' + fail.join('; ') : '全部检查通过');
  srv.close(); browser.kill('SIGKILL');
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  process.exit(fail.length ? 1 : 0);
})().catch(function (e) {
  console.error('失败:', e.message); browser.kill('SIGKILL'); srv.close(); process.exit(1);
});
