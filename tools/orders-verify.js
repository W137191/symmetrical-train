/* 战术指令玩法验证：确认指令能真正改变 AI 行为（目标/开火/站位/撤退），
 * 而非只是 UI 上的高亮切换。用法：node tools/orders-verify.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http');

const ROOT = path.join(__dirname, '..');
const PORT = 9349, SPORT = 8131;
const PROFILE = path.join(os.tmpdir(), 'orders-' + Date.now());
const exe = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find(function (p) { return fs.existsSync(p); });
if (!exe) { console.error('找不到浏览器'); process.exit(2); }

const srv = http.createServer(function (req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('404'); return; }
  const ext = path.extname(fp);
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});

const browser = cp.spawn(exe, [
  '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu-sandbox',
  '--enable-unsafe-swiftshader', '--window-size=1600,900', 'about:blank'
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 60; i++) {
    try { return (await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json()).webSocketDebuggerUrl; }
    catch (e) { await new Promise(function (r) { setTimeout(r, 300); }); }
  }
  throw new Error('调试端口未就绪');
}
let seq = 0, sock; const pending = new Map();
function send(method, params, sessionId) {
  return new Promise(function (res, rej) {
    const id = ++seq; pending.set(id, { res, rej });
    sock.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

(async () => {
  await new Promise(function (r) { srv.listen(SPORT, '127.0.0.1', r); });
  const wsUrl = await getWs();
  sock = new WebSocket(wsUrl);
  await new Promise(function (res, rej) { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = function (m) {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
    }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = function (m, p) { return send(m, p || {}, sessionId); };
  await s('Runtime.enable');
  await s('Network.enable');
  await s('Network.setCacheDisabled', { cacheDisabled: true });
  await s('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  const errs = [];
  sock.addEventListener('message', function (m) {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errs.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
  });

  await s('Page.navigate', { url: 'http://127.0.0.1:' + SPORT + '/index.html?v=' + Date.now() });
  await new Promise(function (r) { setTimeout(r, 3500); });

  const res = await s('Runtime.evaluate', {
    expression: `(function(){
      var out = {}, sim = window.DEMO.sim, ui = window.DEMO.ui;
      window.DEMO.ui.paused = true;
      var blue = sim.ships.filter(function(x){return x.alive && x.side==='blue';});
      var red = sim.ships.filter(function(x){return x.alive && x.side==='red';});
      var s0 = blue[0], foe = red[0];
      if(!s0 || !foe) return JSON.stringify({error:'no ships'});

      // 1. 下达 FOCUS，验证字段与日志
      var okFocus = sim.issueOrder(s0.id, 'FOCUS', foe.id);
      out.focus = { ok: okFocus, order: s0.order, targetId: s0.orderTargetId === foe.id,
                    logged: sim.events.some(function(e){return e.type==='order' && e.text.indexOf('集火')>=0;}) };

      // 2. 非法指令：敌方舰 / 集火友军 / 未知模式
      out.reject = {
        enemy: sim.issueOrder(foe.id, 'HOLD'),
        friendlyFocus: sim.issueOrder(s0.id, 'FOCUS', blue[1] ? blue[1].id : s0.id),
        badMode: sim.issueOrder(s0.id, 'BOGUS')
      };

      // 2.5 把蓝舰放到红舰交战距离内，并预热感知累积（detectDelay=45s），
      //     确保进入"已感知敌人"的交战态，否则测不到开火意图
      function placeNear(dx){
        s0.pos.x = foe.pos.x + dx; s0.pos.y = foe.pos.y + 500; s0.pos.z = foe.pos.z + 500;
        s0.vel.x = s0.vel.y = s0.vel.z = 0;
        sim.detectMap = sim.detectMap || {};
        sim.detectMap[s0.id+'>'+foe.id] = 999;
      }
      placeNear(9000);
      sim.issueOrder(s0.id, 'AUTO');
      sim.step(1);
      out.engaged = { state: s0.state, hasTarget: !!s0.targetId, fireIntent: s0.fireIntent };

      // 3. HOLDFIRE 在交战态下真正把 fireIntent 压到 false
      sim.issueOrder(s0.id, 'HOLDFIRE');
      sim.step(1);
      out.holdfire = { order: s0.order, fireIntent: s0.fireIntent,
                       state: s0.state, hasTarget: !!s0.targetId };

      // 4. AUTO 恢复开火意图
      sim.issueOrder(s0.id, 'AUTO');
      sim.step(1);
      out.auto = { order: s0.order, fireIntent: s0.fireIntent, state: s0.state };

      // 5. CHARGE / HOLD 改变站位：在中距 (22k) 下达指令后，比较舰艏意图相对目标的方向。
      //    CHARGE 压近 → desired 指向目标（点积>0）；HOLD 拉远 → desired 背离（点积<0）。
      //    用方向而非最终距离，避开目标自身机动与惯性的干扰。
      function aimDot(mode){
        var dx = 22000, dy = 500, dz = 500;
        s0.pos.x = foe.pos.x + dx; s0.pos.y = foe.pos.y + dy; s0.pos.z = foe.pos.z + dz;
        s0.vel.x = s0.vel.y = s0.vel.z = 0;
        sim.detectMap[s0.id+'>'+foe.id] = 999;
        sim.issueOrder(s0.id, mode);
        sim.step(1);
        var t = sim.getTarget(s0.targetId) || foe;
        var rx = t.pos.x-s0.pos.x, ry = t.pos.y-s0.pos.y, rz = t.pos.z-s0.pos.z;
        var rl = Math.sqrt(rx*rx+ry*ry+rz*rz)||1;
        var d = s0.desired || s0.heading;
        return (d.x*rx+d.y*ry+d.z*rz)/rl;
      }
      var aimCharge = aimDot('CHARGE');
      var aimHold = aimDot('HOLD');
      out.standoff = { chargeAim: +aimCharge.toFixed(2), holdAim: +aimHold.toFixed(2),
                       distinct: aimCharge > aimHold, chargeCloser: aimCharge > 0 };

      // 6. WITHDRAW：固定位置在撤退点内侧，舰艏故意背向撤退方向，
      //    先经机动校验拒绝并保持安全态，待喷嘴转向后再授权切换到「受令撤退」。
      s0.pos.x = -40000; s0.pos.y = 4000; s0.pos.z = 8000;
      s0.vel.x = s0.vel.y = s0.vel.z = 0;
      s0.heading = { x: 1, y: 0, z: 0 };
      s0.desired = { x: 1, y: 0, z: 0 };
      s0.retreatPoint = null;
      s0.state = '交战';
      sim.issueOrder(s0.id, 'WITHDRAW');
      sim.step(1);
      var firstReject = s0.maneuver && s0.maneuver.lastReject ? s0.maneuver.lastReject.code : null;
      // 新飞控限制 90°/实时秒（TIME_SCALE=60 → 1.5°/推演秒），180° 掉头约需 120 步
      for (var w = 0; w < 200 && s0.state !== '受令撤退'; w++) sim.step(1);
      var rp = s0.retreatPoint;
      var bx = sim.base.pos.x-s0.pos.x, by = sim.base.pos.y-s0.pos.y, bz = sim.base.pos.z-s0.pos.z;
      var bl = Math.sqrt(bx*bx+by*by+bz*bz)||1;
      var d6 = s0.desired || s0.heading;
      out.withdraw = {
        state: s0.state, hasRetreatPoint: !!rp,
        awayFromBase: -(d6.x*bx+d6.y*by+d6.z*bz)/bl > 0,
        firstReject: firstReject,
        slewTicks: w
      };

      // 7. UI：选中己方舰后应渲染出 6 个指令按钮，敌方舰则不可指挥
      ui.select(s0.id);
      out.orderButtons = document.querySelectorAll('#detail [data-action="order"]').length;
      ui.renderer.selectedId = foe.id; ui.renderDetail();
      out.enemyOrderButtons = document.querySelectorAll('#detail [data-action="order"]').length;
      return JSON.stringify(out);
    })()`,
    returnByValue: true
  });
  const out = JSON.parse(res.result.value);
  console.log('[诊断]', JSON.stringify(out));

  const fail = [];
  if (out.error) fail.push(out.error);
  if (!out.focus || !out.focus.ok || !out.focus.targetId || !out.focus.logged) fail.push('FOCUS 指令未生效');
  if (!out.reject || out.reject.enemy || out.reject.friendlyFocus || out.reject.badMode) fail.push('非法指令未被拒绝');
  if (!out.engaged || !out.engaged.hasTarget) fail.push('舰船未进入交战态，测试前提不成立');
  if (!out.holdfire || out.holdfire.order !== 'HOLDFIRE' || out.holdfire.fireIntent !== false) fail.push('HOLDFIRE 未阻止开火');
  if (!out.auto || out.auto.order !== 'AUTO' || !out.auto.fireIntent) fail.push('AUTO 未恢复开火');
  if (!out.standoff || !out.standoff.distinct || !out.standoff.chargeCloser) fail.push('CHARGE/HOLD 未改变站位意图');
  if (!out.withdraw || out.withdraw.state !== '受令撤退' || !out.withdraw.hasRetreatPoint || !out.withdraw.awayFromBase ||
      out.withdraw.firstReject !== 'HEADING_MISMATCH') fail.push('WITHDRAW 未令舰船脱离或未先拒绝朝向不匹配');
  if (out.orderButtons !== 6 || out.enemyOrderButtons !== 0) fail.push('UI 指令按钮显示异常');
  if (errs.length) fail.push('JS 报错: ' + errs.slice(0, 2).join(' / '));

  console.log('[运行错误]', errs.length ? errs.slice(0, 4).join('\n---\n') : '无');
  console.log(fail.length ? '失败: ' + fail.join('; ') : '全部检查通过');

  // 同步刷新画布索引中的指令面板截图，使展示画面与当前舰船/武备模型一致
  await s('Runtime.evaluate', { expression: `(function(){
    var D=window.DEMO, ui=D.ui, R=D.renderer, S=D.sim;
    document.getElementById('intro').classList.add('is-hidden');
    document.getElementById('intro').style.display='none';
    R.introActive=false; ui.paused=true;
    var s0=S.ships.find(function(x){return x.side==='blue'&&x.alive;});
    if(s0){
      ui.select(s0.id);
      R.camTarget.set(S.base.pos.x*CONFIG.SCENE_SCALE,S.base.pos.y*CONFIG.SCENE_SCALE,S.base.pos.z*CONFIG.SCENE_SCALE);
      R.radius=30; R.autoCam=false; R.snapCamera();
    }
    for(var k=0;k<6;k++){ R.render(S,0.016); ui.update(S,0,60,1); }
  })()`, returnByValue: true });
  await new Promise(function (r) { setTimeout(r, 300); });
  const shot = await s('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(ROOT, 'shots', 'orders-panel.png'), Buffer.from(shot.data, 'base64'));
  console.log('[截图]', path.join(ROOT, 'shots', 'orders-panel.png'));

  srv.close(); browser.kill('SIGKILL');
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  process.exit(fail.length ? 1 : 0);
})().catch(function (e) {
  console.error('失败:', e.message); browser.kill('SIGKILL'); srv.close(); process.exit(1);
});
