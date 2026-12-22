/* 日军 AI：侦察 → 逐舰机动 → 择优攻击。每次调用最多执行一个「可见动作」。 */
window.NW = window.NW || {};
(function (NW) {
  'use strict';

  var H = NW.hex, R = NW.rules, G = NW.game, C = NW.CONFIG;

  function rand(state) { return G.nextRandom(state); }
  function priority(u) {
    if (u.cls === 'CV') return 4;
    if (u.cls === 'BASE') return 3;
    if (u.cls === 'BB') return 2;
    return 1;
  }
  function spotted(state) {
    return R.alive(state, 'us').filter(function (u) { return state.vis.ij.has(u.id); });
  }
  function objective(state, u) {
    var seen = spotted(state);
    if (seen.length) {
      // 优先追猎航母，其次优先价值高、距离近的目标
      var best = null, bs = -1e9;
      seen.forEach(function (t) {
        var s = priority(t) * 10 - H.dist(u, t) * 1.2 + (t.cls === 'CV' ? 8 : 0) + (t.hp / t.maxHp < 0.5 ? 4 : 0);
        if (s > bs) { bs = s; best = t; }
      });
      return best;
    }
    // 无接触：利用最后已知舰影
    var ghosts = R.alive(state, 'us').filter(function (t) {
      return t.lastSeen && t.lastSeen.ij && state.turn - t.lastSeen.ij.turn <= C.GHOST_TURNS;
    });
    if (ghosts.length) {
      ghosts.sort(function (a, b) { return H.dist(u, a.lastSeen.ij) - H.dist(u, b.lastSeen.ij); });
      return ghosts[0].lastSeen.ij;
    }
    // 最终目标：敌方陆上航空基地；无陆基剧本则改追敌方航母
    var b = R.alive(state, 'us').find(function (t) { return t.cls === 'BASE'; });
    if (b) return { col: b.col, row: b.row };
    var cv = R.alive(state, 'us').find(function (t) { return t.cls === 'CV'; });
    return cv ? { col: cv.col, row: cv.row } : { col: 11, row: 4 };
  }
  function potentialScore(state, u, col, row) {
    // 站到该格后，能否对已接触目标形成有效打击
    var fake = Object.assign({}, u, { col: col, row: row, fired: false });
    var score = 0;
    spotted(state).forEach(function (t) {
      var d = H.dist(fake, t);
      if (fake.air >= C.STRIKE_COST && fake.airRange >= d) score += 14 * priority(t);
      if (fake.torp > 0 && fake.ammo > 0 && fake.torpRange >= d) score += 9 * priority(t);
      if (fake.fire > 0 && fake.gunRange >= d && !H.losBlocked(fake, t, R.landSet(state))) score += 6 * priority(t);
    });
    return score;
  }
  function pickMove(state, u) {
    if (u.immobile || u.moved) return null;
    var reach = R.reachable(state, u);
    if (!reach.size) return null;
    var obj = objective(state, u);
    var bestHex = null, bestScore = -1e9;
    var baseScore = -H.dist(u, obj) * 3 + potentialScore(state, u, u.col, u.row);
    reach.forEach(function (cost, k) {
      var h = H.parse(k);
      var s = -H.dist(h, obj) * 3 + potentialScore(state, u, h.col, h.row) - cost * 0.15 + rand(state) * 2;
      if (s > bestScore) { bestScore = s; bestHex = h; }
    });
    if (!bestHex || bestScore <= baseScore + 0.5) return null; // 原地更优则不浪费动作
    return bestHex;
  }
  function pickAttack(state, u) {
    var best = null;
    ['air', 'torp', 'gun'].forEach(function (kind) {
      if (!R.canFire(state, u, kind)) return;
      R.targetsFor(state, u, kind).forEach(function (t) {
        var chance = R.hitChance(state, u, t, kind, H.dist(u, t)) / 100;
        var power = kind === 'air' ? u.airPower : (kind === 'torp' ? u.torp : u.fire);
        var armorK = kind === 'gun' ? 0.9 : (kind === 'torp' ? 0.5 : 0.7);
        var expected = Math.max(3, power - t.armor * armorK) * chance * priority(t);
        if (kind === 'air' && t.cls === 'CV') expected *= 1.25;
        if (kind === 'air' && t.cls === 'DD') expected *= 0.7; // 不把宝贵的舰载机浪费在驱逐舰上
        if (t.hp / t.maxHp < 0.4) expected *= 1.3;              // 补刀
        if (u.sub && u.submerged) expected *= 1.15;
        if (!best || expected > best.score) best = { t: t, kind: kind, score: expected };
      });
    });
    return best;
  }

  /* 返回 true 表示已执行一个动作；false 表示日军阶段结束 */
  function nextAction(state) {
    if (state.over || state.phase !== 'ij') return false;
    var st = state.aiState;
    st.pass = (st.pass || 0) + 1;
    if (st.pass > 120) {                       // 死锁保护
      R.alive(state, 'ij').forEach(function (u) { st.acted[u.id] = { moved: true, fired: true }; });
      return false;
    }

    // 战损控制：有起火/进水或大破且指挥点富余时进行一次损管
    if (state.cp.ij >= 1 && (st.dc || 0) < 2) {
      st.dcUnits = st.dcUnits || {};
      var hurt = R.alive(state, 'ij').find(function (u) {
        return !st.dcUnits[u.id] && (u.status.length > 0 || u.hp / u.maxHp < 0.4);
      });
      if (hurt && G.damageControl(state, 'ij', hurt.id).ok) {
        st.dcUnits[hurt.id] = true;
        st.dc = (st.dc || 0) + 1;
        return true;
      }
    }
    // 搜索：接触目标过少时派出侦察机
    if (state.vis.ij.size < 3 && state.cp.ij >= 1 && (st.scouts || 0) < 2) {
      var guess = {
        col: Math.max(0, Math.min(H.COLS - 1, 9 + Math.floor(rand(state) * 5) - 2)),
        row: Math.max(0, Math.min(H.ROWS - 1, 2 + Math.floor(rand(state) * 5) - 1))
      };
      if (G.scout(state, 'ij', guess.col, guess.row).ok) {
        st.scouts = (st.scouts || 0) + 1;
        return true;
      }
    }

    var units = R.alive(state, 'ij');
    while (true) {
      var u = null;
      for (var i = 0; i < units.length; i++) {
        var a = st.acted[units[i].id];
        if (!a || !(a.moved && a.fired)) { u = units[i]; break; }
      }
      if (!u) return false;                  // 全部单位行动完毕
      var act = st.acted[u.id] || (st.acted[u.id] = { moved: false, fired: false });

      // ① 机动
      if (!act.moved) {
        var dest = pickMove(state, u);
        act.moved = true;
        if (dest && G.moveUnit(state, u.id, dest.col, dest.row).ok) return true;
      }
      // ② 攻击
      if (!act.fired) {
        var shot = pickAttack(state, u);
        act.fired = true;
        if (shot && G.attack(state, u.id, shot.t.id, shot.kind).ok) return true;
      }
      // 该舰无有效动作，继续处理下一艘（不产生空转延迟）
    }
  }

  NW.ai = { nextAction: nextAction };
})(window.NW);
