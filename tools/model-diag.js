/* 建模 NaN 定向诊断：逐个舰级、逐个部件扫描 position 属性 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const ROOT = path.join(__dirname, '..');
const CAND = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];
const exe = CAND.find((p) => fs.existsSync(p));
const http = require('http'), servePort = 8134;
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
const PORT = 9345, PROFILE = path.join(os.tmpdir(), 'mdiag-' + Date.now());
const browser = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });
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
  var bad=[], total=0;
  Object.keys(ShipBuilder.FORMS).forEach(function(v){
    [false,true].forEach(function(mrg){
      var built=ShipBuilder.buildShip({variant:v, merge:mrg, engineLights:false, detail:true, segments:8, tintEmissive:1.9, metalness:0.22, roughness:0.55});
      built.group.updateMatrixWorld(true);
      built.group.traverse(function(o){
        if(!o.isMesh && !o.isLine) return;
        total++;
        if(o.matrixWorld.elements.some(function(x){return !isFinite(x);})){
          var pname=''; var cur=o; while(cur){ if(cur.name){pname=cur.name;break;} cur=cur.parent; }
          bad.push({variant:v,merge:mrg,part:pname,geo:o.geometry.type,params:o.geometry.parameters,pos:o.position.toArray(),quat:o.quaternion.toArray()});
        }
        ['position','normal','color','uv'].forEach(function(k){
          var a=o.geometry.attributes[k];
          if(!a) return;
          for(var i=0;i<a.count;i++){
            var vals=[];
            for(var c=0;c<a.itemSize;c++) vals.push(a.array[i*a.itemSize+c]);
            if(vals.some(function(x){return !isFinite(x);})){
              bad.push({variant:v,merge:mrg,type:o.type,geo:o.geometry.type,attr:k,idx:i,val:vals});
              return;
            }
          }
        });
      });
    });
  });
  return JSON.stringify({total:total,bad:bad.slice(0,30),badCount:bad.length});
})()`;
(async () => {
  const srv = await startServer(), ws = await getWs();
  sock = new WebSocket(ws);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); } };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, prm) => send(m, prm || {}, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  await s('Page.navigate', { url: 'http://127.0.0.1:' + servePort + '/index.html?v=' + Date.now() });
  await new Promise((r) => setTimeout(r, 2500));
  const r = await s('Runtime.evaluate', { expression: EXPR, returnByValue: true });
  console.log(r.result.value);
  try { srv.close(); } catch (_) {}
  browser.kill('SIGKILL');
})().catch((e) => { console.error(e); try { browser.kill('SIGKILL'); } catch (_) {} process.exit(1); });
