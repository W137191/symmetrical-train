/* 量化探针：测量战场尺度、舰船屏幕像素、名单渲染与逐时刻战况
 * 用法：node tools/probe.js */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const W = 1600, H = 900;
const CAND = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const exe = CAND.find((p) => fs.existsSync(p));
const PORT = 9334;
const PROFILE = path.join(os.tmpdir(), 'qwen-probe-' + Date.now());
const browser = cp.spawn(exe, [
  '--headless=new', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + PROFILE, '--no-first-run', '--no-default-browser-check',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H,
  'about:blank'
], { stdio: 'ignore' });

let seq = 0, sock;
const pending = new Map();
function send(method, params, sessionId) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    sock.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}
async function ev(s, expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }, s);
  if (r.exceptionDetails) return 'ERR ' + JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text || {}).slice(0, 400);
  return r.result.value;
}

(async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const j = await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json();
      sock = new WebSocket(j.webSocketDebuggerUrl); break;
    } catch (e) { await new Promise((r) => setTimeout(r, 300)); }
  }
  if (!sock) throw new Error('浏览器未就绪');
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); }
  };

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => send(m, p || {}, sessionId);
  await s('Network.enable'); await s('Network.setCacheDisabled', { cacheDisabled: true });
  await s('Page.enable'); await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await s('Page.navigate', { url: 'http://127.0.0.1:8123/index.html?v=' + Date.now() });
  await new Promise((r) => setTimeout(r, 4000));
  await ev(sessionId, `document.getElementById('intro').classList.add('is-hidden');
    window.DEMO.renderer.introActive=false; window.DEMO.ui.paused=true; 'ok'`);

  console.log('=== A. 尺度与投影');
  console.log(await ev(sessionId, `(function(){
    var R=window.DEMO.renderer, sim=window.DEMO.sim, out=[];
    out.push('SCENE_SCALE='+CONFIG.SCENE_SCALE+' TIME_SCALE='+CONFIG.TIME_SCALE+' 单局='+CONFIG.MAX_DURATION+'s TICK='+CONFIG.TICK);
    out.push('相机 radius='+R.radius.toFixed(0)+' fov='+R.camera.fov);
    var xs=[],ys=[],zs=[];
    sim.ships.forEach(function(sh){xs.push(sh.pos.x);ys.push(sh.pos.y);zs.push(sh.pos.z);});
    function rng(a){return Math.round(Math.min.apply(0,a))+' ~ '+Math.round(Math.max.apply(0,a))+' km';}
    out.push('舰位 X: '+rng(xs)+' | Y: '+rng(ys)+' | Z: '+rng(zs));
    out.push('换算场景跨度 X: '+(Math.max.apply(0,xs)*CONFIG.SCENE_SCALE).toFixed(1)+' ~ '+(Math.min.apply(0,xs)*CONFIG.SCENE_SCALE).toFixed(1));
    var samples=[];
    sim.ships.slice(0,3).forEach(function(sh){
      var e=R.entries && R.entries[sh.id];
      if(!e||!e.group){samples.push(sh.id+' 无网格条目 keys='+Object.keys(e||{}).join(','));return;}
      var a=e.group.getWorldPosition(new THREE.Vector3()).project(R.camera);
      samples.push(sh.id+' 屏幕('+((a.x*.5+.5)*${W}).toFixed(0)+','+((-a.y*.5+.5)*${H}).toFixed(0)+') 视野内='+(Math.abs(a.x)<1&&Math.abs(a.y)<1&&a.z<1));
    });
    out=out.concat(samples.map(function(x){return '  '+x;}));
    return out.join('\\n');})()`));

  console.log('\n=== B. 名单 DOM vs 实际');
  console.log(await ev(sessionId, `(function(){
    var sim=window.DEMO.sim;
    var blue=sim.ships.filter(function(s){return s.side==='blue';}).length;
    var red=sim.ships.filter(function(s){return s.side==='red';}).length;
    return '实际 blue='+blue+' red='+red+' 共'+sim.ships.length+
      '\\n名单条目数='+document.querySelectorAll('#roster .ship, #roster .row, #roster li').length+
      '\\n名单文本: '+document.getElementById('roster').textContent.replace(/\\s+/g,' ').slice(0,300);})()`));

  console.log('\n=== C. 逐时刻战况');
  for (const t of [300, 1000, 2000, 4000, 8000, 14000, 21600]) {
    console.log('T+' + t + ' → ' + await ev(sessionId, `(function(){
      window.DEMO.sim.reset(); window.DEMO.renderer.clearDynamic();
      for(var i=0;i<${t};i++) window.DEMO.sim.step(1);
      var sim=window.DEMO.sim, st={};
      sim.ships.forEach(function(s){ if(s.alive) st[s.state]=(st[s.state]||0)+1; });
      var xs=[]; sim.ships.forEach(function(s){ if(s.alive) xs.push(s.pos.x); });
      return '相位'+sim.director.phase+' 存活'+sim.ships.filter(function(s){return s.alive;}).length+
        ' 在飞'+sim.missiles.length+
        ' 存活X '+Math.round(Math.min.apply(0,xs))+'~'+Math.round(Math.max.apply(0,xs))+
        ' 基地X'+Math.round(sim.base.pos.x)+
        ' 状态'+JSON.stringify(st);})()`));
  }

  console.log('\n=== D. 机制自检');
  console.log(await ev(sessionId, `(function(){
    var sim=window.DEMO.sim, out=[];
    out.push('sim字段: '+Object.keys(sim).join(','));
    out.push('detectedEnemies类型: '+typeof sim.detectedEnemies);
    var sh=sim.ships.filter(function(s){return s.alive;})[0];
    if(sh) out.push('样例舰 '+sh.id+' 感知敌情 '+sim.detectedEnemies(sh).length+' 个');
    out.push('炮台 '+JSON.stringify((sim.turrets||[]).map(function(t){return t.id+':'+Math.round(t.hp);})));
    out.push('基地 '+sim.base.hp+'/'+sim.base.maxHp+' alive='+sim.base.alive);
    out.push('武器 '+Object.keys(CONFIG.WEAPONS).join(','));
    out.push('舰级 '+Object.keys(CONFIG.CLASSES).join(','));
    out.push('TACTICS '+JSON.stringify(CONFIG.TACTICS));
    out.push('DIRECTOR '+JSON.stringify(CONFIG.DIRECTOR));
    return out.join('\\n');})()`));

  await s('Browser.close').catch(() => {});
  setTimeout(() => { try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {} process.exit(0); }, 500);
})().catch((e) => { console.error('失败:', e.message); browser.kill('SIGKILL'); process.exit(1); });
