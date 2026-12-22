/* 深空舰船构建：照参考作品「舰队交战演示」的造型语言重建，纯代码几何，无外部模型/贴图。
   结构：多边形放样舰体 + 装甲环箍 + 散热瓦/管线 + 4 片辐射散热翼 +
         环状引擎组 + 外露主炮塔 + 近防炮 + RCS 姿控喷口 + 导航灯。
   没有甲板 / 舰桥 / 桅杆 / 货舱——那是水面舰船的语言。
   每个部件是独立 build 函数并注册到 PARTS；新增部件只需写一个函数并注册。
   坐标约定：X 为舰长方向（+X 舰艏 / -X 舰艉），Y 向上，Z 为舰宽。 */
(function (global) {
  'use strict';

  var T = global.THREE;
  var C = global.SHIP;

  // 运行时可变状态：配色可被 opts.palette 覆盖（主推演用于区分红蓝阵营）
  var P = C.palette;
  var engineLightsOn = true;
  var lineDetailOn = true;
  var tintEmissive = 0;
  var matMetalness = null;
  var matRoughness = null;
  var hullSegments = null;     // 截面边数覆盖（红方 8 棱 / 蓝方 16 棱）
  var currentHeat = 0;         // 当前热辐射强度（0..1），由 buildShip 传入
  var currentDamage = 0;       // 当前战损比例（0..1），受损区域局部烧红

  function color(hex) { return new T.Color(hex); }
  function segs() { return hullSegments || C.hull.segments; }
  function ang0() { return Math.PI / segs(); } // 让截面有一段平面朝上

  // 材质缓存：同色同参复用实例，便于按材质合并几何
  var matCache = new Map();

  function paint(hex, extra) {
    var key = hex + '|' + (extra ? JSON.stringify(extra) : '') + '|' + tintEmissive + '|' + matMetalness + '|' + matRoughness;
    var cached = matCache.get(key);
    if (cached) return cached;
    var o = {
      color: hex,
      metalness: matMetalness != null ? matMetalness : C.material.metalness,
      roughness: matRoughness != null ? matRoughness : C.material.roughness,
      flatShading: C.material.flatShading
    };
    if (tintEmissive > 0) o.emissive = new T.Color(hex).multiplyScalar(tintEmissive * 0.35);
    if (extra) for (var k in extra) o[k] = extra[k];
    var m = new T.MeshStandardMaterial(o);
    matCache.set(key, m);
    return m;
  }

  // 纯发光材质（灯带 / 喷口 / 尾焰），带缓存
  var basicCache = new Map();
  function glowPaint(hex, opacity, additive) {
    var key = hex + '|' + opacity + '|' + (additive ? 1 : 0);
    var cached = basicCache.get(key);
    if (cached) return cached;
    var o = { color: hex };
    if (opacity != null) { o.transparent = true; o.opacity = opacity; }
    if (additive) { o.blending = T.AdditiveBlending; o.depthWrite = false; o.side = T.DoubleSide; }
    var m = new T.MeshBasicMaterial(o);
    basicCache.set(key, m);
    return m;
  }

  function box(parent, w, h, d, x, y, z, material) {
    var m = new T.Mesh(new T.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function line(parent, pts, hex, opacity) {
    if (!lineDetailOn) return;
    var m = new T.LineBasicMaterial({ color: hex, transparent: true, opacity: opacity });
    parent.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), m));
  }

  // 沿 X 轴的圆柱（炮管 / 管线 / 喷口）
  function alongX(parent, rTop, rBottom, len, radial, x, y, z, material, open) {
    var g = new T.CylinderGeometry(rTop, rBottom, len, radial, 1, !!open);
    g.rotateZ(-Math.PI / 2); // +Y → +X
    var m = new T.Mesh(g, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  // 确定性伪随机，用于装甲块尺寸与明暗抖动
  function hash(n) {
    var s = Math.sin(n * 12.9898) * 43758.5453;
    return s - Math.floor(s);
  }

  /* 热分布纹理：沿舰长的一维渐变，舰艉与引擎段最热，中段温热，舰艏最冷。
     u=0 对应舰艉（x=-length/2），u=1 对应舰艏。 */
  var heatTex = null;
  function getHeatTexture() {
    if (heatTex) return heatTex;
    if (typeof document === 'undefined') return null;
    var cv = document.createElement('canvas');
    cv.width = 256; cv.height = 4;
    var ctx = cv.getContext('2d');
    var grd = ctx.createLinearGradient(0, 0, 256, 0);
    grd.addColorStop(0.00, '#ffffff');
    grd.addColorStop(0.04, '#d8d8d8');
    grd.addColorStop(0.10, '#5a5a5a');
    grd.addColorStop(0.18, '#262626');
    grd.addColorStop(0.30, '#151515');
    grd.addColorStop(0.60, '#0c0c0c');
    grd.addColorStop(1.00, '#080808');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 256, 4);
    // 引擎舱与反应堆的局部热斑（集中在舰艉末端）
    for (var i = 0; i < 3; i++) {
      var x = 5 + i * 11;
      var g2 = ctx.createRadialGradient(x, 2, 0, x, 2, 18);
      g2.addColorStop(0, 'rgba(255,255,255,0.55)');
      g2.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(x - 18, 0, 36, 4);
    }
    heatTex = new T.CanvasTexture(cv);
    heatTex.wrapS = heatTex.wrapT = T.ClampToEdgeWrapping;
    return heatTex;
  }

  /* 热辐射材质：在 MeshStandardMaterial 上注入沿舰长的热发光。
     顶点传局部坐标，片元按长度采样热图，叠加到 totalEmissiveRadiance。 */
  function makeHeatMaterial(params, heatStore, hullLen) {
    var mat = new T.MeshStandardMaterial(params);
    var heatUniform = { value: heatStore.heat || 0 };
    var gainUniform = { value: 1.0 };
    var damageUniform = { value: heatStore.damage || 0 };
    heatStore.uniform = heatUniform;
    heatStore.damageUniform = damageUniform;
    mat.userData.heatUniform = heatUniform;
    mat.userData.damageUniform = damageUniform;
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uHeat = heatUniform;
      shader.uniforms.uHeatGain = gainUniform;
      shader.uniforms.uDamage = damageUniform;
      shader.uniforms.uHeatMap = { value: getHeatTexture() };
      shader.uniforms.uHullLen = { value: hullLen };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHeatPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeatPos = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', [
          '#include <common>',
          'varying vec3 vHeatPos;',
          'uniform sampler2D uHeatMap;',
          'uniform float uHeat;',
          'uniform float uHeatGain;',
          'uniform float uDamage;',
          'uniform float uHullLen;'
        ].join('\n'))
        .replace('#include <emissivemap_fragment>', [
          '#include <emissivemap_fragment>',
          'float hU = clamp(vHeatPos.x / uHullLen + 0.5, 0.0, 1.0);',
          'float heatMask = texture2D(uHeatMap, vec2(hU, 0.5)).r;',
          'heatMask = pow(heatMask, 1.8);',
          'vec3 heatCol = mix(vec3(0.32, 0.05, 0.012), vec3(1.0, 0.30, 0.06), heatMask);',
          'heatCol = mix(heatCol, vec3(1.0, 0.72, 0.38), pow(heatMask, 6.0));',
          'totalEmissiveRadiance += heatCol * heatMask * uHeat * uHeatGain * 0.16;',
          // 战损热斑：按局部坐标生成确定性斑块，受损越重局部越红
          'float n1 = sin(vHeatPos.x * 0.11 + vHeatPos.y * 0.17) * sin(vHeatPos.z * 0.13 + vHeatPos.x * 0.07);',
          'float spot = smoothstep(0.42, 0.96, n1);',
          'float dmgGlow = spot * uDamage;',
          'totalEmissiveRadiance += vec3(1.0, 0.16, 0.03) * dmgGlow * 0.9;'
        ].join('\n'));
    };
    mat.customProgramCacheKey = function () { return 'hull-heat-v1'; };
    return mat;
  }

  /* 程序化装甲板纹理：canvas 生成面板网格、噪点与接缝，不引入任何外部贴图。
     灰度纹理，最终颜色仍由顶点色决定，纹理只提供表面微结构。 */
  var panelTex = null;
  function getPanelTexture() {
    if (panelTex) return panelTex;
    if (typeof document === 'undefined') return null;
    var cv = document.createElement('canvas');
    cv.width = cv.height = 512;
    var ctx = cv.getContext('2d');
    var seed = 987654321;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }

    ctx.fillStyle = '#c4c9cf';
    ctx.fillRect(0, 0, 512, 512);
    // 随机面板块 + 接缝
    for (var i = 0; i < 110; i++) {
      var x = rnd() * 512, y = rnd() * 512;
      var w = 16 + rnd() * 76, h = 10 + rnd() * 44;
      var g = 150 + Math.floor(rnd() * 80);
      ctx.fillStyle = 'rgba(' + g + ',' + g + ',' + (g + 6) + ',0.55)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(36,40,46,0.6)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x, y, w, h);
    }
    // 细噪点
    for (var n = 0; n < 5200; n++) {
      var px = rnd() * 512, py = rnd() * 512;
      ctx.fillStyle = 'rgba(0,0,0,' + (rnd() * 0.09) + ')';
      ctx.fillRect(px, py, 1, 1);
    }
    // 锈迹斑
    for (var r = 0; r < 26; r++) {
      var cx = rnd() * 512, cy = rnd() * 512, rad = 3 + rnd() * 14;
      var grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      grd.addColorStop(0, 'rgba(120,58,40,0.28)');
      grd.addColorStop(1, 'rgba(120,58,40,0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    panelTex = new T.CanvasTexture(cv);
    panelTex.wrapS = panelTex.wrapT = T.RepeatWrapping;
    if ('colorSpace' in panelTex && T.SRGBColorSpace) panelTex.colorSpace = T.SRGBColorSpace;
    else if ('encoding' in panelTex && T.sRGBEncoding) panelTex.encoding = T.sRGBEncoding;
    return panelTex;
  }

  /* ---------- 舰体半径沿 X：按轮廓控制点插值，形成舱段鼓包 ---------- */
  function radiusAt(x) {
    var h = C.hull, p = h.profile;
    if (x <= p[0].x) return h.radius * p[0].k;
    var last = p[p.length - 1];
    if (x >= last.x) return h.radius * last.k;
    for (var i = 0; i < p.length - 1; i++) {
      if (x >= p[i].x && x <= p[i + 1].x) {
        var t = (x - p[i].x) / (p[i + 1].x - p[i].x);
        t = t * t * (3 - 2 * t); // smoothstep，避免轮廓出现硬折
        return h.radius * (p[i].k + (p[i + 1].k - p[i].k) * t);
      }
    }
    return h.radius;
  }

  /* ---------- 主装甲舰体：多边形放样 ---------- */
  function buildHull() {
    var g = new T.Group();
    var h = C.hull;
    var ns = segs(), rings = h.rings;
    var positions = [], colors = [], indices = [], uvs = [];
    var cHull = color(P.hull), cRust = color(P.rust), cDark = color(P.dark);
    var tmp = new T.Color();

    for (var i = 0; i < rings; i++) {
      var t = i / (rings - 1);
      var x = -h.length / 2 + t * h.length;
      var r = radiusAt(x);
      if (x > h.rustBand[0] && x < h.rustBand[1]) tmp.copy(cRust);
      else if (x < -171) tmp.copy(cDark);
      else tmp.copy(cHull);
      for (var j = 0; j < ns; j++) {
        var a = ang0() + j * Math.PI * 2 / ns;
        positions.push(x, r * Math.cos(a), r * Math.sin(a));
        uvs.push(t * 3, j / ns); // 沿舰长重复 3 次，沿周向 1 次
        // 顶点色抖动：让相邻装甲面产生明暗差，模拟瓦片拼接
        var sh = 1 + (hash(i * 31.7 + j * 17.3) - 0.5) * h.shadeJitter;
        colors.push(tmp.r * sh, tmp.g * sh, tmp.b * sh);
      }
    }
    for (var s = 0; s < rings - 1; s++) {
      for (var p = 0; p < ns; p++) {
        var p2 = (p + 1) % ns;
        var a0 = s * ns + p, b0 = s * ns + p2;
        var c0 = (s + 1) * ns + p, d0 = (s + 1) * ns + p2;
        indices.push(a0, c0, b0, b0, c0, d0);
      }
    }
    function cap(ringIdx, flip) {
      var center = positions.length / 3;
      var tt = ringIdx / (rings - 1);
      positions.push(-h.length / 2 + tt * h.length, 0, 0);
      colors.push(cDark.r, cDark.g, cDark.b);
      uvs.push(0.5, 0.5);
      var base = ringIdx * ns;
      for (var q = 0; q < ns; q++) {
        var q2 = (q + 1) % ns;
        if (flip) indices.push(center, base + q2, base + q);
        else indices.push(center, base + q, base + q2);
      }
    }
    cap(0, true);
    cap(rings - 1, false);

    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    var hullParams = {
      vertexColors: true,
      metalness: matMetalness != null ? matMetalness : C.material.metalness,
      roughness: 0.5,
      flatShading: true
    };
    var tex = getPanelTexture();
    if (tex) hullParams.map = tex;
    var heatStore = { heat: currentHeat, damage: currentDamage };
    g.userData.heatStore = heatStore;
    var mesh = new T.Mesh(geo, makeHeatMaterial(hullParams, heatStore, h.length));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);

    // 装甲缝：每隔若干环勾一圈截面轮廓
    for (var k = h.plateEvery; k < rings - 1; k += h.plateEvery) {
      var kt = k / (rings - 1);
      var kx = -h.length / 2 + kt * h.length;
      var kr = radiusAt(kx) * 1.003;
      var pts = [];
      for (var q = 0; q < ns; q++) {
        var ka = ang0() + q * Math.PI * 2 / ns;
        pts.push(new T.Vector3(kx, kr * Math.cos(ka), kr * Math.sin(ka)));
      }
      pts.push(pts[0].clone());
      line(g, pts, P.black, 0.55);
    }
    return g;
  }

  /* ---------- 装甲环箍 ---------- */
  function buildBands() {
    var g = new T.Group();
    var mat = paint(P.ti);
    C.bands.xs.forEach(function (x) {
      var r = radiusAt(x) + C.bands.grow;
      alongX(g, r, r, C.bands.width, segs() * 2, x, 0, 0, mat, true);
    });
    return g;
  }

  /* ---------- 表面细节：装甲块环列 + 大模块 + 天线 + 传感器 + 管线 ---------- */
  function buildSurface() {
    var g = new T.Group();
    var S = C.surface;
    var ns = segs();

    // 环列装甲块：每列绕一圈铺满，尺寸带确定性抖动
    S.rows.forEach(function (row) {
      var r = radiusAt(row.x);
      for (var j = 0; j < ns; j++) {
        var a = ang0() + j * Math.PI * 2 / ns;
        var w = row.w * (0.8 + 0.4 * hash(row.x * 0.13 + j * 2.7));
        var hh = row.h * (0.85 + 0.3 * hash(row.x * 0.07 + j * 5.1));
        var m = box(g, row.l, hh, w,
          row.x, (r + hh * 0.45) * Math.cos(a), (r + hh * 0.45) * Math.sin(a),
          paint(P[row.mat] || P.ti));
        m.rotation.x = a;
      }
    });

    // 大型装甲舱段模块
    S.modules.forEach(function (mod) {
      var r = radiusAt(mod.x), a = mod.a * Math.PI / 180;
      var m = box(g, mod.l, mod.h, mod.w,
        mod.x, (r + mod.h * 0.5) * Math.cos(a), (r + mod.h * 0.5) * Math.sin(a),
        paint(P.ti, { metalness: 0.8, roughness: 0.4 }));
      m.rotation.x = a;
      // 模块上的两道加强凸筋
      [-0.28, 0.28].forEach(function (f) {
        var rib = box(g, 1.6, mod.h + 0.5, mod.w * 0.94,
          mod.x + f * mod.l, (r + mod.h * 0.5) * Math.cos(a), (r + mod.h * 0.5) * Math.sin(a),
          paint(P.dark));
        rib.rotation.x = a;
      });
    });

    // 天线
    S.antennas.forEach(function (an) {
      var r = radiusAt(an.x), a = an.a * Math.PI / 180;
      var dir = new T.Vector3(0, Math.cos(a), Math.sin(a));
      var base = new T.Vector3(an.x, r * Math.cos(a), r * Math.sin(a));
      var ant = new T.Mesh(new T.CylinderGeometry(0.42, 0.9, an.len, 6),
        paint(P.tiLight, { metalness: 0.85, roughness: 0.3 }));
      ant.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      ant.position.copy(base).addScaledVector(dir, an.len / 2);
      g.add(ant);
      var tip = new T.Mesh(new T.SphereGeometry(0.65, 6, 5), glowPaint(P.navWhite));
      tip.position.copy(base).addScaledVector(dir, an.len);
      g.add(tip);
    });

    // 传感器贴片
    S.sensors.forEach(function (sn) {
      var r = radiusAt(sn.x), a = sn.a * Math.PI / 180;
      var dir = new T.Vector3(0, Math.cos(a), Math.sin(a));
      var base = new T.Vector3(sn.x, r * Math.cos(a), r * Math.sin(a));
      var plate = new T.Mesh(new T.CylinderGeometry(2.6, 3.0, 0.8, 12), paint(P.dark, { roughness: 0.6 }));
      plate.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      plate.position.copy(base).addScaledVector(dir, 0.4);
      g.add(plate);
      var eye = new T.Mesh(new T.CircleGeometry(1.3, 10), glowPaint(P.glow, 0.85));
      eye.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), dir);
      eye.position.copy(base).addScaledVector(dir, 0.9);
      g.add(eye);
    });

    // 纵向管线
    var pipeMat = paint(P.ti, { metalness: 0.85, roughness: 0.35 });
    var midX = (C.pipes.from + C.pipes.to) / 2;
    var len = C.pipes.to - C.pipes.from;
    C.pipes.angles.forEach(function (deg) {
      var a = deg * Math.PI / 180;
      alongX(g, C.pipes.radius, C.pipes.radius, len, 6,
        midX, C.pipes.dist * Math.cos(a), C.pipes.dist * Math.sin(a), pipeMat, true);
    });
    return g;
  }

  /* ---------- 四片辐射散热翼 ---------- */
  function buildRadiators() {
    var g = new T.Group();
    var rr = C.radiators;
    var panelMat = paint(P.ti, { metalness: 0.55, roughness: 0.62, side: T.DoubleSide });
    var frameMat = paint(P.dark, { metalness: 0.7, roughness: 0.5 });
    var glowMat = glowPaint(P.glow, rr.glow, true);
    var c0 = rr.chord0 / 2, c1 = rr.chord1 / 2;

    rr.angles.forEach(function (deg) {
      var a = deg * Math.PI / 180;
      var pivot = new T.Group();
      pivot.position.set(rr.x, 0, 0);
      pivot.rotation.x = a; // 本地 Y 轴指向径向
      g.add(pivot);

      // 梯形散热板：内缘宽、外缘窄
      var geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute([
        -c0, rr.r0, 0, c0, rr.r0, 0, c1, rr.r1, 0,
        -c0, rr.r0, 0, c1, rr.r1, 0, -c1, rr.r1, 0
      ], 3));
      geo.computeVertexNormals();
      var panel = new T.Mesh(geo, panelMat);
      panel.castShadow = true;
      pivot.add(panel);

      // 四边加强框
      function frameBar(x1, y1, x2, y2) {
        var dx = x2 - x1, dy = y2 - y1;
        var len = Math.sqrt(dx * dx + dy * dy);
        var bar = new T.Mesh(new T.BoxGeometry(len, 1.4, rr.thickness * 2), frameMat);
        bar.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0);
        bar.rotation.z = Math.atan2(dy, dx);
        pivot.add(bar);
      }
      frameBar(-c0, rr.r0, c0, rr.r0);
      frameBar(-c1, rr.r1, c1, rr.r1);
      frameBar(-c0, rr.r0, -c1, rr.r1);
      frameBar(c0, rr.r0, c1, rr.r1);

      // 横向加强筋
      rr.ribs.forEach(function (f) {
        var y = rr.r0 + (rr.r1 - rr.r0) * f;
        var chord = rr.chord0 + (rr.chord1 - rr.chord0) * f;
        var rib = new T.Mesh(new T.BoxGeometry(chord, 1.2, rr.thickness * 1.8), frameMat);
        rib.position.y = y;
        pivot.add(rib);
      });

      // 外缘冷色发光条
      var edge = new T.Mesh(new T.BoxGeometry(rr.chord1 * 0.96, 0.7, rr.thickness * 1.5), glowMat);
      edge.position.y = rr.r1;
      pivot.add(edge);
    });
    return g;
  }

  /* ---------- 尾部主推进组 ---------- */
  function buildEngine() {
    var g = new T.Group();
    var e = C.engine;
    var shroudMat = paint(P.tungsten, { metalness: 0.85, roughness: 0.35 });
    var innerMat = paint(P.black, { roughness: 0.9 });
    var ringMat = paint(P.ti, { metalness: 0.8, roughness: 0.3 });

    // 主喷口
    alongX(g, e.mainR, e.mainR * 1.08, e.mainLen, 32,
      e.x - e.mainLen / 2, 0, 0, shroudMat, true);
    alongX(g, e.mainR * 0.94, e.mainR * 0.94, e.mainLen * 1.25, 32,
      e.x - e.mainLen * 0.55, 0, 0, innerMat, true);

    // 喷口环形箍
    var torus = new T.Mesh(new T.TorusGeometry(e.torusR, e.torusTube, 10, 48), ringMat);
    torus.rotation.y = Math.PI / 2;
    torus.position.set(e.x + 1, 0, 0);
    g.add(torus);

    // 六具辅喷口，环绕布置
    for (var i = 0; i < e.ringCount; i++) {
      var a = i * Math.PI * 2 / e.ringCount;
      alongX(g, e.ringR, e.ringR * 1.1, e.mainLen * 0.9, 14,
        e.x - e.mainLen * 0.45, e.ringDist * Math.cos(a), e.ringDist * Math.sin(a),
        shroudMat, true);
    }

    // 艉部散热片组（三圈，每圈六片）
    var finMat = paint(P.ti, { metalness: 0.8, roughness: 0.4 });
    [-238, -214, -190].forEach(function (x) {
      for (var k = 0; k < 6; k++) {
        var fa = k * Math.PI / 3;
        var fin = box(g, 1.3, 1.1, 5.4, x, 9.2 * Math.cos(fa), 9.2 * Math.sin(fa), finMat);
        fin.rotation.x = fa;
      }
    });

    // 核心发光锥
    var coreGeo = new T.ConeGeometry(e.coreR, 14, 10);
    coreGeo.rotateZ(Math.PI / 2); // 锥尖朝 -X
    var core = new T.Mesh(coreGeo, glowPaint(P.engine));
    core.position.set(e.x - 9, 0, 0);
    g.add(core);

    // 尾焰
    var plumeGeo = new T.ConeGeometry(e.plumeRad, e.plumeLen, 20, 1, true);
    plumeGeo.rotateZ(Math.PI / 2);
    var plume = new T.Mesh(plumeGeo, glowPaint(P.engine, 0.22, true));
    plume.position.set(e.x - e.plumeLen / 2, 0, 0);
    g.add(plume);

    if (engineLightsOn) {
      var lamp = new T.PointLight(P.engine, 2.2, 180);
      lamp.position.set(e.x - 6, 0, 0);
      g.add(lamp);
    }
    return g;
  }

  /* ---------- 舰艏主炮塔 ---------- */
  function buildMainTurret() {
    var g = new T.Group();
    var mt = C.mainTurret;
    var r = radiusAt(mt.x);
    var pivot = new T.Group();
    pivot.position.set(mt.x, r, 0); // 坐在舰艏段顶部
    g.add(pivot);

    var base = new T.Mesh(new T.CylinderGeometry(mt.baseR, mt.baseR * 1.18, mt.baseH, 12), paint(P.tiLight));
    base.position.y = mt.baseH / 2;
    base.castShadow = true;
    pivot.add(base);

    box(pivot, mt.bodyL, mt.bodyH, mt.bodyW, 0, mt.baseH + mt.bodyH / 2, 0, paint(P.tiLight));

    var barrelMat = paint(P.tiLight, { metalness: 0.85, roughness: 0.32 });
    [-mt.gap / 2, mt.gap / 2].forEach(function (z) {
      alongX(pivot, mt.barrelR, mt.barrelR * 1.05, mt.barrelL, 12,
        mt.bodyL / 2 + mt.barrelL / 2, mt.baseH + mt.bodyH * 0.5, z, barrelMat, false);
    });
    // 光学瞄具
    var sight = new T.Mesh(new T.SphereGeometry(1.1, 10, 8), glowPaint(P.warn));
    sight.position.set(-mt.bodyL * 0.2, mt.baseH + mt.bodyH + 0.6, 0);
    pivot.add(sight);
    return g;
  }

  /* ---------- 近防炮 ---------- */
  function buildCiws() {
    var g = new T.Group();
    var cw = C.ciws;
    var bodyMat = paint(P.tiLight);
    var barrelMat = paint(P.tiLight, { metalness: 0.85, roughness: 0.32 });

    cw.units.forEach(function (u) {
      var r = radiusAt(u.x);
      var a = u.angle * Math.PI / 180;
      var pivot = new T.Group();
      pivot.position.set(u.x, r * Math.cos(a), r * Math.sin(a));
      g.add(pivot);

      var base = new T.Mesh(new T.CylinderGeometry(cw.baseR, cw.baseR * 1.2, cw.baseH, 10), bodyMat);
      base.position.y = cw.baseH / 2;
      pivot.add(base);
      box(pivot, 5.6, 3.2, 4.6, 0, cw.baseH + 1.6, 0, bodyMat);

      [-cw.gap / 2, cw.gap / 2].forEach(function (z) {
        alongX(pivot, cw.barrelR, cw.barrelR * 1.1, cw.barrelL, 8,
          3.2, cw.baseH + 1.8, z, barrelMat, false);
      });
    });
    return g;
  }

  /* ---------- RCS 姿控喷口 ---------- */
  function buildRcs() {
    var g = new T.Group();
    var rc = C.rcs;
    var mat = paint(P.dark, { metalness: 0.5, roughness: 0.7 });
    var glow = glowPaint(P.glow, 0.55);

    rc.units.forEach(function (u) {
      var dir = new T.Vector3().fromArray(u.dir).normalize();
      var pivot = new T.Group();
      pivot.position.set(u.x, u.y || 0, u.z || 0);
      pivot.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      g.add(pivot);

      // 喷口管
      var body = new T.Mesh(new T.CylinderGeometry(rc.size * 0.42, rc.size * 0.55, rc.size, 8, 1, true), mat);
      body.position.y = rc.size * 0.5;
      pivot.add(body);
      // 喷口内的发光面
      var face = new T.Mesh(new T.CircleGeometry(rc.size * 0.42, 10), glow);
      face.rotation.x = -Math.PI / 2; // 默认法线 +Z，转到 +Y
      face.position.y = rc.size;
      pivot.add(face);
    });
    return g;
  }

  /* ---------- 导航灯 ---------- */
  function buildLights() {
    var g = new T.Group();
    var L = C.lights;
    L.units.forEach(function (u) {
      var hex = P[u.c] || P.navWhite;
      var lamp = new T.Mesh(new T.BoxGeometry(L.size, L.size, L.size), glowPaint(hex));
      var y = u.y != null ? u.y : 0;
      var z = u.z != null ? u.z : 0;
      lamp.position.set(u.x, y, z);
      g.add(lamp);
    });
    return g;
  }

  /* ---------- 部件注册表 ---------- */
  var PARTS = [
    { key: 'hull', label: '装甲舰体', build: buildHull },
    { key: 'bands', label: '装甲环箍', build: buildBands },
    { key: 'tiles', label: '装甲块与管线', build: buildSurface },
    { key: 'radiators', label: '辐射散热翼', build: buildRadiators },
    { key: 'engine', label: '主推进组', build: buildEngine },
    { key: 'mainTurret', label: '主炮塔', build: buildMainTurret },
    { key: 'ciws', label: '近防炮', build: buildCiws },
    { key: 'rcs', label: '姿控喷口', build: buildRcs },
    { key: 'lights', label: '导航灯', build: buildLights }
  ];

  /* 按材质把静态网格合并为单一几何：draw call 从上百降到十几个。
     代价是失去按部件单独开关的能力，仅用于同屏多舰的场合。 */
  function mergeStatic(root) {
    root.updateMatrixWorld(true);
    var invRoot = new T.Matrix4().copy(root.matrixWorld).invert();
    var byMat = new Map(), groups = [];
    root.traverse(function (o) {
      if (!o.isMesh || o.isSprite) return;
      var list = byMat.get(o.material);
      if (!list) { list = []; byMat.set(o.material, list); groups.push({ mat: o.material, list: list }); }
      list.push(o);
    });
    groups.forEach(function (grp) {
      if (grp.list.length < 2) return;
      var geos = grp.list.map(function (m) {
        var geo = m.geometry.clone();
        geo.applyMatrix4(new T.Matrix4().copy(invRoot).multiply(m.matrixWorld));
        return geo;
      });
      var useColor = geos.every(function (x) { return !!x.attributes.color; });
      var useUV = geos.every(function (x) { return !!x.attributes.uv; });
      var pos = [], norm = [], col = [], uvs = [], idx = [], off = 0;
      geos.forEach(function (geo) {
        var p = geo.attributes.position, n = geo.attributes.normal;
        var c = geo.attributes.color, u = geo.attributes.uv;
        for (var i = 0; i < p.count; i++) {
          pos.push(p.getX(i), p.getY(i), p.getZ(i));
          norm.push(n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0);
          if (useColor) col.push(c.getX(i), c.getY(i), c.getZ(i));
          if (useUV) uvs.push(u.getX(i), u.getY(i));
        }
        if (geo.index) {
          for (var j = 0; j < geo.index.count; j++) idx.push(geo.index.getX(j) + off);
        } else {
          for (var k = 0; k < p.count; k++) idx.push(k + off);
        }
        off += p.count;
        geo.dispose();
      });
      var merged = new T.BufferGeometry();
      merged.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      merged.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
      if (useColor) merged.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      if (useUV) merged.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
      merged.setIndex(idx);
      merged.computeBoundingSphere();
      var mesh = new T.Mesh(merged, grp.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grp.list.forEach(function (m) { if (m.parent) m.parent.remove(m); });
      root.add(mesh);
    });
  }

  // 形态预设：按舰级裁剪部件，控制同屏对象数量
  var VARIANTS = {
    capital: ['hull', 'bands', 'tiles', 'radiators', 'engine', 'mainTurret', 'ciws', 'rcs', 'lights'],
    escort: ['hull', 'bands', 'tiles', 'radiators', 'engine', 'mainTurret', 'ciws', 'lights'],
    drone: ['hull', 'engine', 'rcs'],
    transport: ['hull', 'bands', 'engine', 'rcs', 'lights']
  };

  /* 构建整舰。
     opts.visible       各 key 是否显示
     opts.variant       capital | escort | drone | transport
     opts.palette       配色覆盖（阵营涂装）
     opts.scale         整体缩放
     opts.segments      舰体截面边数（8 / 16）
     opts.engineLights  是否带引擎点光源
     opts.detail        是否绘制装甲缝等线框细节
     opts.merge         是否按材质合并静态几何
     opts.tintEmissive  按底色生成自发光强度
     opts.metalness / opts.roughness  材质覆盖
     返回 { group, parts }。 */
  function buildShip(opts) {
    opts = opts || {};
    var visible = opts.visible || {};
    var allow = opts.variant && VARIANTS[opts.variant] ? VARIANTS[opts.variant] : null;
    P = opts.palette ? Object.assign({}, C.palette, opts.palette) : C.palette;
    engineLightsOn = opts.engineLights !== false;
    lineDetailOn = opts.detail !== false;
    tintEmissive = opts.tintEmissive || 0;
    matMetalness = opts.metalness != null ? opts.metalness : null;
    matRoughness = opts.roughness != null ? opts.roughness : null;
    hullSegments = opts.segments || null;
    currentHeat = opts.heat || 0;
    currentDamage = opts.damage || 0;

    var root = new T.Group();
    var parts = {};
    PARTS.forEach(function (p) {
      if (visible[p.key] === false) return;
      if (allow && allow.indexOf(p.key) < 0) return;
      var grp = p.build();
      grp.name = p.key;
      root.add(grp);
      parts[p.key] = grp;
      if (grp.userData.heatStore && grp.userData.heatStore.uniform) {
        root.userData.heatUniform = grp.userData.heatStore.uniform;
        root.userData.damageUniform = grp.userData.heatStore.damageUniform;
      }
    });
    if (opts.scale) root.scale.setScalar(opts.scale);
    if (opts.merge) mergeStatic(root);
    return {
      group: root, parts: parts,
      heatUniform: root.userData.heatUniform,
      damageUniform: root.userData.damageUniform
    };
  }

  global.ShipBuilder = { buildShip: buildShip, PARTS: PARTS };
})(window);
