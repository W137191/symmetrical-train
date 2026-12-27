/* 硬科幻深空舰船建模 v2：纯代码几何，无外部模型 / 贴图 / 字体。
 * 设计语言：倒角棱面放样舰体 + 分层装甲脊 + 桁架式辐射散热阵列 +
 *           环状聚变引擎 + 外露炮塔与近防炮 + RCS 姿控喷口 + 导航灯。
 * 每个舰级由 FORMS 提供独立截面轮廓与部件参数，杜绝「一根圆筒插四块板」的雷同感。
 * 坐标约定：X 为舰长方向（+X 舰艏 / -X 舰艉），Y 向上，Z 为舰宽。
 * 对外接口保持不变：buildShip(opts) → { group, parts, heatUniform, damageUniform }。 */
(function (global) {
  'use strict';

  var T = global.THREE;
  var C = global.SHIP;

  var P = C.palette;
  var engineLightsOn = true;
  var lineDetailOn = true;
  var tintEmissive = 0;
  var matMetalness = null;
  var matRoughness = null;
  var hullSegments = null;
  var currentHeat = 0;
  var currentDamage = 0;
  var currentForm = null;
  var currentNozzleConfig = null;

  function color(hex) { return new T.Color(hex); }
  function segs() { return hullSegments || C.hull.segments; }
  function form() { return currentForm || FORMS.capital; }
  function hash(n) { var s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); }
  function spow(v, p) { return (v < 0 ? -1 : 1) * Math.pow(Math.abs(v), p); }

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
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function line(parent, pts, hex, opacity) {
    if (!lineDetailOn) return;
    var m = new T.LineBasicMaterial({ color: hex, transparent: true, opacity: opacity });
    parent.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), m));
  }

  function alongX(parent, rTop, rBottom, len, radial, x, y, z, material, open) {
    var g = new T.CylinderGeometry(rTop, rBottom, len, radial, 1, !!open);
    g.rotateZ(-Math.PI / 2); // +Y → +X
    var m = new T.Mesh(g, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  /* 沿任意两点拉一根方梁（散热翼桁架 / 外露支架） */
  function strut(parent, a, b, w, mat) {
    var dir = new T.Vector3().subVectors(b, a);
    var len = dir.length();
    if (len < 0.01) return;
    var m = new T.Mesh(new T.BoxGeometry(len, w, w), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), dir.normalize());
    m.castShadow = true;
    parent.add(m);
  }

  /* ---------- 热分布纹理：舰艉最热、舰艏最冷 ---------- */
  var heatTex = null;
  function getHeatTexture() {
    if (heatTex) return heatTex;
    if (typeof document === 'undefined') return null;
    var cv = document.createElement('canvas');
    cv.width = 256; cv.height = 4;
    var ctx = cv.getContext('2d');
    var grd = ctx.createLinearGradient(0, 0, 256, 0);
    grd.addColorStop(0.00, '#ffffff'); grd.addColorStop(0.04, '#d8d8d8');
    grd.addColorStop(0.10, '#5a5a5a'); grd.addColorStop(0.18, '#262626');
    grd.addColorStop(0.30, '#151515'); grd.addColorStop(0.60, '#0c0c0c');
    grd.addColorStop(1.00, '#080808');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, 256, 4);
    for (var i = 0; i < 3; i++) {
      var x = 5 + i * 11;
      var g2 = ctx.createRadialGradient(x, 2, 0, x, 2, 18);
      g2.addColorStop(0, 'rgba(255,255,255,0.55)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g2; ctx.fillRect(x - 18, 0, 36, 4);
    }
    heatTex = new T.CanvasTexture(cv);
    heatTex.wrapS = heatTex.wrapT = T.ClampToEdgeWrapping;
    return heatTex;
  }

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
          '#include <common>', 'varying vec3 vHeatPos;', 'uniform sampler2D uHeatMap;',
          'uniform float uHeat;', 'uniform float uHeatGain;', 'uniform float uDamage;', 'uniform float uHullLen;'
        ].join('\n'))
        .replace('#include <emissivemap_fragment>', [
          '#include <emissivemap_fragment>',
          'float hU = clamp(vHeatPos.x / uHullLen + 0.5, 0.0, 1.0);',
          'float heatMask = texture2D(uHeatMap, vec2(hU, 0.5)).r;',
          'heatMask = pow(heatMask, 1.8);',
          'vec3 heatCol = mix(vec3(0.32, 0.05, 0.012), vec3(1.0, 0.30, 0.06), heatMask);',
          'heatCol = mix(heatCol, vec3(1.0, 0.72, 0.38), pow(heatMask, 6.0));',
          'totalEmissiveRadiance += heatCol * heatMask * uHeat * uHeatGain * 0.16;',
          'float n1 = sin(vHeatPos.x * 0.11 + vHeatPos.y * 0.17) * sin(vHeatPos.z * 0.13 + vHeatPos.x * 0.07);',
          'float spot = smoothstep(0.42, 0.96, n1);',
          'totalEmissiveRadiance += vec3(1.0, 0.16, 0.03) * spot * uDamage * 0.9;'
        ].join('\n'));
    };
    mat.customProgramCacheKey = function () { return 'hull-heat-v2'; };
    return mat;
  }

  var panelTex = null;
  function getPanelTexture() {
    if (panelTex) return panelTex;
    if (typeof document === 'undefined') return null;
    var cv = document.createElement('canvas');
    cv.width = cv.height = 512;
    var ctx = cv.getContext('2d');
    var seed = 987654321;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    ctx.fillStyle = '#c4c9cf'; ctx.fillRect(0, 0, 512, 512);
    for (var i = 0; i < 110; i++) {
      var x = rnd() * 512, y = rnd() * 512, w = 16 + rnd() * 76, h = 10 + rnd() * 44;
      var g = 150 + Math.floor(rnd() * 80);
      ctx.fillStyle = 'rgba(' + g + ',' + g + ',' + (g + 6) + ',0.55)'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(36,40,46,0.6)'; ctx.lineWidth = 1.4; ctx.strokeRect(x, y, w, h);
    }
    for (var n = 0; n < 5200; n++) {
      ctx.fillStyle = 'rgba(0,0,0,' + (rnd() * 0.09) + ')';
      ctx.fillRect(rnd() * 512, rnd() * 512, 1, 1);
    }
    for (var r = 0; r < 26; r++) {
      var cx = rnd() * 512, cy = rnd() * 512, rad = 3 + rnd() * 14;
      var grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      grd.addColorStop(0, 'rgba(120,58,40,0.28)'); grd.addColorStop(1, 'rgba(120,58,40,0)');
      ctx.fillStyle = grd; ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
    panelTex = new T.CanvasTexture(cv);
    panelTex.wrapS = panelTex.wrapT = T.RepeatWrapping;
    if ('colorSpace' in panelTex && T.SRGBColorSpace) panelTex.colorSpace = T.SRGBColorSpace;
    else if ('encoding' in panelTex && T.sRGBEncoding) panelTex.encoding = T.sRGBEncoding;
    return panelTex;
  }

  /* ================= 舰级形态表：每级独立截面轮廓与部件参数 =================
     sections 项 = [x, 半高 ry, 半宽 rz, 截面形状]
     形状：'oct' 倒角八边装甲 / 'diamond' 楔形菱面 / 'hex' 六边 / 'round' 圆润 */
  var FORMS = {
    // 默认主力舰：宽肩楔艏 + 四片适度展宽的散热翼；长宽比约 5.7:1
    capital: {
      sections: [
        [-245, 11, 15, 'oct'], [-222, 18, 25, 'oct'], [-188, 26, 34, 'oct'],
        [-150, 31, 40, 'oct'], [-96, 33, 43, 'oct'], [-28, 32, 42, 'oct'],
        [42, 31, 40, 'oct'], [108, 27, 35, 'oct'], [162, 22, 29, 'oct'],
        [204, 14, 19, 'diamond'], [232, 7, 10, 'diamond'], [245, 1.4, 2, 'diamond']
      ],
      bands: [-150, -96, -28, 42, 108, 162], rustBand: [196, 210],
      spine: [{ x: -110, l: 130, w: 15, h: 5 }, { x: 70, l: 90, w: 12, h: 4 }],
      tiles: 12, pipes: 4,
      rad: { count: 4, x: -108, angles: [42, 138, 222, 318], r0: 40, r1: 84, chord0: 50, chord1: 26, fins: 7 },
      engine: { mainR: 28, ringCount: 6, ringDist: 19, torusR: 32, plumeLen: 42, plumeRad: 20 },
      turret: { x: 214, count: 2, barrelL: 44, bodyW: 11 },
      ciws: [[124, 58], [124, -58], [-72, 58], [-72, -58]]
    },
    // 长矛级：细长穿刺型（宽深比约 6.6:1），尖楔舰艏 + 中距散热翼 + 单装远程主炮
    lancer: {
      sections: [
        [-245, 10, 14, 'oct'], [-218, 16, 22, 'oct'], [-180, 22, 30, 'oct'],
        [-130, 26, 35, 'oct'], [-60, 28, 37, 'oct'], [20, 27, 36, 'oct'],
        [95, 24, 32, 'oct'], [158, 20, 26, 'oct'], [205, 13, 17, 'diamond'],
        [236, 5, 7, 'diamond'], [245, 1.2, 1.8, 'diamond']
      ],
      bands: [-130, -60, 20, 95, 158], rustBand: [198, 212],
      spine: [{ x: -90, l: 170, w: 11, h: 5 }, { x: 100, l: 80, w: 10, h: 4 }],
      tiles: 14, pipes: 4,
      rad: { count: 4, x: -128, angles: [35, 145, 215, 325], r0: 33, r1: 86, chord0: 52, chord1: 20, fins: 8 },
      engine: { mainR: 25, ringCount: 6, ringDist: 16, torusR: 29, plumeLen: 42, plumeRad: 17 },
      turret: { x: 220, count: 1, barrelL: 48, bodyW: 10 },
      ciws: [[135, 55], [135, -55], [-78, 55], [-78, -55]]
    },
    // 磐石级：宽厚重甲（宽深比约 4.5:1），鼓包舱段 + 紧凑散热阵列 + 双联重炮
    bulwark: {
      sections: [
        [-245, 15, 20, 'oct'], [-218, 22, 32, 'oct'], [-180, 30, 44, 'oct'],
        [-135, 35, 51, 'oct'], [-70, 37, 54, 'oct'], [0, 36, 53, 'oct'],
        [75, 34, 49, 'oct'], [138, 30, 42, 'oct'], [185, 24, 33, 'oct'],
        [222, 14, 19, 'diamond'], [245, 3, 4.5, 'diamond']
      ],
      bands: [-135, -70, 0, 75, 138], rustBand: [178, 192],
      spine: [{ x: -95, l: 180, w: 22, h: 7 }, { x: 90, l: 110, w: 18, h: 5 }],
      tiles: 10, pipes: 6,
      rad: { count: 4, x: -96, angles: [50, 130, 230, 310], r0: 46, r1: 88, chord0: 54, chord1: 32, fins: 6 },
      engine: { mainR: 33, ringCount: 8, ringDist: 20, torusR: 36, plumeLen: 40, plumeRad: 25 },
      turret: { x: 200, count: 2, barrelL: 42, bodyW: 14 },
      ciws: [[145, 62], [145, -62], [20, 62], [20, -62], [-90, 62], [-90, -62]]
    },
    // 剃刀级 / 护卫舰：紧凑宽体菱形（宽深比约 7.4:1）+ 双发
    escort: {
      sections: [
        [-245, 8, 11, 'hex'], [-215, 13, 19, 'hex'], [-165, 18, 27, 'hex'],
        [-100, 21, 32, 'hex'], [-20, 21, 33, 'hex'], [65, 18, 29, 'hex'],
        [135, 14, 23, 'hex'], [195, 9, 14, 'diamond'], [245, 1.4, 2, 'diamond']
      ],
      bands: [-100, -20, 65], rustBand: [170, 182],
      spine: [{ x: -40, l: 110, w: 9, h: 3 }],
      tiles: 7, pipes: 2,
      rad: { count: 2, x: -65, angles: [0, 180], r0: 30, r1: 64, chord0: 46, chord1: 16, fins: 6, swept: true },
      engine: { mainR: 18, ringCount: 4, ringDist: 12, torusR: 21, plumeLen: 32, plumeRad: 14 },
      turret: { x: 190, count: 1, barrelL: 30, bodyW: 8 },
      ciws: [[90, 70], [90, -70]]
    },
    // 剃刀级：扁平宽体护卫舰（宽深比约 7.7:1），前掠翼 + 双发
    razor: {
      sections: [
        [-245, 7, 10, 'hex'], [-210, 12, 18, 'hex'], [-150, 17, 26, 'hex'],
        [-75, 20, 32, 'hex'], [10, 19, 31, 'hex'], [90, 14, 24, 'hex'],
        [165, 9, 16, 'diamond'], [220, 4, 7, 'diamond'], [245, 1, 1.5, 'diamond']
      ],
      bands: [-75, 10, 90], rustBand: [150, 164],
      spine: [{ x: -50, l: 120, w: 8, h: 4 }],
      tiles: 8, pipes: 2,
      rad: { count: 2, x: -48, angles: [0, 180], r0: 28, r1: 62, chord0: 48, chord1: 14, fins: 6, swept: true },
      engine: { mainR: 18, ringCount: 4, ringDist: 11, torusR: 21, plumeLen: 30, plumeRad: 13 },
      turret: { x: 198, count: 1, barrelL: 32, bodyW: 8 },
      ciws: [[105, 65], [105, -65]]
    },
    // NPB-160 电子战舰：细长但具备完整舱段（宽深比约 9.1:1），相控阵与碟形天线
    ewar: {
      sections: [
        [-245, 7, 10, 'oct'], [-200, 12, 17, 'oct'], [-120, 16, 23, 'oct'],
        [-20, 18, 26, 'oct'], [90, 15, 21, 'oct'], [180, 10, 15, 'oct'], [245, 1.5, 2, 'diamond']
      ],
      bands: [-120, -20, 90], rustBand: [150, 162],
      spine: [{ x: -30, l: 140, w: 9, h: 4 }],
      tiles: 5, pipes: 2,
      rad: { count: 2, x: -100, angles: [90, 270], r0: 22, r1: 42, chord0: 34, chord1: 22, fins: 4, array: true },
      engine: { mainR: 17, ringCount: 3, ringDist: 12, torusR: 19, plumeLen: 24, plumeRad: 12 },
      turret: null,
      ciws: [[120, 0], [-40, 180]],
      dish: true
    },
    // 无人机：紧凑六面体，盾蜂带护盾环 / 刺蜂带尖艏撞角与挂架
    drone: {
      sections: [
        [-245, 5, 6, 'hex'], [-205, 9, 11, 'hex'], [-150, 11, 14, 'hex'],
        [-60, 12, 15, 'hex'], [60, 11, 14, 'hex'], [155, 8, 10, 'diamond'],
        [220, 4, 5, 'diamond'], [245, 0.8, 1, 'diamond']
      ],
      bands: [-60, 60], rustBand: [140, 152],
      spine: [], tiles: 3, pipes: 0,
      rad: { count: 2, x: -90, angles: [90, 270], r0: 12, r1: 42, chord0: 34, chord1: 18, fins: 3 },
      engine: { mainR: 10, ringCount: 2, ringDist: 8, torusR: 12, plumeLen: 22, plumeRad: 9 },
      turret: { x: 175, count: 1, barrelL: 16, bodyW: 6 },
      ciws: []
    },
    shieldbee: {
      sections: [
        [-245, 5, 6, 'hex'], [-200, 10, 12, 'hex'], [-140, 12, 16, 'hex'],
        [-40, 13, 17, 'oct'], [70, 12, 15, 'oct'], [165, 8, 10, 'diamond'],
        [230, 3, 4, 'diamond'], [245, 0.8, 1, 'diamond']
      ],
      bands: [-40, 70], rustBand: [150, 162],
      spine: [], tiles: 3, pipes: 0,
      rad: { count: 2, x: -70, angles: [0, 180], r0: 15, r1: 48, chord0: 40, chord1: 20, fins: 4 },
      engine: { mainR: 11, ringCount: 2, ringDist: 8, torusR: 13, plumeLen: 24, plumeRad: 10 },
      turret: { x: 180, count: 1, barrelL: 18, bodyW: 6 },
      ciws: [], shieldRing: true
    },
    stinger: {
      sections: [
        [-245, 4, 5, 'hex'], [-200, 8, 10, 'hex'], [-140, 10, 13, 'hex'],
        [-50, 11, 14, 'hex'], [60, 10, 13, 'diamond'], [165, 6, 8, 'diamond'],
        [225, 2.5, 3, 'diamond'], [245, 0.7, 0.9, 'diamond']
      ],
      bands: [-50, 60], rustBand: [140, 152],
      spine: [], tiles: 3, pipes: 0,
      rad: { count: 2, x: -80, angles: [90, 270], r0: 11, r1: 38, chord0: 32, chord1: 12, fins: 3, swept: true },
      engine: { mainR: 9, ringCount: 2, ringDist: 7, torusR: 11, plumeLen: 24, plumeRad: 8 },
      turret: { x: 190, count: 1, barrelL: 14, bodyW: 5 },
      ciws: [], missiles: true
    },
    // 补给艇：宽体多罐（宽深比约 6.3:1）+ 外露输油桁架
    transport: {
      sections: [
        [-245, 11, 15, 'oct'], [-210, 17, 25, 'oct'], [-160, 21, 33, 'oct'],
        [-90, 23, 38, 'oct'], [0, 23, 39, 'oct'], [90, 21, 35, 'oct'],
        [160, 16, 26, 'oct'], [215, 9, 13, 'oct'], [245, 1.5, 2.2, 'oct']
      ],
      bands: [-90, 0, 90], rustBand: [160, 172],
      spine: [{ x: -40, l: 110, w: 16, h: 4 }],
      tiles: 6, pipes: 4,
      rad: { count: 2, x: -120, angles: [90, 270], r0: 30, r1: 52, chord0: 38, chord1: 24, fins: 5 },
      engine: { mainR: 20, ringCount: 4, ringDist: 13, torusR: 24, plumeLen: 26, plumeRad: 15 },
      turret: null,
      ciws: [[80, 0]], drums: true
    }
  };

  /* 按 X 采样截面：控制点间 smoothstep 插值，形成鼓包与收束 */
  function sectionAt(f, x) {
    var s = f.sections;
    if (x <= s[0][0]) return { ry: s[0][1], rz: s[0][2], shape: s[0][3] };
    var last = s[s.length - 1];
    if (x >= last[0]) return { ry: last[1], rz: last[2], shape: last[3] };
    for (var i = 0; i < s.length - 1; i++) {
      if (x >= s[i][0] && x <= s[i + 1][0]) {
        var t = (x - s[i][0]) / (s[i + 1][0] - s[i][0]);
        t = t * t * (3 - 2 * t);
        return {
          ry: s[i][1] + (s[i + 1][1] - s[i][1]) * t,
          rz: s[i][2] + (s[i + 1][2] - s[i][2]) * t,
          shape: t < 0.5 ? s[i][3] : s[i + 1][3]
        };
      }
    }
    return { ry: last[1], rz: last[2], shape: last[3] };
  }

  function sectionPoint(a, ry, rz, shape) {
    var p = shape === 'diamond' ? 1.0 : shape === 'round' ? 1.25 : shape === 'hex' ? 0.78 : 0.56;
    return [ry * spow(Math.cos(a), p), rz * spow(Math.sin(a), p)];
  }

  /* 超椭圆截面的外法向（YZ 平面）：法线不等于径向，近防炮/挂架据此贴合装甲面 */
  function sectionNormal(a, ry, rz, shape) {
    var eps = 1e-3;
    var p0 = sectionPoint(a - eps, ry, rz, shape);
    var p1 = sectionPoint(a + eps, ry, rz, shape);
    var ny = p1[1] - p0[1], nz = -(p1[0] - p0[0]);
    var py = (p0[0] + p1[0]) * 0.5, pz = (p0[1] + p1[1]) * 0.5;
    if (ny * py + nz * pz < 0) { ny = -ny; nz = -nz; }
    var l = Math.hypot(ny, nz) || 1;
    return [ny / l, nz / l];
  }

  /* 主炮塔安装参数：由舰体在炮位处的截面与甲板坡度推导，供建模与炮口起束共用。
     基座底面压到炮位前后甲板的最低点以下，保证斜面甲板上也不悬空；
     炮塔体抬到甲板之上，保证各舰型露出高度与炮塔体量成比例、不埋入厚甲。 */
  function turretMount(f, t) {
    var sec = sectionAt(f, t.x);
    var bodyW = t.bodyW || 10, bodyL = t.bodyL || 11;
    var bodyH = bodyW * 0.42;
    var pedR = bodyW * 0.78;
    var rise = Math.max(2.2, Math.min(4.0, bodyW * 0.24)) * 0.55;
    var pedTop = sec.ry + rise;
    var minRy = Math.min(sec.ry, sectionAt(f, t.x - pedR).ry, sectionAt(f, t.x + pedR).ry);
    var pedBottom = minRy - 0.8;
    var bodyY = pedTop + bodyH * 0.5 - 0.35;
    var barrelX0 = t.x + 2 + bodyL * 0.5 - 1.2;
    return {
      x: t.x, y: bodyY, z: 0,
      pedBottom: pedBottom, pedTop: pedTop, pedH: pedTop - pedBottom, pedR: pedR,
      bodyL: bodyL, bodyH: bodyH, bodyW: bodyW,
      surfaceY: sec.ry, visibleAboveHull: bodyY + bodyH * 0.5 - sec.ry,
      barrelX0: barrelX0, tipX: barrelX0 + t.barrelL,
      gap: t.count > 1 ? bodyW * 0.28 : 0
    };
  }

  /* ---------- 主装甲舰体：超椭圆棱面放样 ---------- */
  function buildHull() {
    var g = new T.Group(), f = form(), h = C.hull;
    var ns = segs(), rings = h.rings;
    var positions = [], colors = [], indices = [], uvs = [];
    var cHull = color(P.hull), cRust = color(P.rust), cDark = color(P.dark);
    var tmp = new T.Color();

    for (var i = 0; i < rings; i++) {
      var t = i / (rings - 1);
      var x = -h.length / 2 + t * h.length;
      var sec = sectionAt(f, x);
      if (x > f.rustBand[0] && x < f.rustBand[1]) tmp.copy(cRust);
      else if (x < -195) tmp.copy(cDark);
      else tmp.copy(cHull);
      for (var j = 0; j < ns; j++) {
        var a = (j + 0.5) / ns * Math.PI * 2;
        var pt = sectionPoint(a, sec.ry, sec.rz, sec.shape);
        positions.push(x, pt[0], pt[1]);
        uvs.push(t * 3, j / ns);
        var sh = 1 + (hash(i * 31.7 + j * 17.3) - 0.5) * h.shadeJitter;
        colors.push(tmp.r * sh, tmp.g * sh, tmp.b * sh);
      }
    }
    // 绕序沿用已验证的放样索引，保证法线朝外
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
    cap(0, true); cap(rings - 1, false);

    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    var hullParams = {
      vertexColors: true,
      metalness: matMetalness != null ? matMetalness : C.material.metalness,
      roughness: 0.5, flatShading: true
    };
    var tex = getPanelTexture();
    if (tex) hullParams.map = tex;
    var heatStore = { heat: currentHeat, damage: currentDamage };
    g.userData.heatStore = heatStore;
    var mesh = new T.Mesh(geo, makeHeatMaterial(hullParams, heatStore, h.length));
    mesh.castShadow = true; mesh.receiveShadow = true;
    g.add(mesh);

    // 脊背分层装甲脊：让轮廓不再是一根光管
    var spineMat = paint(P.ti), darkMat = paint(P.dark);
    (f.spine || []).forEach(function (sp, si) {
      var sec = sectionAt(f, sp.x);
      var y = sec.ry * 0.92;
      box(g, sp.l, sp.h, sp.w, sp.x, y + sp.h * 0.4, 0, spineMat);
      box(g, sp.l * 0.72, sp.h * 0.45, sp.w * 1.25, sp.x, y + sp.h * 0.95, 0, darkMat);
      for (var k = -1; k <= 1; k++) {
        box(g, 4, sp.h * 1.1, sp.w * 0.24, sp.x + k * sp.l * 0.28, y + sp.h * 0.5, 0, paint(P.rust));
      }
      if (si === 0) line(g, [new T.Vector3(sp.x - sp.l * 0.5, y + sp.h, 0), new T.Vector3(sp.x + sp.l * 0.5, y + sp.h, 0)], P.glow, 0.35);
    });

    // 装甲缝：每隔若干环勾一圈截面轮廓
    for (var k2 = h.plateEvery; k2 < rings - 1; k2 += h.plateEvery) {
      var kx = -h.length / 2 + k2 / (rings - 1) * h.length;
      var ksec = sectionAt(f, kx);
      var pts = [];
      for (var q2 = 0; q2 < ns; q2++) {
        var ka = (q2 + 0.5) / ns * Math.PI * 2;
        var kp = sectionPoint(ka, ksec.ry * 1.006, ksec.rz * 1.006, ksec.shape);
        pts.push(new T.Vector3(kx, kp[0], kp[1]));
      }
      pts.push(pts[0].clone());
      line(g, pts, P.black, 0.5);
    }
    return g;
  }

  /* ---------- 装甲环箍：贴合超椭圆截面 ---------- */
  function buildBands() {
    var g = new T.Group(), f = form(), mat = paint(P.tiLight), dark = paint(P.dark);
    (f.bands || []).forEach(function (x) {
      var sec = sectionAt(f, x), ns = segs() * 2, pts = [];
      for (var i = 0; i < ns; i++) {
        var a = (i + 0.5) / ns * Math.PI * 2;
        var p = sectionPoint(a, sec.ry + 1.6, sec.rz + 1.6, sec.shape);
        pts.push(new T.Vector3(x, p[0], p[1]));
      }
      line(g, pts.concat([pts[0].clone()]), P.black, 0.7);
      for (var j = 0; j < 4; j++) {
        var aj = (j + 0.5) / 4 * Math.PI * 2;
        var pj = sectionPoint(aj, sec.ry * 0.98, sec.rz * 0.98, sec.shape);
        var b = box(g, 5.5, 3.2, 4.0, x, pj[0], pj[1], j % 2 ? dark : mat);
        b.rotation.x = aj;
      }
    });
    return g;
  }

  /* ---------- 表面装甲瓦 / 管线 / 传感器 / 舰级特色结构 ---------- */
  function buildSurface() {
    var g = new T.Group(), f = form();
    var matTi = paint(P.ti), matDark = paint(P.dark), matRust = paint(P.rust);
    var matLight = paint(P.tiLight), pipeMat = paint(P.ti);
    var count = f.tiles || 8;
    var x0 = -175, x1 = 165;
    for (var i = 0; i < count; i++) {
      var x = x0 + (i + 0.5) / count * (x1 - x0);
      var sec = sectionAt(f, x);
      var mat = i % 3 === 0 ? matRust : i % 3 === 1 ? matDark : matTi;
      var l = (x1 - x0) / count * (0.52 + hash(i * 7.1) * 0.22);
      for (var k = 0; k < 4; k++) {
        var a = (k + 0.5) / 4 * Math.PI * 2;
        var pt = sectionPoint(a, sec.ry * 0.94, sec.rz * 0.94, sec.shape);
        var tile = box(g, l, 2.0 + hash(i * 13 + k) * 1.2, 4.5 + hash(i * 5 + k) * 2, x, pt[0], pt[1], mat);
        tile.rotation.x = a;
      }
    }
    // 外露纵向管线
    for (var p = 0; p < (f.pipes || 0); p++) {
      var ang = (p + 0.5) / (f.pipes || 1) * Math.PI * 2;
      var pts = [];
      for (var s = 0; s <= 12; s++) {
        var px = -160 + s / 12 * 290;
        var ps = sectionAt(f, px);
        var pp = sectionPoint(ang, ps.ry * 1.03, ps.rz * 1.03, ps.shape);
        pts.push(new T.Vector3(px, pp[0], pp[1]));
      }
      for (var q = 0; q < pts.length - 1; q++) strut(g, pts[q], pts[q + 1], 1.1, pipeMat);
    }
    // 传感器与天线
    var sensorMat = glowPaint(P.glow, 0.9);
    [-130, -20, 90, 175].forEach(function (sx, idx) {
      var ss = sectionAt(f, sx);
      var a = idx % 2 ? 0.9 : -0.9;
      var sp = sectionPoint(a, ss.ry * 0.98, ss.rz * 0.98, ss.shape);
      var rod = new T.Vector3(sx, sp[0], sp[1]);
      var tip = rod.clone().add(new T.Vector3(idx % 2 ? 6 : -6, idx % 2 ? 16 : -14, 0));
      strut(g, rod, tip, 0.8, matLight);
      var bulb = new T.Mesh(new T.OctahedronGeometry(1.6, 0), sensorMat);
      bulb.position.copy(tip); g.add(bulb);
    });

    // 电子战舰：大型碟形天线
    if (f.dish) {
      var dishGeo = new T.SphereGeometry(20, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.34);
      dishGeo.rotateX(Math.PI / 2);
      var dish = new T.Mesh(dishGeo, paint(P.tiLight, { side: T.DoubleSide }));
      dish.position.set(60, 22, 0); dish.rotation.z = -0.25; g.add(dish);
      strut(g, new T.Vector3(60, 5, 0), new T.Vector3(60, 20, 0), 1.6, matDark);
      var feed = new T.Mesh(new T.SphereGeometry(2.2, 8, 6), glowPaint(P.glow));
      feed.position.set(78, 26, 0); g.add(feed);
    }
    // 补给艇：外置储罐组
    if (f.drums) {
      [-1, 1].forEach(function (sgn) {
        for (var i = 0; i < 3; i++) {
          var dx = -110 + i * 95;
          var ds = sectionAt(f, dx);
          var dy = sgn * ds.ry * 0.8, dz = sgn * ds.rz * 0.72;
          alongX(g, 10, 10, 68, 10, dx, dy, dz, i % 2 ? matTi : matRust);
          alongX(g, 11.5, 11.5, 3, 10, dx - 34, dy, dz, matDark);
          alongX(g, 11.5, 11.5, 3, 10, dx + 34, dy, dz, matDark);
        }
      });
    }
    // 刺蜂：导弹挂架（前后桁架锚定侧舷，挂弹加卡箍与弹头）
    if (f.missiles) {
      [-1, 1].forEach(function (sgn) {
        var rackZ = sgn * 20;
        box(g, 90, 2.4, 2.4, -10, 0, rackZ, matDark);
        [-52, 32].forEach(function (sx) {
          var ss = sectionAt(f, sx);
          var sp = sectionPoint(Math.PI / 2, ss.ry, ss.rz, ss.shape);
          strut(g, new T.Vector3(sx, 0, sgn * sp[1] * 0.96),
            new T.Vector3(sx + 2, 0, rackZ), 1.6, matTi);
        });
        for (var i = 0; i < 3; i++) {
          var mx = -30 + i * 30;
          alongX(g, 1.4, 1.4, 26, 6, mx, 0, rackZ, matRust);
          alongX(g, 1.7, 1.7, 1.6, 6, mx + 11, 0, rackZ, matDark);
          var tip = new T.Mesh(new T.ConeGeometry(1.4, 3.2, 6), matLight);
          tip.geometry.rotateZ(-Math.PI / 2);
          tip.position.set(mx + 14.6, 0, rackZ); g.add(tip);
        }
      });
    }
    // 盾蜂：环形护盾发生器（支杆起于舰体表面节点，不穿舰体中心）
    if (f.shieldRing) {
      var ringX = -10, ringR = 42;
      var ring = new T.Mesh(new T.TorusGeometry(ringR, 1.6, 6, 24), paint(P.tiLight));
      ring.rotation.y = Math.PI / 2; ring.position.set(ringX, 0, 0); g.add(ring);
      var rs = sectionAt(f, ringX);
      for (var j = 0; j < 4; j++) {
        var a2 = j / 4 * Math.PI * 2;
        var rp = sectionPoint(a2, rs.ry * 1.02, rs.rz * 1.02, rs.shape);
        var rn = [Math.cos(a2) * ringR, Math.sin(a2) * ringR];
        strut(g, new T.Vector3(ringX, rp[0], rp[1]), new T.Vector3(ringX, rn[0], rn[1]), 1.4, matDark);
        var node = new T.Mesh(new T.BoxGeometry(3.2, 3.2, 3.2), glowPaint(P.glow, 0.8));
        node.position.set(ringX, rn[0], rn[1]); g.add(node);
      }
    }
    return g;
  }

  /* ---------- 桁架式辐射散热阵列（取代旧平板） ---------- */
  function buildRadiators() {
    var g = new T.Group(), f = form(), r = f.rad;
    if (!r) return g;
    var frame = paint(P.ti), dark = paint(P.dark), finMat = paint(P.rust);
    var edgeMat = glowPaint(P.glow, 0.55, true);
    for (var a = 0; a < r.angles.length; a++) {
      var ang = r.angles[a] * Math.PI / 180;
      var cy = Math.cos(ang), cz = Math.sin(ang);
      var dir = new T.Vector3(0, cy, cz);
      var tan = new T.Vector3(0, -cz, cy);
      var wing = new T.Group();
      wing.position.x = r.x;
      g.add(wing);

      function pt(rad, chord) {
        var sweep = r.swept ? -(rad - r.r0) * 0.35 : 0;
        return dir.clone().multiplyScalar(rad).add(tan.clone().multiplyScalar(chord)).add(new T.Vector3(sweep, 0, 0));
      }
      // 前后主梁 + 内缘根部 + 外缘端梁
      strut(wing, pt(r.r0, -r.chord0 * 0.5), pt(r.r1, -r.chord1 * 0.5), 1.9, frame);
      strut(wing, pt(r.r0, r.chord0 * 0.5), pt(r.r1, r.chord1 * 0.5), 1.9, frame);
      strut(wing, pt(r.r0, -r.chord0 * 0.5), pt(r.r0, r.chord0 * 0.5), 2.4, dark);
      strut(wing, pt(r.r1, -r.chord1 * 0.5), pt(r.r1, r.chord1 * 0.5), 1.4, frame);
      // 散热片阵列 + 横向加强筋
      var fins = r.fins || 7;
      for (var i = 1; i <= fins; i++) {
        var t = i / (fins + 1);
        var rad = r.r0 + (r.r1 - r.r0) * t;
        var cw = (r.chord0 + (r.chord1 - r.chord0) * t) * 0.92;
        strut(wing, pt(rad, -cw * 0.5), pt(rad, cw * 0.5), i % 3 === 0 ? 1.5 : 0.85, i % 3 === 0 ? dark : finMat);
      }
      strut(wing, pt(r.r1, -r.chord1 * 0.45), pt(r.r1, r.chord1 * 0.45), 0.5, edgeMat);
      strut(wing, new T.Vector3(22, 0, 0), pt(r.r0, 0), 2.6, dark);
      strut(wing, new T.Vector3(-22, 0, 0), pt(r.r0, 0), 2.6, dark);
    }
    return g;
  }

  /* ---------- 尾部环状聚变推进组 ---------- */
  function buildEngine() {
    var g = new T.Group(), f = form(), e = f.engine;
    var tungsten = paint(P.tungsten), dark = paint(P.black), ringMat = paint(P.tiLight);
    var mainLen = e.mainLen || 4.6;
    alongX(g, e.mainR, e.mainR * 1.08, mainLen, 24, -242, 0, 0, tungsten);
    alongX(g, e.mainR * 0.92, e.mainR * 0.92, mainLen * 1.3, 24, -243.5, 0, 0, dark, true);
    var torus = new T.Mesh(new T.TorusGeometry(e.torusR, 2.4, 8, 28), ringMat);
    torus.rotation.y = Math.PI / 2; torus.position.x = -240; g.add(torus);
    for (var i = 0; i < e.ringCount; i++) {
      var a = i / e.ringCount * Math.PI * 2;
      var y = Math.cos(a) * e.ringDist, z = Math.sin(a) * e.ringDist;
      alongX(g, 3.4, 3.9, mainLen * 0.9, 12, -240, y, z, tungsten);
      alongX(g, 2.8, 2.8, 1.0, 12, -243, y, z, glowPaint(P.engine, 0.85));
      strut(g, new T.Vector3(-220, y * 0.6, z * 0.6), new T.Vector3(-239, y, z), 1.0, paint(P.ti));
    }
    var coreGeo = new T.ConeGeometry(e.mainR * 0.42, e.plumeLen * 0.55, 12);
    coreGeo.rotateZ(Math.PI / 2); // 锥尖朝 -X
    var core = new T.Mesh(coreGeo, glowPaint(P.engine, 0.82, true));
    core.position.x = -244 - e.plumeLen * 0.27; g.add(core);
    var plumeGeo = new T.ConeGeometry(e.mainR * 0.8, e.plumeLen, 12, 1, true);
    plumeGeo.rotateZ(Math.PI / 2);
    var plume = new T.Mesh(plumeGeo, glowPaint(P.engine, 0.22, true));
    plume.position.x = -244 - e.plumeLen * 0.5; g.add(plume);
    if (engineLightsOn) {
      var lamp = new T.PointLight(P.engine, 2.2, 180);
      lamp.position.set(-250, 0, 0); g.add(lamp);
    }
    return g;
  }

  /* ---------- 舰艏主炮塔：炮座锚定斜面甲板，炮塔体与炮管等比外露 ---------- */
  function buildMainTurret() {
    var g = new T.Group(), f = form(), t = f.turret;
    if (!t) return g;
    var m = turretMount(f, t);
    var baseMat = paint(P.tiLight), bodyMat = paint(P.ti), barrelMat = paint(P.dark), trimMat = paint(P.rust);
    var pedestal = new T.Mesh(new T.CylinderGeometry(m.bodyW * 0.62, m.pedR, m.pedH, 8), baseMat);
    pedestal.position.set(m.x, m.pedBottom + m.pedH * 0.5, 0); g.add(pedestal);
    box(g, m.bodyL, m.bodyH, m.bodyW * 1.1, m.x + 2, m.y, 0, bodyMat);
    box(g, m.bodyL * 0.58, m.bodyH * 0.38, m.bodyW * 0.84, m.x + 2 - m.bodyL * 0.1, m.y + m.bodyH * 0.62, 0, trimMat);
    for (var i = 0; i < t.count; i++) {
      var z = t.count > 1 ? (i === 0 ? -m.gap : m.gap) : 0;
      alongX(g, 1.35, 1.55, t.barrelL, 10, m.barrelX0 + t.barrelL * 0.5, m.y, z, barrelMat);
      alongX(g, 2.0, 2.0, 3.2, 10, m.tipX - t.barrelL * 0.15, m.y, z, baseMat);
      alongX(g, 1.65, 1.65, 0.9, 8, m.tipX - 0.45, m.y, z, glowPaint(P.glow, 0.8));
    }
    var sight = new T.Mesh(new T.SphereGeometry(1.1, 8, 6), glowPaint(P.warn));
    sight.position.set(m.x, m.y + m.bodyH * 0.5 + 1.2, 0); g.add(sight);
    return g;
  }

  /* ---------- 近防炮：基座沿截面外法向贴面，炮头/并列炮管与基座刚性连接 ---------- */
  function buildCiws() {
    var g = new T.Group(), f = form();
    var baseMat = paint(P.tiLight), bodyMat = paint(P.ti), barrelMat = paint(P.dark), trimMat = paint(P.rust);
    var up = new T.Vector3(0, 1, 0);
    (f.ciws || []).forEach(function (u) {
      var x = u[0], ang = u[1] * Math.PI / 180;
      var sec = sectionAt(f, x);
      var pt = sectionPoint(ang, sec.ry, sec.rz, sec.shape);
      var n = sectionNormal(ang, sec.ry, sec.rz, sec.shape);
      var tan = [-n[1], n[0]];
      var nVec = new T.Vector3(0, n[0], n[1]);
      var baseH = 2.6, headH = 1.8, barrelL = 13, gap = 1.1;
      // 基座底面嵌入装甲 0.65，顶面与炮头底面齐平
      var base = new T.Mesh(new T.CylinderGeometry(3.0, 3.6, baseH, 8), baseMat);
      base.position.set(x, pt[0] + n[0] * baseH * 0.25, pt[1] + n[1] * baseH * 0.25);
      base.quaternion.setFromUnitVectors(up, nVec); g.add(base);
      var hx = x + 1.2, hy = pt[0] + n[0] * (baseH * 0.75 + headH * 0.5), hz = pt[1] + n[1] * (baseH * 0.75 + headH * 0.5);
      var head = box(g, 4.2, headH, 3.4, hx, hy, hz, bodyMat);
      head.quaternion.setFromUnitVectors(up, nVec);
      [-1, 1].forEach(function (sgn) {
        var by = hy + tan[0] * sgn * gap, bz = hz + tan[1] * sgn * gap;
        var bx0 = hx + 2.1 - 0.6;
        alongX(g, 0.5, 0.62, barrelL, 6, bx0 + barrelL * 0.5, by, bz, barrelMat);
        alongX(g, 0.85, 0.85, 1.2, 6, bx0 + barrelL - 0.6, by, bz, trimMat);
      });
    });
    return g;
  }

  /* ---------- RCS 姿控喷口 ---------- */
  function buildRcs() {
    var g = new T.Group(), f = form();
    var mat = paint(P.tiLight), glow = glowPaint(P.glow, 0.7);
    [-120, 110].forEach(function (x) {
      var s = sectionAt(f, x);
      [-1, 1].forEach(function (sgn) {
        var y = sgn * s.ry * 0.98;
        box(g, 3, 1.6, 3, x, y, 0, mat);
        var face = new T.Mesh(new T.PlaneGeometry(2.2, 2.2), glow);
        face.position.set(x, y + sgn * 0.9, 0);
        face.rotation.x = sgn > 0 ? -Math.PI / 2 : Math.PI / 2;
        g.add(face);
      });
    });
    return g;
  }

  /* ---------- 环绕式姿控 / 反推喷嘴（4~6 个独立可调部件） ----------
     坐标：模型 +X 舰艏 / -X 舰艉，+Z 与 -Z 为左右舷。
     每个喷嘴以自身局部 +X 为喷口排气方向，整体不参与 mergeStatic，
     外部可通过 parts.nozzles.children[i] 或 opts.nozzleConfig 单独调整。 */
  function nozzleMounts(f) {
    var L = C.hull.length;
    var r = f.rad || { x: -100, chord0: 40, angles: [90, 270] };
    var radHalf = (r.chord0 || 40) * 0.5 + 20;
    var spans = (f.spine || []).map(function (sp) {
      return [sp.x - sp.l * 0.5 - 10, sp.x + sp.l * 0.5 + 10];
    });
    function clearSpine(x, step) {
      for (var pass = 0; pass < 8; pass++) {
        var hit = spans.some(function (a) { return x >= a[0] && x <= a[1]; });
        if (!hit) break;
        x += step;
      }
      return x;
    }
    var aftX = Math.min(-0.38 * L, r.x - radHalf - 12);
    aftX = clearSpine(aftX, -16);
    var foreX = clearSpine(0.27 * L, 16);
    var latX = 0.04 * L;
    // 散热翼若沿 ±Z 展开，侧向喷嘴避开其 X 范围
    var sideAngles = (r.angles || []).map(function (a) { return Math.abs(Math.sin(a * Math.PI / 180)); });
    if (sideAngles.some(function (v) { return v > 0.9; }) && latX > r.x - radHalf && latX < r.x + radHalf) {
      latX = r.x + radHalf + 16;
    }
    var off = 4.5;
    var small = f === FORMS.drone || f === FORMS.shieldbee || f === FORMS.stinger;
    // 前后两对沿背/腹对称外置，侧视清晰；中部一对沿左右舷对称外置，俯视清晰。
    // 局部 +X 为排气方向：前对 +X（反推制动）、后对 -X（前进助推）、侧对 ±Z（横移）。
    function mk(id, label, mount, x, sgn, dir, axis) {
      var s = sectionAt(f, x);
      var pos = axis === 'y' ? [x, sgn * (s.ry + off), 0] : [x, 0, sgn * (s.rz + off)];
      var rad = Math.max(2.6, Math.min(8.6, Math.min(s.ry, s.rz) * 0.30));
      return {
        id: id, label: label, mount: mount, axis: axis,
        pos: pos, dir: dir,
        radius: rad, len: rad * 3.1,
        size: 1, bracket: off + 3
      };
    }
    var defs = [
      mk('fore-dorsal', '前部背侧', 'fore', foreX, 1, [1, 0, 0], 'y'),
      mk('fore-ventral', '前部腹侧', 'fore', foreX, -1, [1, 0, 0], 'y'),
      mk('aft-dorsal', '后部背侧', 'aft', aftX, 1, [-1, 0, 0], 'y'),
      mk('aft-ventral', '后部腹侧', 'aft', aftX, -1, [-1, 0, 0], 'y')
    ];
    if (!small) {
      defs.push(
        mk('mid-port', '中部左舷', 'mid', latX, 1, [0, 0, 1], 'z'),
        mk('mid-starboard', '中部右舷', 'mid', latX, -1, [0, 0, -1], 'z')
      );
    }
    return defs;
  }

  function buildNozzles() {
    var g = new T.Group(), f = form(), defs = nozzleMounts(f);
    g.name = 'nozzles';
    g.userData.noMerge = true;   // 独立部件，禁止合并进静态网格
    var matTi = paint(P.ti), matLight = paint(P.tiLight), dark = paint(P.dark),
      tungsten = paint(P.tungsten), glow = glowPaint(P.engine, 0.88, true);
    var overrides = currentNozzleConfig;
    var list = null;
    if (Array.isArray(overrides)) {
      list = {};
      overrides.forEach(function (c) { if (c && c.id) list[c.id] = c; });
      overrides = list;
    }
    var out = [];
    defs.forEach(function (d) {
      var n = new T.Group();
      n.name = 'nozzle_' + d.id;
      var pos = new T.Vector3(d.pos[0], d.pos[1], d.pos[2]);
      var dir = new T.Vector3(d.dir[0], d.dir[1], d.dir[2]).normalize();
      var q = new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), dir);
      n.position.copy(pos);
      n.quaternion.copy(q);
      n.scale.setScalar(d.size);
      n.userData = {
        id: d.id, label: d.label, mount: d.mount, adjustable: true,
        radius: d.radius, len: d.len,
        basePos: d.pos.slice(), baseDir: d.dir.slice(), baseSize: d.size
      };

      //  attaches to hull: 把舰体连接点换算到喷嘴局部坐标，随喷嘴一起移动/旋转
      var sec = sectionAt(f, d.pos[0]);
      var hullPt = d.axis === 'y'
        ? new T.Vector3(d.pos[0], Math.sign(pos.y) * sec.ry * 0.88, 0)
        : new T.Vector3(d.pos[0], 0, Math.sign(pos.z) * sec.rz * 0.88);
      var localHull = hullPt.clone().sub(pos).applyQuaternion(q.clone().invert());
      strut(n, localHull, new T.Vector3(0, 0, 0), d.radius * 0.55, matTi);
      // 喷口本体：喉部 + 扩张钟罩 + 外箍 + 发光内腔 + 短喷流
      alongX(n, d.radius * 0.58, d.radius * 0.74, d.len * 0.52, 12, -d.len * 0.06, 0, 0, tungsten);
      alongX(n, d.radius, d.radius * 0.70, d.len, 12, d.len * 0.44, 0, 0, dark, true);
      alongX(n, d.radius * 1.04, d.radius * 1.04, d.len * 0.12, 12, d.len * 0.16, 0, 0, matLight);
      var disc = new T.Mesh(new T.CircleGeometry(d.radius * 0.82, 12), glow);
      disc.rotation.y = Math.PI / 2; disc.position.x = d.len * 0.94; n.add(disc);
      var plumeGeo = new T.ConeGeometry(d.radius * 0.62, d.len * 0.85, 10);
      plumeGeo.rotateZ(-Math.PI / 2); // 锥尖朝 +X
      var plume = new T.Mesh(plumeGeo, glowPaint(P.engine, 0.26, true));
      plume.position.x = d.len * 0.94 + d.len * 0.42; n.add(plume);

      if (overrides && overrides[d.id]) {
        setNozzle(n, overrides[d.id]);
      }
      g.add(n);
      out.push(n);
    });
    g.userData.nozzles = out;
    return g;
  }

  /* 单独调整某个喷嘴：支持 pos / dir / size 三种独立参数 */
  function setNozzle(nozzle, cfg) {
    if (!nozzle || !cfg) return;
    if (cfg.pos) nozzle.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    if (cfg.dir) nozzle.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0),
      new T.Vector3(cfg.dir[0], cfg.dir[1], cfg.dir[2]).normalize());
    if (cfg.size != null) nozzle.scale.setScalar(cfg.size);
  }

  /* ---------- 导航灯 ---------- */
  function buildLights() {
    var g = new T.Group(), f = form();
    var data = [
      { x: 110, a: 1.45, c: 'navRed' }, { x: 110, a: -1.45, c: 'navGreen' },
      { x: 220, a: 0, c: 'navWhite' }, { x: -180, a: 1.1, c: 'navRed' },
      { x: -180, a: -1.1, c: 'navGreen' }
    ];
    data.forEach(function (d) {
      var s = sectionAt(f, d.x);
      var pt = sectionPoint(d.a, s.ry * 1.02, s.rz * 1.02, s.shape);
      var m = new T.Mesh(new T.SphereGeometry(1.5, 6, 5), glowPaint(P[d.c], 0.95));
      m.position.set(d.x, pt[0], pt[1]); g.add(m);
    });
    return g;
  }

  var PARTS = [
    { key: 'hull', label: '装甲舰体', build: buildHull },
    { key: 'bands', label: '装甲环箍', build: buildBands },
    { key: 'tiles', label: '装甲瓦与管线', build: buildSurface },
    { key: 'radiators', label: '辐射散热阵列', build: buildRadiators },
    { key: 'engine', label: '主推进组', build: buildEngine },
    { key: 'mainTurret', label: '主炮塔', build: buildMainTurret },
    { key: 'ciws', label: '近防炮', build: buildCiws },
    { key: 'rcs', label: '姿控喷口', build: buildRcs },
    { key: 'nozzles', label: '环绕式姿控/制动喷嘴', build: buildNozzles },
    { key: 'lights', label: '导航灯', build: buildLights }
  ];

  /* 按材质把静态网格合并为单一几何：draw call 从上百降到十几个 */
  function isNoMerge(o, root) {
    while (o && o !== root) {
      if (o.userData && o.userData.noMerge) return true;
      o = o.parent;
    }
    return false;
  }

  function mergeStatic(root) {
    root.updateMatrixWorld(true);
    var invRoot = new T.Matrix4().copy(root.matrixWorld).invert();
    var byMat = new Map(), groups = [];
    root.traverse(function (o) {
      if (!o.isMesh || o.isSprite || isNoMerge(o, root)) return;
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
        if (geo.index) { for (var j = 0; j < geo.index.count; j++) idx.push(geo.index.getX(j) + off); }
        else { for (var k = 0; k < p.count; k++) idx.push(k + off); }
        off += p.count; geo.dispose();
      });
      var merged = new T.BufferGeometry();
      merged.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      merged.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
      if (useColor) merged.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      if (useUV) merged.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
      merged.setIndex(idx); merged.computeBoundingSphere();
      var mesh = new T.Mesh(merged, grp.mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      grp.list.forEach(function (m) { if (m.parent) m.parent.remove(m); });
      root.add(mesh);
    });
  }

  var FULL = ['hull', 'bands', 'tiles', 'radiators', 'engine', 'mainTurret', 'ciws', 'rcs', 'nozzles', 'lights'];
  var VARIANTS = {
    capital: FULL, lancer: FULL, bulwark: FULL,
    escort: FULL, razor: FULL,
    ewar: ['hull', 'bands', 'tiles', 'radiators', 'engine', 'ciws', 'rcs', 'nozzles', 'lights'],
    drone: ['hull', 'bands', 'tiles', 'radiators', 'engine', 'mainTurret', 'rcs', 'nozzles'],
    shieldbee: ['hull', 'bands', 'tiles', 'radiators', 'engine', 'mainTurret', 'rcs', 'nozzles'],
    stinger: ['hull', 'bands', 'tiles', 'radiators', 'engine', 'mainTurret', 'rcs', 'nozzles'],
    transport: ['hull', 'bands', 'tiles', 'radiators', 'engine', 'ciws', 'rcs', 'nozzles', 'lights']
  };

  function buildShip(opts) {
    opts = opts || {};
    var visible = opts.visible || {};
    var allow = opts.variant && VARIANTS[opts.variant] ? VARIANTS[opts.variant] : null;
    P = opts.palette ? Object.assign({}, C.palette, opts.palette) : C.palette;
    currentForm = FORMS[opts.variant] || FORMS.capital;
    engineLightsOn = opts.engineLights !== false;
    lineDetailOn = opts.detail !== false;
    tintEmissive = opts.tintEmissive || 0;
    matMetalness = opts.metalness != null ? opts.metalness : null;
    matRoughness = opts.roughness != null ? opts.roughness : null;
    hullSegments = opts.segments || null;
    currentHeat = opts.heat || 0;
    currentDamage = opts.damage || 0;
    currentNozzleConfig = opts.nozzleConfig || null;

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
    root.userData.nozzles = parts.nozzles ? parts.nozzles.userData.nozzles : [];
    if (opts.scale) root.scale.setScalar(opts.scale);
    if (opts.merge) mergeStatic(root);
    return {
      group: root, parts: parts,
      heatUniform: root.userData.heatUniform,
      damageUniform: root.userData.damageUniform
    };
  }

  /* 某舰型未缩放时的实际包围盒（模型坐标，含炮管、散热翼与引擎尾焰）。
     渲染层据此把整舰长度换算成缩放，避免只用 hull.length=490 忽略外伸部件，
     导致不同舰级相对 CLASSES.size 的实际长度偏差不一致。结果按舰型缓存。 */
  var dimCache = {};
  function modelSize(variant) {
    var key = variant || 'capital';
    if (dimCache[key]) return dimCache[key];
    var b = buildShip({ variant: key, merge: true, engineLights: false, detail: false, segments: 8 });
    b.group.updateMatrixWorld(true);
    var box = new T.Box3().setFromObject(b.group);
    var out = {
      length: Math.max(1e-3, box.max.x - box.min.x),
      width: Math.max(1e-3, box.max.z - box.min.z),
      height: Math.max(1e-3, box.max.y - box.min.y),
      minX: box.min.x, maxX: box.max.x
    };
    dimCache[key] = out;
    return out;
  }

  var NOZZLE_LAYOUTS = {};
  Object.keys(FORMS).forEach(function (k) { NOZZLE_LAYOUTS[k] = nozzleMounts(FORMS[k]); });

  /* 模型坐标下的主激光出射点：有主炮塔取炮口，无炮塔取前背脊发射口。
     渲染层据此把光束起点绑定到真实武备，不再从舰船中心射出。 */
  function muzzle(variant) {
    var f = FORMS[variant] || FORMS.capital;
    if (f.turret) {
      var m = turretMount(f, f.turret);
      return { x: m.tipX, y: m.y, z: 0 };
    }
    var x = 150, sec = sectionAt(f, x);
    return { x: x, y: sec.ry + 2.4, z: 0 };
  }

  global.ShipBuilder = {
    buildShip: buildShip, PARTS: PARTS, FORMS: FORMS, VARIANTS: VARIANTS, modelSize: modelSize,
    muzzle: muzzle, NOZZLE_LAYOUTS: NOZZLE_LAYOUTS, setNozzle: setNozzle,
    getNozzles: function (shipGroup) {
      return shipGroup && shipGroup.userData && shipGroup.userData.nozzles ? shipGroup.userData.nozzles : [];
    }
  };
})(window);
