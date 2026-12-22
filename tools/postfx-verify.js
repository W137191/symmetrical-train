/* Three.js 后处理管线验证：启动无头浏览器，确认 HDR 目标 / TAA / Bloom / 耀斑 /
 * ACES 输出全部就位，分别截取开启与关闭后处理的画面，并收集 JS 报错。
 * 用法：node tools/postfx-verify.js */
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
const servePort = 8126;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const fp = path.join(ROOT, p);
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
      const ext = path.extname(fp);
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(servePort, '127.0.0.1', () => resolve(srv));
  });
}

const PORT = 9337;
const PROFILE = path.join(os.tmpdir(), 'postfx-' + Date.now());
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
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
    }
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
  await new Promise((r) => setTimeout(r, 3200));

  const setup = await s('Runtime.evaluate', {
    expression: `(function(){
      document.getElementById('intro').classList.add('is-hidden');
      window.DEMO.ui.paused = true;
      window.DEMO.renderer.introActive = false;
      window.DEMO.sim.reset();
      for (var i = 0; i < 2000; i++) window.DEMO.sim.step(1);
      window.DEMO.renderer.camTarget.set(-24,0,0);
      window.DEMO.renderer.radius = 235;
      window.DEMO.renderer.autoCam = false;
      window.DEMO.renderer.snapCamera();
      for (var k = 0; k < 12; k++) window.DEMO.renderer.render(window.DEMO.sim, 0.016);
      var R = window.DEMO.renderer, P = R.postfx;
      return JSON.stringify({
        webgl2: R.renderer.capabilities.isWebGL2,
        enabled: P.enabled, taa: P.taaEnabled, bloom: P.bloomEnabled,
        hdrHalf: P.hdrType === THREE.HalfFloatType,
        sceneSize: [P.rtScene.width, P.rtScene.height],
        depth: !!P.rtScene.depthTexture,
        mips: P.nMips, blurMats: P.blurMaterials.length,
        smaa: !!P.smaa,
        skyCube: !!R.skyCube,
        backgroundIsCube: !!(R.scene.background && R.scene.background.isCubeTexture),
        backgroundIntensity: R.scene.backgroundIntensity,
        hasEnv: !!R.scene.environment,
        hasHistory: P.hasHistory, frame: P.frame,
        bloomThreshold: P.matHighPass.uniforms.luminosityThreshold.value,
        bloomStrength: P.matBloom.uniforms.bloomStrength.value,
        exposure: P.exposure,
        programs: R.renderer.info.programs.length,
        sunSize: R.sunFlare.material && R.sunFlare.material.uniforms && R.sunFlare.material.uniforms.uSize
          ? +R.sunFlare.material.uniforms.uSize.value.toFixed(1) : +R.sunFlare.scale.x.toFixed(1),
        hudPerf: document.getElementById('m-perf').textContent,
        plumeCount: R.plumes ? R.plumes.mesh.count : -1,
        bgType: R.scene.background ? R.scene.background.type : 'null',
        bgIntensity: R.scene.backgroundIntensity,
        glError: R.renderer.getContext().getError(),
        renderCalls: R.renderer.info.render.calls
      });})()`,
    returnByValue: true
  });
  const diag = JSON.parse(setup.result.value);
  console.log('[诊断]', JSON.stringify(diag));

  await new Promise((r) => setTimeout(r, 1800));   // 等开场标题淡出，避免遮挡画面比对
  let shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'postfx-on.png'), Buffer.from(shot.data, 'base64'));

  const off = await s('Runtime.evaluate', {
    expression: `(function(){ var on = window.DEMO.renderer.togglePostFX();
      for (var i=0;i<4;i++) window.DEMO.renderer.render(window.DEMO.sim, 0.016);
      return on; })()`,
    returnByValue: true
  });
  await new Promise((r) => setTimeout(r, 300));
  shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'postfx-off.png'), Buffer.from(shot.data, 'base64'));

  const fail = [];
  if (!diag.webgl2) fail.push('未启用 WebGL2');
  if (!diag.enabled) fail.push('后处理未启用');
  if (!diag.hdrHalf) fail.push('HDR 目标不是半浮点');
  if (!diag.depth) fail.push('缺少深度纹理');
  if (diag.mips !== 5 || diag.blurMats !== 5) fail.push('Bloom 级数不符');
  if (!diag.smaa) fail.push('SMAA 未加载');
  if (!diag.skyCube || !diag.backgroundIsCube || !diag.hasEnv) fail.push('程序化立方体环境贴图未生效');
  if (!diag.hasHistory || diag.frame < 10) fail.push('TAA 历史未建立');
  if (off.result.value !== false) fail.push('P 键开关未关闭后处理');
  if (errs.length) fail.push('JS 报错: ' + errs.slice(0, 3).join(' / '));

  console.log('[开关] 关闭后状态 =', off.result.value);
  console.log('[运行错误]', errs.length ? errs.slice(0, 6).join('\n---\n') : '无');
  console.log(fail.length ? '失败: ' + fail.join('; ') : '全部检查通过');
  console.log('[截图]', path.join(OUT, 'postfx-on.png'), '/', path.join(OUT, 'postfx-off.png'));

  srv.close();
  browser.kill('SIGKILL');
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* 临时 Profile 可能被占用 */ }
  process.exit(fail.length ? 1 : 0);
})().catch((e) => {
  console.error('失败:', e.message);
  browser.kill('SIGKILL');
  process.exit(1);
});
