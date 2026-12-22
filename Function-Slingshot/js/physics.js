/* 解析弹道、函数卡修正、预测线与简化碰撞 */

/* 函数卡 Δy = a·x²，其中 x = dx / trajectoryUnit。
 * 超出 cardRange 后偏移保持边界值，使修正局限在前段，弹道不会无限发散。 */
function cardOffset(dx, a) {
  const u = Math.min(Math.max(dx, 0), WORLD.cardRange) / WORLD.trajectoryUnit;
  return a * u * u;
}

/* d(Δy)/dx：用于把解析速度还原出来，碰撞后重建弹道时要用 */
function cardSlope(dx, a) {
  if (dx <= 0 || dx >= WORLD.cardRange) return 0;
  return 2 * a * dx / (WORLD.trajectoryUnit * WORLD.trajectoryUnit);
}

/* 解析位置：预测线与真实飞行共用这一个函数，保证两者一致 */
function trajectoryAt(launch, t) {
  const dx = launch.vx * t;
  return {
    x: launch.x0 + dx,
    y: launch.y0 + launch.vy * t - 0.5 * WORLD.gravity * t * t + cardOffset(dx, launch.a),
  };
}

/* 解析速度：含函数卡带来的附加垂直分量 */
function velocityAt(launch, t) {
  const dx = launch.vx * t;
  return {
    vx: launch.vx,
    vy: launch.vy - WORLD.gravity * t + cardSlope(dx, launch.a) * launch.vx,
  };
}

/* 采样预测线，同时给出顶点、落点、分裂点 */
function sampleTrajectory(launch) {
  const pts = [];
  let apex = null;
  let landing = null;
  let split = null;
  /* 采样步长与逻辑帧一致，预测线与实飞在相同时间点上严格重合 */
  const dt = 1 / 60;
  for (let t = 0; t <= 5; t += dt) {
    const p = trajectoryAt(launch, t);
    if (!apex || p.y > apex.y) apex = { ...p, t };
    if (launch.canSplit && !split && t >= launch.splitTime) split = { ...p, t };
    if (t > 0 && p.y <= WORLD.groundY) {
      landing = { ...p, t };
      pts.push(p);
      break;
    }
    /* 水平方向允许算出画面外的落点，只有飞得过高才停止采样 */
    if (p.y > WORLD.height + 600) break;
    pts.push(p);
  }
  return { pts, apex, landing, split };
}

/* 线段与矩形求交（小步长采样，MVP 足够且稳定） */
function segmentAabb(p0, p1, b, pad = 0) {
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const steps = Math.max(1, Math.ceil(dist / 6));
  for (let i = 0; i <= steps; i += 1) {
    const k = i / steps;
    const x = p0.x + (p1.x - p0.x) * k;
    const y = p0.y + (p1.y - p0.y) * k;
    if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) {
      return { x, y };
    }
  }
  return null;
}

/* 线段与圆求交 */
function segmentCircle(p0, p1, c, pad = 0) {
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const steps = Math.max(1, Math.ceil(dist / 6));
  const r = c.r + pad;
  for (let i = 0; i <= steps; i += 1) {
    const k = i / steps;
    const x = p0.x + (p1.x - p0.x) * k;
    const y = p0.y + (p1.y - p0.y) * k;
    if (Math.hypot(x - c.x, y - c.y) <= r) return { x, y };
  }
  return null;
}

class PhysicsWorld {
  constructor(level) {
    this.load(level);
  }

  load(level) {
    this.blocks = level.blocks.map(([x, y, w, h, mat], index) => ({
      id: index, x, y, w, h, mat,
      hp: MATERIALS[mat].hp,
      maxHp: MATERIALS[mat].hp,
      alive: true, falling: false, vy: 0,
    }));
    this.pigs = level.pigs.map((p, index) => ({
      id: index, x: p.x, y: p.y, r: p.r, type: p.type,
      alive: true, bounced: false,
    }));
    this.totalBlocks = this.blocks.length;
    this.brokenBlocks = 0;
  }

  get alivePigs() {
    return this.pigs.filter(p => p.alive).length;
  }

  get destruction() {
    return this.totalBlocks ? this.brokenBlocks / this.totalBlocks : 0;
  }

  damageBlock(block, damage) {
    if (!block.alive) return false;
    block.hp -= damage;
    if (block.hp > 0) return false;
    block.alive = false;
    this.brokenBlocks += 1;
    this.releaseAbove(block);
    return true;
  }

  /* 支撑块被击碎后，上方块失去支撑开始下落 */
  releaseAbove(source) {
    for (const other of this.blocks) {
      if (!other.alive || other === source || other.falling) continue;
      const overlap = other.x < source.x + source.w && other.x + other.w > source.x;
      if (overlap && other.y >= source.y + source.h - 2) other.falling = true;
    }
  }

  /* 返回 none / bounce / killed */
  hitPig(pig, fromExplosion = false) {
    if (!pig.alive) return 'none';
    if (pig.type === 'spring' && !pig.bounced && !fromExplosion) {
      pig.bounced = true;
      return 'bounce';
    }
    pig.alive = false;
    return 'killed';
  }

  explode(x, y, radius, damage) {
    let blocks = 0;
    let pigs = 0;
    for (const b of this.blocks) {
      if (!b.alive) continue;
      const cx = Math.max(b.x, Math.min(x, b.x + b.w));
      const cy = Math.max(b.y, Math.min(y, b.y + b.h));
      if (Math.hypot(x - cx, y - cy) <= radius) {
        if (this.damageBlock(b, damage)) blocks += 1;
      }
    }
    for (const p of this.pigs) {
      if (!p.alive) continue;
      if (Math.hypot(x - p.x, y - p.y) <= radius + p.r) {
        if (this.hitPig(p, true) === 'killed') pigs += 1;
      }
    }
    return { blocks, pigs };
  }

  /* 找出这一物理步里最先撞到的对象；skip 用于避免重建弹道后重复命中同一物体 */
  firstHit(p0, p1, pad = 0, skip = null) {
    const total = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
    let best = null;
    let bestK = Infinity;
    const consider = (point, kind, obj) => {
      const k = Math.hypot(point.x - p0.x, point.y - p0.y) / total;
      if (k < bestK) { bestK = k; best = { point, kind, obj }; }
    };
    for (const b of this.blocks) {
      if (!b.alive || b === skip) continue;
      const hit = segmentAabb(p0, p1, b, pad);
      if (hit) consider(hit, 'block', b);
    }
    for (const p of this.pigs) {
      if (!p.alive || p === skip) continue;
      const hit = segmentCircle(p0, p1, p, pad);
      if (hit) consider(hit, 'pig', p);
    }
    return best;
  }

  /* 简化的竖直下落：不做旋转，落地或落到其他块顶面即停止 */
  updateFalling(dt) {
    for (const b of this.blocks) {
      if (!b.alive || !b.falling) continue;
      b.vy -= WORLD.gravity * 0.55 * dt;
      const nextY = b.y + b.vy * dt;
      let support = WORLD.groundY;
      for (const o of this.blocks) {
        if (!o.alive || o === b || o.falling) continue;
        const overlap = b.x < o.x + o.w && b.x + b.w > o.x;
        const top = o.y + o.h;
        if (overlap && top <= b.y + 2 && top > support) support = top;
      }
      if (nextY <= support) {
        b.y = support;
        b.vy = 0;
        b.falling = false;
      } else {
        b.y = nextY;
      }
    }
  }
}
