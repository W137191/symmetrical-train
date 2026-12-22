/* UI 对齐验证：倍速档位 / fps 读数 / 威胁提示 / 空态文案 / 无 JS 报错。
 * 用法：node tools/ui-align-verify.js */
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
const servePort = 8124;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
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

const PORT = 9335;
const PROFILE = path.join(os.tmpdir(), 'ui-align-' + Date.now());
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

  const r = await s('Runtime.evaluate', {
    expression: `(function(){
      var out = {};
      document.getElementById('intro').classList.add('is-hidden');
      var demo = window.DEMO;
      demo.ui.paused = true;
      demo.renderer.introActive = false;
      demo.renderer.clearDynamic();
      demo.sim.reset();

      // 1. 倍速档位：收集所有 .speed 按钮的 data-speed
      out.speeds = Array.prototype.map.call(document.querySelectorAll('.speed'), function(b){ return b.dataset.speed; });

      // 2. 设 120×，检查 rate 文本与激活态
      demo.ui.setSpeed(120);
      out.rate120 = document.getElementById('m-rate').textContent;
      out.activeSpeed = document.querySelector('.speed.is-active').dataset.speed;

      // 3. 空态文案：未选中时的 detail 面板
      demo.renderer.selectedId = null;
      demo.ui.renderDetail();
      out.emptyText = document.getElementById('detail').textContent.trim().slice(0, 40);

      // 4. 威胁提示：选中一艘长矛级，读 telemetry 里的「威胁方向」行
      var ship = demo.sim.ships.find(function(x){ return x.alive && x.cls === '长矛级'; });
      demo.ui.select(ship.id);
      demo.ui.renderDetail();
      var detail = document.getElementById('detail').textContent;
      out.hasThreat = detail.indexOf('威胁方向') >= 0;
      out.threatLine = detail.indexOf('威胁方向') < 0 ? '(未找到)' : detail.slice(detail.indexOf('威胁方向'), detail.indexOf('威胁方向') + 20).trim();

      // 4b. 子系统：选中长矛级，核对遥测里新增的机型子字段
      function lineAfter(text, key) {
        var i = text.indexOf(key);
        return i < 0 ? '(未找到)' : text.slice(i, i + 30).trim();
      }
      out.hasSubsystem = detail.indexOf('红外火控') >= 0 && detail.indexOf('功率') >= 0;
      out.subsystemLine = lineAfter(detail, '功率');
      out.hasDroneBay = detail.indexOf('舰载无人机') >= 0;
      out.droneLine = lineAfter(detail, '舰载无人机');
      // sim 层字段实数
      out.subFields = { bowHp: ship.bowHp, radHp: ship.radHp, nozzleHp: ship.nozzleHp,
        powerCap: +ship.powerCap.toFixed(3), thrustCap: +ship.thrustCap.toFixed(3),
        droneBay: ship.droneBay, droneDocked: ship.droneDocked, droneLost: ship.droneLost };

      // 4c. 散热翼全毁 → 武器哑火：强制把选中舰 radHp 归零，刷新折算与遥测
      ship.radHp = 0;
      demo.sim.updateSubsystems(ship);
      demo.ui.renderDetail();
      var detail2 = document.getElementById('detail').textContent;
      out.muted = { weaponDisabled: ship.weaponDisabled, powerCap: ship.powerCap,
        detailShowsMute: detail2.indexOf('哑火') >= 0,
        laserLine: lineAfter(detail2, '主激光'),
        pdLine: lineAfter(detail2, '近防炮') };

      // 5. info 新行（照参考作品）
      out.infoRows = {
        viewdist: !!document.getElementById('m-viewdist'),
        flyspeed: !!document.getElementById('m-flyspeed'),
        perf: !!document.getElementById('m-perf'),
        hash: !!document.getElementById('m-hash')
      };

      // 6. fa/fb 战区三行（主力舰/无人机/导弹）
      demo.ui.renderForces();
      var fa = document.getElementById('fa'), fb = document.getElementById('fb');
      out.forces = {
        faRows: fa.querySelectorAll('.frow').length,
        fbRows: fb.querySelectorAll('.frow').length,
        faText: (fa.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)
      };

      // 7. 子弹时间
      demo.ui.toggleBullet(true);
      var btScale = demo.ui.bulletScale(demo.sim);
      out.bullet = { scale: btScale, rowDisplay: document.getElementById('bt-row').style.display,
        val: document.getElementById('m-bt').textContent };
      demo.ui.toggleBullet(false);

      // 8. 步/帧 + fps（手动触发一次 update）
      demo.ui.update(demo.sim, performance.now(), 60, 8);
      out.perfText = document.getElementById('m-perf').textContent;

      // 9. 面板位置：检查 #info 是否与 #telemetry 重叠
      var ib = document.getElementById('info').getBoundingClientRect();
      var tt = document.getElementById('telemetry').getBoundingClientRect();
      var fb2 = document.getElementById('forces').getBoundingClientRect();
      out.layout = { infoBottom: Math.round(ib.bottom), telTop: Math.round(tt.top),
        overlapInfoTel: ib.bottom > tt.top, forcesBottom: Math.round(fb2.bottom), winH: window.innerHeight };

      return JSON.stringify(out);
    })()`,
    returnByValue: true
  });
  console.log('[诊断]', r.result && r.result.value);
  if (!r.result || r.result.value === undefined) console.log('[完整result]', JSON.stringify(r));

  await new Promise((res) => setTimeout(res, 500));
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  const outFile = path.join(OUT, 'ui-align.png');
  fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
  console.log('[截图] ' + outFile);
  console.log('[运行错误] ' + (errs.length ? errs.slice(0, 12).join('\n---\n') : '无'));

  browser.kill('SIGKILL');
  fs.rmSync(PROFILE, { recursive: true, force: true });
  srv.close();
  process.exit(0);
})().catch((e) => { console.error('失败:', e.message); browser.kill('SIGKILL'); process.exit(1); });
