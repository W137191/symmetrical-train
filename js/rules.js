/* 规则层：索敌 / 机动范围 / 命中与伤害结算 / 胜负判定（只做计算，不改游戏状态） */
window.NW = window.NW || {};
(function (NW) {
  'use strict';

  var H = NW.hex, C = NW.CONFIG;

  function landSet(state) {
    if (!state._landSet) state._landSet = new Set(state.land);
    return state._landSet;
  }
  function alive(state, side) {
    return state.units.filter(function (u) {
      return u.alive && (!side || u.side === side);
    });
  }
  function unitAt(state, col, row, exceptId) {
    return alive(state).find(function (u) {
      return u.id !== exceptId && u.col === col && u.row === row;
    });
  }
  function weather(state) { return state.weather || NW.WEATHER[0]; }
  function damageFactor(u) {
    var r = u.hp / u.maxHp;
    var f = r < C.HP_CRIT ? 0.7 : (r < C.HP_WARN ? 0.85 : 1);
    if (u.status.indexOf('fire') >= 0) f -= 0.1;
    return Math.max(0.5, f);
  }
  function effMp(u) {
    var m = u.mp - (u.status.indexOf('flood') >= 0 ? 1 : 0) - (u.hp / u.maxHp < C.HP_CRIT ? 1 : 0);
    return Math.max(0, m);
  }
  function detectValue(state, u) {
    return Math.max(1, u.detect + NW.FACTIONS[u.side].detect + weather(state).detect);
  }
  function escortAA(state, target) {
    var sum = 0;
    alive(state, target.side).forEach(function (f) {
      if (f.id === target.id) return;
      if (H.dist(f, target) <= 1) sum += f.aa / 3;
    });
    return Math.min(12, sum);
  }

  /* ---------- 索敌 ---------- */
  function visibleSet(state, side) {
    var out = new Set();
    var friends = alive(state, side);
    var scout = new Set(state.scout[side] || []);
    var land = landSet(state);
    var intel = new Set(state.intelReveal && state.intelReveal[side] ? state.intelReveal[side] : []);
    alive(state).forEach(function (e) {
      if (e.side === side) return;
      var pos = H.key(e.col, e.row);
      var revealedByScout = scout.has(pos) || intel.has(e.id);
      var ok = false;
      if (e.submerged && !e.exposed) {
        // 潜航潜艇：仅极近距离、声呐或侦察覆盖能发现
        for (var i = 0; i < friends.length && !ok; i++) {
          var f = friends[i], d = H.dist(f, e);
          if (d <= 2) ok = true;
          else if (f.asw >= 5 && d <= 3) ok = true;
          else if (f.asw >= 9 && d <= 4) ok = true;
          else if (d <= detectValue(state, f) - 3 && d <= 3) ok = true;
        }
        if (revealedByScout) ok = true;
      } else if (revealedByScout) {
        ok = true;
      } else {
        for (var j = 0; j < friends.length && !ok; j++) {
          if (H.dist(friends[j], e) <= detectValue(state, friends[j])) ok = true;
        }
      }
      if (ok) out.add(e.id);
    });
    return out;
  }
  function refreshVision(state) {
    void landSet(state);
    ['us', 'ij'].forEach(function (side) {
      var vis = visibleSet(state, side);
      state.vis[side] = vis;
      alive(state).forEach(function (u) {
        if (u.side === side) return;
        u.seen[side] = vis.has(u.id);
        if (vis.has(u.id)) u.lastSeen[side] = { col: u.col, row: u.row, turn: state.turn };
      });
    });
  }

  /* ---------- 机动 ---------- */
  function reachable(state, u) {
    var result = new Map();
    if (u.immobile || u.moved) return result;
    var budget = effMp(u), land = landSet(state);
    var occ = new Set();
    alive(state).forEach(function (x) {
      if (x.id !== u.id) occ.add(H.key(x.col, x.row));
    });
    var queue = [{ col: u.col, row: u.row, cost: 0 }];
    var seen = new Set([H.key(u.col, u.row)]);
    while (queue.length) {
      var cur = queue.shift();
      if (cur.cost >= budget) continue;
      H.neighbors(cur.col, cur.row).forEach(function (n) {
        var k = H.key(n.col, n.row);
        if (seen.has(k) || land.has(k) || occ.has(k)) return;
        seen.add(k);
        result.set(k, cur.cost + 1);
        queue.push({ col: n.col, row: n.row, cost: cur.cost + 1 });
      });
    }
    return result;
  }

  /* ---------- 攻击范围与目标 ---------- */
  function rangeOf(u, kind) {
    if (kind === 'gun') return u.gunRange;
    if (kind === 'torp') return u.torpRange;
    return u.airRange;
  }
  function inAttackRange(state, u, kind) {
    var r = rangeOf(u, kind);
    if (r <= 0) return [];
    var land = landSet(state);
    return H.within(u, r).filter(function (h) {
      if (kind === 'gun' && land.has(H.key(h.col, h.row))) return true; // 陆上基地仍可被打，视线单独判定
      if (kind === 'gun' && H.losBlocked(u, h, land)) return false;
      return true;
    });
  }
  function canFire(state, u, kind) {
    if (u.fired || !u.alive) return false;
    if (kind === 'gun') return u.fire > 0 && u.gunRange > 0;
    if (kind === 'torp') return u.torp > 0 && u.ammo >= 1;
    if (kind === 'air') return u.air >= C.STRIKE_COST && u.airRange > 0;
    return false;
  }
  function targetsFor(state, u, kind) {
    if (!canFire(state, u, kind)) return [];
    var land = landSet(state), vis = state.vis[u.side] || new Set();
    var r = rangeOf(u, kind);
    return alive(state).filter(function (t) {
      if (t.side === u.side || !vis.has(t.id)) return false;
      if (H.dist(u, t) > r) return false;
      if (kind === 'torp' && t.immobile) return false;   // 鱼雷无法攻击陆上设施
      if (kind === 'gun' && H.losBlocked(u, t, land)) return false;
      return true;
    });
  }

  /* ---------- 命中 ---------- */
  function hitChance(state, a, t, kind, d) {
    var F = NW.FACTIONS[a.side], w = weather(state), acc;
    if (kind === 'gun') {
      acc = a.acc + F.gunAcc - Math.max(0, d - 2) * 4 - w.gunAcc;
    } else if (kind === 'torp') {
      acc = a.acc - 12 + F.gunAcc - Math.max(0, d - 1) * 5 - w.gunAcc;
    } else {
      acc = 70 + F.airAcc - w.airAcc;
    }
    // 攻击方战损
    var ar = a.hp / a.maxHp;
    acc -= ar < C.HP_CRIT ? 12 : (ar < C.HP_WARN ? 6 : 0);
    if (a.status.indexOf('fire') >= 0) acc -= 8;
    // 目标规避
    var eva = t.eva * (kind === 'air' ? 0.45 : (kind === 'torp' ? 0.7 : 1));
    if (t.smoke) eva += 20;
    if (t.hp / t.maxHp < C.HP_CRIT) eva -= 8;
    if (t.submerged) eva += 10;
    acc -= eva;
    // 对空（美军雷达引导的防空火网额外加成）
    if (kind === 'air') {
      acc -= (t.aa + NW.FACTIONS[t.side].aa) * 0.9;
      acc -= escortAA(state, t) * 0.5;
    }
    // 反潜（深水炸弹）
    if (kind === 'gun' && t.submerged) acc += a.asw * 1.5;
    if (a.focus) acc += 15;
    return Math.max(10, Math.min(95, Math.round(acc)));
  }

  /* ---------- 攻击结算（返回结算结果，由 game 层落账） ---------- */
  function resolve(state, a, t, kind, rng) {
    var d = H.dist(a, t);
    var chance = hitChance(state, a, t, kind, d);
    var out = {
      kind: kind, chance: chance, hit: false, dmg: 0, crit: false, status: null,
      airCost: 0, airLoss: 0, ammoCost: 0, dist: d
    };
    out.hit = rng() * 100 < chance;
    if (kind === 'air') {
      out.airCost = C.STRIKE_COST;
      out.airLoss = Math.max(1, Math.min(4, Math.round(
        (t.aa + NW.FACTIONS[t.side].aa) * 0.12 + escortAA(state, t) * 0.08 + rng() * 1.2
      )));
    }
    if (kind === 'torp') out.ammoCost = 1;
    if (!out.hit) return out;

    var power = kind === 'gun' ? a.fire : (kind === 'torp' ? a.torp : a.airPower);
    var wave = kind === 'air' ? (0.85 + rng() * 0.35) : (0.85 + rng() * 0.3);
    var mult = (kind === 'air') ? NW.FACTIONS[a.side].airPower : 1;
    var armorK = kind === 'gun' ? 0.9 : (kind === 'torp' ? 0.5 : 0.7);
    var raw = power * mult * wave * damageFactor(a);
    var dmg = Math.max(2, Math.round(raw - t.armor * armorK));
    if (kind === 'gun' && t.submerged) dmg = Math.round(dmg * (1 + a.asw * 0.1));
    if (rng() < C.CRIT_RATE) {
      out.crit = true;
      dmg = Math.round(dmg * 1.5);
      out.status = rng() < 0.5 ? 'fire' : 'flood';
    }
    out.dmg = dmg;
    return out;
  }

  /* ---------- 状态与胜负 ---------- */
  function vpValue(u) {
    if (u.cls === 'CV') return C.VP.CV;
    if (u.cls === 'BB') return C.VP.BB;
    if (u.cls === 'BASE') return C.VP.BASE;
    return C.VP.OTHER;
  }
  function cvAlive(state, side) {
    return alive(state, side).filter(function (u) { return u.cls === 'CV'; }).length;
  }
  function checkVictory(state) {
    var usCV = cvAlive(state, 'us'), ijCV = cvAlive(state, 'ij');
    var base = alive(state, 'us').some(function (u) { return u.cls === 'BASE'; });
    var usShips = alive(state, 'us').filter(function (u) { return u.cls !== 'BASE'; }).length;
    var ijShips = alive(state, 'ij').length;
    var vr = state.victoryRule || {};
    var need = vr.cvRemainingToWin == null ? 1 : vr.cvRemainingToWin;
    var maxT = state.maxTurn || C.MAX_TURN;
    if (ijCV <= need) return {
      over: true, winner: 'us',
      reason: vr.usReason || '敌方航母主力覆灭，取得决定性胜利。'
    };
    if (usCV === 0 && !base) return {
      over: true, winner: 'ij',
      reason: vr.ijReason || '美军航母尽失且陆上机场被摧毁，敌方作战目标达成。'
    };
    if (ijShips === 0) return { over: true, winner: 'us', reason: '敌方舰队全灭。' };
    if (usShips === 0 && !base) return { over: true, winner: 'ij', reason: '美军舰队全灭。' };
    if (state.turn > maxT) {
      if (state.vp.us === state.vp.ij) return { over: true, winner: 'draw', reason: '第 ' + maxT + ' 回合结束，双方战果相当，战役未分胜负。' };
      return {
        over: true,
        winner: state.vp.us > state.vp.ij ? 'us' : 'ij',
        reason: '第 ' + maxT + ' 回合结束，按战果积分裁定：美军 ' + state.vp.us + ' : ' + state.vp.ij + ' 日军。'
      };
    }
    return null;
  }

  NW.rules = {
    landSet: landSet, alive: alive, unitAt: unitAt, weather: weather,
    damageFactor: damageFactor, effMp: effMp, detectValue: detectValue, escortAA: escortAA,
    visibleSet: visibleSet, refreshVision: refreshVision, reachable: reachable,
    rangeOf: rangeOf, inAttackRange: inAttackRange, canFire: canFire, targetsFor: targetsFor,
    hitChance: hitChance, resolve: resolve, vpValue: vpValue, cvAlive: cvAlive,
    checkVictory: checkVictory
  };
})(window.NW);
