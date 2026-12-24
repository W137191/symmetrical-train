/* 环绕式喷嘴验证：数量(4~6)、前后左右镜像对称、独立可调、合并豁免、主视角可见性，
 * 并生成近景截图 shots/nozzles-closeup.png。
 * 用法：node tools/nozzles-verify.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const W = 1600, H = 900, ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CAND = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const exe = CAND.find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器可执行文件'); process.exit(2); }
const http = require('http'), servePort = 8139;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const fp = path.join(ROOT, p);
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
      const ext = path.extname(fp);
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(servePort, '127.0.0.1', () => resolve(srv));
  });
}
const PORT = 9350, PROFILE = path.join(os.tmpdir(), 'nozzles-' + Date.now());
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
let seq = 0, sock; const pending = new Map();
function send(method, params, sessionId) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    sock.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

const EXPR = `(function(){
  var D=window.DEMO, R=D.renderer, S=D.sim, T=window.THREE;
  var out={forms:{},nan:0,glError:0,overrides:null};
  var forms=['capital','lancer','bulwark','escort','razor','ewar','drone','shieldbee','stinger','transport'];
  forms.forEach(function(v){
    var b=ShipBuilder.buildShip({variant:v,merge:true,detail:true,segments:16,engineLights:false});
    var defs=ShipBuilder.NOZZLE_LAYOUTS[v], nz=ShipBuilder.getNozzles(b.group);
    var meshCount=0, bad=0;
    b.parts.nozzles.traverse(function(o){
      if(!o.isMesh) return;
      meshCount++;
      var a=o.geometry.attributes.position;
      for(var i=0;i<a.array.length;i++) if(!isFinite(a.array[i])) { bad++; out.nan++; break; }
    });
    // 前后左右镜像对称检查
    var byId={}; nz.forEach(function(n){byId[n.userData.id]=n;});
    var sym=true;
    ['fore','aft'].forEach(function(p){
      var a=byId[p+'-dorsal'], c=byId[p+'-ventral'];
      if(!a||!c) sym=false;
      else if(Math.abs(a.position.x-c.position.x)>1e-6||Math.abs(a.position.y+c.position.y)>1e-6||Math.abs(a.position.z-c.position.z)>1e-6) sym=false;
    });
    if(byId['mid-port']&&byId['mid-starboard']){
      var p=byId['mid-port'], q=byId['mid-starboard'];
      if(Math.abs(p.position.x-q.position.x)>1e-6||Math.abs(p.position.y+q.position.y)>1e-6||Math.abs(p.position.z+q.position.z)>1e-6) sym=false;
    }
    // 主视角可见性：侧视背腹对超出舰体半高，俯视左右对超出舰体半宽
    var f=ShipBuilder.FORMS[v], visibleSide=true, visibleTop=true;
    ['fore','aft'].forEach(function(p){
      ['dorsal','ventral'].forEach(function(s){
        var n=byId[p+'-'+s]; if(!n) return;
        var sec=sectionAtLocal(f,n.position.x);
        if(Math.abs(n.position.y)<=sec.ry) visibleSide=false;
      });
    });
    if(byId['mid-port']){
      var sec2=sectionAtLocal(f,byId['mid-port'].position.x);
      if(Math.abs(byId['mid-port'].position.z)<=sec2.rz) visibleTop=false;
    }
    out.forms[v]={count:nz.length,defs:defs.length,idList:nz.map(function(n){return n.userData.id;}),
      meshes:meshCount,sym:sym,visibleSide:visibleSide,visibleTop:visibleTop,bad:bad,
      noMerge:!!b.parts.nozzles.userData.noMerge};
  });
  function sectionAtLocal(f,x){
    var s=f.sections;
    if(x<=s[0][0]) return {ry:s[0][1],rz:s[0][2]};
    for(var i=0;i<s.length-1;i++){
      if(x>=s[i][0]&&x<=s[i+1][0]){
        var t=(x-s[i][0])/(s[i+1][0]-s[i][0]); t=t*t*(3-2*t);
        return {ry:s[i][1]+(s[i+1][1]-s[i][1])*t,rz:s[i][2]+(s[i+1][2]-s[i][2])*t};
      }
    }
    var last=s[s.length-1]; return {ry:last[1],rz:last[2]};
  }

  // 独立可调性：仅修改 fore-dorsal 的位置/朝向/尺寸，其余喷嘴必须不变
  var cfg=[{id:'fore-dorsal',pos:[155,42,0],dir:[0,0,1],size:1.75}];
  var b2=ShipBuilder.buildShip({variant:'lancer',merge:true,nozzleConfig:cfg,engineLights:false});
  var nz2=ShipBuilder.getNozzles(b2.group), by2={};
  nz2.forEach(function(n){by2[n.userData.id]=n;});
  var target=by2['fore-dorsal'], other=by2['aft-dorsal'];
  var def0=ShipBuilder.NOZZLE_LAYOUTS.lancer.filter(function(d){return d.id==='fore-dorsal';})[0];
  var def1=ShipBuilder.NOZZLE_LAYOUTS.lancer.filter(function(d){return d.id==='aft-dorsal';})[0];
  var dir=new T.Vector3(1,0,0).applyQuaternion(target.quaternion);
  out.overrides={
    posOk:target.position.distanceTo(new T.Vector3(155,42,0))<1e-6,
    dirOk:dir.distanceTo(new T.Vector3(0,0,1))<1e-5,
    sizeOk:Math.abs(target.scale.x-1.75)<1e-6,
    otherUnchanged:other.position.distanceTo(new T.Vector3(def1.pos[0],def1.pos[1],def1.pos[2]))<1e-6
      && Math.abs(other.scale.x-1)<1e-6,
    setNozzleOk:(function(){
      ShipBuilder.setNozzle(other,{pos:[def1.pos[0]-10,def1.pos[1],def1.pos[2]],size:1.3});
      return Math.abs(other.position.x-(def1.pos[0]-10))<1e-6 && Math.abs(other.scale.x-1.3)<1e-6;
    })()
  };

  // 近景展示：长矛级(6) / 磐石级(6) / 盾蜂(4)，3/4 视角
  D.ui.paused=true; R.introActive=false;
  document.getElementById('intro').classList.add('is-hidden');
  S.ships=[]; S.missiles=[]; S.decoys=[];
  Object.keys(R.shipMeshes).forEach(function(id){ R.scene.remove(R.shipMeshes[id].group); R.scene.remove(R.shipMeshes[id].trail); });
  R.shipMeshes={};
  document.body.classList.add('hide-ui');
  document.querySelectorAll('.panel,#hint,#statusbar,#intro').forEach(function(el){ el.style.setProperty('display','none','important'); });
  R.sunFlare=null; R.postfx.sunVisible=false;
  R.sunLight.position.set(-30,150,34); R.sunLight.intensity=9.0;
  R.focusLight.position.set(10,134,40); R.focusLight.intensity=5.0;
  var show=[['长矛级','lancer',0x8c3b2e,-22,6],['磐石级','bulwark',0x466d8e,0,6],['盾蜂','shieldbee',0x466d8e,22,4]];
  show.forEach(function(e){
    var pal=Object.assign({},SHIP.palette,{rust:e[2],glow:0x8fd6c9,engine:0x9fe8ff});
    var m=ShipBuilder.buildShip({scale:16/SHIP.hull.length,variant:e[1],palette:pal,segments:16,
      engineLights:false,detail:true,merge:true,tintEmissive:1.9,metalness:0.22,roughness:0.55,heat:0.35});
    m.group.position.set(e[3],120,0);
    m.group.userData.showNozzle=e[4];
    R.scene.add(m.group);
  });
  R.camTarget.set(0,120,0); R.radius=44; R.autoCam=false; R.theta=1.42; R.phi=1.28; R.snapCamera();
  for(var k=0;k<6;k++) R.render(S,0.016);
  out.glError=R.renderer.getContext().getError();
  var lab=document.createElement('div');
  lab.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:99;font:12px/1.5 Consolas,monospace;color:#d6ecff;text-shadow:0 1px 4px #000;';
  var hd=document.createElement('div');
  hd.style.cssText='position:absolute;left:24px;top:20px;font-size:14px;letter-spacing:2px;color:#8fd6c9;border-left:2px solid #5fd8ff;padding-left:9px;';
  hd.textContent='环绕式姿控 / 反推喷嘴 · 独立可调部件';
  lab.appendChild(hd);
  var lg=document.createElement('div');
  lg.style.cssText='position:absolute;right:24px;top:20px;text-align:right;font-size:11px;line-height:1.7;color:#ffb86b;border-right:2px solid #ff9a4d;padding-right:9px;';
  lg.innerHTML='前对 +X（反推制动）· 后对 -X（前进助推）<br>中对 ±Z（横移）· 4~6 个 / 舰<br><span style="color:#7f93a8">每个喷嘴独立 Group，可改 pos / dir / size</span>';
  lab.appendChild(lg);
  var names={'lancer':'长矛级 · 6 喷嘴','bulwark':'磐石级 · 6 喷嘴','shieldbee':'盾蜂 · 4 喷嘴'};
  R.scene.children.forEach(function(o){
    if(!(o.userData && o.userData.showNozzle)) return;
    var p=o.position.clone().project(R.camera);
    var sx=(p.x*0.5+0.5)*window.innerWidth, sy=(1-(p.y*0.5+0.5))*window.innerHeight;
    var t=document.createElement('div');
    t.style.cssText='position:absolute;left:'+Math.round(sx-70)+'px;top:'+Math.round(sy+62)+'px;width:140px;text-align:center;border-top:1px solid #5fd8ff88;padding-top:5px;letter-spacing:1px;font-size:11px;white-space:nowrap;';
    lab.appendChild(t);
    var key=o.userData.showNozzle===4?'shieldbee':o.userData.showNozzle===6&&o.position.x<0?'lancer':'bulwark';
    t.textContent=names[key];
  });
  document.body.appendChild(lab);
  return JSON.stringify(out);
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
  console.table(Object.keys(d.forms).map((k) => Object.assign({ form: k }, d.forms[k], { idList: undefined })));
  console.log('独立可调:', JSON.stringify(d.overrides));
  console.log('NaN:', d.nan, 'GL 错误:', d.glError, '[运行错误]', errs.length ? errs : '无');
  const ok = d.nan === 0 && d.glError === 0 && errs.length === 0 &&
    Object.keys(d.forms).every((k) => {
      const f = d.forms[k];
      return f.count === f.defs && f.count >= 4 && f.count <= 6 && f.meshes > 0 &&
        f.sym && f.visibleSide && f.visibleTop && f.bad === 0 && f.noMerge;
    }) &&
    Object.keys(d.overrides).every((k) => d.overrides[k]);
  console.log(ok ? '全部检查通过' : '存在喷嘴异常');
  await new Promise((r) => setTimeout(r, 500));
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'nozzles-closeup.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'nozzles-closeup.png'));
  await s('Runtime.evaluate', { expression: `(function(){
    var R=window.DEMO.renderer, S=window.DEMO.sim;
    R.scene.children.forEach(function(o){ if(o.userData && o.userData.showNozzle && o.position.x!==0) o.visible=false; });
    R.radius=22; R.theta=1.05; R.phi=1.12; R.snapCamera();
    for(var k=0;k<6;k++) R.render(S,0.016);
  })()`, returnByValue: true });
  await new Promise((r) => setTimeout(r, 400));
  const shot2 = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'nozzles-detail.png'), Buffer.from(shot2.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'nozzles-detail.png'));
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (!ok) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
