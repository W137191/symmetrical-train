/* 游戏主逻辑：状态机、输入、飞行技能、结算 */

class Game {
  constructor() {
    this.el = {
      canvas: document.getElementById('game'),
      levelName: document.getElementById('level-name'),
      levelBrief: document.getElementById('level-brief'),
      levelHint: document.getElementById('level-hint'),
      score: document.getElementById('score'),
      pigsLeft: document.getElementById('pigs-left'),
      birdQueue: document.getElementById('bird-queue'),
      cardFormula: document.getElementById('card-formula'),
      sliderA: document.getElementById('slider-a'),
      aValue: document.getElementById('a-value'),
      sliderT: document.getElementById('slider-t'),
      tValue: document.getElementById('t-value'),
      tRow: document.getElementById('t-row'),
      tuneCount: document.getElementById('tune-count'),
      tuneLimit: document.getElementById('tune-limit'),
      btnReset: document.getElementById('btn-reset'),
      btnPrev: document.getElementById('btn-prev'),
      btnNext: document.getElementById('btn-next'),
      btnSound: document.getElementById('btn-sound'),
      phaseTip: document.getElementById('phase-tip'),
      result: document.getElementById('result'),
      resultTitle: document.getElementById('result-title'),
      resultStars: document.getElementById('result-stars'),
      resultStats: document.getElementById('result-stats'),
      btnReplay: document.getElementById('btn-replay'),
      btnNextLevel: document.getElementById('btn-next-level'),
    };
    this.renderer = new Renderer(this.el.canvas);
    this.soundOn = false;
    this.audio = null;
    this.paused = false;
    this.lastTime = 0;
    this.bindInput();
    this.loadLevel(0);
    new ResizeObserver(() => this.renderer.resize()).observe(this.el.canvas);
    requestAnimationFrame(now => this.frame(now));
  }

  get currentBirdKey() {
    return this.birdQueue[this.birdIndex] || null;
  }

  /* ---------- 关卡与状态 ---------- */

  loadLevel(index) {
    this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
    this.level = LEVELS[this.levelIndex];
    this.world = new PhysicsWorld(this.level);
    this.a = this.level.card.a;
    this.splitTime = this.level.card.splitTime;
    this.tunes = 0;
    this.score = 0;
    this.birdQueue = [...this.level.birds];
    this.birdIndex = 0;
    this.phase = 'aim';
    this.flock = [];
    this.fx = [];
    this.settleTimer = 0;
    this.dragging = false;
    this.dragPoint = this.defaultDrag();
    this.prediction = null;
    this.el.result.classList.remove('open');
    this.updatePrediction();
    this.syncUI();
  }

  defaultDrag() {
    /* 默认约 37% 力度、水平发射；a=0 时落点约在 x=850，便于玩家直观对照 */
    return { x: WORLD.slingshotX - 52, y: WORLD.slingshotY };
  }

  /* 由拉点反推初速度向量；预测线与发射共用 */
  buildLaunch() {
    const ax = WORLD.slingshotX;
    const ay = WORLD.slingshotY;
    const d = { x: ax - this.dragPoint.x, y: ay - this.dragPoint.y };
    const dist = Math.hypot(d.x, d.y) || 1;
    const clamped = Math.min(dist, WORLD.maxPullDistance);
    const speed = WORLD.minLaunchSpeed
      + (clamped / WORLD.maxPullDistance) * (WORLD.maxLaunchSpeed - WORLD.minLaunchSpeed);
    const vx = (d.x / dist) * speed;
    const vy = (d.y / dist) * speed;
    return {
      x0: ax, y0: ay, vx, vy, a: this.a,
      splitTime: this.splitTime,
      canSplit: this.currentBirdKey === 'blue',
      power: clamped / WORLD.maxPullDistance,
    };
  }

  updatePrediction() {
    if (this.phase !== 'aim' || !this.currentBirdKey) {
      this.prediction = null;
      return;
    }
    this.prediction = sampleTrajectory(this.buildLaunch());
  }

