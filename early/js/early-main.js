/* 草创纪元舰船展：场景 / 灯光 / 星场 / 舰种切换 / 轨道相机 / HUD 绑定。
   表现层只读取 EarlyShipBuilder 生成的几何，不修改模型内部。 */
(function (global) {
  'use strict';

  var T = global.THREE;
  var B = global.EarlyShipBuilder;
  var OrbitKit = global.OrbitKit;

  var canvas = document.getElementById('view');
  var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
  if ('outputColorSpace' in renderer && T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;
  else if ('outputEncoding' in renderer && T.sRGBEncoding) renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.35;

  var scene = new T.Scene();
  scene.background = new T.Color(0x0a0d10);
  scene.fog = new T.FogExp2(0x0a0d10, 0.00012);

  var camera = new T.PerspectiveCamera(45, 1, 0.5, 4000);

  /* 灯光：暖色主光（早期恒星）+ 冷色轮廓光 + 环境 */
  scene.add(new T.HemisphereLight(0x8a7a66, 0x0a0c0e, 1.15));
  var key = new T.DirectionalLight(0xffe2b8, 3.2);
  key.position.set(140, 190, 120);
  scene.add(key);
  var rim = new T.DirectionalLight(0x6a90b8, 1.05);
  rim.position.set(-130, 60, -150);
  scene.add(rim);
  var fill = new T.DirectionalLight(0xffa06a, 0.5);
  fill.position.set(-80, -60, 90);
  scene.add(fill);

  /* 程序化环境贴图：让金属不发黑 */
  (function makeEnv() {
    var cv = document.createElement('canvas');
    cv.width = 512; cv.height = 256;
    var ctx = cv.getContext('2d');
    var grd = ctx.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#4a4034');
    grd.addColorStop(0.5, '#1a1d20');
    grd.addColorStop(1, '#080a0c');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, 512, 256);
    var sun = ctx.createRadialGradient(340, 70, 0, 340, 70, 120);
    sun.addColorStop(0, 'rgba(255,226,184,1)');
    sun.addColorStop(0.3, 'rgba(255,170,110,0.5)');
    sun.addColorStop(1, 'rgba(255,150,90,0)');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, 512, 256);
    var tex = new T.CanvasTexture(cv);
    tex.mapping = T.EquirectangularReflectionMapping;
    var pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(tex).texture;
    pmrem.dispose(); tex.dispose();
  })();

  /* 星场（固定种子） */
  (function makeStars() {
    var seed = 21890321;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    var pos = [], col = [], N = 1400;
    for (var i = 0; i < N; i++) {
      var u = rnd() * 2 - 1, th = rnd() * Math.PI * 2;
      var r = 1400 + rnd() * 1800;
      var s = Math.sqrt(1 - u * u);
      pos.push(r * s * Math.cos(th), r * u, r * s * Math.sin(th));
      var t = 0.55 + rnd() * 0.4, warm = rnd() > 0.85;
      col.push(t, t * (warm ? 0.9 : 0.96), warm ? t * 0.78 : t);
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    var stars = new T.Points(geo, new T.PointsMaterial({
      size: 2.2, vertexColors: true, sizeAttenuation: false,
      transparent: true, opacity: 0.85, depthWrite: false
    }));
    scene.add(stars);
    global.__stars = stars;
  })();

  /* 远景行星：一颗荒芜的铁矿小行星背景（缩小、移远、压暗，只作氛围不抢镜） */
  (function makePlanet() {
    var planet = new T.Mesh(
      new T.SphereGeometry(150, 40, 28),
      new T.MeshStandardMaterial({ color: 0x4a392c, roughness: 1, emissive: 0x0a0604, emissiveIntensity: 0.4, flatShading: true })
    );
    planet.position.set(-1500, -520, -2200);
    scene.add(planet);
    var halo = new T.Mesh(
      new T.SphereGeometry(158, 32, 24),
      new T.MeshBasicMaterial({ color: 0xd98a52, transparent: true, opacity: 0.05, side: T.BackSide, blending: T.AdditiveBlending, depthWrite: false })
    );
    halo.position.copy(planet.position);
    scene.add(halo);
  })();

  /* ---------- 舰船实例管理 ---------- */
  var current = null;
  var shipGroup = new T.Group();
  scene.add(shipGroup);

  function loadShip(key) {
    if (current) {
      shipGroup.remove(current);
      current.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
      current = null;
    }
    var built = B.build(key);
    current = built;
    // 按包围盒归一化显示尺寸：不同吨位的舰在画面里大小一致，切换时观感稳定
    var box3 = new T.Box3().setFromObject(current);
    var size = new T.Vector3(); box3.getSize(size);
    var longest = Math.max(size.x, size.y, size.z) || 1;
    var targetSpan = 250;                       // 目标最长边（场景单位）
    var k = targetSpan / longest;
    current.scale.setScalar(k);
    // 让舰船几何中心对齐到原点（模型原点不一定在包围盒中心）
    var ctr = new T.Vector3(); box3.getCenter(ctr);
    current.position.set(-ctr.x * k, -ctr.y * k, -ctr.z * k);
    shipGroup.add(current);
    updateHud(key, current.userData.meta);
  }

  /* ---------- 相机控制 ---------- */
  // 本页专用视角距离（早期舰更小，拉近才能看清细节）——只改内存中的 VIEWS，不改共享源文件
  Object.keys(OrbitKit.VIEWS).forEach(function (k) {
    OrbitKit.VIEWS[k].radius = Math.round(OrbitKit.VIEWS[k].radius * 0.62);
  });
  var controls = OrbitKit.create(camera, renderer.domElement, {
    minRadius: 90, maxRadius: 900, damping: 0.14,
    autoSpeed: 0.09
  });

  /* ---------- HUD ---------- */
  var el = {
    name: document.getElementById('ship-name'),
    code: document.getElementById('ship-code'),
    era: document.getElementById('ship-era'),
    role: document.getElementById('ship-role'),
    desc: document.getElementById('ship-desc'),
    stats: document.getElementById('ship-stats'),
    tabs: document.getElementById('ship-tabs'),
    counter: document.getElementById('counter'),
    view: document.getElementById('status-view')
  };

  function updateHud(key, meta) {
    if (!meta || !el.name) return;
    el.name.textContent = meta.name;
    el.code.textContent = meta.code;
    el.era.textContent = meta.era;
    el.role.textContent = meta.role;
    el.desc.textContent = meta.desc;
    el.stats.innerHTML = meta.stats.map(function (s) {
      return '<div class="stat"><span>' + s[0] + '</span><b>' + s[1] + '</b></div>';
    }).join('');
    if (el.tabs) {
      Array.prototype.forEach.call(el.tabs.querySelectorAll('.tab'), function (t) {
        t.classList.toggle('is-active', t.getAttribute('data-ship') === key);
      });
    }
    var idx = B.list.indexOf(key) + 1;
    if (el.counter) el.counter.textContent = String(idx).padStart(2, '0') + ' / ' + String(B.list.length).padStart(2, '0');
  }

  function bindUI() {
    if (el.tabs) {
      el.tabs.addEventListener('click', function (e) {
        var tab = e.target.closest('.tab');
        if (tab) loadShip(tab.getAttribute('data-ship'));
      });
    }
    var viewBtns = Array.prototype.slice.call(document.querySelectorAll('.view-btn'));
    viewBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.getAttribute('data-view');
        controls.setView(name);
        viewBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        if (el.view) el.view.textContent = '视角：' + (OrbitKit.VIEWS[name] ? OrbitKit.VIEWS[name].label : name);
      });
    });
    var btnAuto = document.getElementById('btn-auto');
    if (btnAuto) btnAuto.addEventListener('click', function () {
      var on = !controls.isAutoRotate();
      controls.setAutoRotate(on);
      btnAuto.classList.toggle('is-on', on);
    });
    var btnReset = document.getElementById('btn-reset');
    if (btnReset) btnReset.addEventListener('click', function () {
      controls.reset();
      controls.setAutoRotate(false);
      if (btnAuto) btnAuto.classList.remove('is-on');
      viewBtns.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-view') === 'free'); });
      if (el.view) el.view.textContent = '视角：自由';
    });
    // 左右方向键切换舰船
    document.addEventListener('keydown', function (e) {
      var i = B.list.indexOf(current ? current.userData.key : B.list[0]);
      var curKey = current && current.userData.key;
      var idx = B.list.indexOf(curKey);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        idx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + B.list.length) % B.list.length;
        loadShip(B.list[idx]);
      }
    });
  }

  // 记录当前舰 key 到 userData
  var origLoad = loadShip;
  loadShip = function (key) {
    origLoad(key);
    if (current) current.userData.key = key;
  };

  loadShip(B.list[0]);
  bindUI();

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
    if (global.__stars) global.__stars.rotation.y += dt * 0.0018;
    renderer.render(scene, camera);
  }
  loop();

  global.EARLY_VIEWER = { scene: scene, camera: camera, renderer: renderer, controls: controls, loadShip: loadShip };
})(window);
