/* 运动稳定性验证：真实启动游戏并推进 3600 推演秒，检查所有运动对象不再「乱飞」：
 * 1) 舰体/旗舰无任何穿插重叠（硬间距与旗舰胶囊禁入区）；
 * 2) 舰艏 / 导弹航向连续：无 180° 翻转、无滚转翻面、无竖直俯冲（|heading.y| ≤ 0.38）；
 * 3) 转向角速度受 turnRate 限制（每步 ≤ 35°，全程平均 ≤ 8°/s）；
 * 4) 无 NaN、无粒子/对象飞出作战空域，运行期零报错、GL 无错误。 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots');
const W = 1600, H = 900;
const exe = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器'); process.exit(2); }
const servePort = 8174;
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
const PORT = 9374, PROFILE = path.join(os.tmpdir(), 'motionv-' + Date.now());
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
  await sleep(3000);

  await s('Runtime.evaluate', { expression: "document.getElementById('intro-btn').click()", returnByValue: true });
  await sleep(600);

  const EXPR = `(function(){
    var d = window.DEMO, sim = d.sim, ui = d.ui, r = d.renderer;
    ui.paused = true;
    var out = {
      dur: 0, samples: 0, pairOverlap: 0, shipBaseOverlap: 0, rollFlips: 0,
      maxPitch: 0, maxTurnDeg: 0, maxTurnWho: '', maxMissileTurnDeg: 0, maxMissileTurnWho: '',
      maxAvgTurnDeg: 0, avgWho: '', nan: 0, maxDist: 0, arena: CONFIG.DIRECTOR.battlefieldRadius,
      maxSpeed: 0, alive: 0
    };
    var q = new THREE.Quaternion(), fwd = new THREE.Vector3(), up = new THREE.Vector3();
    var ori = {}, tSum = {}, tCnt = {}, prevH = {}, mPrev = {};
    function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
    function finite(v) { return isFinite(v.x) && isFinite(v.y) && isFinite(v.z); }
    for (var t = 0; t < 3600; t++) {
      sim.step(1);
      sim.ships.forEach(function(s){
        if (!s.alive) return;
        if (!finite(s.pos) || !finite(s.heading) || !finite(s.vel)) { out.nan++; return; }
        var db = Math.sqrt(Math.pow(s.pos.x - sim.base.pos.x, 2) + Math.pow(s.pos.y - sim.base.pos.y, 2) + Math.pow(s.pos.z - sim.base.pos.z, 2));
        if (db > out.maxDist) out.maxDist = db;
        if (s.speed > out.maxSpeed) out.maxSpeed = s.speed;
        var hy = Math.abs(s.heading.y);
        if (hy > out.maxPitch) out.maxPitch = hy;
        var ph = prevH[s.id];
        if (ph) {
          var ang = Math.acos(clamp(s.heading.x * ph.x + s.heading.y * ph.y + s.heading.z * ph.z, -1, 1)) * 180 / Math.PI;
          if (ang > out.maxTurnDeg) { out.maxTurnDeg = ang; out.maxTurnWho = s.name + '@' + sim.time.toFixed(0); }
          tSum[s.name] = (tSum[s.name] || 0) + ang; tCnt[s.name] = (tCnt[s.name] || 0) + 1;
        }
        prevH[s.id] = { x: s.heading.x, y: s.heading.y, z: s.heading.z };
        // 与 render.js 相同的平行输运姿态：检查上向量是否连续（翻滚翻面=0）
        fwd.set(s.heading.x, s.heading.y, s.heading.z);
        if (fwd.lengthSq() > 1e-9) fwd.normalize();
        var o = ori[s.id];
        if (!o) {
          up.set(0, 1, 0); if (Math.abs(fwd.y) > 0.98) up.set(0, 0, 1);
          up.addScaledVector(fwd, -up.dot(fwd)); up.normalize();
          ori[s.id] = { f: fwd.clone(), u: up.clone() };
        } else {
          var lu = o.u.clone();
          var df = clamp(o.f.dot(fwd), -1, 1);
          if (df < 0.999999) { q.setFromUnitVectors(o.f, fwd); o.u.applyQuaternion(q); }
          o.f.copy(fwd); o.u.addScaledVector(fwd, -o.u.dot(fwd));
          if (o.u.lengthSq() < 1e-8) { o.u.set(0, 1, 0); if (Math.abs(fwd.y) > 0.98) o.u.set(0, 0, 1); o.u.addScaledVector(fwd, -o.u.dot(fwd)); }
          o.u.normalize();
          if (lu.dot(o.u) < 0.2) out.rollFlips++;
        }
      });
      // 导弹航向连续性：同样不得瞬时翻转
      sim.missiles.forEach(function(m){
        if (!m.alive || !finite(m.heading)) return;
        var pm = mPrev[m.id];
        if (pm) {
          var a = Math.acos(clamp(m.heading.x * pm.x + m.heading.y * pm.y + m.heading.z * pm.z, -1, 1)) * 180 / Math.PI;
          if (a > out.maxMissileTurnDeg) { out.maxMissileTurnDeg = a; out.maxMissileTurnWho = (m.name || m.type) + '@' + sim.time.toFixed(0); }
        }
        mPrev[m.id] = { x: m.heading.x, y: m.heading.y, z: m.heading.z };
      });
      if (t % 10) continue;
      out.samples++;
      var alive = sim.ships.filter(function(s){ return s.alive; });
      for (var i = 0; i < alive.length; i++) {
        var a = alive[i], la = CONFIG.visualLengthKm(a.cls);
        var near = CONFIG.flagshipNearest(a.pos, sim.base.pos);
        if (near.dist < near.radius + la * 0.5 * 0.995) out.shipBaseOverlap++;
        for (var j = i + 1; j < alive.length; j++) {
          var b = alive[j];
          var minD = (la + CONFIG.visualLengthKm(b.cls)) * 0.5 * 0.995;
          var dx = a.pos.x - b.pos.x, dy = a.pos.y - b.pos.y, dz = a.pos.z - b.pos.z;
          var dd = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dd < minD) out.pairOverlap++;
        }
      }
    }
    out.dur = sim.time;
    out.alive = sim.ships.filter(function(s){ return s.alive; }).length;
    var best = 0, who = '';
    Object.keys(tSum).forEach(function(k){ var avg = tSum[k] / Math.max(1, tCnt[k]); if (avg > best) { best = avg; who = k; } });
    out.maxAvgTurnDeg = +best.toFixed(2); out.avgWho = who;
    out.maxPitch = +out.maxPitch.toFixed(3);
    out.maxTurnDeg = +out.maxTurnDeg.toFixed(1);
    out.maxMissileTurnDeg = +out.maxMissileTurnDeg.toFixed(1);
    out.maxDist = Math.round(out.maxDist);
    out.maxSpeed = +out.maxSpeed.toFixed(1);
    out.glError = r.renderer.getContext().getError();
    return JSON.stringify(out);
  })()`;

  const r = await s('Runtime.evaluate', { expression: EXPR, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails));
  const d = JSON.parse(r.result.value);
  console.log(JSON.stringify(d, null, 2));
  console.log('[运行错误]', errors.length ? errors : '无');

  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };
  ok(d.pairOverlap === 0, `舰船互相穿插采样数 ${d.pairOverlap}`);
  ok(d.shipBaseOverlap === 0, `舰船与旗舰穿插采样数 ${d.shipBaseOverlap}`);
  ok(d.rollFlips === 0, `舰体滚转翻面 ${d.rollFlips} 次`);
  ok(d.maxPitch <= 0.385, `最大航向俯仰 |heading.y|=${d.maxPitch} 超过 0.38`);
  ok(d.maxTurnDeg <= 36, `单步最大转向 ${d.maxTurnDeg}° 超过 36°（${d.maxTurnWho}）`);
  ok(d.maxAvgTurnDeg <= 8, `单舰平均转向速率 ${d.maxAvgTurnDeg}°/s 超过 8°/s（${d.avgWho}）`);
  ok(d.maxMissileTurnDeg <= 30, `导弹单步最大转向 ${d.maxMissileTurnDeg}° 超过 30°（${d.maxMissileTurnWho}）`);
  ok(d.maxDist <= d.arena * 1.05, `舰船最大距离 ${d.maxDist} 超出作战空域 ${d.arena}`);
  ok(d.maxSpeed <= 80, `最大航速 ${d.maxSpeed} km/s 异常`);
  ok(d.nan === 0, `NaN 向量 ${d.nan} 次`);
  ok(d.glError === 0, 'GL 错误码 ' + d.glError);
  ok(errors.length === 0, '存在运行期错误');

  try {
    const shot = await s('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, 'motion-check.png'), Buffer.from(shot.data, 'base64'));
    console.log('[截图]', path.join(OUT, 'motion-check.png'));
  } catch (_) {}

  console.log(fails.length ? 'FAIL:\n - ' + fails.join('\n - ') : '全部运动稳定性检查 PASS');
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (fails.length) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
