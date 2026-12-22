/* 无头截图探针：启动 Edge/Chrome，把推演精确推进到指定时刻并截图，输出运行错误
 * 用法：node tools/shot.js [宽度] [高度] */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const W = +(process.argv[2] || 1600);
const H = +(process.argv[3] || 900);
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

const PORT = 9333;
const PROFILE = path.join(os.tmpdir(), 'qwen-shot-' + Date.now());
const browser = cp.spawn(exe, [
  '--headless=new',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + PROFILE,
  '--no-first-run', '--no-default-browser-check',
  '--disable-gpu-sandbox', '--enable-unsafe-swiftshader',
  '--hide-scrollbars',
  '--window-size=' + W + ',' + H,
  'about:blank'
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

let seq = 0;
let sock;
const pending = new Map();
const events = [];
function send(method, params, sessionId) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    sock.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

function jitterUrl(u) {
  return u + (u.includes('?') ? '&' : '?') + 'v=' + Date.now();
}

(async () => {
  const wsUrl = await getWs();
  sock = new WebSocket(wsUrl);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
    } else if (msg.method) events.push(msg);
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

  await s('Page.navigate', { url: jitterUrl('http://127.0.0.1:8123/index.html') });
  await new Promise((r) => setTimeout(r, 3500));

  // 关掉开场运镜并暂停自动播放，改为手动步进
  await s('Runtime.evaluate', {
    expression: `
      document.getElementById('intro').classList.add('is-hidden');
      window.DEMO.ui.paused = true;
      window.DEMO.renderer.introActive = false;
      // 相机对准战场中心
      window.DEMO.renderer.camTarget.set(-24,0,0);
      window.DEMO.renderer.radius = 235;
      'ok'`
  });

  const marks = [
    { t: 300, name: '01-点火逼近' },
    { t: 2000, name: '02-远距压制' },
    { t: 800, name: '03-回看早期' },
    { t: 14000, name: '04-中盘混战' },
    { t: 21600, name: '05-终局' }
  ];

  // 先重置，再按标记增量推进
  await s('Runtime.evaluate', { expression: 'window.DEMO.sim.reset(); window.DEMO.renderer.clearDynamic(); "ok"' });

  for (const m of marks) {
    const expr = m.name.includes('回看')
      ? `(function(){ window.DEMO.sim.reset(); window.DEMO.renderer.clearDynamic();
          for (var i=0;i<${m.t};i++) window.DEMO.sim.step(1);
          window.DEMO.renderer.render(window.DEMO.sim, 0.016);
          window.DEMO.ui.update(window.DEMO.sim, performance.now());
          return JSON.stringify({t: window.DEMO.sim.time, phase: window.DEMO.sim.director.phase,
            alive: window.DEMO.sim.ships.filter(function(x){return x.alive;}).length,
            inFlight: (window.DEMO.sim.missiles||[]).length, finished: window.DEMO.sim.finished});})()`
      : `(function(){ var cur=window.DEMO.sim.time; var need=${m.t}-cur;
          for (var i=0;i<need;i++) window.DEMO.sim.step(1);
          window.DEMO.renderer.render(window.DEMO.sim, 0.016);
          window.DEMO.ui.update(window.DEMO.sim, performance.now());
          return JSON.stringify({t: window.DEMO.sim.time, phase: window.DEMO.sim.director.phase,
            alive: window.DEMO.sim.ships.filter(function(x){return x.alive;}).length,
            inFlight: (window.DEMO.sim.missiles||[]).length, finished: window.DEMO.sim.finished,
            result: window.DEMO.sim.result});})()`;
    const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log(m.name, '->', r.result && r.result.value);
    await new Promise((res) => setTimeout(res, 900));
    const shot = await s('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, m.name + '.png'), Buffer.from(shot.data, 'base64'));
  }

  console.log('\n[运行错误] ' + (errs.length ? errs.slice(0, 12).join('\n---\n') : '无'));
  console.log('[截图目录] ' + OUT);
  browser.kill('SIGKILL');
  fs.rmSync(PROFILE, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => { console.error('失败:', e.message); browser.kill('SIGKILL'); process.exit(1); });
