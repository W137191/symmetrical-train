/* Canvas 渲染：全部使用原创几何图形，不引用任何官方美术 */

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sx = 1;
    this.sy = 1;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.sx = this.canvas.width / WORLD.width;
    this.sy = this.canvas.height / WORLD.height;
  }

  /* 世界坐标（y 向上）变换到画布；所有图形都用世界坐标绘制 */
  begin() {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.sx, 0, 0, -this.sy, 0, this.canvas.height);
    ctx.lineJoin = 'round';
  }

  /* 文字需要临时切回屏幕坐标系，避免被上下翻转 */
  text(content, wx, wy, size, color, align = 'center', weight = 800) {
    const { ctx } = this;
    ctx.save();
    ctx.setTransform(this.sx, 0, 0, this.sy, 0, 0);
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px "Trebuchet MS", "Microsoft YaHei UI", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(content, wx, WORLD.height - wy);
    ctx.restore();
  }

  drawBackground() {
    const { ctx } = this;
    const W = WORLD.width;
    const H = WORLD.height;

    const sky = ctx.createLinearGradient(0, H, 0, 0);
    sky.addColorStop(0, '#bfe4ec');
    sky.addColorStop(0.55, '#dcefe4');
    sky.addColorStop(1, '#f6f0d9');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    /* 太阳 */
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath(); ctx.arc(1010, 762, 52, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff55';
    ctx.beginPath(); ctx.arc(1010, 762, 70, 0, Math.PI * 2); ctx.fill();

    /* 云：三个圆叠加的原创几何云 */
    this.cloud(330, 720, 1);
    this.cloud(650, 790, 0.72);
    this.cloud(880, 680, 0.55);

    /* 远山 */
    ctx.fillStyle = '#b9d6ad';
    ctx.beginPath();
    ctx.moveTo(0, 150);
    ctx.quadraticCurveTo(220, 330, 420, 170);
    ctx.quadraticCurveTo(660, 300, 860, 165);
    ctx.quadraticCurveTo(1050, 290, W, 180);
    ctx.lineTo(W, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a3c995';
    ctx.beginPath();
    ctx.moveTo(0, 90);
    ctx.quadraticCurveTo(280, 210, 520, 95);
    ctx.quadraticCurveTo(820, 200, W, 100);
    ctx.lineTo(W, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();

    /* 地面 */
    ctx.fillStyle = '#e8d79b';
    ctx.fillRect(0, 0, W, 46);
    ctx.fillStyle = '#d8c27e';
    ctx.fillRect(0, 42, W, 5);
    for (let x = 12; x < W; x += 34) {
      ctx.fillStyle = x % 68 ? '#efe1ac' : '#e3cf94';
      ctx.fillRect(x, 12 + (x % 3) * 4, 15, 3);
    }

    /* 左侧高台：弹弓立在顶端 */
    const p = WORLD.highPlatform;
    ctx.fillStyle = '#8c9c8f';
    ctx.beginPath();
    ctx.moveTo(p.x, 0);
    ctx.lineTo(p.x + 14, WORLD.slingshotY - 24);
    ctx.lineTo(p.x + p.w - 14, WORLD.slingshotY - 24);
    ctx.lineTo(p.x + p.w, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a7b7a2';
    ctx.fillRect(p.x - 6, WORLD.slingshotY - 30, p.w + 12, 30);
    ctx.fillStyle = '#c3d0b7';
    ctx.fillRect(p.x - 6, WORLD.slingshotY - 6, p.w + 12, 6);
  }

  cloud(x, y, scale) {
    const { ctx } = this;
    /* 用整圆叠加，避免 y 轴翻转后半圆方向颠倒 */
    ctx.fillStyle = '#ffffff88';
    ctx.beginPath();
    ctx.arc(x, y, 20 * scale, 0, Math.PI * 2);
    ctx.arc(x + 24 * scale, y + 9 * scale, 27 * scale, 0, Math.PI * 2);
    ctx.arc(x + 52 * scale, y, 19 * scale, 0, Math.PI * 2);
    ctx.rect(x, y - 17 * scale, 52 * scale, 19 * scale);
    ctx.fill();
  }

  /* 弹弓：两根木叉 + 皮筋；drag 为当前拉点（世界坐标） */
  drawSling(drag, birdKey, canAim) {
    const { ctx } = this;
    const ax = WORLD.slingshotX;
    const ay = WORLD.slingshotY;
    const pouch = drag || { x: ax, y: ay };

    ctx.lineCap = 'round';
    ctx.strokeStyle = '#7b5334';
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(ax - 6, ay - 12);
    ctx.lineTo(ax - 2, ay + 54);
    ctx.lineTo(ax - 24, ay + 82);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ax + 6, ay - 12);
    ctx.lineTo(ax + 2, ay + 54);
    ctx.lineTo(ax + 24, ay + 82);
    ctx.stroke();

    ctx.strokeStyle = '#5c3d27';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(ax - 24, ay + 82);
    ctx.lineTo(pouch.x, pouch.y);
    ctx.lineTo(ax + 24, ay + 82);
    ctx.stroke();

    if (canAim && birdKey) {
      this.bird(pouch.x, pouch.y, BIRDS[birdKey].radius, birdKey);
    }
  }

  bird(x, y, r, key) {
    const { ctx } = this;
    const b = BIRDS[key];
    ctx.save();
    ctx.translate(x, y);
    /* 尾巴 */
    ctx.fillStyle = b.dark;
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, r * 0.15);
    ctx.lineTo(-r * 1.55, r * 0.62);
    ctx.lineTo(-r * 1.4, -r * 0.3);
    ctx.closePath(); ctx.fill();
    /* 身体 */
    ctx.fillStyle = b.color;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = b.dark; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    /* 腹部 */
    ctx.fillStyle = '#ffffff55';
    ctx.beginPath(); ctx.ellipse(-2, -r * 0.42, r * 0.55, r * 0.32, -0.2, 0, Math.PI * 2); ctx.fill();
    /* 眼睛 */
    ctx.fillStyle = '#fffdf3';
    ctx.beginPath(); ctx.arc(r * 0.38, r * 0.18, r * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#26312f';
    ctx.beginPath(); ctx.arc(r * 0.48, r * 0.18, r * 0.15, 0, Math.PI * 2); ctx.fill();
    /* 喙 */
    ctx.fillStyle = '#f2bf55';
    ctx.beginPath();
    ctx.moveTo(r * 0.78, r * 0.02);
    ctx.lineTo(r * 1.6, r * 0.16);
    ctx.lineTo(r * 0.78, r * 0.36);
    ctx.closePath(); ctx.fill();
    /* 眉毛 */
    ctx.strokeStyle = b.dark; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(r * 0.1, r * 0.58);
    ctx.lineTo(r * 0.72, r * 0.44);
    ctx.stroke();
    ctx.restore();
  }

  pig(p) {
    const { ctx } = this;
    if (!p.alive) return;
    const style = PIG_TYPES[p.type];
    ctx.save();
    ctx.translate(p.x, p.y);
    /* 弹簧猪的底座 */
    if (p.type === 'spring') {
      ctx.strokeStyle = '#8a9aa3';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i <= 6; i += 1) {
        const yy = -p.r - 4 - i * 3.2;
        ctx.moveTo(-10, yy);
        ctx.lineTo(i % 2 ? 10 : -10, yy - 3.2);
      }
      ctx.stroke();
      ctx.strokeStyle = p.bounced ? '#e07a5f' : style.ring;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, p.r + 7, 0, Math.PI * 2); ctx.stroke();
    }
    /* 耳朵 */
    ctx.fillStyle = style.edge;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * p.r * 0.55, p.r * 0.62);
      ctx.lineTo(s * p.r * 0.92, p.r * 1.12);
      ctx.lineTo(s * p.r * 0.12, p.r * 0.92);
      ctx.closePath(); ctx.fill();
    }
    /* 身体 */
    ctx.fillStyle = style.color;
    ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = style.edge; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.stroke();
    /* 眼睛 */
    ctx.fillStyle = '#fffdf0';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.arc(s * p.r * 0.36, p.r * 0.2, p.r * 0.27, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2b3a2c';
      ctx.beginPath(); ctx.arc(s * p.r * 0.33, p.r * 0.2, p.r * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fffdf0';
    }
    /* 鼻子 */
    ctx.fillStyle = '#a4d183';
    ctx.beginPath(); ctx.ellipse(0, -p.r * 0.32, p.r * 0.42, p.r * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = style.edge;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(s * p.r * 0.17, -p.r * 0.32, p.r * 0.07, p.r * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  block(b) {
    const { ctx } = this;
    if (!b.alive) return;
    const m = MATERIALS[b.mat];
    const dmg = 1 - Math.max(0, b.hp) / b.maxHp;
    ctx.globalAlpha = 1 - dmg * 0.35;
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(5, b.w / 5, b.h / 5));
    ctx.fill();
    ctx.strokeStyle = m.edge;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    /* 材质纹理 */
    ctx.strokeStyle = m.line;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (b.mat === 'wood') {
      ctx.moveTo(b.x + 5, b.y + b.h * 0.32); ctx.lineTo(b.x + b.w - 5, b.y + b.h * 0.32);
      if (b.h > 34) { ctx.moveTo(b.x + 5, b.y + b.h * 0.7); ctx.lineTo(b.x + b.w - 5, b.y + b.h * 0.7); }
    } else if (b.mat === 'stone') {
      ctx.moveTo(b.x + b.w * 0.5, b.y + 5); ctx.lineTo(b.x + b.w * 0.5, b.y + b.h - 5);
    } else {
      ctx.moveTo(b.x + 5, b.y + b.h - 6); ctx.lineTo(b.x + b.w - 6, b.y + 6);
    }
    ctx.stroke();
    /* 受损裂纹 */
    if (dmg > 0.35) {
      ctx.strokeStyle = '#4c3a2e99';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(b.x + b.w * 0.3, b.y + 3);
      ctx.lineTo(b.x + b.w * 0.48, b.y + b.h * 0.5);
      ctx.lineTo(b.x + b.w * 0.35, b.y + b.h - 3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /* 实时预测线：点串 + 顶点 / 落点 / 分裂点标记 */
  prediction(pred) {
    const { ctx } = this;
    if (!pred) return;
    for (let i = 0; i < pred.pts.length; i += 3) {
      const p = pred.pts[i];
      ctx.fillStyle = '#ffffffdd';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#315e4dcc';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.3, 0, Math.PI * 2); ctx.fill();
    }
    if (pred.apex) {
      const p = pred.apex;
      ctx.fillStyle = '#f2c14e';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + 11); ctx.lineTo(p.x + 9, p.y);
      ctx.lineTo(p.x, p.y - 11); ctx.lineTo(p.x - 9, p.y);
      ctx.closePath(); ctx.fill();
    }
    if (pred.landing && pred.landing.x > 20 && pred.landing.x < WORLD.width - 20) {
      const p = pred.landing;
      ctx.strokeStyle = '#ffffffdd'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, Math.max(p.y, 8), 13, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - 19, Math.max(p.y, 8)); ctx.lineTo(p.x + 19, Math.max(p.y, 8));
      ctx.moveTo(p.x, Math.max(p.y, 8) - 19); ctx.lineTo(p.x, Math.max(p.y, 8) + 19);
      ctx.stroke();
    }
    if (pred.split) {
      const p = pred.split;
      ctx.strokeStyle = '#4b93d8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, 12, 0, Math.PI * 2); ctx.stroke();
      for (const a of [-0.6, 0, 0.6]) {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + 20 * Math.cos(a), p.y + 20 * Math.sin(a));
        ctx.stroke();
      }
    }
  }

  /* 爆炸 / 分裂 / 弹开的瞬时特效 */
  effects(fx) {
    const { ctx } = this;
    for (const e of fx) {
      const k = e.age / e.life;
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 5 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.radius * (0.25 + k), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  render(state) {
    this.begin();
    this.drawBackground();
    for (const b of state.world.blocks) this.block(b);
    for (const p of state.world.pigs) this.pig(p);
    if (state.phase === 'aim') this.prediction(state.prediction);
    this.drawSling(state.dragPoint, state.currentBirdKey, state.phase === 'aim');
    for (const f of state.flock) this.bird(f.x, f.y, f.radius, f.key);
    this.effects(state.fx);
    if (state.phase === 'aim' && state.dragging) {
      this.text(`力度 ${Math.round(state.power * 100)}%`, WORLD.slingshotX, WORLD.slingshotY + 130, 20, '#315e4d');
    }
  }
}