  /* ---------- 输入 ---------- */

  toWorld(event) {
    const rect = this.el.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * WORLD.width / rect.width,
      y: (rect.bottom - event.clientY) * WORLD.height / rect.height,
    };
  }

  bindInput() {
    const c = this.el.canvas;
    c.addEventListener('pointerdown', event => {
      const p = this.toWorld(event);
      if (this.phase === 'flying') {
        this.triggerSkill();
        return;
      }
      if (this.phase !== 'aim' || !this.currentBirdKey) return;
      const dx = p.x - WORLD.slingshotX;
      const dy = p.y - WORLD.slingshotY;
      if (Math.hypot(dx, dy) > 68) return;
      this.dragging = true;
      c.setPointerCapture(event.pointerId);
      this.setDrag(p);
      event.preventDefault();
    });
    c.addEventListener('pointermove', event => {
      if (!this.dragging) return;
      this.setDrag(this.toWorld(event));
    });
    c.addEventListener('pointerup', () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.fire();
    });
    c.addEventListener('pointercancel', () => { this.dragging = false; });

    this.el.sliderA.addEventListener('input', event => {
      if (this.phase !== 'aim') return;
      this.a = Number(event.target.value);
      this.updatePrediction();
      this.syncUI();
    });
    this.el.sliderA.addEventListener('change', () => this.countTune());
    this.el.sliderT.addEventListener('input', event => {
      if (this.phase !== 'aim') return;
      this.splitTime = Number(event.target.value);
      this.updatePrediction();
      this.syncUI();
    });
    this.el.sliderT.addEventListener('change', () => this.countTune());

    this.el.btnReset.addEventListener('click', () => this.loadLevel(this.levelIndex));
    this.el.btnPrev.addEventListener('click', () => this.loadLevel(this.levelIndex - 1));
    this.el.btnNext.addEventListener('click', () => this.loadLevel(this.levelIndex + 1));
    this.el.btnSound.addEventListener('click', event => {
      this.soundOn = !this.soundOn;
      event.currentTarget.textContent = this.soundOn ? '♪ 音效开' : '♪ 音效关';
      if (this.soundOn) this.beep(520, 0.07);
    });
    this.el.btnReplay.addEventListener('click', () => this.loadLevel(this.levelIndex));
    this.el.btnNextLevel.addEventListener('click', () => this.loadLevel(this.levelIndex + 1));
  }

  setDrag(point) {
    const ax = WORLD.slingshotX;
    const ay = WORLD.slingshotY;
    let dx = point.x - ax;
    let dy = point.y - ay;
    const dist = Math.hypot(dx, dy);
    if (dist > WORLD.maxPullDistance) {
      dx *= WORLD.maxPullDistance / dist;
      dy *= WORLD.maxPullDistance / dist;
    }
    /* 只允许向后（左）拉，且不低于弹弓太多，避免向下发射 */
    this.dragPoint = {
      x: Math.min(ax - 6, ax + Math.min(dx, 0)),
      y: Math.max(ay - 110, Math.min(ay + 80, ay + dy)),
    };
    this.updatePrediction();
    this.syncUI();
  }

  countTune() {
    if (this.phase !== 'aim' || this.tunes >= this.level.tuneLimit) return;
    this.tunes += 1;
    this.syncUI();
  }

  /* ---------- 发射与飞行 ---------- */

  fire() {
    if (this.phase !== 'aim' || !this.currentBirdKey) return;
    const launch = this.buildLaunch();
    if (Math.hypot(launch.vx, launch.vy) < WORLD.minLaunchSpeed + 1) return;
    this.launchBird(launch.vx, launch.vy);
  }

  /* 选鸟：瞄准阶段可在尚未使用的鸟之间切换，总发射次数不变 */
  selectBird(index) {
    if (this.phase !== 'aim' || index <= this.birdIndex || index >= this.birdQueue.length) return;
    const key = this.birdQueue.splice(index, 1)[0];
    this.birdQueue.splice(this.birdIndex, 0, key);
    this.updatePrediction();
    this.syncUI();
  }

  /* 供自动化验证直接指定参数（不改变产品交互） */
  fireWith(options) {
    const speed = options.speed ?? 900;
    const angle = (options.angle ?? 0) * Math.PI / 180;
    if (options.a !== undefined) this.a = options.a;
    if (options.splitTime !== undefined) this.splitTime = options.splitTime;
    if (options.birdKey) {
      const index = this.birdQueue.indexOf(options.birdKey, this.birdIndex);
      if (index >= 0) {
        const key = this.birdQueue.splice(index, 1)[0];
        this.birdQueue.splice(this.birdIndex, 0, key);
      }
    }
    this.phase = 'aim';
    this.launchBird(Math.cos(angle) * speed, Math.sin(angle) * speed);
  }

  launchBird(vx, vy) {
    const key = this.currentBirdKey;
    const bird = {
      key, radius: BIRDS[key].radius,
      x0: WORLD.slingshotX, y0: WORLD.slingshotY,
      vx, vy, a: this.a,
      t: 0, x: WORLD.slingshotX, y: WORLD.slingshotY,
      canSplit: key === 'blue', splitTime: this.splitTime, splitDone: false,
      alive: true, isChild: false, skip: null, skipTimer: 0,
    };
    this.flock = [bird];
    this.fx = [];
    this.phase = 'flying';
    this.dragging = false;
    this.prediction = null;
    this.birdIndex += 1;
    this.beep(300, 0.09);
    this.syncUI();
  }

  triggerSkill() {
    const bird = this.flock.find(f => f.alive && !f.isChild && (f.key === 'blue' || f.key === 'black'));
    if (!bird) return false;
    if (bird.key === 'blue' && !bird.splitDone) this.splitBird(bird);
    else if (bird.key === 'black') this.explodeBird(bird);
    else return false;
    this.syncUI();
    return true;
  }

  splitBird(bird) {
    bird.splitDone = true;
    bird.alive = false;
    const v = velocityAt(bird, bird.t);
    const variants = [
      { vx: v.vx, vy: v.vy },
      { vx: v.vx * 0.98, vy: v.vy + 240 },
      { vx: v.vx * 1.02, vy: v.vy - 170 },
    ];
    for (const q of variants) {
      this.flock.push({
        key: 'blue', radius: 11,
        x0: bird.x, y0: bird.y, vx: q.vx, vy: q.vy, a: 0,
        t: 0, x: bird.x, y: bird.y,
        canSplit: false, splitTime: 0, splitDone: true,
        alive: true, isChild: true, skip: null, skipTimer: 0,
      });
    }
    this.addFx(bird.x, bird.y, 70, '#4b93d8', 0.35);
    this.beep(660, 0.09);
  }

  explodeBird(bird) {
    bird.alive = false;
    const radius = 155;
    const hit = this.world.explode(bird.x, bird.y, radius, 170);
    this.score += hit.pigs * 200 + hit.blocks * 40;
    this.addFx(bird.x, bird.y, radius, '#f0a04b', 0.5);
    this.beep(150, 0.18);
  }

  relaunch(bird, point, vx, vy, skip) {
    bird.x0 = point.x + (vx >= 0 ? 5 : -5);
    bird.y0 = point.y + (vy >= 0 ? 5 : -5);
    bird.vx = vx;
    bird.vy = vy;
    bird.a = 0;              /* 函数卡只修正首发弹道；碰撞后回到普通抛物线 */
    bird.t = 0;
    bird.x = bird.x0;
    bird.y = bird.y0;
    bird.skip = skip;
    bird.skipTimer = 0.12;
  }

  resolveHit(bird, hit) {
    const v = velocityAt(bird, bird.t);
    const speed = Math.hypot(v.vx, v.vy);
    if (hit.kind === 'block') {
      const damage = Math.max(20, Math.min(165, speed * 0.12));
      const broken = this.world.damageBlock(hit.obj, damage);
      this.score += broken ? 60 : 12;
      this.addFx(hit.point.x, hit.point.y, broken ? 62 : 34, '#e8d79b', 0.3);
      this.beep(broken ? 170 : 240, 0.06);
      this.relaunch(bird, hit.point, v.vx * 0.6, v.vy * 0.3 + 90, hit.obj);
    } else {
      const result = this.world.hitPig(hit.obj, false);
      if (result === 'killed') {
        this.score += 200;
        this.addFx(hit.point.x, hit.point.y, 58, '#8fd06e', 0.35);
        this.beep(520, 0.1);
        this.relaunch(bird, hit.point, v.vx * 0.75, v.vy * 0.3 + 40, hit.obj);
      } else if (result === 'bounce') {
        this.addFx(hit.point.x, hit.point.y, 76, '#f2c14e', 0.4);
        this.beep(700, 0.12);
        this.relaunch(bird, hit.point, -Math.abs(v.vx) * 0.55, Math.abs(v.vy) * 0.3 + 360, hit.obj);
      }
    }
  }

  addFx(x, y, radius, color, life = 0.35) {
    this.fx.push({ x, y, radius, color, life, age: 0 });
  }

  beep(frequency, duration) {
    if (!this.soundOn) return;
    try {
      this.audio ||= new AudioContext();
      const osc = this.audio.createOscillator();
      const gain = this.audio.createGain();
      osc.type = 'triangle';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.045, this.audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audio.currentTime + duration);
      osc.connect(gain); gain.connect(this.audio.destination);
      osc.start(); osc.stop(this.audio.currentTime + duration);
    } catch (error) { /* 浏览器不支持时静音 */ }
  }

  /* ---------- 逻辑步进 ---------- */

  step(dt) {
    dt = Math.min(dt, 1 / 30);
    for (const e of this.fx) e.age += dt;
    this.fx = this.fx.filter(e => e.age < e.life);
    this.world.updateFalling(dt);
    if (this.phase === 'flying') this.updateFlight(dt);
    else if (this.phase === 'settling') {
      this.settleTimer -= dt;
      if (this.settleTimer <= 0) this.finishRound();
    }
  }

  updateFlight(dt) {
    for (const bird of [...this.flock]) {
      if (!bird.alive) continue;
      if (bird.skipTimer > 0) bird.skipTimer -= dt;
      const prev = { x: bird.x, y: bird.y };
      bird.t += dt;
      const p = trajectoryAt(bird, bird.t);
      bird.x = p.x;
      bird.y = p.y;

      if (bird.canSplit && !bird.splitDone && bird.t >= bird.splitTime) {
        this.splitBird(bird);
        continue;
      }
      const hit = this.world.firstHit(prev, p, bird.radius, bird.skipTimer > 0 ? bird.skip : null);
      if (hit) this.resolveHit(bird, hit);
      if (bird.alive && (bird.y <= WORLD.groundY - 30 || bird.x > WORLD.width + 70 || bird.t > 5)) {
        bird.alive = false;
      }
    }
    this.flock = this.flock.filter(b => b.alive);
    if (this.flock.length === 0) {
      this.phase = 'settling';
      this.settleTimer = 0.7;
      this.syncUI();
    }
  }

  finishRound() {
    if (this.world.alivePigs === 0) {
      this.showResult(true);
      return;
    }
    if (this.birdIndex >= this.birdQueue.length) {
      this.showResult(false);
      return;
    }
    this.phase = 'aim';
    this.dragPoint = this.defaultDrag();
    this.updatePrediction();
    this.syncUI();
  }

  showResult(win) {
    this.phase = 'result';
    const remaining = Math.max(0, this.birdQueue.length - this.birdIndex);
    let stars = 0;
    if (win) stars += 1;
    if (win && remaining >= 1) stars += 1;
    if (win && this.tunes <= this.level.parTunes) stars += 1;
    this.el.resultTitle.textContent = win ? '关卡完成' : '弹药耗尽';
    this.el.resultStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    this.el.resultStats.innerHTML = [
      `<span>破坏率 <b>${Math.round(this.world.destruction * 100)}%</b></span>`,
      `<span>剩余小鸟 <b>${remaining}</b></span>`,
      `<span>调参次数 <b>${this.tunes} / ${this.level.tuneLimit}</b></span>`,
      `<span>本关得分 <b>${this.score}</b></span>`,
    ].join('');
    this.el.btnNextLevel.style.display = win && this.levelIndex < LEVELS.length - 1 ? '' : 'none';
    this.el.result.classList.add('open');
    this.syncUI();
  }

  /* ---------- 界面同步 ---------- */

  syncUI() {
    const el = this.el;
    el.levelName.textContent = this.level.name;
    el.levelBrief.textContent = this.level.brief;
    el.levelHint.textContent = `提示：${this.level.hint}`;
    el.score.textContent = String(this.score).padStart(4, '0');
    el.pigsLeft.textContent = `${this.world.alivePigs} / ${this.world.pigs.length}`;
    el.cardFormula.textContent = `Δy = ${this.a} · x²`;
    el.sliderA.value = String(this.a);
    el.aValue.textContent = this.a > 0 ? `+${this.a}` : String(this.a);
    el.sliderT.value = String(this.splitTime);
    el.tValue.textContent = `${Number(this.splitTime).toFixed(1)} s`;
    el.tRow.style.display = this.level.card.showSplit ? '' : 'none';
    el.tuneCount.textContent = String(this.tunes);
    el.tuneLimit.textContent = String(this.level.tuneLimit);

    const locked = this.phase !== 'aim' || this.tunes >= this.level.tuneLimit;
    el.sliderA.disabled = locked;
    el.sliderT.disabled = locked;
    el.btnPrev.disabled = this.levelIndex === 0;
    el.btnNext.disabled = this.levelIndex === LEVELS.length - 1;

    el.birdQueue.replaceChildren();
    this.birdQueue.forEach((key, index) => {
      const b = BIRDS[key];
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'bird-chip';
      if (index < this.birdIndex) node.classList.add('used');
      if (index === this.birdIndex && this.phase === 'aim') node.classList.add('current');
      node.style.setProperty('--bird', b.color);
      node.innerHTML = `<span class="bird-dot"></span><span>${b.name}</span><small>${b.skill}</small>`;
      node.title = index < this.birdIndex ? '已使用' : `${b.desc}（点击选用）`;
      node.disabled = index < this.birdIndex || this.phase !== 'aim';
      node.addEventListener('click', () => this.selectBird(index));
      el.birdQueue.append(node);
    });

    const tips = {
      aim: '按住弹弓上的小鸟向后拖动，松手发射 · 拖动滑块可实时改变预测线',
      flying: '飞行中：点击画面触发当前小鸟的技能（不能调参、不能暂停）',
      settling: '等待结构稳定…',
      result: '本关已结算',
    };
    el.phaseTip.textContent = tips[this.phase];
  }

  viewState() {
    return {
      world: this.world,
      phase: this.phase,
      dragPoint: this.dragPoint,
      currentBirdKey: this.currentBirdKey,
      prediction: this.prediction,
      flock: this.flock,
      fx: this.fx,
      dragging: this.dragging,
      power: this.buildLaunch().power,
    };
  }

  frame(now) {
    const dt = (now - (this.lastTime || now)) / 1000;
    this.lastTime = now;
    if (!this.paused) this.step(dt);
    this.renderer.render(this.viewState());
    requestAnimationFrame(t => this.frame(t));
  }
}
