/* 舰船比例验证：启动现有游戏，检查
 * 1) ShipBuilder.modelSize 与各舰型实际包围盒一致；
 * 2) 场景中每个舰级整舰实际长度 = CONFIG.VISUAL.lenPerSize × CLASSES.size（含炮管/散热翼/尾焰）；
 * 3) 舰级长度之比 = size 之比（消除外伸部件造成的比例失真）；
 * 4) 旗舰整舰长度 = 2.5 × 磐石级整舰长度，且只做小幅姿态微摆、不再持续自转；
 * 5) 运行期零报错、GL 无错误。 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http');
const W = 1600, H = 900, ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots');
const exe = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器'); process.exit(2); }
const servePort = 8158;
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
const PORT = 9358, PROFILE = path.join(os.tmpdir(), 'scalev-' + Date.now());
const browser = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run',
  '--disable-gpu-sandbox', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
let seq = 0, sock; const pending = new Map();
function send(m, prm, sid) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    sock.send(JSON.stringify(sid ? { id, method: m, params: prm, sessionId: sid } : { id, method: m, params: prm }));
  });
}
async function getWs() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); return (await r.json()).webSocketDebuggerUrl; }
    catch (e) { await new Promise((r) => setTimeout(r, 300)); }
  }
  throw new Error('no ws');
}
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
  await sleep(3500);

  const ev = async (expr) => {
    const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  await ev(`(function(){ var b=document.getElementById('intro-btn'); if(b) b.click(); return 1; })()`);
  await sleep(1200);

  const data = JSON.parse(await ev(`(function(){
    var d = window.DEMO, r = d.renderer, sim = d.sim;
    var out = { hullLen: SHIP.hull.length, lenPerSize: CONFIG.VISUAL.lenPerSize, variants: {}, classes: {}, base: {}, live: {} };
    // 1) modelSize 与真实包围盒逐舰型对照
    Object.keys(ShipBuilder.FORMS).forEach(function(v){
      var dim = ShipBuilder.modelSize(v);
      var b = ShipBuilder.buildShip({variant:v, merge:false, engineLights:false, detail:false, segments:8});
      b.group.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(b.group);
      out.variants[v] = { len:+dim.length.toFixed(2), actual:+(box.max.x-box.min.x).toFixed(2), minX:+dim.minX.toFixed(1), maxX:+dim.maxX.toFixed(1) };
    });
    // 1.5) 载人战舰部件比例：宽深比、散热翼展、引擎/炮塔相对尺寸
    out.proportions = {};
    ['capital','lancer','bulwark','razor','ewar','transport'].forEach(function(v){
      var f = ShipBuilder.FORMS[v]; if (!f) return;
      var mw = 0; f.sections.forEach(function(sec){ mw = Math.max(mw, sec[2]); });
      out.proportions[v] = {
        maxHalfWidth: mw,
        aspect: +(SHIP.hull.length / (2 * mw)).toFixed(2),
        radSpanRatio: +(((f.rad ? f.rad.r1 * 2 : 0) / SHIP.hull.length).toFixed(3)),
        engineRatio: +(((f.engine ? f.engine.torusR : 0) / mw).toFixed(3)),
        turretRatio: +(((f.turret ? f.turret.barrelL : 0) / SHIP.hull.length).toFixed(3))
      };
    });
    // 2) 每个舰级：新建一艘模型，量实际整舰长度（wrapper 局部 +Z 方向 = 模型 +X 舰长）
    var clsVariant = { '长矛级':'lancer', '磐石级':'bulwark', '补给艇':'transport', '剃刀级':'razor', 'NPB-160':'ewar', '盾蜂':'shieldbee', '刺蜂':'stinger' };
    Object.keys(clsVariant).forEach(function(cls){
      var e = r.makeShipMesh({ cls: cls, side: 'blue' });
      var inner = e.group.children[0].children[0];
      inner.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(inner), sz = new THREE.Vector3(); box.getSize(sz);
      var ud = e.group.userData;
      out.classes[cls] = {
        size: CONFIG.CLASSES[cls].size, target:+ud.targetLen.toFixed(3), modelLen:+ud.modelLen.toFixed(2),
        scale:+ud.modelScale.toFixed(5), actualLen:+Math.max(sz.x, sz.z).toFixed(3), sternZ:+ud.sternZ.toFixed(3)
      };
      r.scene.remove(e.group); r.scene.remove(e.trail);
    });
    // 3) 游戏中已生成舰船网格与配置一致
    out.shipCount = sim.ships.length;
    out.meshCount = Object.keys(r.shipMeshes).length;
    Object.keys(r.shipMeshes).forEach(function(id){
      var sh = sim.ships.find(function(x){ return String(x.id) === String(id); });
      if (!sh) return;
      var ud = r.shipMeshes[id].group.userData;
      out.live[sh.cls] = { target:+ud.targetLen.toFixed(3), expect:+CONFIG.visualLength(sh.cls).toFixed(3) };
    });
    // 4) 旗舰：目标长度、实际包围盒、相对磐石级倍数
    var bg = r.baseGroup, bm = r.baseModel.group;
    bm.updateMatrixWorld(true);
    var bbox = new THREE.Box3().setFromObject(bm), bsz = new THREE.Vector3(); bbox.getSize(bsz);
    var refLen = CONFIG.visualLength('磐石级');
    out.base = {
      target:+bg.userData.targetLen.toFixed(3), modelScale:+bg.userData.modelScale.toFixed(5),
      refLen:+refLen.toFixed(3), mult:+(bg.userData.targetLen / refLen).toFixed(4),
      actualLen:+bsz.x.toFixed(3), rot0:+bg.rotation.y.toFixed(5)
    };
    // 5) 姿态微摆：推进 20 秒仿真时间（16 帧 × 1.25s），记录偏航范围
    var minR = 1e9, maxR = -1e9;
    for (var i = 0; i < 16; i++) {
      r.render(sim, 1.25);
      var ry = r.baseGroup.rotation.y;
      if (ry < minR) minR = ry;
      if (ry > maxR) maxR = ry;
    }
    out.base.swayMin = +minR.toFixed(4);
    out.base.swayMax = +maxR.toFixed(4);
    out.base.swayRange = +(maxR - minR).toFixed(4);
    out.base.rotEnd = +r.baseGroup.rotation.y.toFixed(4);
    out.glError = r.renderer.getContext().getError();
    return JSON.stringify(out);
  })()`));

  console.log(JSON.stringify(data, null, 2));
  console.log('[运行错误]', errors.length ? errors : '无');

  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };
  Object.keys(data.variants).forEach((v) => {
    const x = data.variants[v];
    ok(Math.abs(x.len - x.actual) <= 0.5, `modelSize(${v}) ${x.len} != 实际包围盒 ${x.actual}`);
  });
  Object.keys(data.classes).forEach((cls) => {
    const x = data.classes[cls];
    const want = data.lenPerSize * x.size;
    ok(Math.abs(x.target - want) <= 0.01, `${cls} targetLen ${x.target} != ${data.lenPerSize}×${x.size}=${want.toFixed(3)}`);
    ok(Math.abs(x.actualLen - want) <= want * 0.02, `${cls} 实际整舰长度 ${x.actualLen} 偏离目标 ${want.toFixed(2)}`);
  });
  Object.keys(data.live).forEach((cls) => {
    const x = data.live[cls];
    ok(Math.abs(x.target - x.expect) <= 0.01, `游戏内 ${cls} 目标长度 ${x.target} != ${x.expect}`);
  });
  ok(Object.keys(data.live).length >= 3, '游戏内未找到足够的舰船网格');
  // 舰级比例严格跟随 size（长矛/剃刀 = 1.55/0.92）
  const l = data.classes['长矛级'], rz = data.classes['剃刀级'], bw = data.classes['磐石级'];
  const wantRatio = l.size / rz.size, gotRatio = l.actualLen / rz.actualLen;
  ok(Math.abs(gotRatio - wantRatio) <= 0.01, `长矛/剃刀 实际长度比 ${gotRatio.toFixed(3)} != size 比 ${wantRatio.toFixed(3)}`);
  const wantRatio2 = bw.size / l.size, gotRatio2 = bw.actualLen / l.actualLen;
  ok(Math.abs(gotRatio2 - wantRatio2) <= 0.01, `磐石/长矛 实际长度比 ${gotRatio2.toFixed(3)} != size 比 ${wantRatio2.toFixed(3)}`);
  // 旗舰 = 2.5 × 磐石级
  // 载人战舰比例逻辑：宽深比 4~9.5，散热翼展 ≤42% 舰长，引擎环 ≤0.85 半宽，主炮管 ≤11.5% 舰长
  Object.keys(data.proportions || {}).forEach((v) => {
    const q = data.proportions[v];
    ok(q.aspect >= 4.0 && q.aspect <= 9.5, `${v} 宽深比 ${q.aspect} 超出载人战舰范围 4~9.5`);
    ok(q.radSpanRatio <= 0.43, `${v} 散热翼展 ${q.radSpanRatio} 过大（>0.43 舰长）`);
    ok(q.engineRatio <= 0.85, `${v} 引擎环/半宽 ${q.engineRatio} 过大（>0.85）`);
    ok(q.turretRatio <= 0.115, `${v} 主炮管/舰长 ${q.turretRatio} 过大（>0.115）`);
  });
  const clsRatios = {
    '磐石/长矛': [bw.size / l.size, 1.1, 1.4],
    '剃刀/长矛': [rz.size / l.size, 0.55, 0.78],
    'NPB/长矛': [data.classes['NPB-160'].size / l.size, 0.45, 0.65],
    '补给/长矛': [data.classes['补给艇'].size / l.size, 0.7, 0.9],
    '旗舰/长矛': [data.base.target / l.target, 2.5, 3.6]
  };
  Object.keys(clsRatios).forEach((k) => {
    const [val, lo, hi] = clsRatios[k];
    ok(val >= lo && val <= hi, `${k} 尺寸比 ${val.toFixed(3)} 超出合理范围 ${lo}~${hi}`);
  });
  ok(Math.abs(data.base.mult - 2.5) <= 0.005, `旗舰倍数 ${data.base.mult} != 2.5`);
  ok(Math.abs(data.base.actualLen - data.base.target) <= data.base.target * 0.02, `旗舰实际长度 ${data.base.actualLen} 偏离目标 ${data.base.target}`);
  ok(Math.abs(data.base.rot0 - Math.PI) <= 0.05, `旗舰初始朝向 ${data.base.rot0} 偏离 PI 过大`);
  ok(data.base.swayRange > 0.005 && data.base.swayRange <= 0.075, `旗舰微摆范围 ${data.base.swayRange} 超出预期 (应 ≤0.075，且不再持续自转)`);
  ok(Math.abs(data.base.rotEnd - Math.PI) <= 0.04, `旗舰偏航 ${data.base.rotEnd} 偏离 PI 过大`);
  ok(data.glError === 0, 'GL 错误码 ' + data.glError);
  ok(errors.length === 0, '存在运行期错误');

  try {
    const shot = await s('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, 'scale-check.png'), Buffer.from(shot.data, 'base64'));
    console.log('[截图]', path.join(OUT, 'scale-check.png'));
  } catch (_) {}

  console.log(fails.length ? 'FAIL:\n - ' + fails.join('\n - ') : '全部比例检查 PASS');
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (fails.length) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
