/* 主程序：初始化深空场景 / 灯光 / 星场 / 行星 / 舰船 / 相机控制，绑定 HUD，启动渲染循环。
   表现层只读取配置与模型，不修改 ShipBuilder 内部几何。 */
(function (global) {
  'use strict';

  var T = global.THREE;
  var C = global.SHIP;
  var B = global.ShipBuilder;
  var OrbitKit = global.OrbitKit;

  var canvas = document.getElementById('view');
  var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  // 不同 three 版本的色彩空间 API 不同，做特性检测
  if ('outputColorSpace' in renderer && T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;
  else if ('outputEncoding' in renderer && T.sRGBEncoding) renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;

  var scene = new T.Scene();
  scene.background = new T.Color(C.scene.background);

  var camera = new T.PerspectiveCamera(45, 1, 0.5, 3200);

  /* ---------- 灯光：远处恒星 + 冷色补光 ---------- */
  scene.add(new T.HemisphereLight(0x6a8ba8, 0x060a10, 1.45));

  var key = new T.DirectionalLight(0xfff0dc, 3.6); // 模拟远处恒星主光
  key.position.set(120, 180, 100);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -320;
  key.shadow.camera.right = 320;
  key.shadow.camera.top = 200;
  key.shadow.camera.bottom = -200;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 900;
  key.shadow.bias = -0.0005;
  scene.add(key);

  var rim = new T.DirectionalLight(0x4f8fc2, 0.9); // 深空冷色轮廓光
  rim.position.set(-110, 55, -140);
  scene.add(rim);

  /* ---------- 程序化环境贴图：金属材质没有反射会发黑 ---------- */
  (function makeEnvironment() {
    var cv = document.createElement('canvas');
    cv.width = 512; cv.height = 256;
    var ctx = cv.getContext('2d');
    var grd = ctx.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#4a6274');
    grd.addColorStop(0.45, '#1c2b38');
    grd.addColorStop(1, '#0a1118');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 512, 256);
    // 恒星方向的高光，给金属面提供长条反光
    var sun = ctx.createRadialGradient(360, 76, 0, 360, 76, 110);
    sun.addColorStop(0, 'rgba(255,244,222,1)');
    sun.addColorStop(0.3, 'rgba(255,214,160,0.55)');
    sun.addColorStop(1, 'rgba(255,190,130,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, 512, 256);
    // 冷色反光带
    var cool = ctx.createLinearGradient(0, 0, 512, 256);
    cool.addColorStop(0, 'rgba(90,140,180,0.08)');
    cool.addColorStop(1, 'rgba(40,70,100,0)');
    ctx.fillStyle = cool;
    ctx.fillRect(0, 0, 512, 256);

    var tex = new T.CanvasTexture(cv);
    tex.mapping = T.EquirectangularReflectionMapping;
    var pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(tex).texture;
    pmrem.dispose();
    tex.dispose();
  })();

  /* ---------- 星场（固定种子，避免每次刷新变化） ---------- */
  function makeStars() {
    var S = C.scene;
    var seed = 20261211;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    var pos = [], col = [];
    for (var i = 0; i < S.stars; i++) {
      var u = rnd() * 2 - 1;
      var th = rnd() * Math.PI * 2;
      var r = S.starInner + rnd() * (S.starOuter - S.starInner);
      var s = Math.sqrt(1 - u * u);
      pos.push(r * s * Math.cos(th), r * u, r * s * Math.sin(th));
      var t = 0.65 + rnd() * 0.35;
      var warm = rnd() > 0.88;
      col.push(t, t * (warm ? 0.92 : 0.97), warm ? t * 0.82 : t);
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    var mat = new T.PointsMaterial({
      size: S.starSize, vertexColors: true, sizeAttenuation: false,
      transparent: true, opacity: 0.9, depthWrite: false
    });
    var stars = new T.Points(geo, mat);
    scene.add(stars);
    return stars;
  }
  var stars = makeStars();

  /* ---------- 远景行星与光环 ---------- */
  (function makePlanet() {
    var p = C.scene.planet;
    if (!p.enabled) return;
    var planet = new T.Mesh(
      new T.SphereGeometry(p.radius, 48, 32),
      new T.MeshStandardMaterial({ color: p.color, roughness: 1, emissive: 0x050d18, emissiveIntensity: 0.8 })
    );
    planet.position.fromArray(p.pos);
    scene.add(planet);

    // 大气辉光：略大的背面球 + 加法混合
    var halo = new T.Mesh(
      new T.SphereGeometry(p.radius * 1.06, 32, 24),
      new T.MeshBasicMaterial({
        color: p.atmosphere, transparent: true, opacity: 0.13,
        side: T.BackSide, blending: T.AdditiveBlending, depthWrite: false
      })
    );
    halo.position.copy(planet.position);
    scene.add(halo);

    if (p.ring) {
      var ring = new T.Mesh(
        new T.RingGeometry(p.radius * p.ringInner, p.radius * p.ringOuter, 96),
        new T.MeshBasicMaterial({
          color: p.atmosphere, transparent: true, opacity: 0.22,
          side: T.DoubleSide, depthWrite: false
        })
      );
      ring.rotation.x = -Math.PI / 2.6;
      ring.position.copy(planet.position);
      scene.add(ring);
    }
  })();

  /* ---------- 舰船 ---------- */
  var built = B.buildShip({ tintEmissive: 0.75, metalness: 0.42, roughness: 0.5, heat: 0.45 });
  scene.add(built.group);

  /* ---------- 相机控制 ---------- */
  var controls = OrbitKit.create(camera, renderer.domElement, {
    minRadius: 180,
    maxRadius: 2200,
    damping: 0.14
  });

  /* ---------- HUD 交互 ---------- */
  function bindUI() {
    var viewBtns = Array.prototype.slice.call(document.querySelectorAll('.view-btn'));
    var statusView = document.getElementById('status-view');
    var partList = document.getElementById('part-list');
    var partCount = document.getElementById('part-count');
    var statusParts = document.getElementById('status-parts');
    var btnAuto = document.getElementById('btn-auto');
    var btnReset = document.getElementById('btn-reset');
    var checks = [];

    viewBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.getAttribute('data-view');
        controls.setView(name);
        viewBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        statusView.textContent = '视角：' + (OrbitKit.VIEWS[name] ? OrbitKit.VIEWS[name].label : name);
      });
    });

    // 部件开关按注册表生成，新增部件后会自动出现在 HUD 中
    B.PARTS.forEach(function (p) {
      var label = document.createElement('label');
      label.className = 'part-item';
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = true;
      input.setAttribute('data-part', p.key);
      var box = document.createElement('span');
      box.className = 'part-box';
      var text = document.createElement('span');
      text.textContent = p.label;
      label.appendChild(input);
      label.appendChild(box);
      label.appendChild(text);
      partList.appendChild(label);
      checks.push({ input: input, key: p.key });

      input.addEventListener('change', function () {
        var grp = built.parts[p.key];
        if (grp) grp.visible = input.checked;
        updatePartCount();
      });
    });

    function updatePartCount() {
      var on = checks.filter(function (c) { return c.input.checked; }).length;
      partCount.textContent = on + '/' + checks.length;
      statusParts.textContent = '部件：' + on + ' / ' + checks.length + ' 显示';
    }

    btnAuto.addEventListener('click', function () {
      var on = !controls.isAutoRotate();
      controls.setAutoRotate(on);
      btnAuto.classList.toggle('is-on', on);
    });

    // 热辐射强度滑块
    var heatRange = document.getElementById('heat-range');
    var heatVal = document.getElementById('heat-val');
    if (heatRange) {
      heatRange.addEventListener('input', function () {
        var v = (+heatRange.value) / 100;
        heatVal.textContent = Math.round(v * 100) + '%';
        if (built.heatUniform) built.heatUniform.value = v;
      });
    }

    btnReset.addEventListener('click', function () {
      controls.reset();
      controls.setAutoRotate(false);
      btnAuto.classList.remove('is-on');
      viewBtns.forEach(function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-view') === 'free');
      });
      statusView.textContent = '视角：自由';
      checks.forEach(function (c) {
        c.input.checked = true;
        var grp = built.parts[c.key];
        if (grp) grp.visible = true;
      });
      updatePartCount();
    });

    updatePartCount();
  }
  bindUI();

  /* ---------- 自适应与渲染循环 ---------- */
  function resize() {
    var w = global.innerWidth, h = global.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  global.addEventListener('resize', resize);
  resize();

  var clock = new T.Clock();
  function loop() {
    global.requestAnimationFrame(loop);
    var dt = Math.min(clock.getDelta(), 0.05);
    controls.update(dt);
    stars.rotation.y += dt * 0.002; // 星场极缓慢自转，增加深空氛围
    renderer.render(scene, camera);
  }
  loop();

  global.SHIP_VIEWER = {
    scene: scene, camera: camera, renderer: renderer,
    controls: controls, ship: built, config: C
  };
})(window);
