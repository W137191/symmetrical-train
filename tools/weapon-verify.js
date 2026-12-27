/* 武备模型一致性验收：核对主炮塔 / 近防炮 / 导弹挂架 / 护盾环 / 光束起束 / 弹体
 * 相对舰体截面的安装高度、贴面连接、比例、对称性与渲染绑定，并产出近景截图。
 * 用法：node tools/weapon-verify.js */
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
const http = require('http'), servePort = 8162;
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
const PORT = 9386, PROFILE = path.join(os.tmpdir(), 'weapon-verify-' + Date.now());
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
  var out={forms:{},beam:null,nan:0,glError:0,projGeo:false};
  var forms=['capital','lancer','bulwark','escort','razor','ewar','drone','shieldbee','stinger','transport'];
  function secAt(f,x){var s=f.sections;if(x<=s[0][0])return{ry:s[0][1],rz:s[0][2],shape:s[0][3]};var last=s[s.length-1];if(x>=last[0])return{ry:last[1],rz:last[2],shape:last[3]};
    for(var i=0;i<s.length-1;i++){if(x>=s[i][0]&&x<=s[i+1][0]){var t=(x-s[i][0])/(s[i+1][0]-s[i][0]);t=t*t*(3-2*t);return{ry:s[i][1]+(s[i+1][1]-s[i][1])*t,rz:s[i][2]+(s[i+1][2]-s[i][2])*t,shape:t<0.5?s[i][3]:s[i+1][3]};}}return{ry:last[1],rz:last[2],shape:last[3]};}
  function spow(v,p){return (v<0?-1:1)*Math.pow(Math.abs(v),p);}
  function secPt(a,ry,rz,shape){var p=shape==='diamond'?1:shape==='hex'?.78:.56;return[ry*spow(Math.cos(a),p),rz*spow(Math.sin(a),p)];}
  function secNormal(a,ry,rz,shape){var e=1e-3,p0=secPt(a-e,ry,rz,shape),p1=secPt(a+e,ry,rz,shape);
    var ny=p1[1]-p0[1],nz=-(p1[0]-p0[0]),py=(p0[0]+p1[0])*.5,pz=(p0[1]+p1[1])*.5;
    if(ny*py+nz*pz<0){ny=-ny;nz=-nz;}var l=Math.hypot(ny,nz)||1;return[ny/l,nz/l];}
  function scan(grp){var bad=0,n=0;grp.traverse(function(o){if(!o.isMesh&&!o.isLine)return;n++;var a=o.geometry.attributes.position;if(!a)return;
    for(var i=0;i<a.array.length;i++)if(!isFinite(a.array[i])){bad++;break;}});return{meshes:n,bad:bad};}

  forms.forEach(function(v){
    var f=ShipBuilder.FORMS[v], b=ShipBuilder.buildShip({variant:v,merge:false,detail:true,segments:16,engineLights:false});
    var size=ShipBuilder.modelSize(v), muzzle=ShipBuilder.muzzle(v), info={size:+size.length.toFixed(1),muzzle:[+muzzle.x.toFixed(1),+muzzle.y.toFixed(1),+muzzle.z.toFixed(1)]};
    if(b.parts.mainTurret){
      var t=f.turret, sec=secAt(f,t.x), bodyW=t.bodyW||10, bodyL=t.bodyL||11, bodyH=bodyW*.42, pedR=bodyW*.78;
      var rise=Math.max(2.2,Math.min(4.0,bodyW*.24))*.55, pedTop=sec.ry+rise;
      var minRy=Math.min(sec.ry,secAt(f,t.x-pedR).ry,secAt(f,t.x+pedR).ry), pedBottom=minRy-.8;
      var bodyY=pedTop+bodyH*.5-.35, bodyTop=bodyY+bodyH*.5;
      var tipX=t.x+2+bodyL*.5-1.2+t.barrelL;
      var box=new T.Box3().setFromObject(b.parts.mainTurret), sc=scan(b.parts.mainTurret);
      out.nan+=sc.bad;
      info.turret={
        surfaceY:+sec.ry.toFixed(1), visibleAboveHull:+(bodyTop-sec.ry).toFixed(2),
        heightRatio:+((bodyTop-sec.ry)/sec.ry).toFixed(2),
        pedBottom:+pedBottom.toFixed(1), minDeckY:+minRy.toFixed(1),
        bboxMinY:+box.min.y.toFixed(1), bboxMaxY:+box.max.y.toFixed(1),
        tipX:+tipX.toFixed(1), barrelRatio:+(t.barrelL/size.length).toFixed(3),
        muzzleMatch:Math.abs(muzzle.x-tipX)<.01&&Math.abs(muzzle.y-bodyY)<.01,
        meshes:sc.meshes,bad:sc.bad
      };
    }
    if(b.parts.ciws){
      var arr=[], ciwsBodies=0, badFusion=0, sym=true, byKey={};
      var bases=[];
      b.parts.ciws.traverse(function(o){
        if(o.isMesh&&o.geometry&&o.geometry.type==='CylinderGeometry'&&Math.abs(o.geometry.parameters.height-2.6)<.01){
          bases.push(o); ciwsBodies++;
        }
      });
      var used={};
      (f.ciws||[]).forEach(function(u){
        var x=u[0],a=u[1]*Math.PI/180,sec=secAt(f,x),pt=secPt(a,sec.ry,sec.rz,sec.shape),n=secNormal(a,sec.ry,sec.rz,sec.shape);
        // 按最近基座中心配对，避免排序与配置顺序不一致
        var base=null,best=1e9;
        for(var bi=0;bi<bases.length;bi++){
          if(used[bi])continue;
          var c=bases[bi].position;
          var dd=Math.pow(c.x-x,2)+Math.pow(c.y-(pt[0]+n[0]*.65),2)+Math.pow(c.z-(pt[1]+n[1]*.65),2);
          if(dd<best){best=dd;base=bases[bi];var idx=bi;}
        }
        if(base)used[idx]=true;
        var along=base?((base.position.y-pt[0])*n[0]+(base.position.z-pt[1])*n[1]):NaN;
        var embed=along-2.6*.5; // <0 表示基座底面嵌入舰体
        if(!isFinite(embed)||embed>0.01||embed<-2.6) badFusion++;
        if(Math.sin(a))byKey[x+'|'+(-u[1])]=true;
        arr.push({x:x,ang:u[1],embed:+embed.toFixed(2),protrude:+(along+2.6*.5).toFixed(2)});
      });
      (f.ciws||[]).forEach(function(u){
        var a=u[1]*Math.PI/180;
        if(Math.sin(a)){ if(!byKey[u[0]+'|'+(-u[1])])sym=false; }
      });
      // 中轴背/腹炮座（ang=0/180）按舰级配置单独布置，不做左右镜像要求
      var sc2=scan(b.parts.ciws); out.nan+=sc2.bad;
      info.ciws={count:arr.length,bases:ciwsBodies,sym:sym,badFusion:badFusion,detail:arr,meshes:sc2.meshes,bad:sc2.bad};
    }
    info.missileRack=!!f.missiles; info.shieldRing=!!f.shieldRing;
    if(f.missiles||f.shieldRing){
      var sc3=scan(b.parts.tiles); out.nan+=sc3.bad;
      info.attachmentBad=sc3.bad;
    }
    out.forms[v]=info;
  });

  // 光束起束绑定：给一艘舰与旗舰一个模拟照射目标，检查起束点与炮口一致
  var ship=S.ships[0];
  if(ship){
    var entry=R.shipMeshes[ship.id];
    if(!entry){ entry=R.makeShipMesh(ship); R.shipMeshes[ship.id]=entry; }
    ship.alive=true;
    out.beamVariant=ship.cls;
    function scenePosLocalFor(e){
      var S2=CONFIG.SCENE_SCALE;
      var v3=e.group.userData.muzzleLocal.clone().applyQuaternion(e.group.quaternion);
      return new T.Vector3(ship.pos.x*S2+v3.x,ship.pos.y*S2+v3.y,ship.pos.z*S2+v3.z);
    }
    var expected=scenePosLocalFor(entry);
    ship.beam={x:ship.pos.x+3000,y:ship.pos.y,z:ship.pos.z};
    S.manualBeam={x:S.base.pos.x-20000,y:S.base.pos.y,z:S.base.pos.z};
    R.syncBeams(S);
    var p=R.beamPool[0];
    var from=p.position.clone();
    out.beam={
      hasMuzzleLocal:!!entry.group.userData.muzzleLocal,
      muzzleOffset:+entry.group.userData.muzzleLocal.length().toFixed(2),
      originErr:+from.distanceTo(expected).toFixed(5),
      baseHasMuzzle:!!(R.baseGroup&&R.baseGroup.userData.muzzleLocal),
      baseOffset:+(R.baseGroup&&R.baseGroup.userData.muzzleLocal?R.baseGroup.userData.muzzleLocal.length():0).toFixed(2)
    };
    ship.beam=null; S.manualBeam=null;
  }
  out.projGeo=!!(R._projGeo&&R._projGeo.missile&&R._projGeo.kinetic);

  // 武备近景：长矛级 / 磐石级 / 刺蜂 / 盾蜂，3/4 视角
  D.ui.paused=true; R.introActive=false;
  document.getElementById('intro').classList.add('is-hidden');
  S.ships=[]; S.missiles=[]; S.decoys=[]; S.manualBeam=null;
  Object.keys(R.shipMeshes).forEach(function(id){ R.scene.remove(R.shipMeshes[id].group); R.scene.remove(R.shipMeshes[id].trail); });
  R.shipMeshes={}; R.baseGroup.visible=false;
  document.body.classList.add('hide-ui');
  document.querySelectorAll('.panel,#hint,#statusbar,#intro').forEach(function(el){ el.style.setProperty('display','none','important'); });
  R.sunFlare=null; R.postfx.sunVisible=false;
  R.sunLight.position.set(-30,150,34); R.sunLight.intensity=9.0;
  R.focusLight.position.set(10,134,40); R.focusLight.intensity=5.0;
  [['lancer',0x8c3b2e,-26,8,15],['bulwark',0x466d8e,-7,8,15],['stinger',0x8c3b2e,10,8,15],['shieldbee',0x466d8e,26,8,15]].forEach(function(e){
    var pal=Object.assign({},SHIP.palette,{rust:e[1],glow:0x8fd6c9,engine:0x9fe8ff});
    var m=ShipBuilder.buildShip({scale:15/SHIP.hull.length,variant:e[0],palette:pal,segments:16,
      engineLights:false,detail:true,merge:true,tintEmissive:1.9,metalness:0.22,roughness:0.55,heat:.3});
    m.group.position.set(e[2],120,0); m.group.userData.showWeapon=e[0]; R.scene.add(m.group);
  });
  R.camTarget.set(0,120,0); R.radius=44; R.autoCam=false; R.theta=1.28; R.phi=1.22; R.snapCamera();
  for(var k=0;k<6;k++) R.render(S,0.016);
  out.glError=R.renderer.getContext().getError();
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
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  const d = JSON.parse(r.result.value);
  const fails = [];
  for (const [k, f] of Object.entries(d.forms)) {
    if (f.turret) {
      const t = f.turret;
      if (t.visibleAboveHull < 2.0) fails.push(k + ' 主炮塔埋入舰体');
      if (t.heightRatio < 0.25 || t.heightRatio > 1.0) fails.push(k + ' 主炮塔露出比例失调 ' + t.heightRatio);
      if (t.pedBottom > t.minDeckY) fails.push(k + ' 炮座未压到斜面甲板');
      if (t.bboxMinY > t.surfaceY) fails.push(k + ' 炮塔与舰体无接触');
      if (t.barrelRatio > 0.12) fails.push(k + ' 炮管过长 ' + t.barrelRatio);
      if (!t.muzzleMatch) fails.push(k + ' 炮口坐标与建模不一致');
    }
    if (f.ciws) {
      const c = f.ciws;
      if (c.count !== c.bases || c.badFusion > 0) fails.push(k + ' CIWS 基座悬空/穿模 ' + c.badFusion);
      if (!c.sym) fails.push(k + ' CIWS 左右不对称');
    }
    if (f.attachmentBad) fails.push(k + ' 挂架/护盾环几何 NaN');
  }
  if (!d.beam || !d.beam.hasMuzzleLocal || !d.beam.baseHasMuzzle) fails.push('光束未绑定炮口');
  else {
    if (d.beam.originErr > 0.01) fails.push('光束起点偏离炮口 ' + d.beam.originErr);
    if (d.beam.muzzleOffset < 1 || d.beam.baseOffset < 1) fails.push('炮口偏移过小');
  }
  if (!d.projGeo) fails.push('弹体几何未共享');
  if (d.nan || d.glError || errs.length) fails.push('NaN/GL/运行错误: ' + d.nan + '/' + d.glError + '/' + errs.length);
  console.table(Object.entries(d.forms).map(([k, f]) => ({
    form: k, length: f.size, visibleAboveHull: f.turret?.visibleAboveHull, heightRatio: f.turret?.heightRatio,
    pedContact: f.turret ? f.turret.pedBottom <= f.turret.minDeckY : null, muzzle: f.turret?.muzzleMatch,
    ciws: f.ciws ? f.ciws.count : 0, ciwsFusionBad: f.ciws?.badFusion, ciwsSym: f.ciws?.sym,
    rack: f.missileRack, ring: f.shieldRing
  })));
  console.log('光束起束:', JSON.stringify(d.beam));
  console.log('NaN:', d.nan, 'GL 错误:', d.glError, '[运行错误]', errs.length ? errs : '无');
  const ok = fails.length === 0;
  console.log(ok ? 'WEAPON MODEL CONSISTENCY PASS' : 'WEAPON MODEL CONSISTENCY FAIL: ' + fails.join('; '));
  await new Promise((r) => setTimeout(r, 500));
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'weapon-closeup.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'weapon-closeup.png'));
  await s('Runtime.evaluate', { expression: `(function(){
    var R=window.DEMO.renderer, S=window.DEMO.sim;
    R.scene.children.forEach(function(o){ if(o.userData&&o.userData.showWeapon) o.visible=(o.userData.showWeapon==='bulwark'); });
    R.camTarget.set(-7,120,0); R.radius=20; R.theta=1.25; R.phi=1.08; R.snapCamera();
    for(var k=0;k<6;k++) R.render(S,0.016);
  })()`, returnByValue: true });
  await new Promise((r) => setTimeout(r, 400));
  const shot2 = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'weapon-detail.png'), Buffer.from(shot2.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'weapon-detail.png'));
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
  if (!ok) process.exit(1);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
