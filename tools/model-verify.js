/* 舰船建模验证：逐舰级检查几何有效性、热/战损 uniform，并生成 7 级并列对比图。
 * 用法：node tools/model-verify.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const W = 1600, H = 900;
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CAND = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];
const exe = CAND.find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器'); process.exit(2); }
const http = require('http'), servePort = 8136;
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
const PORT = 9347, PROFILE = path.join(os.tmpdir(), 'mverify-' + Date.now());
const browser = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
async function getWs() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); return (await r.json()).webSocketDebuggerUrl; }
    catch (e) { await new Promise((r) => setTimeout(r, 300)); }
  }
  throw new Error('no ws');
}
let seq = 0, sock; const pending = new Map();
function send(m, prm, sid) { return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); sock.send(JSON.stringify(sid ? { id, method: m, params: prm, sessionId: sid } : { id, method: m, params: prm })); }); }
const EXPR = `(function(){
  var D=window.DEMO, R=D.renderer, S=D.sim;
  var report={variants:{},nan:0,meshes:0};
  Object.keys(ShipBuilder.FORMS).forEach(function(v){
    var b=ShipBuilder.buildShip({variant:v, merge:true, engineLights:false, detail:true, segments:16, tintEmissive:1.9, metalness:0.22, roughness:0.55});
    var vcount=0, bad=0;
    b.group.traverse(function(o){
      if(!o.isMesh) return;
      report.meshes++;
      var a=o.geometry.attributes.position;
      vcount+=a.count;
      for(var i=0;i<a.array.length;i++) if(!isFinite(a.array[i])) { bad++; report.nan++; break; }
    });
    report.variants[v]={verts:vcount,parts:Object.keys(b.parts).length,heat:!!b.heatUniform,damage:!!b.damageUniform,bad:bad};
  });

  // 7 个舰级并排展示：暂停模拟，清空战场舰船，改为展示模型
  D.ui.paused=true; R.introActive=false;
  document.getElementById('intro').classList.add('is-hidden');
  S.ships=[]; S.missiles=[]; S.decoys=[];
  Object.keys(R.shipMeshes).forEach(function(id){ R.scene.remove(R.shipMeshes[id].group); R.scene.remove(R.shipMeshes[id].trail); });
  R.shipMeshes={};
  var list=[
    ['长矛级','lancer',0x8c3b2e],['磐石级','bulwark',0x466d8e],['剃刀级','razor',0x8c3b2e],
    ['NPB-160','ewar',0x466d8e],['盾蜂','shieldbee',0x466d8e],['刺蜂','stinger',0x8c3b2e],['补给艇','transport',0x466d8e]
  ];
  // 对比图统一展示长度（真实比例下盾蜂/刺蜂仅 2~3 单位，混排会看不清结构）
  var targetLen=13.5, slots=[[-30,132],[-10,132],[10,132],[30,132],[-20,108],[0,108],[20,108]];
  list.forEach(function(e,i){
    var c=CONFIG.CLASSES[e[0]];
    var pal=Object.assign({},SHIP.palette,{rust:e[2],glow:0x8fd6c9,engine:0x9fe8ff});
    var m=ShipBuilder.buildShip({scale:targetLen/SHIP.hull.length, variant:e[1], palette:pal, segments:16,
      engineLights:false, detail:true, merge:true, tintEmissive:1.9, metalness:0.22, roughness:0.55, heat:0.35});
    m.group.position.set(slots[i][0], slots[i][1], 0);
    m.group.userData.showVariant=e[1];
    m.group.userData.realSize=(7.0*c.size).toFixed(1);
    R.scene.add(m.group);
  });
  // 展示模式：隐藏全部 HUD 与跟随相机的恒星耀斑，给 7 舰打正面软光
  document.body.classList.add('hide-ui');
  document.querySelectorAll('.panel,#hint,#statusbar,#intro').forEach(function(el){ el.style.setProperty('display','none','important'); });
  R.sunFlare=null; R.postfx.sunVisible=false;
  R.sunLight.position.set(-30, 150, 34); R.sunLight.intensity=9.0;
  R.focusLight.position.set(10, 134, 40); R.focusLight.intensity=5.0;
  // 正侧视：模型 +X 为舰艏，相机在 +Z 水平面内，舰体沿屏幕水平向右排开
  R.camTarget.set(0,120,0); R.radius=50; R.autoCam=false; R.theta=Math.PI/2; R.phi=Math.PI/2; R.snapCamera();
  for(var k=0;k<6;k++) R.render(S,0.016);
  report.glError=R.renderer.getContext().getError();
  report.cam={pos:R.camera.position.toArray(),target:R.camTarget.toArray(),radius:R.radius,autoCam:R.autoCam,intro:R.introActive};
  report.ships=[];
  var lab=document.createElement('div');
  lab.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:99;font:12px/1.4 Consolas,monospace;color:#d6ecff;text-shadow:0 1px 4px #000;';
  var hd=document.createElement('div');
  hd.style.cssText='position:absolute;left:24px;top:20px;font-size:14px;letter-spacing:2px;color:#8fd6c9;border-left:2px solid #5fd8ff;padding-left:9px;';
  hd.textContent='舰船建模 v2 · 7 级并列对比（统一展示尺寸）';
  lab.appendChild(hd);
  // 6000 步长时推演中进入「减速占位」（反推制动）的舰级及采样次数，来源 tools/flight-deviation-verify.js
  var brake={'razor':19,'ewar':8,'bulwark':7};
  var lg=document.createElement('div');
  lg.style.cssText='position:absolute;right:24px;top:20px;text-align:right;font-size:11px;line-height:1.7;color:#ffb86b;border-right:2px solid #ff9a4d;padding-right:9px;';
  lg.innerHTML='◆ 减速占位 / 反推制动舰级<br><span style="color:#d6ecff">剃刀级 ×19 · NPB-160 ×8 · 磐石级 ×7</span><br><span style="color:#7f93a8">来源：6000 步长时飞行验证</span>';
  lab.appendChild(lg);
  var names={'lancer':'长矛级','bulwark':'磐石级','razor':'剃刀级','ewar':'NPB-160','shieldbee':'盾蜂','stinger':'刺蜂','transport':'补给艇'};
  R.scene.children.forEach(function(o){
    if(o.userData && o.userData.showVariant){
      var v=o.userData.showVariant;
      var p=o.position.clone().project(R.camera);
      var sx=(p.x*0.5+0.5)*window.innerWidth, sy=(1-(p.y*0.5+0.5))*window.innerHeight;
      report.ships.push({v:v,world:o.position.toArray(),ndc:[+p.x.toFixed(2),+p.y.toFixed(2),+p.z.toFixed(2)],decelBrake:!!brake[v]});
      var isB=!!brake[v];
      if(isB){
        var mk=document.createElement('div');
        mk.style.cssText='position:absolute;left:'+Math.round(sx-62)+'px;top:'+Math.round(sy-66)+'px;width:124px;text-align:center;font-size:11px;letter-spacing:1px;color:#ffb86b;text-shadow:0 0 8px #ff9a4d;';
        mk.textContent='◆ 减速占位 ×'+brake[v];
        lab.appendChild(mk);
      }
      var t=document.createElement('div');
      t.style.cssText='position:absolute;left:'+Math.round(sx-75)+'px;top:'+Math.round(sy+52)+'px;width:150px;text-align:center;border-top:1px solid '+(isB?'#ff9a4d':'#5fd8ff88')+';padding-top:5px;letter-spacing:1px;font-size:11px;white-space:nowrap;'+
        (isB?'color:#ffb86b;background:rgba(255,154,77,.09);border-bottom:1px solid #ff9a4d55;padding-bottom:4px;':'color:#d6ecff;');
      t.textContent=(names[v]||v)+'  ·  实尺 '+o.userData.realSize;
      lab.appendChild(t);
    }
  });
  document.body.appendChild(lab);
  return JSON.stringify(report);
})()`;
(async () => {
  const srv = await startServer(), ws = await getWs();
  sock = new WebSocket(ws);
  const errs = [];
  sock.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Runtime.exceptionThrown') errs.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errs.push(msg.params.args.map(a => a.value || a.description).join(' '));
  });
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
  const d = JSON.parse(r.result.value);
  console.log(JSON.stringify(d, null, 2));
  console.log('[运行错误]', errs.length ? errs : '无');
  await new Promise((r) => setTimeout(r, 600));
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'model-fleet.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'model-fleet.png'));
  const ok = d.nan === 0 && d.glError === 0 && errs.length === 0 &&
    Object.keys(d.variants).every(k => d.variants[k].heat && d.variants[k].damage && d.variants[k].verts > 500);
  console.log(ok ? '全部检查通过' : '存在建模异常');
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (!ok) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
