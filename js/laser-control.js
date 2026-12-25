/* 光矛手控：接管旗舰「光矛-Ⅶ」主炮，在现有推演中加入手动锁定 / 蓄能照射 / 命中反馈。
 * 该模块是现有游戏的附加操作层：不改动推演核心数值与胜负规则，只把玩家锁定的敌方舰船
 * 作为旗舰主炮的目标，伤害仍走 sim.damage() 结算；光束由 render.js 的 syncBeams 用 3D 光束池绘制。 */
(function (global) {
  'use strict';

  var W = 0, H = 0, dpr = 1;
  var canvas, ctx, panel;
  var el = {};
  var active = false;
  var mouse = { x: 0, y: 0, has: false };
  var pointerDown = false;
  var lockId = null;
  var lock = 0;
  var heat = 0;
  var overheated = false;
  var firing = false;
  var sparks = [], markers = [], texts = [], rings = [];
  var sparkAcc = 0, dmgAccum = 0, numTimer = 0, panelAt = 0;
  var hits = 0, damageDealt = 0, shotTime = 0, hitTime = 0;
  var lastSimTime = 0;
  var lastNow = 0;
  var rngState = 20261224;
  var dbg = null;
  var bound = false;

  function rand() {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  }
  function range(a, b) { return a + (b - a) * rand(); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  function $(id) { return document.getElementById(id); }

  function getDemo() {
    if (!global.DEMO) global.DEMO = global.LASER_DEMO || null;
    return global.DEMO || (global.LaserDemo || null);
  }

  // 把世界坐标投影到屏幕坐标
  function projectPos(demo, pos) {
    if (!pos) return null;
    var v = new THREE.Vector3(pos.x, pos.y, pos.z).multiplyScalar(CONFIG.SCENE_SCALE).project(demo.renderer.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.25 || Math.abs(v.y) > 1.25) return null;
    return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, z: v.z };
  }

  function projectShip(demo, ship) {
    var entry = demo.renderer.shipMeshes && demo.renderer.shipMeshes[ship.id];
    var p = entry ? entry.group.position.clone().project(demo.renderer.camera) : null;
    if (!p) return projectPos(demo, ship.pos);
    if (p.z > 1 || Math.abs(p.x) > 1.2 || Math.abs(p.y) > 1.2) return null;
    return { x: (p.x * 0.5 + 0.5) * W, y: (-p.y * 0.5 + 0.5) * H, z: p.z };
  }

  function resize() {
    W = global.innerWidth; H = global.innerHeight;
    dpr = Math.min(2, global.devicePixelRatio || 1);
    if (!canvas) return;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
  }

  function setActive(on) {
    var demo = getDemo();
    if (on) {
      var intro = $('intro');
      if (intro && !intro.classList.contains('is-hidden')) return false;
      if (!demo) return false;
    }
    active = !!on;
    document.body.classList.toggle('laser-mode', active);
    if (panel) panel.classList.toggle('hidden', !active);
    if (!active) {
      pointerDown = false; firing = false;
      if (demo) demo.sim.manualBeam = null;
      clearFx();
    }
    if (active) {
      resize();
      // 鼠标尚未动过时，先把准星放到屏幕中心
      if (!mouse.has) { mouse.x = W * 0.5; mouse.y = H * 0.42; mouse.has = true; }
    }
    return true;
  }

  function clearFx() {
    sparks.length = 0; markers.length = 0; texts.length = 0; rings.length = 0;
    sparkAcc = 0; dmgAccum = 0; numTimer = 0;
  }

  function resetState() {
    lockId = null; lock = 0; heat = 0; overheated = false; firing = false;
    hits = 0; damageDealt = 0; shotTime = 0; hitTime = 0;
    clearFx();
  }

  function bind() {
    if (bound) return;
    bound = true;
    canvas = $('laserfx');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    panel = $('laser-panel');
    el.state = $('laser-state');
    el.lockVal = $('laser-lock-val');
    el.heatVal = $('laser-heat-val');
    el.heatFill = $('laser-heat-fill');
    el.targetName = $('laser-target-name');
    el.targetHull = $('laser-target-hull');
    el.targetShield = $('laser-target-shield');
    el.targetCls = $('laser-target-cls');
    el.targetDist = $('laser-target-dist');
    el.dmgVal = $('laser-dmg-val');
    el.accVal = $('laser-acc-val');
    el.btn = $('btn-laser');
    resize();
    global.addEventListener('resize', resize);

    canvas.addEventListener('pointermove', function (e) {
      if (!active) return;
      var r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.has = true;
    });
    canvas.addEventListener('pointerdown', function (e) {
      if (!active) return;
      e.preventDefault();
      e.stopPropagation();
      var r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.has = true;
      if (e.button === 0) pointerDown = true;
    });
    global.addEventListener('pointerup', function (e) {
      if (e.button === 0 || e.button === undefined) pointerDown = false;
    });
    global.addEventListener('blur', function () { pointerDown = false; });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    if (el.btn) el.btn.addEventListener('click', function () {
      var demo = getDemo();
      if (!demo) return;
      setActive(!active);
      if (active) demo.audio && demo.audio.ui && demo.audio.ui();
    });

    global.addEventListener('keydown', function (e) {
      if (e.code === 'KeyL') {
        e.preventDefault();
        if (e.repeat) return;
        setActive(!active);
        return;
      }
      if (e.code === 'Escape' && active) {
        e.preventDefault();
        setActive(false);
      }
    });
  }

  function updatePanel(now, target, sim) {
    if (!el.state || !active) return;
    el.heatFill.style.width = clamp(heat, 0, 100).toFixed(1) + '%';
    panel.classList.toggle('is-overheat', overheated);
    if (now - panelAt < 70 && now - panelAt >= 0) return;
    panelAt = now;
    el.heatVal.textContent = Math.round(heat) + '%';
    if (target) {
      el.lockVal.textContent = (lock >= 1 ? '已锁定 · ' : '锁定中 ') + Math.round(lock * 100) + '%';
      if (el.targetName) el.targetName.textContent = target.name || target.cls || '—';
      if (el.targetHull) el.targetHull.style.width = clamp((target.hull / Math.max(1, target.maxHull)) * 100, 0, 100).toFixed(1) + '%';
      if (el.targetShield) el.targetShield.style.width = clamp((target.shield / Math.max(1, target.maxShield)) * 100, 0, 100).toFixed(1) + '%';
      if (el.targetCls) el.targetCls.textContent = target.cls || '—';
      if (el.targetDist) {
        var dd = sim && sim.base ? Math.hypot(target.pos.x - sim.base.pos.x, target.pos.y - sim.base.pos.y, target.pos.z - sim.base.pos.z) : 0;
        el.targetDist.textContent = Math.round(dd).toLocaleString('en-US') + ' km';
      }
    } else {
      el.lockVal.textContent = '—';
      if (el.targetName) el.targetName.textContent = '— 将准星对准敌舰 —';
      if (el.targetHull) el.targetHull.style.width = '0%';
      if (el.targetShield) el.targetShield.style.width = '0%';
      if (el.targetCls) el.targetCls.textContent = '—';
      if (el.targetDist) el.targetDist.textContent = '—';
    }
    if (el.dmgVal) el.dmgVal.textContent = Math.round(damageDealt).toLocaleString('en-US');
    if (el.accVal) el.accVal.textContent = shotTime > 0.1 ? Math.round((hitTime / shotTime) * 100) + '%' : '—';
    var label = '扫描目标', cls = '';
    if (overheated) { label = '过热冷却'; cls = 'overheat'; }
    else if (!target) { label = '扫描目标'; }
    else if (lock < 1) { label = '锁定中'; }
    else if (firing) { label = '照射中'; cls = 'locked'; }
    else { label = '已锁定'; cls = 'locked'; }
    if (el.state.textContent !== label) el.state.textContent = label;
    el.state.className = cls;
  }

  function update(dt) {
    var demo = getDemo();
    if (!demo) return;
    var sim = demo.sim;
    // 推演结束或旗舰被击沉后自动退出，避免手控叠层盖在结算面板上
    if (active && (sim.finished || !sim.base.alive)) {
      setActive(false);
      if (demo.game && demo.game.toast) demo.game.toast(sim.base.alive ? '推演结束 · 退出光矛手控' : '旗舰被击沉 · 光矛主炮离线');
      return;
    }
    // 推演重置（重开战役 / 重置）时清空手动武器状态
    if (sim.time < lastSimTime - 1) resetState();
    lastSimTime = sim.time;

    if (!active) {
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0), ctx.clearRect(0, 0, W, H);
      return;
    }
    if (W !== global.innerWidth || H !== global.innerHeight) resize();
    var now = performance.now();
    dt = Math.min(0.05, Math.max(0.001, dt || 0.016));

    // 光矛主炮是旗舰脊线主炮，独立于三座可被压制的炮组；
    // 只要旗舰存续且推演未暂停，手控主炮就保持可用
    var canAct = !sim.finished && !demo.ui.paused && sim.base.alive;
    var target = lockId != null ? sim.getTarget(lockId) : null;
    if (target && (!target.alive || target.side !== 'red')) { target = null; lockId = null; lock = 0; }

    // 1) 目标捕获：离准星最近且在捕获圈内的红方舰船
    var cand = null, candD = Infinity;
    if (canAct) {
      for (var i = 0; i < sim.ships.length; i++) {
        var s = sim.ships[i];
        if (!s.alive || s.side !== 'red') continue;
        var sp = projectShip(demo, s);
        if (!sp) continue;
        var radius = 34 + CONFIG.CLASSES[s.cls].size * 30;
        var d = Math.hypot(sp.x - mouse.x, sp.y - mouse.y);
        if (d <= radius && d < candD) { cand = s; candD = d; }
      }
    }

    // 2) 锁定进度
    if (!target && cand) {
      lockId = cand.id; lock = 0; target = cand;
    } else if (target && cand && cand.id !== target.id && lock < 1) {
      lockId = cand.id; lock = 0; target = cand;
    }
    var lockTime = target ? (0.72 + CONFIG.CLASSES[target.cls].size * 0.42) : 1;
    if (target) {
      var tp = projectShip(demo, target);
      if (tp) {
        var off = Math.hypot(tp.x - mouse.x, tp.y - mouse.y);
        var keep = 170 + CONFIG.CLASSES[target.cls].size * 60;
        if (off > keep && lock < 1) lock = Math.max(0, lock - dt * 0.9);
        else if (canAct) lock = Math.min(1, lock + dt / lockTime);
      } else if (!canAct) {
        // 暂停时保持当前锁定
      } else {
        lock = Math.max(0, lock - dt * 0.9);
        if (lock <= 0) { lockId = null; target = null; }
      }
    }

    // 3) 开火与热量（按现实时间计时，避免 60 倍时间流速下瞬间过热）
    var wantFire = pointerDown && !!target && lock >= 1 && !overheated && canAct;
    firing = wantFire;
    if (firing) {
      shotTime += dt;
      var dps = 150;                       // 现实秒伤：约 3 秒熔穿一艘护卫舰
      var dmg = dps * dt;
      var before = target.hull + target.shield;
      var beforeAlive = target.alive;
      sim.damage(target, dmg, '旗舰主炮·光矛手控', 'laser', sim.base.pos);
      var dealt = Math.max(0, before - (target.hull + target.shield));
      damageDealt += dealt; hits++;
      hitTime += dt;
      sim.manualBeam = { x: target.pos.x, y: target.pos.y, z: target.pos.z };
      heat += 16 * dt;
      if (heat >= 100) {
        heat = 100; overheated = true; firing = false;
        sim.manualBeam = null;
        if (demo.game && demo.game.toast) demo.game.toast('旗舰主炮过热 · 冷却至 35% 以下');
      }

      // 命中反馈：火花 / 冲击环 / 伤害数字
      var tp2 = projectShip(demo, target);
      if (tp2) {
        sparkAcc += dt * 42;
        while (sparkAcc >= 1) {
          sparkAcc -= 1;
          var a = range(0, Math.PI * 2), spd = range(40, 240);
          sparks.push({ x: tp2.x + range(-12, 12), y: tp2.y + range(-12, 12), vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 30, life: range(0.25, 0.55), max: 0.55, color: rand() < 0.4 ? '#ffffff' : '#ffcf9a' });
        }
        if (rand() < dt * 5) markers.push({ x: tp2.x + range(-10, 10), y: tp2.y + range(-10, 10), life: 0.22, max: 0.22, rot: range(-0.3, 0.3), crit: beforeAlive && !target.alive });
        rings.push({ x: tp2.x, y: tp2.y, r: range(10, 26), life: 0.22, max: 0.22, color: '#ffffff' });
        dmgAccum += dealt; numTimer += dt;
        if (numTimer >= 0.14 || (beforeAlive && !target.alive)) {
          texts.push({ x: tp2.x + range(-18, 18), y: tp2.y - 22, text: '−' + Math.max(1, Math.round(dmgAccum)), life: 0.7, max: 0.7, size: 15, color: '#ffd08a' });
          dmgAccum = 0; numTimer = 0;
        }
        if (beforeAlive && !target.alive) {
          texts.push({ x: tp2.x, y: tp2.y - 36, text: '核心熔穿', life: 0.9, max: 0.9, size: 17, color: '#ffffff' });
        }
      }
    } else {
      sim.manualBeam = null;
      if (overheated) {
        heat = Math.max(0, heat - 26 * dt);
        if (heat <= 35) overheated = false;
      } else if (heat > 0) {
        heat = Math.max(0, heat - 22 * dt);
      }
    }

    // 4) 更新反馈元素
    updateFx(dt);
    updatePanel(now, target, sim);

    // 5) 绘制 2D 叠加层
    draw(demo, target, now);
  }

  function updateFx(dt) {
    var i;
    for (i = sparks.length - 1; i >= 0; i--) {
      var s = sparks[i];
      s.life -= dt; if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.94; s.vy = s.vy * 0.94 + 60 * dt;
    }
    for (i = markers.length - 1; i >= 0; i--) { markers[i].life -= dt; if (markers[i].life <= 0) markers.splice(i, 1); }
    for (i = texts.length - 1; i >= 0; i--) { texts[i].life -= dt; texts[i].y -= 34 * dt; if (texts[i].life <= 0) texts.splice(i, 1); }
    for (i = rings.length - 1; i >= 0; i--) { var r = rings[i]; r.life -= dt; r.r += 260 * dt; if (r.life <= 0) rings.splice(i, 1); }
  }

  function draw(demo, target, now) {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!active) return;

    var locked = target && lock >= 1;
    var acq = target && lock < 1;
    var col = overheated ? '#ff5b5b' : locked ? '#ffffff' : acq ? '#ffb36b' : '#5fd8ff';

    // 目标四角框 + 锁定进度
    if (target) {
      var tp = projectShip(demo, target);
      if (tp) {
        var size = CONFIG.CLASSES[target.cls].size;
        var R = 26 + size * 30 + 10 * lock;
        var L = Math.max(8, R * 0.28);
        ctx.save();
        ctx.translate(tp.x, tp.y);
        ctx.rotate(now * 0.00035 + (target.numId || 0));
        ctx.strokeStyle = col;
        ctx.lineWidth = locked ? 2 : 1.3;
        ctx.globalAlpha = locked ? 0.92 : 0.7;
        ctx.beginPath();
        for (var sx = -1; sx <= 1; sx += 2) {
          for (var sy = -1; sy <= 1; sy += 2) {
            ctx.moveTo(sx * R, sy * (R - L)); ctx.lineTo(sx * R, sy * R); ctx.lineTo(sx * (R - L), sy * R);
          }
        }
        ctx.stroke();
        ctx.restore();

        // 进度弧
        var rr = R + 10;
        ctx.save();
        ctx.strokeStyle = 'rgba(140,190,215,0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(tp.x, tp.y, rr, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(tp.x, tp.y, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lock); ctx.stroke();
        ctx.restore();

        // 目标船体 / 护盾迷你条
        var bw = R * 2, by = tp.y + R + 9;
        var hullR = clamp(target.hull / Math.max(1, target.maxHull), 0, 1);
        var shieldR = clamp(target.shield / Math.max(1, target.maxShield), 0, 1);
        ctx.save();
        ctx.fillStyle = 'rgba(4,10,18,0.72)';
        ctx.fillRect(tp.x - bw / 2, by, bw, 4);
        ctx.strokeStyle = 'rgba(140,200,230,0.35)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(tp.x - bw / 2, by, bw, 4);
        ctx.fillStyle = '#ff9a4d';
        ctx.fillRect(tp.x - bw / 2, by + 1, bw * hullR, 2);
        if (shieldR > 0) {
          ctx.fillStyle = '#5fd8ff';
          ctx.fillRect(tp.x - bw / 2, by, bw * shieldR, 1);
        }
        ctx.restore();

        // 标签
        var tag = locked ? '已锁定 · 按住左键照射' : '锁定中 ' + Math.round(lock * 100) + '%';
        if (overheated) tag = '主炮过热冷却中';
        ctx.save();
        ctx.font = '11px Consolas, "Microsoft YaHei", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(4,10,18,0.72)';
        var tw = ctx.measureText(tag).width + 16;
        ctx.fillRect(tp.x - tw / 2, tp.y - R - 28, tw, 18);
        ctx.strokeStyle = 'rgba(140,200,230,0.35)';
        ctx.strokeRect(tp.x - tw / 2, tp.y - R - 28, tw, 18);
        ctx.fillStyle = col;
        ctx.fillText(tag, tp.x, tp.y - R - 15);
        ctx.restore();
      }
    }

    // 准星
    ctx.save();
    ctx.translate(mouse.x, mouse.y);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-24, 0); ctx.lineTo(-17, 0); ctx.moveTo(24, 0); ctx.lineTo(17, 0);
    ctx.moveTo(0, -24); ctx.lineTo(0, -17); ctx.moveTo(0, 24); ctx.lineTo(0, 17);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, Math.PI * 2); ctx.fill();
    if (heat > 0.5) {
      ctx.strokeStyle = overheated ? '#ff5b5b' : (heat > 76 ? '#ff9a4d' : '#5fd8ff');
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(heat / 100, 0, 1)); ctx.stroke();
    }
    if (firing) {
      ctx.strokeStyle = 'rgba(223,246,255,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, 22 + Math.sin(now * 0.02) * 2, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();

    // 火花
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < sparks.length; i++) {
      var s = sparks[i], k = s.life / s.max;
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = Math.max(0, k);
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (var ri = 0; ri < rings.length; ri++) {
      var rg = rings[ri];
      ctx.strokeStyle = 'rgba(255,220,170,' + Math.max(0, rg.life / rg.max) * 0.8 + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2); ctx.stroke();
    }
    for (var mi = 0; mi < markers.length; mi++) {
      var m = markers[mi], mt = 1 - m.life / m.max;
      ctx.save();
      ctx.translate(m.x, m.y); ctx.rotate(m.rot + 0.2);
      ctx.globalAlpha = Math.max(0, 1 - mt);
      ctx.strokeStyle = m.crit ? '#ffe1a6' : '#ffffff';
      ctx.lineWidth = m.crit ? 2.4 : 1.8;
      var R2 = (m.crit ? 14 : 10) * (0.7 + mt * 0.5);
      ctx.beginPath();
      ctx.moveTo(-R2, -R2); ctx.lineTo(-R2 * 0.45, -R2 * 0.45);
      ctx.moveTo(R2, -R2); ctx.lineTo(R2 * 0.45, -R2 * 0.45);
      ctx.moveTo(-R2, R2); ctx.lineTo(-R2 * 0.45, R2 * 0.45);
      ctx.moveTo(R2, R2); ctx.lineTo(R2 * 0.45, R2 * 0.45);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // 伤害数字
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var ti = 0; ti < texts.length; ti++) {
      var tx = texts[ti], tl = Math.max(0, tx.life / tx.max);
      ctx.globalAlpha = Math.min(1, tl * 1.8);
      ctx.font = '600 ' + tx.size + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(2,6,12,0.85)';
      ctx.strokeText(tx.text, tx.x, tx.y);
      ctx.fillStyle = tx.color;
      ctx.fillText(tx.text, tx.x, tx.y);
    }
    ctx.restore();

    // 过热警示边
    if (overheated || heat > 76) {
      var pulse = overheated ? 0.16 + 0.05 * Math.sin(now * 0.008) : (heat - 76) / 24 * 0.08;
      var g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(255,80,50,0)');
      g.addColorStop(1, 'rgba(255,80,50,' + pulse + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function init() {
    if (!global.DEMO) {
      // 等 main.js 挂好 DEMO 再绑定（脚本在 main.js 之后加载，理论上已就绪）
      setTimeout(init, 60);
      return;
    }
    bind();
  }

  global.LaserControl = {
    update: function (dt) {
      if (!ctx) { if (getDemo()) { bind(); } else return; }
      update(dt);
    },
    toggle: function () { return setActive(!active); },
    setActive: setActive,
    isActive: function () { return active; },
    __debug: function () { return { bound: bound, hasCtx: !!ctx, hasBtn: !!el.btn, W: W, H: H }; },
    snapshot: function () {
      var demo = getDemo();
      var t = demo && lockId != null ? demo.sim.getTarget(lockId) : null;
      return {
        active: active, lockId: lockId, lock: +lock.toFixed(3),
        targetAlive: !!(t && t.alive), targetHull: t ? Math.round(t.hull) : null,
        firing: firing, heat: +heat.toFixed(2), overheated: overheated,
        hits: hits, damageDealt: Math.round(damageDealt),
        fx: { sparks: sparks.length, markers: markers.length, texts: texts.length },
        accuracy: shotTime > 0.1 ? +(hitTime / shotTime).toFixed(2) : 0
      };
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
