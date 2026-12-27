/* 三维表现层：纯代码建模，无外部贴图 / 模型 / 字体，只读取推演状态 */
(function (global) {
  'use strict';

  var S = CONFIG.SCENE_SCALE;
  var BASE_OFFSET = { x: 0, y: 0, z: 0 };

  // 舰船比例与防撞间距统一由 CONFIG.visualLength / CONFIG.flagshipLength 提供：
  // 整舰实际包围盒长度（含炮管、散热翼与引擎尾焰）= lenPerSize × 舰级 size。
  // 舰体明显小于占位/交战距离，避免 24,000 km 绕行圈里舰体互相穿插。
  function shipLenOf(cls) { return CONFIG.visualLength(cls); }
  function variantModelLen(variant) {
    var dim = (global.ShipBuilder && ShipBuilder.modelSize) ? ShipBuilder.modelSize(variant) : null;
    return dim && dim.length > 0 ? dim.length : SHIP.hull.length;
  }
  function modelScaleFor(variant, targetLen) {
    return targetLen / variantModelLen(variant);
  }
  // 炮口坐标来自 ShipBuilder.muzzle（模型坐标 +X 舰艏），渲染层只做缩放与坐标变换
  function muzzleOf(variant) {
    var m = (global.ShipBuilder && ShipBuilder.muzzle) ? ShipBuilder.muzzle(variant) : null;
    return m || { x: 200, y: 8, z: 0 };
  }

  // 连续姿态：每艘舰保存上一帧舰艏/舰艙上向量，用最短弧把上向量随舰艏一起旋转
  // （平行输运），不再每帧用世界 +Y 重建基——舰艏穿过 -Z 或接近垂直时都不会翻面。
  var _shipFwd = new THREE.Vector3(), _shipX = new THREE.Vector3(), _shipY = new THREE.Vector3(), _shipQ = new THREE.Quaternion(), _shipMat = new THREE.Matrix4();
  function setShipOrientation(entry, h) {
    _shipFwd.set(h.x, h.y, h.z);
    if (_shipFwd.lengthSq() < 1e-9) return;
    _shipFwd.normalize();
    if (!entry.fwd) {
      entry.fwd = _shipFwd.clone();
      entry.up = new THREE.Vector3(0, 1, 0);
      if (Math.abs(entry.fwd.y) > 0.98) entry.up.set(0, 0, 1);
    } else {
      var dotf = Math.max(-1, Math.min(1, entry.fwd.dot(_shipFwd)));
      if (dotf < 0.999999) {
        _shipQ.setFromUnitVectors(entry.fwd, _shipFwd);
        entry.up.applyQuaternion(_shipQ);
      }
      entry.fwd.copy(_shipFwd);
    }
    // 上向量对舰艏正交化，保证基矩阵严格正交
    _shipY.copy(entry.up).addScaledVector(_shipFwd, -entry.up.dot(_shipFwd));
    if (_shipY.lengthSq() < 1e-8) {
      _shipY.set(0, 1, 0);
      if (Math.abs(_shipFwd.y) > 0.98) _shipY.set(0, 0, 1);
      _shipY.addScaledVector(_shipFwd, -_shipY.dot(_shipFwd));
    }
    _shipY.normalize();
    entry.up.copy(_shipY);
    _shipX.crossVectors(_shipY, _shipFwd).normalize();
    _shipMat.makeBasis(_shipX, _shipY, _shipFwd);
    entry.group.quaternion.setFromRotationMatrix(_shipMat);
  }

  function scenePos(p) {
    return new THREE.Vector3(BASE_OFFSET.x + p.x * S, BASE_OFFSET.y + p.y * S, BASE_OFFSET.z + p.z * S);
  }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function Renderer3D(canvas, labelLayer) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    // 2D HUD 标记层：复刻参考作品的战略符号（菱形旗舰 / 圆点舰船 + 标签框 + 数据）
    this.hudCanvas = document.getElementById('hud');
    this.hudCtx = this.hudCanvas ? this.hudCanvas.getContext('2d') : null;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05080d);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 6000);
    // 参考作品关掉 MSAA，交给后处理栈做抗锯齿；阴影贴图、色调映射都开，
    // 场景先渲染进半浮点 HDR 目标，最后由 OutputPass 统一做 ACES + sRGB。
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
    this.plumes = new PlumeField(this.scene, this.renderer, 1024);
    this.plumesEnabled = true;    // 喷流已启用：seed 改用数值 numId，不再污染 HDR 泛光链
    this.fxTime = 0;

    // 初始中心偏向红方来向，让双方编队和旗舰能同时进画面
    this.camTarget = new THREE.Vector3(-24, 0, 0);
    this.radius = 150;
    this.radiusTarget = 150;
    this.autoCam = true;   // 自动取景；用户手动缩放/平移后交还控制权
    this._frameSim = null;
    this.theta = 0.72;
    this.phi = 1.08;
    this.selectedId = null;
    this.lastTime = 0;
    this.shipMeshes = {};
    this.missileMeshes = {};
    this.debrisMeshes = {};
    this.labels = {};
    this.introActive = false;
    this.introT = 0;
    this.introDur = 7;

    this.buildEnvironment();
    this.buildLights();
    this.buildStars();
    // 星云已由 buildEnvironment 的立方体星空盒程序化生成，不再叠 sprite 色斑
    this.buildSun();
    this.buildBase();
    this.buildLanes();
    this.buildBeamPool();
    this.buildSparkPool();
    this.buildShieldRingPool();
    this.bindControls();
    this.resize();
  }

  // 程序化立方体星空盒：照参考作品用 CubeCamera 把一个 shader 盒子烘成环境贴图。
  // 银河带 + 尘埃暗带 + 三层恒星全部由噪声算出来，不加载任何贴图。
  Renderer3D.prototype.buildEnvironment = function () {
    var SH = window.SKY_SHADERS;
    var self = this;
    function bake(gain, size) {
      var rt = new THREE.WebGLCubeRenderTarget(size, {
        type: THREE.HalfFloatType, generateMipmaps: false,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
      });
      var skyScene = new THREE.Scene();
      var mat = new THREE.ShaderMaterial({
        vertexShader: SH.vertex, fragmentShader: SH.fragment,
        uniforms: { uGain: { value: gain } },
        side: THREE.BackSide, depthTest: false, depthWrite: false
      });
      skyScene.add(new THREE.Mesh(new THREE.BoxGeometry(50, 48, 32), mat));
      new THREE.CubeCamera(0.1, 200, rt).update(self.renderer, skyScene);
      mat.dispose();
      return rt;
    }

    if (SH) {
      var sky = bake(1, 1024);
      this.scene.background = sky.texture;
      this.scene.backgroundIntensity = 0.7;
      this.skyCube = sky;

      // 本版本 three 没有 scene.environmentIntensity；用第二张高增益立方图把
      // 参考作品的 2.4 倍环境强度直接烘焙进 PMREM，反射亮度等价。
      var env = bake(2.4, 256);
      var pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromCubemap(env.texture).texture;
      pmrem.dispose();
      env.dispose();
      return;
    }

    // 兜底：shader 脚本缺失时退回原来的 canvas 渐变环境
    var cv = document.createElement('canvas');
    cv.width = 512; cv.height = 256;
    var ctx = cv.getContext('2d');
    var grd = ctx.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#4a6274');
    grd.addColorStop(0.45, '#1c2b38');
    grd.addColorStop(1, '#0a1118');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 512, 256);
    var tex = new THREE.CanvasTexture(cv);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    var pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromEquirectangular(tex).texture;
    pm.dispose();
    tex.dispose();
  };

  Renderer3D.prototype.buildLights = function () {
    // 环境光：深空里没有天光散射，全靠恒星直射 + 舰体自发光撑体积感。
    // 之前 1.25 太弱，金属舰体吸光后几乎成了剪影，装甲细节全黑。
    this.scene.add(new THREE.AmbientLight(0x3a4c62, 1.8));
    var sunLight = new THREE.PointLight(0xffd7a3, 5.4, 0, 0.55);
    sunLight.position.set(-60, 320, 60);
    this.scene.add(sunLight);
    this.sunLight = sunLight;
    // 补一盏冷色侧光，给背阳面一点轮廓，避免整面死黑
    var rim = new THREE.DirectionalLight(0x9fb6d0, 1.0);
    rim.position.set(60, 90, 120);
    this.scene.add(rim);
    // 再加一盏暖色反打光，从舰艏方向提亮装甲带的识别色
    var fill = new THREE.DirectionalLight(0xffd9b0, 0.55);
    fill.position.set(-120, -30, 60);
    this.scene.add(fill);
    // 聚焦补光：特写时贴近舰体打一盏软点光，照亮深灰装甲的暗部细节。
    // 平时隐藏，只有聚焦单舰时才启用，避免影响总览视角的整体明暗。
    this.focusLight = new THREE.PointLight(0xffe6c8, 0, 0, 1.2);
    this.focusLight.position.set(0, 0, 0);
    this.scene.add(this.focusLight);
  };

  Renderer3D.prototype.buildStars = function () {
    // 照参考作品：星点用屏幕空间尺寸、无视距衰减，颜色写进顶点属性且允许 >1 的 HDR 值，
    // 少量亮星会越过 bloom 阈值自然起晕；绝大多数星保持暗淡，不抢舰船视觉。
    var n = 4200, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 1500 + Math.random() * 500;
      var s = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(a) * s * r;
      pos[i * 3 + 1] = u * r;
      pos[i * 3 + 2] = Math.sin(a) * s * r;
      var b = 0.25 + Math.pow(Math.random(), 5) * 7, t = Math.random();
      col[i * 3] = b * (0.75 + 0.25 * t);
      col[i * 3 + 1] = b * 0.85;
      col[i * 3 + 2] = b * (1 - 0.3 * t);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var m = new THREE.PointsMaterial({
      size: 2, sizeAttenuation: false, vertexColors: true,
      depthTest: false, depthWrite: false, transparent: false
    });
    var stars = new THREE.Points(g, m);
    stars.frustumCulled = false;
    stars.renderOrder = -100;
    this.scene.add(stars);
  };

  // 程序化星云背景：几团柔和的色斑 Sprite，铺在远处营造深空氛围，
  // 避免背景只剩黑底 + 星点、像"数据沙盘"而不像太空战场。
  Renderer3D.prototype.buildNebula = function () {
    var self = this;
    var spots = [
      { x: -500, y: 160, z: -420, r: 620, c: [0x2b3f5e, 0x3a2f5e] },
      { x: 320, y: -180, z: -380, r: 520, c: [0x4a2f4e, 0x2f3f4e] },
      { x: 80, y: 260, z: -520, r: 700, c: [0x2f4a4e, 0x3a3a4e] },
      { x: -260, y: -260, z: -440, r: 560, c: [0x4e3a2f, 0x2f3a4e] }
    ];
    spots.forEach(function (sp) {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 256;
      var ctx = cv.getContext('2d');
      var grd = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      var c0 = '#' + sp.c[0].toString(16).padStart(6, '0');
      var c1 = '#' + sp.c[1].toString(16).padStart(6, '0');
      grd.addColorStop(0, c0 + '33');
      grd.addColorStop(0.5, c1 + '1f');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, 256, 256);
      var tex = new THREE.CanvasTexture(cv);
      var sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, transparent: true, opacity: 0.5, depthWrite: false, depthTest: false
      }));
      sprite.position.set(sp.x, sp.y, sp.z);
      sprite.scale.set(sp.r, sp.r, 1);
      self.scene.add(sprite);
    });
  };

  // 太阳：照参考作品用程序化 shader 画日面（45 倍 HDR 亮度）、临边昏暗、日冕、
  // 光晕和六芒 + 四强芒衍射，全部交给后处理 bloom 起晕，不再用 canvas 纹理。
  Renderer3D.prototype.buildSun = function () {
    var SH = window.SUN_SHADERS;
    if (!SH) {
      // 兜底：shader 脚本缺失时保留一个最简光球
      var cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      var ctx = cv.getContext('2d');
      var g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,250,230,1)');
      g.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
      var tex = new THREE.CanvasTexture(cv);
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.scene.add(sp);
      this.sunFlare = sp;
      return;
    }
    var mat = new THREE.ShaderMaterial({
      vertexShader: SH.vertex, fragmentShader: SH.fragment,
      uniforms: {
        uSize: { value: 60 }, uGain: { value: 1 },
        uSunDirView: { value: new THREE.Vector3(0, 0, -1) }
      },
      transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: true
    });
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 40;
    mesh.position.set(-60, 320, 60);
    this.scene.add(mesh);
    this.sunSprite = mesh;
    this.sunFlare = mesh;
  };

  // 旗舰「光矛-Ⅶ」：不再是小行星基地，而是与舰队同场对射的巨型主力舰
  Renderer3D.prototype.buildBase = function () {
    var group = new THREE.Group();
    // 整舰长度 = 2.5 × 磐石级（主力舰）整舰长度，按 bulwark 实际包围盒换算缩放
    var targetLen = CONFIG.flagshipLength();
    var modelScale = modelScaleFor('bulwark', targetLen);
    var model = ShipBuilder.buildShip({
      scale: modelScale,
      variant: 'bulwark',
      segments: 20,
      palette: FACTION_PALETTE.blue,
      engineLights: false,
      detail: true,
      merge: true,
      tintEmissive: 1.9,
      metalness: 0.22,
      roughness: 0.55,
      heat: 0
    });
    model.group.position.y = 0;
    group.add(model.group);
    group.rotation.y = Math.PI; // 舰艏朝 -X：面向来袭的赤潮舰队
    group.userData.targetLen = targetLen;
    group.userData.modelScale = modelScale;
    // 旗舰主炮炮口（模型坐标 → 旗舰 group 坐标，供手控光束起束）
    var bm = muzzleOf('bulwark');
    group.userData.muzzleLocal = new THREE.Vector3(bm.x * modelScale, bm.y * modelScale, bm.z * modelScale);
    this.baseModel = model;
    this.baseGroup = group;
    this.baseSwayT = 0;
    this.scene.add(group);
    // 旗舰标记由 2D HUD 层（drawHud）绘制
  };

  Renderer3D.prototype.buildLanes = function () {
    var self = this;
    [14, 22, 32, 46].forEach(function (r, i) {
      var pts = [];
      for (var a = 0; a <= 128; a++) {
        var t = a / 128 * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(t) * r, Math.sin(t * 2 + i) * 0.6, Math.sin(t) * r * 0.82));
      }
      var line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7f9ab5, transparent: true, opacity: 0.10 - i * 0.015 }));
      self.scene.add(line);
    });
  };

  // 舰级 → 模型形态，按体量裁剪部件以控制同屏对象数
  // 逐舰级独立形态：每级在 ShipBuilder.FORMS 中有专属截面轮廓与部件参数
  var SHIP_VARIANTS = {
    '长矛级': 'lancer', '磐石级': 'bulwark', '补给艇': 'transport',
    '剃刀级': 'razor', 'NPB-160': 'ewar', '盾蜂': 'shieldbee', '刺蜂': 'stinger'
  };

  // 阵营涂装：主装甲保持深灰，靠锈红/识别蓝装甲带与引擎辉光区分红蓝
  var FACTION_PALETTE = {
    blue: {
      hull: 0x4d5765, rust: 0x466d8e, ti: 0x5e646d, tiLight: 0x8a929d,
      dark: 0x2c3138, black: 0x17191d,
      glow: 0x8fd6c9, engine: 0x9ff5e8, navRed: 0xff4a3a, navGreen: 0x4aff8a
    },
    red: {
      hull: 0x4c5057, rust: 0x8c3b2e, ti: 0x5e646d, tiLight: 0x8a929d,
      dark: 0x2c3138, black: 0x17191d,
      glow: 0xffb27a, engine: 0xffb27a, navRed: 0xff4a3a, navGreen: 0x4aff8a
    }
  };

  // 尾焰光点用的径向渐变纹理：无纹理 Sprite 近距离会露出方形边缘
  Renderer3D.prototype.glowTexture = function () {
    if (this._glowTex) return this._glowTex;
    var cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    var ctx = cv.getContext('2d');
    var grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.6)');
    grd.addColorStop(0.65, 'rgba(255,255,255,0.16)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    this._glowTex = new THREE.CanvasTexture(cv);
    return this._glowTex;
  };

  // 激光光束池：细长发光柱（Line 只有 1px，实际看不见），底端在原点沿 +Y。
  // 参考作品的激光「贯穿画面、带辉光渐变、非常醒目」，这里用「亮芯 + 发光外壳」双层：
  // 内层细亮柱是高能芯，外层粗半透明柱是辉光，叠加后光束有体积感、不再是一根细线。
  Renderer3D.prototype.buildBeamPool = function () {
    this.beamPool = [];
    this.beamGlowPool = [];
    for (var i = 0; i < 40; i++) {
      // 亮芯：较细、高不透明度
      var g = new THREE.CylinderGeometry(0.34, 0.34, 1, 8, 1, true);
      g.translate(0, 0.5, 0);
      var m = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
      });
      var beam = new THREE.Mesh(g, m);
      beam.visible = false;
      beam.frustumCulled = false;
      this.scene.add(beam);
      this.beamPool.push(beam);

      // 辉光外壳：较粗、低不透明度，颜色随阵营（由 syncBeams 设定）
      var gg = new THREE.CylinderGeometry(1.6, 1.6, 1, 8, 1, true);
      gg.translate(0, 0.5, 0);
      var gm = new THREE.MeshBasicMaterial({
        color: 0x9fe8ff, transparent: true, opacity: 0.28,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
      });
      var glow = new THREE.Mesh(gg, gm);
      glow.visible = false;
      glow.frustumCulled = false;
      this.scene.add(glow);
      this.beamGlowPool.push(glow);
    }
  };

  // 命中闪光池：Sprite 光晕，扩散后淡出
  Renderer3D.prototype.buildSparkPool = function () {
    this.sparkPool = [];
    var tex = this.glowTexture();
    for (var i = 0; i < 64; i++) {
      var mat = new THREE.SpriteMaterial({
        map: tex, color: 0xffb27a, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
      });
      var sp = new THREE.Sprite(mat);
      sp.visible = false;
      this.scene.add(sp);
      this.sparkPool.push(sp);
    }
  };

  // 护盾命中波纹池：面向相机的扩散圆环
  Renderer3D.prototype.buildShieldRingPool = function () {
    this.shieldRingPool = [];
    for (var i = 0; i < 20; i++) {
      var geo = new THREE.RingGeometry(0.88, 1.0, 56, 1);
      var mat = new THREE.MeshBasicMaterial({
        color: 0x9fe8ff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
        side: THREE.DoubleSide
      });
      var ring = new THREE.Mesh(geo, mat);
      ring.visible = false;
      ring.frustumCulled = false;
      this.scene.add(ring);
      this.shieldRingPool.push(ring);
    }
  };

  Renderer3D.prototype.syncShieldRings = function (sim) {
    var idx = 0, pool = this.shieldRingPool;
    for (var i = 0; i < sim.sparks.length && idx < pool.length; i++) {
      var s = sim.sparks[i];
      if (!s.shield) continue;
      var ring = pool[idx++];
      ring.position.copy(scenePos({ x: s.x, y: s.y, z: s.z }));
      // 始终正对相机，避免环被看成一条线
      ring.quaternion.copy(this.camera.quaternion);
      var age = 1 - Math.max(0, s.life);
      var scale = (0.5 + age * 4.2) * Math.max(2.6, s.r * 0.6);
      ring.scale.setScalar(scale);
      ring.material.opacity = Math.max(0, s.life) * 1.0;
      ring.material.color.setHex(s.side === 'red' ? 0x9fd8ff : 0x7fe4ff);
      ring.visible = true;
    }
    for (; idx < pool.length; idx++) pool[idx].visible = false;
  };

  Renderer3D.prototype.syncBeams = function (sim) {
    var self = this;
    var idx = 0, pool = this.beamPool;
    var gpool = this.beamGlowPool;
    var up = new THREE.Vector3(0, 1, 0);
    var dir = new THREE.Vector3();
    for (var i = 0; i < sim.ships.length; i++) {
      var s = sim.ships[i];
      if (!s.alive || !s.beam || idx >= pool.length) continue;
      var beam = pool[idx];
      var glow = gpool[idx];
      idx++;
      // 光束起点绑定该舰型主炮口（无主炮塔时绑定背脊发射口），不再从舰体中心穿出
      var from = scenePos(s.pos);
      var entry = self.shipMeshes[s.id];
      if (entry && entry.group && entry.group.userData.muzzleLocal) {
        from.add(entry.group.userData.muzzleLocal.clone().applyQuaternion(entry.group.quaternion));
      }
      var to = scenePos(s.beam);
      dir.copy(to).sub(from);
      var len = dir.length();
      if (len < 0.001) continue;
      var nd = dir.clone().normalize();
      var quat = new THREE.Quaternion().setFromUnitVectors(up, nd);
      // 亮芯：白色高能芯，微微闪烁
      beam.position.copy(from);
      beam.quaternion.copy(quat);
      beam.scale.set(1, len, 1);
      beam.material.opacity = 0.6 + 0.4 * Math.abs(Math.sin(sim.time * 6 + i));
      beam.visible = true;
      // 辉光外壳：阵营色，粗一圈，营造光束体积感
      glow.position.copy(from);
      glow.quaternion.copy(quat);
      glow.scale.set(1, len, 1);
      glow.material.color.setHex(s.side === 'red' ? 0xffa55a : 0x7fd8ff);
      glow.material.opacity = 0.22 + 0.14 * Math.abs(Math.sin(sim.time * 5 + i));
      glow.visible = true;
    }
    // 旗舰主炮手动光束（光矛手控）：更粗更亮，白热芯 + 青色辉光
    if (sim.manualBeam && idx < pool.length) {
      var mb = pool[idx], mg = gpool[idx];
      idx++;
      var mf = scenePos(sim.base.pos);
      if (self.baseGroup && self.baseGroup.userData.muzzleLocal) {
        mf.add(self.baseGroup.userData.muzzleLocal.clone().applyQuaternion(self.baseGroup.quaternion));
      }
      var mt = scenePos(sim.manualBeam);
      var md = mt.clone().sub(mf);
      var ml = md.length();
      if (ml > 0.001) {
        var mq = new THREE.Quaternion().setFromUnitVectors(up, md.clone().normalize());
        mb.position.copy(mf); mb.quaternion.copy(mq);
        mb.scale.set(2.1, ml, 2.1);
        mb.material.opacity = 0.75 + 0.25 * Math.abs(Math.sin(sim.time * 9));
        mb.visible = true;
        mg.position.copy(mf); mg.quaternion.copy(mq);
        mg.scale.set(2.8, ml, 2.8);
        mg.material.color.setHex(0x7fe8ff);
        mg.material.opacity = 0.3 + 0.16 * Math.abs(Math.sin(sim.time * 7));
        mg.visible = true;
      }
    }
    for (; idx < pool.length; idx++) { pool[idx].visible = false; gpool[idx].visible = false; }
  };

  Renderer3D.prototype.syncSparks = function (sim) {
    var pool = this.sparkPool;
    for (var i = 0; i < pool.length; i++) {
      var sp = pool[i];
      var s = sim.sparks[i];
      if (!s) { sp.visible = false; continue; }
      // 护盾命中改由扩散环表现，不再叠一层光点
      if (s.shield) { sp.visible = false; continue; }
      sp.position.copy(scenePos({ x: s.x, y: s.y, z: s.z }));
      var age = 1 - s.life;
      // 命中闪光：真实尺度下几公里半径缩到场景里不足 0.5 单位，远距离根本看不见。
      // 这里给一个与距离无关的「最小屏幕尺寸」，保证总览视角也能看到命中火光。
      var scale = Math.max(3.2, 2900 * CONFIG.SCENE_SCALE * s.r) * (0.35 + age * 1.5);
      sp.scale.setScalar(scale);
      sp.material.opacity = Math.max(0, s.life) * 1.0;
      sp.material.color.setHex(
        s.kind === 'intercept' ? 0xbfeae0
          : (s.shield ? 0x8fd6c9 : (s.side === 'red' ? 0xffc08a : 0xbfeee4))
      );
      sp.visible = true;
    }
  };

  Renderer3D.prototype.makeShipMesh = function (ship) {
    var c = CONFIG.CLASSES[ship.cls];
    var col = CONFIG.FACTIONS[ship.side].color;

    // 外层 group 的 +Z 为前进方向（与 syncShips 的朝向对齐）；
    // 深空舰船模型以 +X 为舰艏，故内层绕 Y 轴转 -90°。
    var wrapper = new THREE.Group();
    var inner = new THREE.Group();
    inner.rotation.y = -Math.PI / 2;
    wrapper.add(inner);

    // 按舰级换算缩放：整舰实际包围盒长度（含炮管/散热翼/尾焰）严格等于视觉长度基准
    // CONFIG.visualLength(cls)（= lenPerSize × size），既消除外伸部件差异带来的比例失真，
    // 又保证舰体尺寸远小于占位距离，不会在环绕/交锋时视觉上互相穿插。
    var targetLen = shipLenOf(ship.cls);
    var variant = SHIP_VARIANTS[ship.cls] || 'escort';
    var modelLen = variantModelLen(variant);
    var modelScale = targetLen / modelLen;
    wrapper.userData.targetLen = targetLen;
    wrapper.userData.modelLen = modelLen;
    wrapper.userData.modelScale = modelScale;
    // 模型 +X 经 inner.rotation.y = -90° 映射为 wrapper +Z，模型 +Z 映射为 wrapper -X
    var mz = muzzleOf(variant);
    wrapper.userData.muzzleLocal = new THREE.Vector3(-mz.z * modelScale, mz.y * modelScale, mz.x * modelScale);

    var model = ShipBuilder.buildShip({
      scale: modelScale,
      variant: variant,
      segments: ship.side === 'red' ? 8 : 16,  // 红方 8 棱硬折面，蓝方 16 棱更圆润
      palette: FACTION_PALETTE[ship.side] || FACTION_PALETTE.blue,
      engineLights: false,      // 同屏多舰，关闭引擎点光避免超光照预算
      detail: c.size >= 0.9,    // 小型无人艇省略线框细节
      merge: true,              // 按材质合并静态几何，压 draw call
      tintEmissive: 1.9,        // 深空环境光很弱，给舰体底色自发光撑起体积感；特写时装甲缝/锈红带要能看清
      metalness: 0.22,          // 进一步降低金属度，漫反射成分更多，深灰主装甲不再吸光发黑
      roughness: 0.55,
      heat: 0                   // 热辐射强度随后按 ship.heat 每帧更新
    });
    // 新模型以舰体轴线为中心，无需再做 Y 向偏移
    model.group.position.y = 0;
    inner.add(model.group);

    // 尾部推进光点
    var glowMat = new THREE.SpriteMaterial({
      map: this.glowTexture(), color: col, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    // 尾部推进光点：锚定舰艉（模型 -X 端）而非整舰中点估算
    var sternZ = -(SHIP.hull.length * 0.5) * modelScale;
    var glow = new THREE.Sprite(glowMat);
    glow.position.set(0, 0, sternZ * 0.98);
    glow.scale.set(targetLen * 0.12, targetLen * 0.12, 1);
    wrapper.add(glow);
    wrapper.userData.glow = glow;
    wrapper.userData.sternZ = sternZ;

    // 轨迹线
    var tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(26 * 3), 3));
    var trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.32 }));
    trail.frustumCulled = false;

    this.scene.add(wrapper);
    this.scene.add(trail);
    return {
      group: wrapper, trail: trail, glow: glow, sternZ: sternZ,
      heat: model.heatUniform, damage: model.damageUniform
    };
  };

  Renderer3D.prototype.syncShips = function (sim) {
    var self = this;
    if (this.plumes && this.plumesEnabled) this.plumes.begin();
    sim.ships.forEach(function (ship) {
      var entry = self.shipMeshes[ship.id];
      if (!entry) {
        entry = self.makeShipMesh(ship);
        self.shipMeshes[ship.id] = entry;
        // 战略符号标记已由 2D HUD 层（drawHud）绘制，不再用 DOM label
      }
      entry.group.visible = ship.alive;
      entry.trail.visible = ship.alive;
      if (!ship.alive) {
        entry.group.visible = false;
        entry.trail.visible = false;
        return;
      }
      var sp = scenePos(ship.pos);
      entry.group.position.copy(sp);
      // 连续姿态：舰艏变化时上向量随动旋转，无翻面、无随机翻滚
      setShipOrientation(entry, ship.heading);

      // 最小可见尺寸：真实尺度下整舰只有几个场景单位，战役视角里缩成不足 1 像素，
      // 画面看起来就像"战场上没有船"。这里按相机距离反算出
      // "屏幕上至少占 minPx 像素"所需的世界半径，把推进光晕当作远距离标识撑起来。
      var camDist = entry.group.position.distanceTo(self.camera.position) || 1;
      var fovRad = self.camera.fov * Math.PI / 180;
      var pxPerUnit = (self.canvas.clientHeight || 800) / (2 * camDist * Math.tan(fovRad / 2));
      var minWorld = 9 / Math.max(0.0001, pxPerUnit);
      var cLen = shipLenOf(ship.cls);
      // 实例化等离子喷流：尾端按舰艉锚点，方向跟随实际推力方向
      if (self.plumes && self.plumesEnabled && ship.throttle > 0.01) {
        // 喷流方向跟随实际推力方向：aft 助推组从舰艉向后，fore 反推组从舰艏向前
        var ph = ship.thrustDir ? new THREE.Vector3(ship.thrustDir.x, ship.thrustDir.y, ship.thrustDir.z).normalize() : new THREE.Vector3(ship.heading.x, ship.heading.y, ship.heading.z).normalize();
        var tailOff = entry.sternZ || -cLen * 0.44;
        var tail = sp.clone().addScaledVector(ph, tailOff * 0.97);
        self.plumes.add(tail, ph,
          cLen * (0.22 + 0.9 * ship.throttle), cLen * 0.05,
          ship.throttle, ship.numId * 0.137 + 0.31,
          ship.side === 'red' ? 1 : 0, 16);
      }
      entry.glow.material.opacity = 0.35 + ship.throttle * 0.6;
      entry.glow.scale.setScalar(Math.max(cLen * 0.14 * (0.7 + ship.throttle), minWorld * 1.7));
      entry.glow.material.depthTest = false;

      // 热辐射随热量与推力变化：舰艉先热，过热时整舰发红
      if (entry.heat) {
        entry.heat.value = 0.10 + (ship.heat / 100) * 0.8 + (ship.throttle || 0) * 0.12;
      }
      // 战损热斑：船体损失越多，局部烧蚀越明显
      if (entry.damage) {
        var hullMax = CONFIG.CLASSES[ship.cls].hull;
        entry.damage.value = Math.min(1, Math.max(0, 1 - ship.hull / hullMax));
      }

      var arr = entry.trail.geometry.attributes.position.array;
      var n = ship.history.length;
      for (var i = 0; i < 26; i++) {
        var idx = Math.max(0, n - 26 + i);
        var pt = idx < n ? scenePos(ship.history[idx]) : sp;
        arr[i * 3] = pt.x; arr[i * 3 + 1] = pt.y; arr[i * 3 + 2] = pt.z;
      }
      entry.trail.geometry.attributes.position.needsUpdate = true;
      entry.group.userData.shipId = ship.id;
    });
    if (this.plumes && this.plumesEnabled) this.plumes.end();
  };

  Renderer3D.prototype.syncMissiles = function (sim) {
    var self = this;
    var seen = {};
    // 弹体几何共享：与舰体一致的低棱面硬折角，阵营色取 FACTION_PALETTE
    if (!this._projGeo) {
      this._projGeo = {
        missile: new THREE.ConeGeometry(0.11, 0.62, 6),
        kinetic: new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6)
      };
    }
    sim.missiles.forEach(function (m) {
      seen[m.id] = true;
      var mesh = self.missileMeshes[m.id];
      if (!mesh) {
        var pal = FACTION_PALETTE[m.side] || FACTION_PALETTE.blue;
        if (m.plasma) {
          // 等离子团：面向相机的青紫色发光球
          mesh = new THREE.Sprite(new THREE.SpriteMaterial({
            map: self.glowTexture(), color: 0xc08aff,
            transparent: true, opacity: 0.95,
            blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
          }));
          mesh.scale.setScalar(1.6);
        } else if (m.kinetic) {
          // 轨道炮弹：细长曳光弹芯，无尾焰
          mesh = new THREE.Mesh(
            self._projGeo.kinetic,
            new THREE.MeshBasicMaterial({ color: 0xfff2c8 })
          );
          mesh.userData.sharedGeo = true;
        } else {
          mesh = new THREE.Mesh(
            self._projGeo.missile,
            new THREE.MeshBasicMaterial({ color: pal.glow })
          );
          mesh.userData.sharedGeo = true;
          // 导弹尾焰：挂在弹体尾部的光点，色系与阵营引擎/导航灯一致
          var flame = new THREE.Sprite(new THREE.SpriteMaterial({
            map: self.glowTexture(), color: pal.engine,
            transparent: true, opacity: 0.85,
            blending: THREE.AdditiveBlending, depthWrite: false
          }));
          flame.scale.setScalar(0.42);
          flame.position.set(0, -0.40, 0);
          mesh.add(flame);
        }
        self.scene.add(mesh);
        self.missileMeshes[m.id] = mesh;
      }
      mesh.position.copy(scenePos(m.pos));
      var h = new THREE.Vector3(m.heading.x, m.heading.y, m.heading.z);
      if (h.lengthSq() > 0.001) mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), h.normalize());
    });
    Object.keys(this.missileMeshes).forEach(function (id) {
      if (!seen[id]) {
        var mm = self.missileMeshes[id];
        self.scene.remove(mm);
        // Sprite 与共享弹体几何不能 dispose，否则会连带破坏其他实例
        if (mm.isMesh && mm.geometry && !mm.userData.sharedGeo) mm.geometry.dispose();
        delete self.missileMeshes[id];
      }
    });
  };

  Renderer3D.prototype.syncDebris = function (sim) {
    var self = this;
    var seen = {};
    sim.debris.forEach(function (d) {
      seen[d.id] = true;
      var mesh = self.debrisMeshes[d.id];
      if (!mesh) {
        mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22 * (d.size || 1), 0), new THREE.MeshStandardMaterial({ color: 0x6a7480, roughness: 1, transparent: true, opacity: 0.85 }));
        self.scene.add(mesh);
        self.debrisMeshes[d.id] = mesh;
      }
      mesh.position.copy(scenePos(d.pos));
      mesh.rotation.x += 0.01;
      mesh.rotation.y += 0.014;
      mesh.material.opacity = clamp(d.life / 90, 0, 0.85);
    });
    Object.keys(this.debrisMeshes).forEach(function (id) {
      if (!seen[id]) {
        self.scene.remove(self.debrisMeshes[id]);
        delete self.debrisMeshes[id];
      }
    });
  };

  Renderer3D.prototype.clearDynamic = function () {
    var self = this;
    Object.keys(this.shipMeshes).forEach(function (id) {
      self.scene.remove(self.shipMeshes[id].group);
      self.scene.remove(self.shipMeshes[id].trail);
    });
    Object.keys(this.missileMeshes).forEach(function (id) { self.scene.remove(self.missileMeshes[id]); });
    Object.keys(this.debrisMeshes).forEach(function (id) { self.scene.remove(self.debrisMeshes[id]); });
    this.shipMeshes = {}; this.missileMeshes = {}; this.debrisMeshes = {};
    if (this.beamPool) this.beamPool.forEach(function (l) { l.visible = false; });
    if (this.beamGlowPool) this.beamGlowPool.forEach(function (l) { l.visible = false; });
    if (this.sparkPool) this.sparkPool.forEach(function (s) { s.visible = false; });
    if (this.shieldRingPool) this.shieldRingPool.forEach(function (r) { r.visible = false; });
    this.selectedId = null;
    this.disableFocusLight();
  };

  // 2D HUD 标记层：精确复刻参考作品的战略符号绘制。
  // 参考作品用一个独立的 2D canvas HUD 层画「旗舰菱形 / 舰船圆点 + 半透明标签框 + 副标签数据」，
  // 叠加在 3D 场景之上，形成战略沙盘观感。这里照搬其绘制逻辑（坐标/尺寸/配色一致）。
  Renderer3D.prototype.drawHud = function (sim) {
    if (!this.hudCtx || !this.hudCanvas) return;
    var ctx = this.hudCtx;
    var w = this.canvas.clientWidth;
    var h = this.canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    var self = this;
    var screen = {};  // id -> {sx, sy, z, ship}

    // 投影所有存活舰船 + 旗舰到屏幕坐标。
    var LABEL_CLS = { '长矛级': 1, '磐石级': 1, '剃刀级': 1, '补给艇': 1, 'NPB-160': 1 };
    sim.ships.forEach(function (ship) {
      if (!ship.alive) return;
      var entry = self.shipMeshes[ship.id];
      if (!entry) return;
      var p = entry.group.position.clone().project(self.camera);
      if (p.z > 1 || Math.abs(p.x) > 1.3 || Math.abs(p.y) > 1.3) return;
      screen[ship.id] = {
        sx: (p.x * 0.5 + 0.5) * w,
        sy: (-p.y * 0.5 + 0.5) * h,
        ship: ship,
        kind: 'ship',
        showLabel: !!LABEL_CLS[ship.cls] || self.selectedId === ship.id
      };
    });
    // 旗舰标记
    if (sim.base && sim.base.alive) {
      var bp = scenePos(sim.base.pos).project(self.camera);
      if (bp.z <= 1 && Math.abs(bp.x) <= 1.3 && Math.abs(bp.y) <= 1.3) {
        screen['base'] = {
          sx: (bp.x * 0.5 + 0.5) * w,
          sy: (-bp.y * 0.5 + 0.5) * h,
          ship: null,
          kind: 'base',
          name: sim.base.name
        };
      }
    }

    // 阵营色（参考作品 --a 青 / --b 橙）
    var COL = { blue: '#5fd8ff', red: '#ff9a4d' };
    var BASE_FONT = '600 12px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
    var SHIP_FONT = '11px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
    var SUB_FONT = '10px Consolas,"SF Mono",Menlo,monospace';

    var items = Object.keys(screen).map(function (id) { return screen[id]; });

    // 1) 先画全部战略标记（菱形 / 圆点 + 十字），不受标签避让影响
    items.forEach(function (m) {
      var color = m.kind === 'base' ? '#ffffff' : COL[m.ship.side];
      var c = m.sx, l = m.sy;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color + '28';
      ctx.lineWidth = m.kind === 'base' ? 1.8 : 1.3;
      if (m.kind === 'base') {
        [14, 9].forEach(function (t) {
          ctx.beginPath();
          ctx.moveTo(c, l - t);
          ctx.lineTo(c + t, l);
          ctx.lineTo(c, l + t);
          ctx.lineTo(c - t, l);
          ctx.closePath();
          if (t === 9) ctx.fill();
          ctx.stroke();
        });
      } else {
        ctx.beginPath();
        ctx.arc(c, l, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(c - 3, l);
        ctx.lineTo(c + 3, l);
        ctx.moveTo(c, l - 3);
        ctx.lineTo(c, l + 3);
        ctx.stroke();
      }
      ctx.restore();
    });

    // 2) 标签屏幕空间避让布局：
    //    优先级：旗舰 > 选中舰 > 主力舰 > 电子舰 > 护卫舰 > 补给艇；
    //    每个标签尝试右/左、上/下的候选位置，并避开所有标记与其他标签；
    //    空间不足时隐藏次要标签（标记仍保留），避免标签糊成一团。
    var PRIORITY = { '磐石级': 6, '长矛级': 5.5, 'NPB-160': 4, '剃刀级': 3.5, '补给艇': 2.5, '盾蜂': 1, '刺蜂': 0.5 };
    var obstacles = [];   // 所有战略标记的保留框
    items.forEach(function (m) {
      var r = m.kind === 'base' ? 15 : 8;
      obstacles.push({ x: m.sx - r, y: m.sy - r, w: r * 2, h: r * 2 });
    });
    var placed = [];
    var hidden = 0;
    function rectHit(a, b, pad) {
      return !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x ||
               a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y);
    }
    function freeRect(r) {
      if (r.x < 4 || r.y < 4 || r.x + r.w > w - 4 || r.y + r.h > h - 4) return false;
      var i;
      for (i = 0; i < placed.length; i++) if (rectHit(r, placed[i], 3)) return false;
      for (i = 0; i < obstacles.length; i++) if (rectHit(r, obstacles[i], 1)) return false;
      return true;
    }

    var labelItems = items.filter(function (m) { return m.kind === 'base' || m.showLabel; });
    labelItems.forEach(function (m) {
      m._priority = m.kind === 'base' ? 100 : (self.selectedId === m.ship.id ? 90 : (PRIORITY[m.ship.cls] || 1));
    });
    labelItems.sort(function (a, b) {
      if (b._priority !== a._priority) return b._priority - a._priority;
      return (a.ship ? a.ship.id : '').localeCompare(b.ship ? b.ship.id : '');
    });

    labelItems.forEach(function (m) {
      var color = m.kind === 'base' ? '#ffffff' : COL[m.ship.side];
      var c = m.sx, l = m.sy;
      var label = m.kind === 'base' ? m.name : m.ship.name;
      var sub = null;
      if (m.kind === 'ship') {
        var spd = m.ship.speed || 0;
        var hullPct = Math.round(m.ship.hull / m.ship.maxHull * 100);
        sub = spd.toFixed(1) + ' km/s · ' + hullPct + '%';
      }
      ctx.font = m.kind === 'base' ? BASE_FONT : SHIP_FONT;
      var wLabel = ctx.measureText(label).width;
      ctx.font = SUB_FONT;
      var wSub = sub ? ctx.measureText(sub).width : 0;
      var boxW = Math.ceil(Math.max(wLabel, wSub)) + 10;
      var boxH = sub ? 29 : 17;

      // 候选左上角坐标：优先默认侧（右侧/上方），再左右换边、上下错层
      var preferRight = c < w * 0.68;
      var sides = preferRight ? [1, -1] : [-1, 1];
      var baseY = m.kind === 'base' ? l - 24 : l - 16;
      var gapX = m.kind === 'base' ? 18 : 12;
      var cands = [];
      sides.forEach(function (side) {
        var bx = side > 0 ? c + gapX : c - gapX - boxW;
        cands.push({ x: bx, y: baseY });
        cands.push({ x: bx, y: l + 8 });
        for (var k = 1; k <= 7; k++) {
          var step = (boxH + 4) * k;
          cands.push({ x: bx, y: baseY - step });
          cands.push({ x: bx, y: baseY + step });
        }
      });
      cands.push({ x: c - boxW / 2, y: baseY - boxH - 2 });
      cands.push({ x: c - boxW / 2, y: l + 14 });

      var chosen = null;
      for (var ci = 0; ci < cands.length; ci++) {
        var r = { x: Math.round(cands[ci].x), y: Math.round(cands[ci].y), w: boxW, h: boxH };
        if (freeRect(r)) { chosen = r; break; }
      }
      if (!chosen) {
        if (m.kind === 'base' || m._priority >= 90) {
          // 旗舰与选中舰必须有标签：退回默认位置并后画覆盖
          chosen = { x: Math.round(c < w * 0.68 ? c + gapX : c - gapX - boxW), y: Math.round(baseY), w: boxW, h: boxH };
        } else {
          hidden++;
          return;
        }
      }
      placed.push(chosen);

      ctx.save();
      // 标签被推离默认位置时画一条细引导线，保持与该舰标记的对应关系
      var defX = c < w * 0.68 ? c + gapX : c - gapX - boxW;
      var shifted = Math.abs(chosen.x - defX) > 2 || Math.abs(chosen.y - baseY) > 2;
      if (shifted) {
        var lx = Math.max(chosen.x, Math.min(c, chosen.x + chosen.w));
        var ly = Math.max(chosen.y, Math.min(l, chosen.y + chosen.h));
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(c, l);
        ctx.lineTo(lx, ly);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = 'rgba(6,12,20,0.78)';
      ctx.fillRect(chosen.x, chosen.y, chosen.w, chosen.h);
      ctx.strokeStyle = color + '99';
      ctx.lineWidth = 1;
      ctx.strokeRect(chosen.x + 0.5, chosen.y + 0.5, chosen.w - 1, chosen.h - 1);
      ctx.fillStyle = color;
      ctx.font = m.kind === 'base' ? BASE_FONT : SHIP_FONT;
      ctx.fillText(label, chosen.x + 5, chosen.y + 8);
      if (sub) {
        ctx.fillStyle = '#cfe6f5';
        ctx.font = SUB_FONT;
        ctx.fillText(sub, chosen.x + 5, chosen.y + 21);
      }
      ctx.restore();
    });
    this._hudLabelRects = placed;
    this._hudLabelHidden = hidden;

    // 选中舰 → 目标的白色虚线连线（参考作品）
    if (this.selectedId && screen[this.selectedId]) {
      var sel = screen[this.selectedId];
      var tgt = this.sim_getTarget(this.selectedId);
      if (tgt && tgt.alive) {
        var tgtPos = tgt.pos ? scenePos(tgt.pos) : (tgt.id === 'base' ? scenePos(this._frameSim.base.pos) : null);
        if (tgtPos) {
          var tp = tgtPos.project(this.camera);
          if (tp.z <= 1 && Math.abs(tp.x) <= 1.3 && Math.abs(tp.y) <= 1.3) {
            var tsx = (tp.x * 0.5 + 0.5) * w, tsy = (-tp.y * 0.5 + 0.5) * h;
            ctx.save();
            ctx.globalAlpha = 0.55;
            ctx.strokeStyle = '#ffffff';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(sel.sx, sel.sy);
            ctx.lineTo(tsx, tsy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }
        }
      }
    }
    // 调试计数供界面布局验证读取
    this._hudLabelStats = { total: labelItems.length, drawn: placed.length, hidden: hidden };
  };

  // 供 drawHud 取目标用（避免重复实现 getTarget）
  Renderer3D.prototype.sim_getTarget = function (id) {
    var sim = this._frameSim;
    if (!sim) return null;
    if (id === 'base') return sim.base;
    if (id && id[0] === 't') return sim.base.turrets.find(function (t) { return t.id === id && t.alive; }) || null;
    return sim.ships.find(function (s) { return s.id === id; }) || null;
  };

  Renderer3D.prototype.updateLabels = function () {
    // 已由 drawHud 取代；保留空实现避免旧调用报错
  };

  Renderer3D.prototype.updateCamera = function (dt) {
    if (this.introActive) {
      this.introT += dt;
      var t = clamp(this.introT / this.introDur, 0, 1);
      var e = ease(t);
      var from = new THREE.Vector3(-290, 125, 340);
      var to = new THREE.Vector3(-this.radius * Math.sin(this.phi) * Math.cos(this.theta), this.radius * Math.cos(this.phi), this.radius * Math.sin(this.phi) * Math.sin(this.theta));
      this.camera.position.lerpVectors(from, this.camTarget.clone().add(to), e);
      this.camera.lookAt(this.camTarget);
      this.syncSun();
      if (t >= 1) this.introActive = false;
      return;
    }
    // 自动取景：按存活舰船 + 在飞弹药 + 旗舰的包围球调整焦点与距离。
    // 战场尺度会随时间从 12 万公里涨到几十万甚至缩回几万，写死半径必然
    // 出现"打到最后画面里只剩旗舰"的情况——这正是之前最刺眼的问题。
    if (this.autoCam && this._frameSim) this.autoFrame(this._frameSim, dt);
    var sp = new THREE.Vector3(
      -this.radius * Math.sin(this.phi) * Math.cos(this.theta),
      this.radius * Math.cos(this.phi),
      this.radius * Math.sin(this.phi) * Math.sin(this.theta)
    );
    var want = this.camTarget.clone().add(sp);
    if (this.autoCam) {
      // 自动取景时平滑跟随，避免画面跳动
      this.camera.position.lerp(want, clamp(dt * 3.2, 0, 1));
    } else {
      // 手动模式（聚焦/旋转/缩放）：精确对齐，不做慢速 lerp。
      // 否则跨战场聚焦时镜头要 4~5 秒才到位，期间舰船早已移走。
      this.camera.position.copy(want);
    }
    this.camera.lookAt(this.camTarget);
    this.syncSun();
  };

  // 太阳跟随相机视野：参考作品的星芒是后处理（屏幕空间），太阳始终在画面上方。
  // 这里等价实现：每帧把太阳 Sprite 与点光放到「相机前方上侧」的固定偏移处，
  // 无论自动取景 / 聚焦 / 旋转，太阳星芒都稳定出现在画面右上角。
  Renderer3D.prototype.syncSun = function () {
    if (!this.sunFlare) return;
    var fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    var up = new THREE.Vector3(0, 1, 0);
    var right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    // 太阳放在相机前方偏上偏右，距离 = 当前取景半径的 2 倍（保证在远景之外、不挡舰船）
    var d = Math.max(180, this.radius * 2.0);
    var pos = this.camera.position.clone()
      .addScaledVector(fwd, d * 0.96)
      .addScaledVector(up, d * 0.24)
      .addScaledVector(right, d * 0.10);
    this.sunFlare.position.copy(pos);
    var u = this.sunFlare.material && this.sunFlare.material.uniforms;
    if (u && u.uSunDirView) {
      // shader 平面按观察距离定角尺寸，盖住日冕/星芒即可；方向送进视空间，
      // 由片元按角距离画日面、临边昏暗和衍射芒。
      u.uSize.value = d * 0.35;
      var dirWorld = pos.clone().sub(this.camera.position).normalize();
      u.uSunDirView.value.copy(dirWorld.applyQuaternion(this.camera.quaternion.clone().invert()));
    } else {
      var size = d * 0.11;
      this.sunFlare.scale.set(size, size, 1);
    }
    if (this.sunLight) this.sunLight.position.copy(pos);
  };

  // 计算战场包围球（场景单位）
  Renderer3D.prototype.battleSphere = function (sim) {
    var S = CONFIG.SCENE_SCALE, cx = 0, cy = 0, cz = 0, n = 0;
    var pts = [];
    if (sim.base && sim.base.alive) pts.push(sim.base.pos);
    var self = this;
    sim.ships.forEach(function (s) { if (s.alive) pts.push(s.pos); });
    sim.missiles.forEach(function (m) { if (m.alive) pts.push(m.pos); });
    if (!pts.length) pts.push(sim.base.pos);
    pts.forEach(function (p) { cx += p.x * S; cy += p.y * S; cz += p.z * S; n++; });
    cx /= n; cy /= n; cz /= n;
    var r = 0;
    pts.forEach(function (p) {
      var dx = p.x * S - cx, dy = p.y * S - cy, dz = p.z * S - cz;
      var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > r) r = d;
    });
    return { x: cx, y: cy, z: cz, r: Math.max(r, 12) };
  };

  Renderer3D.prototype.autoFrame = function (sim, dt) {
    var bs = this.battleSphere(sim);
    var fov = this.camera.fov * Math.PI / 180;
    // 让包围球刚好落在水平视野的 78%：radius = r / sin(fov_h/2)
    var fovH = 2 * Math.atan(Math.tan(fov / 2) * this.camera.aspect);
    var need = bs.r / Math.max(0.15, Math.sin(fovH / 2)) * 1.28;
    // 关键修复：战场半径动辄十几万公里（红方自 -119000 km 冷漂），包围球被拉开到
    // 上千场景单位，舰船在画面里只剩几个像素——建模、材质、特效全被「上帝视角」吞掉。
    // 参考作品的做法是「既能俯瞰全局，又能看到舰体轮廓」。这里把自动取景的
    // 距离上限压到 240，让舰队编队与舰体形状在总览视角就可见；再近则由点选/滚轮负责。
    this.radiusTarget = clamp(need, 26, 240);
    this.camTarget.lerp(new THREE.Vector3(bs.x, bs.y, bs.z), clamp(dt * 1.1, 0, 1));
    this.radius += (this.radiusTarget - this.radius) * clamp(dt * 0.9, 0, 1);
  };

  Renderer3D.prototype.playIntro = function () { this.introActive = true; this.introT = 0; };

  Renderer3D.prototype.bindControls = function () {
    var self = this, down = false, moved = 0, lastX = 0, lastY = 0;
    this.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    this.canvas.addEventListener('pointerdown', function (e) {
      if (self.introActive) return;
      down = true; moved = 0; lastX = e.clientX; lastY = e.clientY;
      self.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (e.buttons === 2 || e.shiftKey) {
        self.autoCam = false;   // 用户手动平移，交还相机控制权
        var scale = self.radius * 0.0016;
        var right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), self.camera.getWorldDirection(new THREE.Vector3())).normalize();
        self.camTarget.addScaledVector(right, -dx * scale);
        self.camTarget.y += dy * scale;
      } else {
        self.theta -= dx * 0.004;
        self.phi = clamp(self.phi - dy * 0.004, 0.12, Math.PI - 0.12);
      }
    });
    this.canvas.addEventListener('pointerup', function (e) {
      if (down && moved < 6) self.pick(e.clientX, e.clientY);
      down = false;
    });
    this.canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.autoCam = false;   // 手动缩放后不再自动取景
      self.radius = clamp(self.radius * (1 + Math.sign(e.deltaY) * 0.1), 4.5, 320);
      self.radiusTarget = self.radius;
    }, { passive: false });
  };

  Renderer3D.prototype.focusOnId = function (id) {
    var e = this.shipMeshes[id];
    if (!e) return;
    this.autoCam = false;      // 聚焦单舰时退出自动取景
    this.introActive = false;  // 终止开场运镜，否则聚焦被 lerpVectors 覆盖
    this.camTarget.copy(e.group.position);
    // 聚焦距离按当前舰级实际整舰长度换算（约 1.3 倍舰长），小舰也能看清装甲/炮塔特写
    var tLen = (e.group.userData && e.group.userData.targetLen) || CONFIG.VISUAL.lenPerSize;
    this.radius = Math.max(4.5, tLen * 1.3);
    this.radiusTarget = this.radius;
    this.snapCamera();
    this.enableFocusLight();
  };

  // 特写补光：贴近舰体、从相机同侧打一盏软光，照亮深灰装甲暗部细节。
  Renderer3D.prototype.enableFocusLight = function () {
    var sp = this.camera.position.clone();
    var dir = this.camTarget.clone().sub(sp).normalize();
    // 光放在相机与舰体之间偏一侧，形成有方向性的软照明
    this.focusLight.position.copy(this.camTarget).addScaledVector(dir, -4).add(new THREE.Vector3(3, 2, 2));
    this.focusLight.intensity = 2.6;
  };

  Renderer3D.prototype.disableFocusLight = function () {
    this.focusLight.intensity = 0;
  };

  // 恢复自动取景（快捷键 F）
  Renderer3D.prototype.resumeAutoCam = function () {
    this.autoCam = true;
    this.disableFocusLight();
  };

  Renderer3D.prototype.pick = function (x, y) {
    var self = this;
    var rect = this.canvas.getBoundingClientRect();
    var mouse = new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1);
    var ray = new THREE.Raycaster();
    ray.setFromCamera(mouse, this.camera);
    var objs = [];
    Object.keys(this.shipMeshes).forEach(function (id) { objs.push(self.shipMeshes[id].group); });

    var id = null;
    var hits = ray.intersectObjects(objs, true);
    if (hits.length) {
      var o = hits[0].object;
      while (o && !o.userData.shipId) o = o.parent;
      if (o) id = o.userData.shipId;
    }

    // 没打中舰体时，允许点引擎光晕：按屏幕空间距离判定，
    // 光晕是一团软光，严格 raycast 命中框太小，点不准
    if (!id) {
      var mx = x - rect.left, my = y - rect.top;
      var w = rect.width, h = rect.height;
      var fov = this.camera.fov * Math.PI / 180;
      var wp = new THREE.Vector3();
      var bestD = Infinity;
      Object.keys(this.shipMeshes).forEach(function (sid) {
        var e = self.shipMeshes[sid];
        if (!e.glow || !e.glow.visible) return;
        e.glow.getWorldPosition(wp);
        var p = wp.clone().project(self.camera);
        if (p.z > 1) return;
        var sx = (p.x * 0.5 + 0.5) * w;
        var sy = (-p.y * 0.5 + 0.5) * h;
        var d = Math.sqrt((sx - mx) * (sx - mx) + (sy - my) * (sy - my));
        // 光晕在屏幕上的半径（世界半径 / 距离 · 焦距）
        var worldR = Math.abs(e.glow.scale.x) * 0.5;
        var dist = wp.distanceTo(self.camera.position) || 1;
        var pixR = worldR / (dist * Math.tan(fov / 2)) * (h / 2);
        var hitR = Math.max(18, pixR * 1.25);
        if (d < hitR && d < bestD) { bestD = d; id = sid; }
      });
    }

    if (id) {
      this.selectedId = id;
      this.focusOnId(id);
    }
    return id;
  };

  Renderer3D.prototype.focus = function (ship) {
    if (!ship) return;
    // 选舰聚焦必须退出自动取景，否则下一帧 autoFrame 会按战场包围球把相机
    // 又拉回远景，camTarget 被 lerp 回战场中心，镜头永远到不了舰船跟前。
    this.autoCam = false;
    this.introActive = false;   // 若开场运镜还在播，聚焦会一直被 intro 的 lerpVectors 覆盖
    this.camTarget.copy(scenePos(ship.pos));
    // 聚焦距离跟随当前舰级长度，保持与缩放基准一致的特写构图
    this.radius = Math.max(4.5, CONFIG.visualLength(ship.cls) * 1.3);
    this.radiusTarget = this.radius;
    this.snapCamera();
    this.enableFocusLight();
  };

  // 聚焦时直接甩镜到目标（保持当前轨道角），不靠慢速 lerp 慢慢飘过去。
  // 否则跨整个战场的聚焦跳转要 4~5 秒才到位，期间舰船早已移走，镜头永远追不上。
  Renderer3D.prototype.snapCamera = function () {
    var sp = new THREE.Vector3(
      -this.radius * Math.sin(this.phi) * Math.cos(this.theta),
      this.radius * Math.cos(this.phi),
      this.radius * Math.sin(this.phi) * Math.sin(this.theta)
    );
    this.camera.position.copy(this.camTarget).add(sp);
    this.camera.lookAt(this.camTarget);
    if (this.postfx) this.postfx.reset();   // 甩镜会让 TAA 重投影失效，清掉历史避免拖影
  };

  Renderer3D.prototype.resize = function () {
    var w = this.canvas.clientWidth || window.innerWidth;
    var h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.postfx) this.postfx.resize();
    if (this.hudCanvas) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.hudCanvas.width = w * dpr;
      this.hudCanvas.height = h * dpr;
      this.hudCanvas.style.width = w + 'px';
      this.hudCanvas.style.height = h + 'px';
      if (this.hudCtx) this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  };

  Renderer3D.prototype.render = function (sim, dt) {
    if (this.plumes && this.plumesEnabled) {
      this.fxTime += dt;
      var db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.plumes.setViewport(db.x, db.y, this.fxTime);
    }
    if (sim.time < this.lastTime - 1) this.clearDynamic();
    this.lastTime = sim.time;
    this._frameSim = sim;
    if (sim.base.alive) {
      // 旗舰只做低速小幅姿态微摆（左右各约 1.7°），不再像空间站一样持续自转
      this.baseSwayT = (this.baseSwayT || 0) + dt;
      this.baseGroup.rotation.y = Math.PI + Math.sin(this.baseSwayT * 0.22) * 0.03;
    } else this.baseGroup.rotation.z = Math.min(this.baseGroup.rotation.z + dt * 0.06, 0.5);
    this.syncShips(sim);
    this.syncMissiles(sim);
    this.syncDebris(sim);
    this.syncBeams(sim);
    this.syncSparks(sim);
    this.syncShieldRings(sim);
    this.updateCamera(dt);
    this.updateNearPlane();
    this.drawHud(sim);

    // 后处理栈：HDR 场景 → TAA → Bloom → 耀斑 → AA → ACES 输出
    if (!this.postfx || !this.postfx.enabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.postfx.beginFrame();
    if (this.sunFlare) {
      var sunNdc = this.sunFlare.position.clone().project(this.camera);
      var inView = sunNdc.z > -1 && sunNdc.z < 1 && Math.abs(sunNdc.x) < 1.6 && Math.abs(sunNdc.y) < 1.6;
      this.postfx.setSun(new THREE.Vector2(sunNdc.x * 0.5 + 0.5, sunNdc.y * 0.5 + 0.5), inView);
    }
    this.postfx.render();
  };

  // 近裁剪面随取景距离走：参考作品用 near = clamp(dist*0.01, ...) 换深度精度，
  // 我们尺度小得多，压到 0.3~6 即可，避免远景 z-fighting 又不切掉近处舰体。
  Renderer3D.prototype.updateNearPlane = function () {
    var near = clamp(this.radius * 0.01, 0.3, 6);
    if (Math.abs(this.camera.near - near) > 0.01) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  };

  // P 键切换后处理，方便对比「裸渲染 / 完整管线」；切回时清掉 TAA 历史
  Renderer3D.prototype.togglePostFX = function () {
    if (!this.postfx) return null;
    this.postfx.enabled = !this.postfx.enabled;
    this.postfx.reset();
    return this.postfx.enabled;
  };

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

  global.Renderer3D = Renderer3D;
})(window);
