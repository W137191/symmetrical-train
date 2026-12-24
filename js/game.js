/* 战役指挥游戏层：叠加在已验证的推演核心之上，不改动物理与战斗数值。
 * 玩家扮演星海联合舰队指挥官：用指挥点释放战术技能、对全舰队下达指令，
 * 守住旗舰「光矛-Ⅶ」并歼灭劫掠编队即通关，逐关推进并获得评级。 */
(function (global) {
  'use strict';

  var LEVELS = [
    {
      code: '战役 01 / 03', name: '远距试探',
      brief: '守住旗舰「光矛-Ⅶ」，歼灭劫掠编队',
      cp: 55, turretBoost: 1, extra: []
    },
    {
      code: '战役 02 / 03', name: '饱和突击',
      brief: '敌方增援抵达，顶住密集导弹齐射',
      cp: 65, turretBoost: 1.05,
      extra: [
        ['剃刀级', 'red', -124000, 16000, 26000], ['剃刀级', 'red', -126000, -12000, -26000],
        ['剃刀级', 'red', -112000, 8000, 18000], ['剃刀级', 'red', -112000, 6000, 15000],
        ['剃刀级', 'red', -114000, 10000, 12000], ['长矛级', 'red', -116000, -8000, -16000],
        ['剃刀级', 'blue', -18000, 0, 14000]
      ]
    },
    {
      code: '战役 03 / 03', name: '斩首行动',
      brief: '双长矛级压境，保卫旗舰至最后一刻',
      cp: 75, turretBoost: 1.15,
      extra: [
        ['长矛级', 'red', -132000, 0, 0], ['补给艇', 'red', -136000, 6000, 4000],
        ['长矛级', 'red', -118000, 12000, 20000], ['长矛级', 'red', -120000, 6000, 14000],
        ['剃刀级', 'red', -122000, -6000, -14000], ['剃刀级', 'red', -124000, -12000, -20000],
        ['剃刀级', 'red', -124000, -3000, -11000],
        ['剃刀级', 'blue', -16000, 6000, -12000]
      ]
    }
  ];

  var SKILLS = [
    { id: 'overload', key: 'Q', name: '过载齐射', cost: 25, cd: 22, desc: '全体补冷却剂、降温并追加一轮导弹齐射' },
    { id: 'jam', key: 'W', name: '电子干扰', cost: 30, cd: 18, desc: '在来袭导弹群投放诱饵云，引偏制导' },
    { id: 'repair', key: 'E', name: '紧急修复', cost: 35, cd: 28, desc: '全体修复舰体、护盾与受损子系统' },
    { id: 'reinforce', key: 'T', name: '呼叫增援', cost: 45, cd: 32, desc: '在旗舰旁投放 2 艘剃刀级护航舰' },
    { id: 'armory', key: 'Y', name: '军械补给', cost: 30, cd: 26, desc: '换装 LS-1 光矛舰载激光炮，并补入 EM-1 电磁脉冲雷（长矛/磐石 ×2、剃刀 ×1，单舰上限 8）' }
  ];

  var ALL_ORDERS = [
    { key: 'Z', order: 'FOCUS', name: '全舰集火' },
    { key: 'X', order: 'HOLD', name: '全舰据守' },
    { key: 'C', order: 'CHARGE', name: '全舰突击' },
    { key: 'V', order: 'WITHDRAW', name: '全舰撤退' }
  ];

  function fmtTime(t) {
    var s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), q = s % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (q < 10 ? '0' : '') + q;
  }

  function Game(sim, renderer, ui) {
    this.sim = sim;
    this.renderer = renderer;
    this.ui = ui;
    this.active = false;
    this.levelIndex = 0;
    this.cp = 0;
    this.cpMax = 100;
    this.cd = {};
    this.orderCd = 0;
    this.counted = {};
    this.decoySeq = 0;
    this.reinforceSeq = 0;
    this.lastRender = 0;
    this.toastText = '';
    this.toastUntil = 0;
    this.endHandled = false;
    this.stats = { kills: 0, losses: 0, skills: 0, orders: 0 };
    this.elBar = document.getElementById('gamebar');
    this.elSkills = document.getElementById('skills');
    this.elToast = document.getElementById('game-toast');
    this.bind();
  }

  Game.prototype.bind = function () {
    var self = this;
    if (this.elSkills) {
      this.elSkills.addEventListener('click', function (e) {
        if (!self.active) return;
        var sb = e.target.closest('[data-skill]');
        if (sb) { self.useSkill(sb.dataset.skill); return; }
        var ob = e.target.closest('[data-order]');
        if (ob) self.orderAll(ob.dataset.order);
      });
    }
    var next = document.getElementById('game-next');
    if (next) next.addEventListener('click', function () { self.nextLevel(); });
    var retry = document.getElementById('game-retry');
    if (retry) retry.addEventListener('click', function () { self.restart(); });
    document.addEventListener('keydown', function (e) {
      if (!self.active) return;
      var tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      var k = (e.key || '').toUpperCase();
      for (var i = 0; i < SKILLS.length; i++) {
        if (SKILLS[i].key === k) { self.useSkill(SKILLS[i].id); return; }
      }
      for (var j = 0; j < ALL_ORDERS.length; j++) {
        if (ALL_ORDERS[j].key === k) { self.orderAll(ALL_ORDERS[j].order); return; }
      }
    });
  };

  Game.prototype.startCampaign = function () {
    this.startLevel(0);
  };

  Game.prototype.startLevel = function (idx) {
    this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, idx));
    var lv = LEVELS[this.levelIndex];
    var sim = this.sim;
    sim.seed = CONFIG.SEED + this.levelIndex * 101;
    sim.reset();
    lv.extra.forEach(function (e) { sim.spawnShip(e[0], e[1], { x: e[2], y: e[3], z: e[4] }); });
    // 关间主炮组强化：只影响本关主炮组功率，不动核心公式
    if (lv.turretBoost !== 1) {
      sim.base.turrets.forEach(function (t) { t.powerGW *= lv.turretBoost; });
    }
    sim.log('info', '战役开始 · ' + lv.code + ' ' + lv.name + ' · ' + lv.brief);

    this.cp = lv.cp;
    this.cd = {};
    this.orderCd = 0;
    this.counted = {};
    this.endHandled = false;
    this.stats = { kills: 0, losses: 0, skills: 0, orders: 0 };
    this.active = true;
    this.ui.paused = false;
    this.ui.endDismissed = false;
    this.renderer.clearDynamic();
    this.renderer.resumeAutoCam();
    this.ui.renderUi();
    this.toast(lv.code + ' · ' + lv.name);
    this.render(true);
  };

  Game.prototype.restart = function () {
    this.startLevel(this.levelIndex);
  };

  Game.prototype.nextLevel = function () {
    if (this.levelIndex < LEVELS.length - 1) this.startLevel(this.levelIndex + 1);
    else this.startLevel(0);
  };

  Game.prototype.toast = function (text) {
    this.toastText = text;
    this.toastUntil = performance.now() + 2600;
    if (this.elToast) {
      this.elToast.textContent = text;
      this.elToast.classList.add('is-on');
    }
  };

  Game.prototype.onStep = function (dtReal) {
    if (!this.active) return;
    var sim = this.sim;
    var now = performance.now();
    if (this.elToast && this.toastUntil && now > this.toastUntil) {
      this.elToast.classList.remove('is-on');
      this.toastUntil = 0;
    }
    if (sim.finished) {
      if (!this.endHandled) this.handleFinish();
      return;
    }
    if (!this.ui.paused) {
      this.cp = Math.min(this.cpMax, this.cp + 3.0 * dtReal);
      for (var k in this.cd) this.cd[k] = Math.max(0, this.cd[k] - dtReal);
      this.orderCd = Math.max(0, this.orderCd - dtReal);
      this.scanKills();
    }
    this.render(false);
  };

  Game.prototype.scanKills = function () {
    var sim = this.sim, self = this;
    sim.ships.forEach(function (s) {
      if (s.alive || self.counted[s.id]) return;
      self.counted[s.id] = true;
      var c = CONFIG.CLASSES[s.cls];
      if (s.side === 'red') {
        var gain = c.size >= 1.5 ? 18 : c.size >= 0.8 ? 10 : 3;
        self.cp = Math.min(self.cpMax, self.cp + gain);
        self.stats.kills++;
        self.toast('击毁 ' + s.name + '  +' + gain + ' 指挥点');
      } else {
        self.stats.losses++;
      }
    });
  };

  Game.prototype.useSkill = function (id) {
    if (!this.active || this.sim.finished) return false;
    var sk = null;
    for (var i = 0; i < SKILLS.length; i++) if (SKILLS[i].id === id) sk = SKILLS[i];
    if (!sk) return false;
    if (this.cp < sk.cost) { this.toast('指挥点不足 · 需要 ' + sk.cost); return false; }
    if (this.cd[id] > 0) { this.toast(sk.name + ' 冷却中 ' + Math.ceil(this.cd[id]) + 's'); return false; }
    var done = false;
    if (id === 'overload') done = this.skillOverload();
    else if (id === 'jam') done = this.skillJam();
    else if (id === 'repair') done = this.skillRepair();
    else if (id === 'reinforce') done = this.skillReinforce();
    else if (id === 'armory') done = this.skillArmory();
    if (!done) return false;
    this.cp -= sk.cost;
    this.cd[id] = sk.cd;
    this.stats.skills++;
    this.render(true);
    return true;
  };

  Game.prototype.skillOverload = function () {
    var sim = this.sim, fired = 0;
    var blues = sim.ships.filter(function (s) { return s.alive && s.side === 'blue'; });
    if (!blues.length) return false;
    blues.forEach(function (b) {
      b.coolant = CONFIG.CLASSES[b.cls].dropletT;
      b.heat = Math.max(0, b.heat - 25);
    });
    // 过载齐射优先打出新武器 EM-1（若该舰已装备且有库存），再补常规弹药
    var types = ['EMP-1', 'SR-1', 'RG-1', 'PL-1', 'LR-1'];
    // 指挥层共享火控 / 侦察情报，不受单舰探测延迟限制，保证技能按下必有齐射反馈
    var foes = sim.ships.filter(function (s) { return s.alive && s.side === 'red'; });
    blues.forEach(function (b) {
      if (!foes.length || fired >= 8) return;
      var best = foes[0], bd = Infinity;
      foes.forEach(function (f) {
        var dx = f.pos.x - b.pos.x, dy = f.pos.y - b.pos.y, dz = f.pos.z - b.pos.z;
        var d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = f; }
      });
      for (var i = 0; i < types.length && fired < 8; i++) {
        var tp = types[i];
        if ((b.stock[tp] || 0) > 0) { b.cooldown[tp] = 0; sim.launchMissile(b, best, tp); fired++; }
      }
    });
    sim.log('order', '指挥官启动过载齐射 · 冷却剂补满 · ' + fired + ' 枚导弹升空');
    this.toast('过载齐射 · ' + fired + ' 枚导弹升空');
    return true;
  };

  Game.prototype.skillJam = function () {
    var sim = this.sim;
    var inc = sim.missiles.filter(function (m) { return m.alive && m.side === 'red'; });
    if (!inc.length) { this.toast('暂无来袭导弹，干扰待命'); return false; }
    var n = Math.min(24, inc.length), cx = 0, cy = 0, cz = 0;
    for (var i = 0; i < n; i++) { cx += inc[i].pos.x; cy += inc[i].pos.y; cz += inc[i].pos.z; }
    cx /= n; cy /= n; cz /= n;
    for (var j = 0; j < 3; j++) {
      sim.decoys.push({
        id: 'dgame' + (++this.decoySeq), side: 'blue',
        pos: { x: cx + sim.rand(-2200, 2200), y: cy + sim.rand(-1600, 1600), z: cz + sim.rand(-2200, 2200) },
        life: 600, alive: true, name: '电子诱饵云'
      });
      sim.stats.decoys++;
    }
    sim.log('order', '指挥官投放电子诱饵云 · 干扰 ' + inc.length + ' 枚来袭导弹');
    this.toast('电子干扰 · 3 团诱饵云已部署');
    return true;
  };

  Game.prototype.skillRepair = function () {
    var sim = this.sim;
    var blues = sim.ships.filter(function (s) { return s.alive && s.side === 'blue'; });
    if (!blues.length) return false;
    blues.forEach(function (b) {
      var c = CONFIG.CLASSES[b.cls];
      b.hull = Math.min(c.hull, b.hull + c.hull * 0.15);
      b.shield = Math.min(c.shield, (b.shield || 0) + c.shield * 0.2);
      b.heat = Math.max(0, b.heat - 22);
      if (b.radHp != null) b.radHp = Math.min(1, b.radHp + 0.2);
      if (b.bowHp != null) b.bowHp = Math.min(1, b.bowHp + 0.15);
      if (b.nozzleHp != null) b.nozzleHp = Math.min(1, b.nozzleHp + 0.15);
    });
    sim.log('order', '指挥官启动紧急修复 · ' + blues.length + ' 艘舰获得装甲与子系统抢修');
    this.toast('紧急修复 · ' + blues.length + ' 艘舰恢复战力');
    return true;
  };

  // 获取 / 装备新武器：为全舰队补入 EM-1 电磁脉冲雷（按舰级配发，受单舰上限约束）
  Game.prototype.skillArmory = function () {
    var sim = this.sim, W = CONFIG.WEAPONS['EMP-1'];
    var LW = CONFIG.LASER_WEAPONS && CONFIG.LASER_WEAPONS['LS-1'];
    if (!W && !LW) return false;
    var ships = sim.ships.filter(function (s) { return s.alive && s.side === 'blue'; });
    var added = 0, hulls = 0, laserUp = 0;
    ships.forEach(function (s) {
      // 1) 换装 LS-1 光矛舰载激光炮（每舰只换一次）
      if (LW && LW.equip && LW.equip[s.cls] && s.laserSpecKey !== 'LS-1') {
        if (sim.equipLaser(s, 'LS-1')) laserUp++;
      }
      // 2) 补入 EM-1 电磁脉冲雷
      var n = (W.equip && W.equip[s.cls]) || 0;
      if (!n) return;
      var add = sim.equipWeapon(s, 'EMP-1', n, W.cooldown);
      if (add > 0) { added += add; hulls++; }
    });
    if (!added && !laserUp) { this.toast('弹药已装满且激光已换装'); return false; }
    var msg = '';
    if (laserUp) msg += '换装 LS-1 光矛激光炮 ×' + laserUp + ' 艘';
    if (added) msg += (msg ? ' · ' : '') + '补入 EM-1 ×' + added + ' 枚';
    sim.log('order', '军械补给 · ' + msg);
    this.toast('军械补给 · ' + msg);
    return true;
  };

  Game.prototype.skillReinforce = function () {
    var sim = this.sim, n = ++this.reinforceSeq;
    sim.spawnShip('剃刀级', 'blue', { x: -4200, y: 1500, z: 2000 }, '增援-剃刀-' + n + 'A');
    sim.spawnShip('剃刀级', 'blue', { x: -3600, y: 700, z: 900 }, '增援-剃刀-' + n + 'B');
    sim.log('order', '指挥官呼叫增援 · 增援-剃刀-' + n + 'A / B 两艘护航舰抵达旗舰');
    this.toast('呼叫增援 · 2 艘护卫舰加入防线');
    return true;
  };

  Game.prototype.orderAll = function (order) {
    if (!this.active || this.sim.finished) return false;
    if (this.orderCd > 0) { this.toast('全舰指令冷却中 ' + Math.ceil(this.orderCd) + 's'); return false; }
    var sim = this.sim, targetId = null;
    if (order === 'FOCUS') {
      var best = null, bd = Infinity;
      sim.ships.forEach(function (s) {
        if (!s.alive || s.side !== 'red') return;
        var dx = s.pos.x, dy = s.pos.y, dz = s.pos.z;
        var d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = s; }
      });
      if (!best) { this.toast('暂无可集火目标'); return false; }
      targetId = best.id;
    }
    var n = 0;
    sim.ships.forEach(function (s) {
      if (s.alive && s.side === 'blue') { sim.issueOrder(s.id, order, targetId); n++; }
    });
    if (!n) return false;
    var label = ALL_ORDERS.find(function (o) { return o.order === order; });
    this.orderCd = 8;
    this.stats.orders++;
    sim.log('order', '指挥官向全舰队下达「' + (label ? label.name : order) + '」· ' + n + ' 艘舰执行');
    this.toast((label ? label.name : order) + ' · ' + n + ' 艘舰执行');
    this.render(true);
    return true;
  };

  Game.prototype.handleFinish = function () {
    this.endHandled = true;
    var sim = this.sim;
    var result = sim.result || '';
    var won = result.indexOf('联盟获胜') >= 0 || result.indexOf('结局 B') >= 0;
    var lv = LEVELS[this.levelIndex];
    var baseRatio = sim.base.maxHull ? sim.base.hull / sim.base.maxHull : 0;
    var grade = '', score = 0;
    if (won) {
      var caps = sim.ships.filter(function (s) { return s.alive && s.side === 'blue' && (s.cls === '磐石级' || s.cls === '剃刀级'); }).length;
      var totalCaps = Math.max(1, sim.ships.filter(function (s) { return s.side === 'blue' && (s.cls === '磐石级' || s.cls === '剃刀级'); }).length);
      score = Math.round(baseRatio * 50 + caps / totalCaps * 30 + Math.max(0, 1 - sim.time / CONFIG.MAX_DURATION) * 20);
      grade = score >= 85 ? 'S' : score >= 65 ? 'A' : 'B';
    }
    var verdict = document.getElementById('end-verdict');
    if (verdict) verdict.textContent = won ? (lv.name + ' · 战役胜利') : (lv.name + ' · 防线失守');
    var extra = document.getElementById('game-end-extra');
    if (extra) {
      var hasNext = won && this.levelIndex < LEVELS.length - 1;
      var line = won
        ? '<div class="ge-grade ' + grade.toLowerCase() + '">' + grade + '</div><div class="ge-score">评分 ' + score + ' · 旗舰完整度 ' + Math.round(baseRatio * 100) + '% · 击毁 ' + this.stats.kills + ' 艘 · 用时 ' + fmtTime(sim.time).slice(2) + '</div>'
        : '<div class="ge-score">调整战术与技能时机，重试本关。击毁敌舰可回收指挥点。</div>';
      extra.innerHTML = line +
        '<div class="ge-actions">' +
        (hasNext ? '<button id="game-next" class="btn btn-primary">进入下一关</button>' : '') +
        '<button id="game-retry" class="btn' + (hasNext ? '' : ' btn-primary') + '">' + (won ? '重玩本关' : '重试本关') + '</button>' +
        '</div>';
      extra.classList.remove('hidden');
      var self = this;
      var nb = document.getElementById('game-next');
      if (nb) nb.addEventListener('click', function () { self.nextLevel(); });
      var rb = document.getElementById('game-retry');
      if (rb) rb.addEventListener('click', function () { self.restart(); });
    }
    this.toast(won ? '战役胜利 · ' + grade + ' 级' : '防线失守 · 重新部署');
  };

  Game.prototype.render = function (force) {
    var now = performance.now();
    if (!force && now - this.lastRender < 120) return;
    this.lastRender = now;
    var sim = this.sim, lv = LEVELS[this.levelIndex];
    if (this.elBar) {
      var redCaps = sim.ships.filter(function (s) { return s.alive && s.side === 'red' && CONFIG.CLASSES[s.cls].size >= 0.8; }).length;
      var basePct = Math.round(sim.base.maxHull ? sim.base.hull / sim.base.maxHull * 100 : 0);
      this.elBar.innerHTML =
        '<div class="gb-top"><span class="gb-code">' + lv.code + '</span><b class="gb-name">' + lv.name + '</b><span class="gb-obj">' + lv.brief + '</span></div>' +
        '<div class="gb-cp"><span>指挥点</span><div class="cp-bar"><i style="width:' + Math.round(this.cp / this.cpMax * 100) + '%"></i></div><b>' + Math.floor(this.cp) + ' / ' + this.cpMax + '</b></div>' +
        '<div class="gb-meta"><span>敌方主力 <b>' + redCaps + '</b></span><span>旗舰完整度 <b>' + basePct + '%</b></span><span>本关击毁 <b>' + this.stats.kills + '</b></span></div>';
    }
    if (this.elSkills) {
      var self = this;
      var html = '<div class="sk-group">' + SKILLS.map(function (s) {
        var cd = self.cd[s.id] || 0;
        var cls = 'sk-btn' + (cd > 0 ? ' is-cd' : '') + (self.cp < s.cost ? ' is-poor' : '');
        return '<button class="' + cls + '" data-skill="' + s.id + '" title="' + s.desc + '">' +
          '<i class="sk-key">' + s.key + '</i><span class="sk-name">' + s.name + '</span>' +
          '<span class="sk-cost">' + (cd > 0 ? Math.ceil(cd) + 's' : s.cost + ' CP') + '</span></button>';
      }).join('') + '</div><div class="sk-sep"></div><div class="sk-group sk-orders">' +
        ALL_ORDERS.map(function (o) {
          return '<button class="od-btn' + (self.orderCd > 0 ? ' is-cd' : '') + '" data-order="' + o.order + '" title="对全部己方舰下达指令">' +
            '<i class="sk-key">' + o.key + '</i><span>' + o.name + '</span></button>';
        }).join('') + '</div>';
      this.elSkills.innerHTML = html;
    }
  };

  global.Game = Game;
  global.GAME_LEVELS = LEVELS;
})(window);
