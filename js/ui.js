/* HUD 层：所有文案简体中文，所有图标来自内联 SVG，不写外部资源 */
(function (global) {
  'use strict';

  function fmtTime(t) {
    t = Math.max(0, Math.floor(t));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    return 'T+' + [h, m, s].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
  }
  function pct(x) { return Math.max(0, Math.min(100, x * 100)).toFixed(0) + '%'; }
  // 视距格式化（照参考作品 Op）：sim 单位是 km，按量级切换 m / km / 万公里
  function fmtDist(km) {
    if (km >= 1000) return (km / 1000).toFixed(1).replace(/\.0$/, '') + ' 千 km';
    if (km >= 1) return km.toFixed(km >= 100 ? 0 : 1) + ' km';
    return (km * 1000).toFixed(0) + ' m';
  }
  // 速度格式化（照参考作品 kp）：km/s
  function fmtSpeed(kms) { return (kms < 10 ? kms.toFixed(2) : kms.toFixed(1)) + ' km/s'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function UI(sim, renderer) {
    this.sim = sim;
    this.renderer = renderer;
    this.speed = 1;
    this.paused = false;
    this.lastUi = 0;
    this.el = {
      clock: document.getElementById('clock'),
      roster: document.getElementById('roster'),
      log: document.getElementById('log'),
      detail: document.getElementById('detail'),
      range: document.getElementById('m-range'),
      lag: document.getElementById('m-lag'),
      blue: document.getElementById('m-blue'),
      red: document.getElementById('m-red'),
      turrets: document.getElementById('m-turrets'),
      phase: document.getElementById('m-phase'),
      missiles: document.getElementById('r-missiles'),
      heat: document.getElementById('r-heat'),
      fuel: document.getElementById('r-fuel'),
      timeline: document.getElementById('timeline'),
      toggleText: document.getElementById('toggle-text'),
      rate: document.getElementById('m-rate'),
      balBlue: document.getElementById('bal-blue'),
      balRed: document.getElementById('bal-red'),
      xray: document.getElementById('xray'),
      hint: document.getElementById('hint'),
      fa: document.getElementById('fa'),
      fb: document.getElementById('fb'),
      viewdist: document.getElementById('m-viewdist'),
      flyspeed: document.getElementById('m-flyspeed'),
      perf: document.getElementById('m-perf'),
      hash: document.getElementById('m-hash'),
      btRow: document.getElementById('bt-row'),
      btVal: document.getElementById('m-bt'),
      end: document.getElementById('end'),
      endVerdict: document.getElementById('end-verdict'),
      endResult: document.getElementById('end-result'),
      endStats: document.getElementById('end-stats')
    };
    this.xrayCollapsed = false;
    this.endShown = false;
    this.endDismissed = false;
    if (this.el.hint) {
      this.el.hint.textContent = '左键选舰下令　·　Q 过载齐射 / W 电子干扰 / E 紧急修复 / T 呼叫增援 / Y 军械补给　·　Z 集火 / X 据守 / C 突击 / V 撤退　·　拖动环绕 · 滚轮缩放 · 空格暂停 · 1-6 倍速 · B 子弹时间 · L 光矛手控 · P 后处理 · R 重置 · H 界面';
    }
    this.bind();
  }

  UI.prototype.bind = function () {
    var self = this;
    document.querySelectorAll('[data-action="toggle"]').forEach(function (b) {
      b.addEventListener('click', function () { self.toggle(); });
    });
    document.querySelectorAll('[data-action="reset"]').forEach(function (b) {
      b.addEventListener('click', function () { self.onReset && self.onReset(); });
    });
    document.querySelectorAll('.speed').forEach(function (b) {
      b.addEventListener('click', function () { self.setSpeed(parseFloat(b.dataset.speed)); });
    });
    // 快捷键：空格暂停、1-6 倍速、R 重置、H 隐藏界面、F 恢复自动取景、P 后处理开关
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') { e.preventDefault(); self.toggle(); return; }
      if (e.key >= '1' && e.key <= '6') { self.setSpeed([1, 5, 10, 30, 60, 120][+e.key - 1]); return; }
      if (e.key === 'r' || e.key === 'R') { self.onReset && self.onReset(); return; }
      if (e.key === 'f' || e.key === 'F') { self.renderer.resumeAutoCam && self.renderer.resumeAutoCam(); return; }
      if (e.key === 'b' || e.key === 'B') {
        self.toggleBullet();
        var bb = document.getElementById('btn-bullet');
        if (bb) bb.classList.toggle('is-active', !!self.btManual);
        return;
      }
      if (e.key === 'p' || e.key === 'P') { self.renderer.togglePostFX && self.renderer.togglePostFX(); return; }
      if (e.key === 'h' || e.key === 'H') { document.body.classList.toggle('hide-ui'); }
    });
    this.el.roster.addEventListener('click', function (e) {
      var row = e.target.closest('.rrow');
      if (!row || row.classList.contains('dead')) return;
      self.select(row.dataset.id);
    });
    // 导出按钮用事件委托：细节面板每 180ms 重建 innerHTML，直接绑定会丢失
    this.el.detail.addEventListener('click', function (e) {
      if (e.target.closest('[data-action="export-detail"]')) { self.exportDetail(); return; }
      var ob = e.target.closest('[data-action="order"]');
      if (ob) {
        var order = ob.dataset.order;
        var s = self.sim.ships.find(function (x) { return x.id === self.renderer.selectedId; });
        if (!s) return;
        // 重新点已激活的 FOCUS 保持集火；点 FOCUS 但未指定目标时先切到集火再让玩家选目标
        self.sim.issueOrder(s.id, order, s.orderTargetId);
        self.renderDetail();
        return;
      }
      var tb = e.target.closest('[data-action="order-target"]');
      if (tb) {
        var sh = self.sim.ships.find(function (x) { return x.id === self.renderer.selectedId; });
        if (sh) { self.sim.issueOrder(sh.id, 'FOCUS', tb.dataset.id); self.renderDetail(); }
      }
    });
    // 结算面板：重新推演走同一条重置链，关闭则只收起面板、保留战场画面
    var replay = document.getElementById('end-replay');
    if (replay) replay.addEventListener('click', function () { self.onReset && self.onReset(); });
    var close = document.getElementById('end-close');
    if (close) close.addEventListener('click', function () { self.dismissEnd(); });
    var bb = document.getElementById('btn-bullet');
    if (bb) bb.addEventListener('click', function () {
      self.toggleBullet();
      bb.classList.toggle('is-active', !!self.btManual);
    });
  };

  UI.prototype.dismissEnd = function () {
    this.endDismissed = true;
    if (this.el.end) this.el.end.classList.add('hidden');
  };

  /* 参考作品的 #end：根据 sim.result 判胜方并汇总本局统计。
     只在 finished 由 false→true 的瞬间生成一次；关闭后不再打扰，重置后复位。 */
  UI.prototype.renderEnd = function () {
    var el = this.el.end;
    if (!el) return;
    var sim = this.sim;
    if (!sim.finished) {
      if (this.endShown) {
        el.classList.add('hidden');
        this.endShown = false;
        this.endDismissed = false;
      }
      return;
    }
    if (this.endDismissed || this.endShown) return;
    this.endShown = true;

    var result = sim.result || '推演结束';
    var tone = 'draw', verdict = '推演结束';
    if (result.indexOf('联盟获胜') >= 0 || result.indexOf('结局 B') >= 0) {
      tone = 'blue'; verdict = '联盟胜利';
    } else if (result.indexOf('劫掠者获胜') >= 0 || result.indexOf('结局 A') >= 0) {
      tone = 'orange'; verdict = '劫掠者胜利';
    } else if (result.indexOf('结局 C') >= 0) {
      tone = 'draw'; verdict = '长期对峙';
    }
    el.classList.remove('blue', 'orange', 'draw', 'hidden');
    el.classList.add(tone);
    this.el.endVerdict.textContent = verdict;
    this.el.endResult.textContent = result;

    var st = sim.stats;
    var redLost = sim.ships.filter(function (s) { return s.side === 'red' && !s.alive; }).length;
    var blueLost = sim.ships.filter(function (s) { return s.side === 'blue' && !s.alive; }).length;
    var acc = st.launches ? Math.round(st.hits / st.launches * 100) : 0;
    var cells = [
      ['战场时长', fmtTime(sim.time).slice(2), ''],
      ['联盟战损', blueLost + ' 艘', 'a'],
      ['劫掠战损', redLost + ' 艘', 'b'],
      ['导弹命中率', acc + '%', ''],
      ['主炮组摧毁', st.turretsKilled + '/3', 'a'],
      ['压制齐射', st.suppressionVolleys + ' 轮', ''],
      ['旗舰受损', Math.round(st.baseDamage).toLocaleString(), ''],
      ['失超 / 工质耗尽', st.overheat + '/' + st.boilDry, '']
    ];
    this.el.endStats.innerHTML = cells.map(function (c) {
      return '<div class="end-stat"><span>' + c[0] + '</span><b class="' + c[2] + '">' + c[1] + '</b></div>';
    }).join('');
  };

  /* 子弹时间（照参考作品 bt-row）：关键交战瞬间把推演降到慢放。
     手动 B 键切换；自动模式在"导弹迫近目标"时短暂进入，离开后恢复。 */
  UI.prototype.toggleBullet = function (force) {
    this.btManual = force != null ? !!force : !this.btManual;
  };

  // 返回本帧应使用的推演时间缩放（1 = 正常，<1 = 慢放）
  UI.prototype.bulletScale = function (sim) {
    var BTM = 0.12;
    var autoOn = false;
    if (!sim.finished && !this.paused) {
      // 自动：有非诱饵导弹处于末段（距目标 < 2600 km）即进入慢放
      for (var i = 0; i < sim.missiles.length; i++) {
        var m = sim.missiles[i];
        if (m.decoy) continue;
        var t = sim.getTarget(m.targetId);
        if (!t || !t.alive) continue;
        var dx = m.pos.x - t.pos.x, dy = m.pos.y - t.pos.y, dz = m.pos.z - t.pos.z;
        if (Math.sqrt(dx * dx + dy * dy + dz * dz) < 2600) { autoOn = true; break; }
      }
    }
    var on = this.btManual || autoOn;
    var label = this.btManual ? '手动' : '自动';
    if (on) {
      if (this._btWasOn !== true) { this._btWasOn = true; this._btLabel = label; }
    } else if (this._btWasOn) {
      this._btWasOn = false;
    }
    if (this.el.btRow) this.el.btRow.style.display = on ? 'flex' : 'none';
    if (this.el.btVal) this.el.btVal.textContent = on ? (this._btLabel || label) + ' · ' + BTM.toFixed(2) + '×' : '—';
    return on ? BTM : 1;
  };

  UI.prototype.setSpeed = function (v) {
    this.speed = v;
    document.querySelectorAll('.speed').forEach(function (b) {
      b.classList.toggle('is-active', parseFloat(b.dataset.speed) === v);
    });
    // 参考作品倍速中文标签：1=现实时间，5/10/30=秒/秒，60/120=分钟/秒
    var AP = { 1: '现实时间', 5: '5 秒/秒', 10: '10 秒/秒', 30: '30 秒/秒', 60: '1 分钟/秒', 120: '2 分钟/秒' };
    if (this.el.rate) this.el.rate.textContent = v + '×（' + (AP[v] || v + '×') + '）';
  };

  UI.prototype.toggle = function () {
    this.paused = !this.paused;
    this.el.toggleText.textContent = this.paused ? '继续' : '暂停';
    var use = document.querySelector('[data-action="toggle"] use');
    if (use) use.setAttribute('href', this.paused ? '#i-play' : '#i-pause');
  };

  UI.prototype.select = function (id) {
    this.renderer.selectedId = id;
    var ship = this.sim.ships.find(function (s) { return s.id === id; });
    if (ship) this.renderer.focus(ship);
    this.renderUi(this.sim);
  };

  UI.prototype.renderRoster = function () {
    var self = this;
    // 照参考作品：青方（联盟）在上、橙方（劫掠者）在下，每舰一行 + 三条细条
    var groups = [
      { side: 'blue', cls: 'a', label: '星海联合舰队 · 守备序列' },
      { side: 'red', cls: 'b', label: '赤潮劫掠舰队 · 进攻序列' }
    ];
    var html = '';
    groups.forEach(function (g) {
      html += '<div class="rgroup ' + g.cls + '"><div class="rname">' + g.label + '</div>';
      self.sim.ships.filter(function (s) { return s.side === g.side; }).forEach(function (s) {
        var h = s.hull / s.maxHull;
        var sh = s.maxShield ? s.shield / s.maxShield : 0;
        var ht = s.heat / s.maxHeat;
        html += '<div class="rrow' + (s.alive ? '' : ' dead') +
          (self.renderer.selectedId === s.id ? ' active' : '') +
          '" data-id="' + s.id + '" title="' + esc(s.alive ? s.state : '已损失') + '">' +
          '<span class="fname">' + esc(s.name) + '</span>' +
          '<div class="fbars">' +
          '<i class="h" style="width:' + pct(h) + '"></i>' +
          '<i class="s" style="width:' + pct(sh) + '"></i>' +
          '<i class="t" style="width:' + pct(ht) + '"></i>' +
          '</div>' +
          '<em>' + pct(h) + '</em>' +
          '</div>';
      });
      html += '</div>';
    });
    this.el.roster.innerHTML = html;
  };

  UI.prototype.renderLog = function () {
    // 照参考作品 #log：时间戳 <i> + 阵营着色的舰名 .a/.b + 正文，
    // hit/kill 等一级事件正文用 .lv2 白色强调。
    var lines = this.sim.events.slice(-70).map(function (e) {
      var body = esc(e.text);
      if (e.side && e.nameLen > 0) {
        var who = esc(e.text.slice(0, e.nameLen));
        var rest = esc(e.text.slice(e.nameLen));
        var lv2 = (e.type === 'hit' || e.type === 'kill' || e.type === 'order') ? ' lv2' : '';
        body = '<span class="' + (e.side === 'blue' ? 'a' : 'b') + '">' + who + '</span>' +
          '<span class="lv' + (lv2 ? '2' : '1') + '">' + rest + '</span>';
      }
      return '<div class="log-line ' + (e.type || '') + '"><i>' + fmtTime(e.time).slice(2) + '</i>' + body + '</div>';
    });
    this.el.log.innerHTML = lines.join('');
    this.el.log.scrollTop = this.el.log.scrollHeight;
  };

  /* 细节面板三格的派生量，显示与导出共用同一份计算，避免两处口径漂移。 */
  function detailMetrics(s) {
    var c = CONFIG.CLASSES[s.cls];
    var fuelR = s.fuel / s.maxFuel;
    // D-He3：本模型不单列第二种聚变燃料，按主燃料的比例派生一个记账量（不参与推力）
    var he3Full = c.propT * 0.0035;
    return {
      c: c,
      fuelR: fuelR,
      wetT: c.dryT + s.fuel,                 // 实时湿重 = 干重 + 剩余推进剂
      dvLeft: c.dv * fuelR,                  // 剩余 Δv（简化线性模型）
      accelG: c.accel * 1000 / 9.80665,      // 额定过载换算成 g
      he3T: he3Full * fuelR,                 // D-He3 余量（伴生记账量）
      he3Full: he3Full
    };
  }

  /* 舰船细节面板：照参考作品恢复为密集 kv 列，按「结构/机动 · 推进/热控 · 火力/态势」分节。
     只填推演真实存在的量，派生值统一走 detailMetrics()，末尾保留一键导出。 */
  UI.prototype.renderDetail = function () {
    var sim = this.sim;
    var selected = this.renderer.selectedId;
    var s = sim.ships.find(function (x) { return x.id === selected; });
    if (!s || !s.alive) {
      this.el.detail.innerHTML = '<div class="detail-empty">未选中单位<br/>左键点击任意单位或战术图标即可锁定跟随；<br/>双击聚焦，滚轮从 10 万公里全景一路拉近到舰体特写。<br/><span style="color:#7fd8ff">选中己方舰可在下方下达战术指令。</span></div>';
      return;
    }
    var m = detailMetrics(s);
    var c = m.c;
    var fuelR = m.fuelR;
    var heatHot = s.heat / s.maxHeat;
    var hullR = s.hull / s.maxHull;
    var stock = Object.keys(s.stock).map(function (k) {
      return (CONFIG.WEAPONS[k] ? CONFIG.WEAPONS[k].name : k) + ' ×' + s.stock[k];
    }).join(' · ') || '无';
    var d = Math.sqrt(
      Math.pow(s.pos.x - sim.base.pos.x, 2) +
      Math.pow(s.pos.y - sim.base.pos.y, 2) +
      Math.pow(s.pos.z - sim.base.pos.z, 2)
    );
    var target = sim.getTarget(s.targetId);
    // 威胁提示（参考作品）：敌方最近存活主力舰相对本舰的方位，投影到舰艏轴判定受威胁方向
    // 敌在前方（艏甲迎敌）→ 遮蔽(绿)；敌在侧舷 → 暴露(黄)；敌在正后方 → 舰尾暴露!(红)
    var threatTxt = '无威胁', threatCol = '#7f9bb0';
    var nearestEnemy = null, nearestEnemyDist = Infinity;
    sim.ships.forEach(function (x) {
      if (!x.alive || x.side === s.side) return;
      if (x.cls !== '长矛级' && x.cls !== '磐石级' && x.cls !== '剃刀级') return;
      var dd = Math.sqrt(
        Math.pow(x.pos.x - s.pos.x, 2) + Math.pow(x.pos.y - s.pos.y, 2) + Math.pow(x.pos.z - s.pos.z, 2)
      );
      if (dd < nearestEnemyDist) { nearestEnemyDist = dd; nearestEnemy = x; }
    });
    if (nearestEnemy) {
      var toEnemy = { x: nearestEnemy.pos.x - s.pos.x, y: nearestEnemy.pos.y - s.pos.y, z: nearestEnemy.pos.z - s.pos.z };
      var toLen = Math.sqrt(toEnemy.x * toEnemy.x + toEnemy.y * toEnemy.y + toEnemy.z * toEnemy.z) || 1;
      var hd = s.heading || { x: -1, y: 0, z: 0 };
      var cosA = (toEnemy.x * hd.x + toEnemy.y * hd.y + toEnemy.z * hd.z) / toLen;
      // cosA: +1 敌在正前方，-1 敌在正后方；映射到 0~255（参考作品阈值 32/128）
      var vThreat = (1 - cosA) * 0.5 * 255;
      if (vThreat <= 32) { threatTxt = '艏甲遮蔽'; threatCol = '#38d9a9'; }
      else if (vThreat >= 128) { threatTxt = '舰尾暴露!'; threatCol = '#ff4d4f'; }
      else { threatTxt = '侧舷暴露'; threatCol = '#fbbf24'; }
    }
    var heatCol = heatHot >= 0.9 ? '#ff5b5b' : (heatHot >= 0.72 ? '#fbbf24' : '#eaf4fb');
    var fuelCol = fuelR < 0.16 ? '#ff5b5b' : (fuelR < 0.35 ? '#fbbf24' : '#eaf4fb');
    var hullCol = hullR <= 0.25 ? '#ff5b5b' : (hullR <= 0.6 ? '#fbbf24' : '#eaf4fb');
    var visTxt = s.occluded ? '岩体遮挡' : (s.exposed ? '已暴露' : '低可探测');
    var visCol = s.occluded ? '#7f9bb0' : (s.exposed ? '#ff9a4d' : '#38d9a9');
    // 受照光强只显示近 3 秒内有激光命中的读数，否则为 0
    var irradNow = (sim.time - s.irradAt < 3) ? s.irrad : 0;
    var irradCol = irradNow > 0.03 ? '#ff5b5b' : (irradNow > 0 ? '#fbbf24' : '#7f9bb0');
    // 编队护卫舰：同阵营在役剃刀级数量
    var escortAlive = sim.ships.filter(function (x) {
      return x.alive && x.side === s.side && x.cls === '剃刀级';
    }).length + ' 艘在役';

    var kv = function (k, val, col) {
      return '<div class="detail-kv"><span>' + k + '</span><b' + (col ? ' style="color:' + col + '"' : '') + '>' + val + '</b></div>';
    };
    var sec = function (t) { return '<div class="detail-sec">' + t + '</div>'; };
    var flashed = (performance.now() - (this.exportFlashAt || 0)) < 1600;

    // 战术指令：仅己方舰可下达。集火需要一个敌对目标，故额外提供目标下拉。
    var orders = [
      { k: 'AUTO', n: '自由交战' }, { k: 'CHARGE', n: '突击' },
      { k: 'HOLD', n: '据守' }, { k: 'HOLDFIRE', n: '停火' },
      { k: 'FOCUS', n: '集火' }, { k: 'WITHDRAW', n: '撤退' }
    ];
    var curOrder = s.order || 'AUTO';
    var orderHtml = '';
    if (s.side === 'blue') {
      orderHtml = sec('战术指令 · 玩家可下达') +
        '<div class="order-grid">' + orders.map(function (o) {
          return '<button class="order-btn' + (curOrder === o.k ? ' active' : '') +
            '" data-action="order" data-order="' + o.k + '">' + o.n + '</button>';
        }).join('') + '</div>';
      if (curOrder === 'FOCUS') {
        var foes = sim.ships.filter(function (x) { return x.alive && x.side !== s.side; });
        orderHtml += '<div class="order-focus">集火目标：' +
          (foes.length
            ? foes.map(function (x) {
                return '<button class="order-target' + (s.orderTargetId === x.id ? ' active' : '') +
                  '" data-action="order-target" data-id="' + x.id + '">' + esc(x.name) + '</button>';
              }).join('')
            : '<span>无存活目标</span>') + '</div>';
      }
      orderHtml += kv('当前指令', esc(
        curOrder === 'FOCUS'
          ? '集火 · ' + ((sim.getTarget(s.orderTargetId) || {}).name || '未指定')
          : ({ AUTO: '自由交战', CHARGE: '突击接敌', HOLD: '据守牵制', HOLDFIRE: '停火待机', WITHDRAW: '脱离战场' }[curOrder] || curOrder)
      ), curOrder === 'AUTO' ? null : '#7fd8ff');
    } else {
      orderHtml = kv('主控指令', 'AI 自主（敌方单位不可指挥）');
    }

    this.el.detail.innerHTML =
      '<div class="detail-head"><strong>' + esc(s.name) + '</strong><span>' + esc(c.role) + ' · ' + esc(CONFIG.FACTIONS[s.side].short) + '</span></div>' +
      orderHtml +
      sec('结构 / 机动') +
      kv('舰级', esc(s.cls) + ' · ' + c.size.toFixed(2) + ' 尺度') +
      kv('战术定位', esc(c.role)) +
      kv('距旗舰', Math.round(d).toLocaleString() + ' km') +
      kv('当前航速', (s.speed || 0).toFixed(2) + ' km/s') +
      kv('额定过载', m.accelG.toFixed(2) + ' g') +
      kv('湿重 / 干重', Math.round(m.wetT).toLocaleString() + ' / ' + c.dryT.toLocaleString() + ' t') +
      kv('船体 / 护盾', pct(hullR) + ' / ' + (s.maxShield ? pct(s.shield / s.maxShield) : '—'), hullCol) +
      kv('艏甲 / 散热翼 / 喷嘴', pct(s.bowHp) + ' / ' + pct(s.radHp) + ' / ' + pct(s.nozzleHp)) +
      kv('红外火控', s.irBlinded ? '致盲（精度降）' : pct(s.irHp || 1), s.irBlinded ? '#ff5b5b' : null) +
      kv('电磁压制', s.empUntil > this.sim.time ? ('火控受扰 ' + Math.ceil(s.empUntil - this.sim.time) + 's') : '—', s.empUntil > this.sim.time ? '#ff9a4d' : null) +
      kv('功率 / 推力上限', (s.weaponDisabled ? '哑火 · 0%' : pct(s.powerCap != null ? s.powerCap : 1)) + ' / ' + pct(s.thrustCap != null ? s.thrustCap : 1), s.weaponDisabled ? '#ff5b5b' : null) +
      kv('船体点蚀', s.ablationMm.toFixed(2) + ' mm') +
      sec('推进 / 热控') +
      kv('浆态氢 H₂', Math.round(s.fuel).toLocaleString() + ' / ' + Math.round(s.maxFuel).toLocaleString() + ' t (' + pct(fuelR) + ')', fuelCol) +
      kv('D-He3', m.he3T.toFixed(2) + ' / ' + m.he3Full.toFixed(2) + ' t') +
      kv('剩余 Δv', m.dvLeft.toFixed(1) + ' / ' + c.dv + ' km/s') +
      kv('喷流功率', c.pJetTW.toFixed(1) + ' TW') +
      kv('散热功率', c.radGW + ' GW · 工质 ' + Math.round(s.coolant) + '/' + Math.round(c.dropletT) + ' t') +
      kv('武器废热', s.weaponHeatGW > 0 ? s.weaponHeatGW.toFixed(2) + ' GW' : '—（未开火）') +
      kv('热负荷', pct(heatHot), heatCol) +
      sec('火力 / 态势') +
      kv('主激光', (function (ls) {
        if (!ls || !ls.count) return '无';
        var mark = s.laserSpecKey ? s.laserName + ' · ' : '';
        var aperture = ls.apertureM ? ' · ' + ls.apertureM + ' m' : '';
        var state;
        if (s.weaponDisabled) state = '哑火';
        else if (s.laserOverheated) state = '过热冷却 ' + Math.max(0, (s.laserLockUntil || 0) - sim.time).toFixed(1) + ' s';
        else state = (s.beam ? '照射中 · ' : '') + '存活 ' + s.laserAlive + '/' + ls.count;
        return mark + ls.count + ' × ' + ls.powerGW + ' GW' + aperture + ' · ' + (ls.range || 0).toLocaleString('en-US') + ' km · ' + state;
      })(s.laser || c.laser), s.weaponDisabled ? '#ff5b5b' : (s.laserOverheated ? '#ff9a4d' : null)) +
      kv('近防炮', c.pd.count ? (c.pd.count + ' × ' + c.pd.powerGW + ' GW · ' + c.pdRange + ' km · ' + (s.weaponDisabled ? '哑火' : '在役')) : '无', s.weaponDisabled && c.pd.count ? '#ff5b5b' : null) +
      kv('实弹储备', esc(stock)) +
      kv('受照光强', irradNow > 0 ? irradNow.toFixed(3) + ' GW/m²' : '—', irradCol) +
      kv('编队护卫舰', escortAlive) +
      kv('火控视觉', visTxt, visCol) +
      kv('雷达相位', esc(s.stealthPhase)) +
      kv('威胁方向', esc(threatTxt), threatCol) +
      kv('主控状态', esc(s.state)) +
      kv('锁定目标', esc(target ? (target.name || '旗舰') : '无')) +
      '<button class="detail-export' + (flashed ? ' done' : '') + '" data-action="export-detail" ' +
      'title="导出当前舰湿重与 Δv 为 CSV 并复制到剪贴板">' +
      '<svg><use href="#i-export"/></svg><span>' + (flashed ? '已导出 CSV' : '导出湿重 / Δv') + '</span></button>';
  };

  /* 一键导出：把当前选中舰的湿重、干重、剩余 Δv 写成 CSV 下载，同时复制到剪贴板。
     不引入任何外部库——Blob 下载 + navigator.clipboard，均为浏览器原生能力。 */
  UI.prototype.exportDetail = function () {
    var self = this;
    var s = this.sim.ships.find(function (x) { return x.id === self.renderer.selectedId; });
    if (!s || !s.alive) return;
    var m = detailMetrics(s);
    var c = m.c;
    var irradRecent = (this.sim.time - s.irradAt < 3) ? s.irrad : 0;
    var escortAlive = this.sim.ships.filter(function (x) {
      return x.alive && x.side === s.side && x.cls === '剃刀级';
    }).length;
    var rows = [
      ['项目', '数值', '单位'],
      ['舰名', s.name, ''],
      ['舰级', s.cls, ''],
      ['阵营', CONFIG.FACTIONS[s.side].name, ''],
      ['推演时间', fmtTime(this.sim.time), ''],
      ['湿重', Math.round(m.wetT), 't'],
      ['干重', c.dryT, 't'],
      ['D-He3', m.he3T.toFixed(2), 't'],
      ['剩余 Δv', m.dvLeft.toFixed(1), 'km/s'],
      ['满 Δv', c.dv, 'km/s'],
      ['额定过载', m.accelG.toFixed(2), 'g'],
      ['船体点蚀', s.ablationMm.toFixed(2), 'mm'],
      ['受照光强', irradRecent.toFixed(3), 'GW/m²'],
      ['武器废热', s.weaponHeatGW.toFixed(2), 'GW'],
      ['艏甲 / 散热翼 / 喷嘴', [s.bowHp, s.radHp, s.nozzleHp].map(function (x) { return (x * 100).toFixed(0) + '%'; }).join(' / '), ''],
      ['红外火控', s.irBlinded ? '致盲' : ((s.irHp || 1) * 100).toFixed(0) + '%', ''],
      ['电磁压制', s.empUntil > this.sim.time ? Math.ceil(s.empUntil - this.sim.time) + 's' : '—', ''],
      ['功率 / 推力上限', (s.weaponDisabled ? '哑火·0' : ((s.powerCap != null ? s.powerCap : 1) * 100).toFixed(0)) + ' / ' + ((s.thrustCap != null ? s.thrustCap : 1) * 100).toFixed(0) + '%', ''],
      ['编队护卫舰', escortAlive, '艘在役']
    ];
    var csv = rows.map(function (r) {
      return r.map(function (cell) { return '"' + String(cell).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    var stamp = fmtTime(this.sim.time).replace(/[+:]/g, '');
    var filename = '遥测_' + s.name + '_' + stamp + '.csv';
    try {
      var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (err) { /* 下载被浏览器拦截时仍保留剪贴板副本 */ }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(csv).catch(function () {});
    }
    this.exportFlashAt = performance.now();
    this.renderDetail();
  };

  /* ---------- 部件透视面板：舰体侧视 + 部件状态 + 本舰事件 ---------- */
  function xrayRadius(x) {
    var h = window.SHIP.hull, p = h.profile;
    if (x <= p[0].x) return h.radius * p[0].k;
    var last = p[p.length - 1];
    if (x >= last.x) return h.radius * last.k;
    for (var i = 0; i < p.length - 1; i++) {
      if (x >= p[i].x && x <= p[i + 1].x) {
        var t = (x - p[i].x) / (p[i + 1].x - p[i].x);
        t = t * t * (3 - 2 * t);
        return h.radius * (p[i].k + (p[i + 1].k - p[i].k) * t);
      }
    }
    return h.radius;
  }

  function hpColor(v, warn, crit) {
    if (v <= crit) return '#ff5b5b';
    if (v <= warn) return '#ffd24d';
    return '#38d9a9';
  }

  function xraySvg(s) {
    var W = 320, H = 96, cy = 48, k = 0.95;
    var sx = function (x) { return 12 + (x + 245) / 490 * (W - 24); };
    var top = [], bot = [];
    for (var x = -245; x <= 245; x += 5) {
      var r = xrayRadius(x) * k;
      top.push(sx(x).toFixed(1) + ',' + (cy - r).toFixed(1));
      bot.unshift(sx(x).toFixed(1) + ',' + (cy + r).toFixed(1));
    }
    var outline = 'M' + top.join('L') + 'L' + bot.join('L') + 'Z';
    var hullR = s.hull / s.maxHull;
    var bowC = hpColor(s.bowHp, 0.6, 0.25);
    var midC = hpColor(hullR, 0.6, 0.25);
    var tailC = hpColor(s.nozzleHp, 0.6, 0.25);
    var radC = hpColor(s.radHp, 0.6, 0.25);
    var laserC = s.laserAlive > 0 ? '#38d9a9' : '#ff5b5b';

    var parts = [];
    parts.push('<svg class="xr-svg" viewBox="0 0 320 96" preserveAspectRatio="xMidYMid meet">');
    parts.push('<defs><clipPath id="xr-clip"><path d="' + outline + '"/></clipPath></defs>');
    // 舰体底色与分段状态
    parts.push('<path d="' + outline + '" fill="#141c26" stroke="#78bee666" stroke-width="1"/>');
    parts.push('<g clip-path="url(#xr-clip)">');
    parts.push('<rect x="' + sx(-242) + '" y="0" width="' + (sx(-171) - sx(-242)) + '" height="96" fill="' + tailC + '" opacity="0.34"/>');
    parts.push('<rect x="' + sx(-171) + '" y="0" width="' + (sx(190) - sx(-171)) + '" height="96" fill="' + midC + '" opacity="0.26"/>');
    parts.push('<rect x="' + sx(190) + '" y="0" width="' + (sx(245) - sx(190)) + '" height="96" fill="' + bowC + '" opacity="0.42"/>');
    // 装甲环箍
    [-120, -8, 32, 96, 139.5, 168.5].forEach(function (bx) {
      parts.push('<rect x="' + (sx(bx) - 1).toFixed(1) + '" y="0" width="2" height="96" fill="#78bee655"/>');
    });
    parts.push('</g>');
    // 散热翼（上下两组）
    var radX = sx(-148), radW = sx(-96) - sx(-148);
    parts.push('<rect x="' + radX.toFixed(1) + '" y="' + (cy - 36) + '" width="' + radW.toFixed(1) + '" height="8" fill="' + radC + '" opacity="0.55"/>');
    parts.push('<rect x="' + radX.toFixed(1) + '" y="' + (cy + 28) + '" width="' + radW.toFixed(1) + '" height="8" fill="' + radC + '" opacity="0.55"/>');
    // 主炮塔与炮管
    parts.push('<rect x="' + (sx(220) - 4).toFixed(1) + '" y="' + (cy - 16) + '" width="10" height="8" fill="' + laserC + '" opacity="0.85"/>');
    parts.push('<line x1="' + (sx(226)).toFixed(1) + '" y1="' + (cy - 12) + '" x2="' + sx(255).toFixed(1) + '" y2="' + (cy - 12) + '" stroke="' + laserC + '" stroke-width="2"/>');
    // 近防炮
    [120, -78].forEach(function (cx) {
      parts.push('<rect x="' + (sx(cx) - 3).toFixed(1) + '" y="' + (cy - 22) + '" width="6" height="5" fill="#8fa4b8" opacity="0.8"/>');
      parts.push('<rect x="' + (sx(cx) - 3).toFixed(1) + '" y="' + (cy + 18) + '" width="6" height="5" fill="#8fa4b8" opacity="0.8"/>');
    });
    // 尾部喷口
    parts.push('<circle cx="' + sx(-242).toFixed(1) + '" cy="' + cy + '" r="7" fill="none" stroke="' + tailC + '" stroke-width="2"/>');
    parts.push('<line x1="' + (sx(-242) - 10).toFixed(1) + '" y1="' + cy + '" x2="' + (sx(-242) - 2).toFixed(1) + '" y2="' + cy + '" stroke="#9fe8ff" stroke-width="2" opacity="0.8"/>');
    // 段位标注
    parts.push('<text x="' + sx(218).toFixed(1) + '" y="' + (cy + 26) + '" fill="#7f9bb0" font-size="8" font-family="Consolas,monospace">艏</text>');
    parts.push('<text x="' + sx(10).toFixed(1) + '" y="' + (cy + 26) + '" fill="#7f9bb0" font-size="8" font-family="Consolas,monospace">中</text>');
    parts.push('<text x="' + (sx(-205)).toFixed(1) + '" y="' + (cy + 26) + '" fill="#7f9bb0" font-size="8" font-family="Consolas,monospace">艉</text>');
    parts.push('</svg>');
    return parts.join('');
  }

  UI.prototype.renderXray = function () {
    var el = this.el.xray;
    if (!el) return;
    var self = this;
    var s = this.sim.ships.find(function (x) { return x.id === self.renderer.selectedId; });
    if (!s || !s.alive) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');

    var c = CONFIG.CLASSES[s.cls];
    var hullR = s.hull / s.maxHull;
    var shieldR = s.maxShield ? s.shield / s.maxShield : 0;
    var fuelR = s.fuel / s.maxFuel;
    var heatR = s.heat / s.maxHeat;
    var coolR = c.dropletT ? Math.min(1, s.coolant / c.dropletT) : 0;
    var missileTotal = 0, missileMax = 0;
    Object.keys(s.stock).forEach(function (key) {
      missileTotal += s.stock[key];
      var list = s.loadout || c.missiles;
      var spec = list.find(function (m) { return m.type === key; });
      if (spec) missileMax += spec.count;
    });
    var missileR = missileMax ? missileTotal / missileMax : 0;
    var lsCur = s.laser || c.laser;
    var laserR = lsCur && lsCur.count ? (s.weaponDisabled ? 0 : s.laserAlive / lsCur.count) : 0;

    // 状态标签
    var tagCls = 'ok', tagTxt = '完好';
    if (hullR <= 0.3 || s.bowHp <= 0 || s.nozzleHp <= 0) { tagCls = 'crit'; tagTxt = '危急'; }
    else if (hullR < 0.7 || s.radHp < 0.6 || s.laserAlive <= 0) { tagCls = 'warn'; tagTxt = '受损'; }
    el.classList.toggle('crit-alert', tagCls === 'crit');
    el.classList.toggle('hit-alert', tagCls === 'warn');

    var items = [
      ['舰体', hullR, false], ['护盾', shieldR, false],
      ['艏甲', s.bowHp, false], ['散热翼', s.radHp, false],
      ['喷嘴', s.nozzleHp, false], ['主炮', laserR, false],
      ['燃料', fuelR, false], ['热负荷', heatR, true],
      ['工质', coolR, false], ['导弹', missileR, false],
      ['航速', Math.min(1, (s.speed || 0) / 40), false],
      ['雷达', s.occluded ? 0.3 : (s.exposed ? 0.6 : 1), false]
    ];
    var grid = items.map(function (it) {
      var v = Math.max(0, Math.min(1, it[1]));
      var col = it[2] ? hpColor(1 - v, 0.6, 0.25) : hpColor(v, 0.6, 0.25);
      return '<div class="xr-c"><i style="background:' + col + '"></i><span>' + it[0] +
        '</span><b>' + Math.round(v * 100) + '%</b></div>';
    }).join('');

    // 本舰事件
    var evs = this.sim.events.filter(function (e) {
      return e.text && e.text.indexOf(s.name) >= 0;
    }).slice(-4);
    var logHtml = evs.length
      ? evs.map(function (e) {
        var cls = e.type === 'kill' ? 'crit' : (e.type === 'warn' ? 'warn' : (e.type === 'hit' ? 'hit' : ''));
        return '<div class="xr-ev ' + cls + '"><i>' + fmtTime(e.time).slice(2) + '</i>' + esc(e.text) + '</div>';
      }).join('')
      : '<div class="xr-log-empty">暂无本舰事件记录</div>';

    el.innerHTML =
      '<div class="xr-head">' +
      '<span class="xr-title">' + esc(s.name) + '</span>' +
      '<div class="xr-tags">' +
      '<span class="xr-tag ' + tagCls + '">' + tagTxt + '</span>' +
      '<span class="xr-tag ok">' + esc(c.role) + '</span>' +
      '</div>' +
      '<button class="xr-btn" title="折叠 / 展开">' + (this.xrayCollapsed ? '+' : '−') + '</button>' +
      '</div>' +
      xraySvg(s) +
      '<div class="xr-grid">' + grid + '</div>' +
      '<div class="xr-log">' + logHtml + '</div>';

    el.classList.toggle('collapsed', !!this.xrayCollapsed);
    var btn = el.querySelector('.xr-btn');
    if (btn) btn.addEventListener('click', function () {
      self.xrayCollapsed = !self.xrayCollapsed;
      el.classList.toggle('collapsed', self.xrayCollapsed);
      btn.textContent = self.xrayCollapsed ? '+' : '−';
    });
  };

  UI.prototype.renderOverview = function () {
    var sim = this.sim;
    var capital = sim.ships.find(function (s) { return s.alive && s.cls === '长矛级'; });
    var d = capital ? Math.sqrt(
      Math.pow(capital.pos.x - sim.base.pos.x, 2) +
      Math.pow(capital.pos.y - sim.base.pos.y, 2) +
      Math.pow(capital.pos.z - sim.base.pos.z, 2)
    ) : 0;
    this.el.range.textContent = Math.round(d).toLocaleString() + ' km';
    this.el.lag.textContent = (d / CONFIG.LIGHT_SPEED).toFixed(3) + ' s';
    var blue = sim.ships.filter(function (s) { return s.alive && s.side === 'blue'; }).length + (sim.base.alive ? 1 : 0);
    var red = sim.ships.filter(function (s) { return s.alive && s.side === 'red'; }).length;
    this.el.blue.textContent = blue + ' 单位';
    this.el.red.textContent = red + ' 单位';
    var aliveT = sim.aliveTurrets().length;
    this.el.turrets.textContent = aliveT + ' / 3 座';
    var phaseName = ['0 潜伏', '1 点火', '2 接敌', '3 远距压制', '4 主攻', '5 饱和突击', '6 抵近', '7 占领'][sim.director.phase] || '—';
    this.el.phase.textContent = phaseName + (sim.finished ? ' · 已收尾' : '');
    this.el.missiles.textContent = sim.missiles.length;
    this.el.heat.textContent = sim.ships.filter(function (s) { return s.alive && s.heat > s.maxHeat * 0.84; }).length;
    this.el.fuel.textContent = sim.ships.filter(function (s) { return s.alive && s.fuel / s.maxFuel < 0.16; }).length;
    this.el.timeline.style.width = Math.min(100, sim.time / CONFIG.MAX_DURATION * 100) + '%';
    this.el.clock.textContent = fmtTime(sim.time);
    this.el.phase.classList.toggle('is-over', !!sim.finished);

    // 时间流速：统一走 setSpeed 的中文标签格式
    var AP = { 1: '现实时间', 5: '5 秒/秒', 10: '10 秒/秒', 30: '30 秒/秒', 60: '1 分钟/秒', 120: '2 分钟/秒' };
    if (this.el.rate) this.el.rate.textContent = this.speed + '×（' + (AP[this.speed] || this.speed + '×') + '）';

    // 战力对比条：船体 + 护盾折算，旗舰额外计入
    var bluePow = sim.base.alive ? 1.5 : 0;
    var redPow = 0;
    sim.ships.forEach(function (s) {
      if (!s.alive) return;
      var p = s.hull / s.maxHull + (s.maxShield ? (s.shield / s.maxShield) * 0.35 : 0);
      if (s.side === 'blue') bluePow += p; else redPow += p;
    });
    var total = bluePow + redPow || 1;
    if (this.el.balBlue) this.el.balBlue.style.width = (bluePow / total * 100).toFixed(1) + '%';
    if (this.el.balRed) this.el.balRed.style.width = (redPow / total * 100).toFixed(1) + '%';

    // 视距：相机到取景中心的距离（参考作品 viewdist）
    if (this.el.viewdist) {
      var vd = this.renderer && this.renderer.radius ? this.renderer.radius * 1200 : d;
      this.el.viewdist.textContent = fmtDist(vd);
    }
    // 飞行速度：战略沙盘无自由飞行档，显示选中舰航速（照参考作品 flyspeed 行）
    if (this.el.flyspeed) {
      var sid = this.renderer && this.renderer.selectedId;
      var sel = sid ? sim.ships.find(function (x) { return x.id === sid; }) : null;
      this.el.flyspeed.textContent = sel && sel.alive ? fmtSpeed(sel.speed || 0) : '—';
    }
    // 帧率 / 步进（由 update 传入，缓存到实例）
    if (this.el.perf) this.el.perf.textContent = (this._fps != null ? this._fps : '—') + ' fps · ' + (this._steps != null ? this._steps : '—') + ' 步/帧';
    // 确定性校验：参考作品显示 sim hash；本模型无 hash 字段，用种子 + 时间派生一个稳定校验值
    if (this.el.hash) this.el.hash.textContent = '#' + (((sim.seed >>> 0) ^ (Math.floor(sim.time) * 2654435761)) >>> 0).toString(16).padStart(8, '0');

    this.renderForces();
  };

  /* fa/fb 双方战况三行（照参考作品）：主力舰 / 护航舰 / 导弹，各带进度条 + 数值。
     栅格 48px 1fr 132px。 */
  UI.prototype.renderForces = function () {
    var sim = this.sim;
    var self = this;
    var build = function (side) {
      var isEscort = function (s) { return s.cls === '剃刀级'; };
      var isCapital = function (s) { return s.cls === '长矛级' || s.cls === '磐石级'; };
      var all = sim.ships.filter(function (s) { return s.side === side; });
      var caps = all.filter(isCapital);
      var capAlive = caps.filter(function (s) { return s.alive; }).length;
      var capR = caps.length ? capAlive / caps.length : 0;
      // 护航舰：在役 / 总（剃刀级护卫舰）
      var escorts = all.filter(isEscort);
      var escortAlive = escorts.filter(function (s) { return s.alive; }).length;
      var escortTotal = Math.max(1, escorts.length);
      // 导弹：在飞 / 总库存
      var inAir = sim.missiles.filter(function (m) { return m.side === side && !m.decoy; }).length;
      var stock = 0;
      all.forEach(function (s) { for (var k in s.stock) if (k !== 'DECOY') stock += s.stock[k]; });
      var bar = function (v) {
        return '<div class="bar"><i style="width:' + Math.max(0, Math.min(1, v)) * 100 + '%"></i></div>';
      };
      return (
        '<div class="frow"><span>主力舰</span>' + bar(capR) + '<em>' + capAlive + '/' + caps.length + ' · ' + Math.round(capR * 100) + '%</em></div>' +
        '<div class="frow"><span>护航舰</span>' + bar(escortAlive / escortTotal) + '<em>在役 ' + escortAlive + ' · 损 ' + (escorts.length - escortAlive) + '</em></div>' +
        '<div class="frow"><span>导弹</span>' + bar(stock / Math.max(1, stock + inAir)) + '<em>在飞 ' + inAir + ' · 库存 ' + stock + '</em></div>'
      );
    };
    if (this.el.fa) this.el.fa.innerHTML = build('blue');
    if (this.el.fb) this.el.fb.innerHTML = build('red');
  };

  UI.prototype.renderUi = function () {
    this.renderOverview();
    this.renderRoster();
    this.renderLog();
    this.renderDetail();
    this.renderXray();
    this.renderEnd();
  };

  UI.prototype.update = function (sim, realNow, fps, steps) {
    if (realNow - this.lastUi < 180) return;
    this.lastUi = realNow;
    this._fps = fps;
    this._steps = steps;
    this.renderUi();
  };

  global.UI = UI;
})(window);
