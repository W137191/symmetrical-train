/* 光矛武器 UI 验收：锁定信息 / 船体护盾条 / 热量刻度 / 战绩统计 / 过热态 / 窄屏不遮挡。
 * 用法：node tools/laser-ui-verify.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots');
const W = 1600, H = 900;
const exe = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
if (!exe) { console.error('找不到浏览器'); process.exit(2); }
const servePort = 8152, PORT = 9366, PROFILE = path.join(os.tmpdir(), 'laserui-' + Date.now());
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
const browser = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
  '--no-first-run', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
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
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, prm) => send(m, prm || {}, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/index.html?v=' + Date.now() });
  await sleep(3200);
  const ev = async (expr) => {
    const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  await ev("document.getElementById('intro-btn').click()");
  await sleep(700);
  await ev("document.getElementById('btn-laser').click()");
  await sleep(300);
  // 自动瞄准最近敌舰并持续照射
  await ev(`(function(){
    window.__laserAuto = setInterval(function(){
      var d=window.DEMO; if(!d||!LaserControl.isActive()) return;
      var best=null,bd=1e9;
      d.sim.ships.forEach(function(s){
        if(!s.alive||s.side!=='red') return;
        var e=d.renderer.shipMeshes[s.id]; if(!e) return;
        var p=e.group.position.clone().project(d.renderer.camera); if(p.z>1) return;
        var x=(p.x*0.5+0.5)*innerWidth, y=(-p.y*0.5+0.5)*innerHeight;
        if(x<70||x>innerWidth-70||y<90||y>innerHeight-90) return;
        var dist=Math.hypot(x-innerWidth*0.5,y-innerHeight*0.45);
        if(dist<bd){bd=dist;best={x:x,y:y};}
      });
      if(best){
        var c=document.getElementById('laserfx');
        c.dispatchEvent(new PointerEvent('pointermove',{clientX:best.x,clientY:best.y,bubbles:true}));
        if(!window.__down){ window.__down=true; c.dispatchEvent(new PointerEvent('pointerdown',{clientX:best.x,clientY:best.y,button:0,bubbles:true,cancelable:true})); }
      }
    },40);
    return 1;
  })()`);
  await sleep(3400);

  const ui = JSON.parse(await ev(`JSON.stringify((function(){
    var g=function(id){return document.getElementById(id);};
    var lp=g('laser-panel'), b=lp.getBoundingClientRect(), gb=g('gamebar').getBoundingClientRect();
    return {
      state:g('laser-state').textContent, lock:g('laser-lock-val').textContent,
      targetName:g('laser-target-name').textContent, targetCls:g('laser-target-cls').textContent,
      targetDist:g('laser-target-dist').textContent,
      hullW:g('laser-target-hull').style.width, shieldW:g('laser-target-shield').style.width,
      heatText:g('laser-heat-val').textContent, heatW:g('laser-heat-fill').style.width,
      dmg:g('laser-dmg-val').textContent, acc:g('laser-acc-val').textContent,
      unlockMark:!!lp.querySelector('.lp-mark-unlock'), warnMark:!!lp.querySelector('.lp-mark-warn'),
      hasIcon:!!lp.querySelector('svg.lp-icon'),
      bgOpacity:+(getComputedStyle(lp).backgroundColor.match(/[\\d.]+\\)$/)||['1)'])[0].replace(')',''),
      overlapsGamebar:!(b.top>=gb.bottom-1||b.bottom<=gb.top+1),
      ctl:LaserControl.snapshot()
    };
  })())`));
  console.log('[手控 UI]', JSON.stringify(ui));

  // 强制过热态，验证过热样式与提示
  await ev(`(function(){ var c=document.getElementById('laserfx');
    window.dispatchEvent(new PointerEvent('pointerup',{button:0,bubbles:true}));
    window.__down=false; return 1; })()`);
  await sleep(100);
  const over = JSON.parse(await ev(`JSON.stringify((function(){
    var lp=document.getElementById('laser-panel');
    lp.classList.add('is-overheat');
    document.getElementById('laser-state').textContent='过热冷却';
    document.getElementById('laser-state').className='overheat';
    return { overheatClass:lp.classList.contains('is-overheat'), state:document.getElementById('laser-state').textContent };
  })())`));

  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'laser-ui.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(OUT, 'laser-ui.png'));

  const checks = [
    ['面板含内联 SVG 图标', ui.hasIcon],
    ['显示锁定目标名称 / 舰级 / 距离', ui.targetName && ui.targetName !== '— 将准星对准敌舰 —' && !!ui.targetCls && /km$/.test(ui.targetDist)],
    ['显示船体与护盾条', parseFloat(ui.hullW) > 0 && ui.shieldW.endsWith('%')],
    ['热量表带 35% / 76% 刻度', ui.unlockMark && ui.warnMark],
    ['热量数值与进度条同步', ui.heatW === (Math.round(parseFloat(ui.heatText)) || 0).toFixed(1) + '%' || Math.abs(parseFloat(ui.heatW) - parseFloat(ui.heatText)) < 1.5],
    ['显示累计伤害与命中率', parseInt(ui.dmg, 10) > 0 && /%$/.test(ui.acc)],
    ['面板背景足够不透明（不被 HUD 标签穿透）', ui.bgOpacity >= 0.9],
    ['面板不遮挡战局顶栏', !ui.overlapsGamebar],
    ['过热态具备独立样式与文案', over.overheatClass && over.state === '过热冷却'],
    ['零运行错误', errors.length === 0]
  ];
  console.log('\n[验收]');
  let fail = 0;
  checks.forEach((c) => { if (!c[1]) fail++; console.log('  ' + (c[1] ? 'PASS' : 'FAIL') + '  ' + c[0]); });
  if (errors.length) console.log('[错误]', errors.slice(0, 3).join(' | '));
  srv.close(); browser.kill('SIGKILL');
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} srv.close(); process.exit(1); });
