/* 草创纪元舰船构建：纯 three.js 程序化几何，无外部模型/贴图/字体。
   造型语言与远未来舰队刻意相反——粗短、外露、拼装、工业感：
   · 外露桁架骨架（不是流线放样）
   · 铆接装甲板（不是整体棱面）
   · 巨大裸露球形燃料罐 + 支架
   · 早期大口径线圈炮 / 导弹格 / 裸反应堆
   · 粗短化学-核热混合喷口
   坐标：+X 舰艏 / -X 舰艉，Y 上，Z 宽。单位可整体缩放。 */
(function (global) {
  'use strict';

  var T = global.THREE;

  function color(hex) { return new T.Color(hex); }

  var metalness = 0.55, roughness = 0.62;
  var matCache = {};
  function paint(hex, extra) {
    var key = hex + '|' + JSON.stringify(extra || {});
    if (matCache[key]) return matCache[key];
    var o = { color: hex, metalness: metalness, roughness: roughness, flatShading: true };
    if (extra) for (var k in extra) o[k] = extra[k];
    var m = new T.MeshStandardMaterial(o);
    matCache[key] = m;
    return m;
  }
  var glowCache = {};
  function glowPaint(hex, opacity, additive) {
    var key = hex + '|' + opacity + '|' + (additive ? 1 : 0);
    if (glowCache[key]) return glowCache[key];
    var o = { color: hex };
    if (opacity != null) { o.transparent = true; o.opacity = opacity; }
    if (additive) { o.blending = T.AdditiveBlending; o.depthWrite = false; }
    var m = new T.MeshBasicMaterial(o);
    glowCache[key] = m;
    return m;
  }

  function box(p, w, h, d, x, y, z, mat) {
    var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    p.add(m);
    return m;
  }
  function cyl(p, rTop, rBot, len, radialN, x, y, z, mat, rot) {
    var m = new T.Mesh(new T.CylinderGeometry(rTop, rBot, len, radialN), mat);
    m.position.set(x, y, z);
    if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    p.add(m);
    return m;
  }
  function ball(p, r, x, y, z, mat, seg) {
    var m = new T.Mesh(new T.SphereGeometry(r, seg || 14, seg || 10), mat);
    m.position.set(x, y, z);
    p.add(m);
    return m;
  }
  function torus(p, r, tube, x, y, z, mat, rot) {
    var m = new T.Mesh(new T.TorusGeometry(r, tube, 8, 24), mat);
    m.position.set(x, y, z);
    if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    p.add(m);
    return m;
  }

  // 桁架梁：两根主梁 + 交叉斜撑，早期结构的标志
  function truss(p, x0, y0, z0, x1, y1, z1, thick, mat) {
    var dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    var ang = Math.atan2(Math.sqrt(dy * dy + dz * dz), dx);
    var roll = Math.atan2(dz, dy);
    var beam = cyl(p, thick, thick, len, 6, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, mat);
    beam.rotation.z = -ang;
    beam.rotation.x = roll * 0.0;
    return beam;
  }

  // 铆接板：带一圈小凸点的装甲板，营造早期拼装感
  function rivetPlate(p, w, h, x, y, z, mat) {
    var g = new T.Group();
    box(g, w, h, 1.6, 0, 0, 0, mat);
    var rivetMat = paint(PALETTE.ti);
    var cols = Math.max(2, Math.floor(w / 5));
    for (var i = 0; i < cols; i++) {
      var rx = -w / 2 + (i + 0.5) * (w / cols);
      var rv = new T.Mesh(new T.SphereGeometry(0.5, 6, 4), rivetMat);
      rv.position.set(rx, h / 2 - 1, 1.0);
      g.add(rv);
      var rv2 = rv.clone(); rv2.position.y = -h / 2 + 1; g.add(rv2);
    }
    g.position.set(x, y, z);
    p.add(g);
    return g;
  }

  // 工业涂装色（草创纪元：锈黄 / 军绿 / 铁灰 / 陶白）
  var PALETTE = {
    iron: 0x6b6558,      // 铁灰主色
    rust: 0x8a4b2a,      // 锈橙
    olive: 0x5a6247,     // 军绿
    cream: 0xb9ad8e,     // 陶白装甲
    dark: 0x30322f,      // 暗钢
    ti: 0x8a8578,        // 浅钛结构
    tank: 0x9c8256,      // 燃料罐黄铜色
    black: 0x14100e,     // 喷口内壁
    engine: 0xff9a4d,    // 早期发动机暖橙焰
    glow: 0xffd08a,      // 暖色指示灯
    warn: 0xe0b429       // 警示黄
  };

  /* ==================== 舰种 1：炉心级 试验主力舰 ====================
     草创纪元第一艘自研主力舰，粗短的铆接圆柱舰体、外露燃料球罐、
     双联大口径线圈炮、四台粗喷口化学-核热混合发动机。 */
  function buildForge() {
    var g = new T.Group();
    var iron = paint(PALETTE.iron), rust = paint(PALETTE.rust), olive = paint(PALETTE.olive);
    var dark = paint(PALETTE.dark), ti = paint(PALETTE.ti), tank = paint(PALETTE.tank);
    var cream = paint(PALETTE.cream);

    // 粗短主舰体：多边形圆柱，长径比约 5:1
    cyl(g, 15, 17, 150, 10, 0, 0, 0, iron, [0, 0, Math.PI / 2]);
    // 舰艏钝锥（早期没有尖锐舰艏）
    cyl(g, 2, 15, 34, 10, 92, 0, 0, cream, [0, 0, -Math.PI / 2]);
    // 舰艉平截

    // 外露燃料球罐：舰体两侧各三个，早期储氢球
    [-52, -18, 18, 52].forEach(function (x, i) {
      [-1, 1].forEach(function (s) {
        ball(g, 10, x, 0, s * 22, tank);
        // 固定环箍
        torus(g, 10.4, 0.8, x, 0, s * 22, dark, [Math.PI / 2, 0, 0]);
      });
    });

    // 外露桁架：从舰体到球罐的支撑骨架
    [-52, -18, 18, 52].forEach(function (x) {
      truss(g, x, 14, 0, x, 2, 24, 1.0, ti);
      truss(g, x, 14, 0, x, 2, -24, 1.0, ti);
    });

    // 铆接装甲板：沿舰体侧面
    [-40, -10, 20, 50].forEach(function (x) {
      rivetPlate(g, 26, 20, x, 15, 0, rust);
      rivetPlate(g, 26, 20, x, -15, 0, olive);
    });

    // 双联大口径线圈炮：舰艏背部
    box(g, 26, 8, 18, 58, 16, 0, dark);
    [-5, 5].forEach(function (z) {
      cyl(g, 3.2, 3.2, 56, 12, 88, 17, z, ti, [0, 0, Math.PI / 2]);
      // 线圈箍
      [70, 80, 90, 100].forEach(function (x) {
        torus(g, 3.6, 0.7, x, 17, z, rust, [0, Math.PI / 2, 0]);
      });
    });

    // 四台粗喷口发动机
    [-1, 1].forEach(function (sy) {
      [-1, 1].forEach(function (sz) {
        var ey = sy * 9, ez = sz * 9;
        cyl(g, 6, 8, 22, 10, -86, ey, ez, dark, [0, 0, Math.PI / 2]);
        cyl(g, 5.5, 5.5, 2, 10, -98, ey, ez, glowPaint(PALETTE.engine, 0.95, true), [0, 0, Math.PI / 2]);
      });
    });

    // 早期雷达桅杆与天线碟
    cyl(g, 0.8, 0.8, 26, 6, 10, 30, 0, ti);
    var dish = new T.Mesh(new T.SphereGeometry(7, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), cream);
    dish.position.set(10, 44, 0); dish.rotation.z = 0.3; g.add(dish);

    // 警示条纹
    box(g, 4, 2, 30, 40, 16.5, 0, paint(PALETTE.warn));

    g.userData.meta = {
      name: '炉心级 · 试验主力舰', code: 'FG-01', era: '草创纪元 · 公元 2189',
      role: '第一代自研主力舰',
      desc: '人类离开地球后的第一艘自研主力舰。铆接装甲、外露储氢球罐与双联大口径线圈炮构成了它的全部火力——没有辐射散热翼，只能靠一整面锈蚀的被动散热壳缓慢排热。它笨拙、可靠，是后世所有深空舰族的粗糙祖先。',
      stats: [['舰长', '210 m'], ['排水', '8,400 t'], ['主炮', '2 × 380 mm 线圈炮'], ['推进', '核热/化学混合 ×4'], ['乘员', '212']]
    };
    return g;
  }

  /* ==================== 舰种 2：檐鼠级 护航驱逐舰 ====================
     小快灵的早期护航舰，裸露框架 + 球形罐 + 单联线圈炮，
     用于护航商船与巡逻小行星带。 */
  function buildSable() {
    var g = new T.Group();
    var iron = paint(PALETTE.iron), rust = paint(PALETTE.rust), olive = paint(PALETTE.olive);
    var dark = paint(PALETTE.dark), ti = paint(PALETTE.ti), tank = paint(PALETTE.tank);

    // 细长裸露框架（不是流线舰体，是骨架）
    [-8, 8].forEach(function (y) {
      [-6, 6].forEach(function (z) {
        truss(g, -60, y, z, 62, y, z, 0.9, ti);
      });
    });
    // 横向连接
    [-48, -20, 10, 40].forEach(function (x) {
      truss(g, x, -8, -6, x, -8, 6, 0.7, ti);
      truss(g, x, 8, -6, x, 8, 6, 0.7, ti);
    });

    // 中央乘员舱：短舱段
    cyl(g, 7, 7, 46, 8, 6, 0, 0, olive, [0, 0, Math.PI / 2]);
    // 驾驶窗带
    cyl(g, 7.2, 7.2, 4, 8, 26, 0, 0, glowPaint(PALETTE.glow, 0.7), [0, 0, Math.PI / 2]);

    // 两侧燃料球罐（小）
    [-30, -12, 12].forEach(function (x) {
      [-1, 1].forEach(function (s) {
        ball(g, 6.5, x, -2, s * 14, tank);
        torus(g, 6.8, 0.6, x, -2, s * 14, dark, [Math.PI / 2, 0, 0]);
      });
    });

    // 单联线圈炮（舰艏下挂）
    cyl(g, 2.4, 2.4, 40, 10, 66, -6, 0, ti, [0, 0, Math.PI / 2]);
    [52, 62, 72].forEach(function (x) { torus(g, 2.8, 0.5, x, -6, 0, rust, [0, Math.PI / 2, 0]); });

    // 尾部双喷口
    [-1, 1].forEach(function (s) {
      cyl(g, 4, 5.5, 16, 8, -66, 0, s * 6, dark, [0, 0, Math.PI / 2]);
      cyl(g, 3.6, 3.6, 1.6, 8, -75, 0, s * 6, glowPaint(PALETTE.engine, 0.95, true), [0, 0, Math.PI / 2]);
    });

    // 侧装甲板（零散铆接）
    rivetPlate(g, 18, 12, -20, 8, 0, rust);
    rivetPlate(g, 18, 12, 20, -8, 0, olive);

    // 天线与警示
    cyl(g, 0.5, 0.5, 18, 6, -10, 18, 0, ti);
    box(g, 3, 1.5, 16, 30, 7.5, 0, paint(PALETTE.warn));

    g.userData.meta = {
      name: '檐鼠级 · 护航驱逐舰', code: 'SV-07', era: '草创纪元 · 公元 2196',
      role: '近距护航 / 巡逻',
      desc: '小行星带航运公司在走私与海盗压力下自行拼装的护航舰。与其说它是一艘船，不如说是一副装着发动机和线圈炮的裸露桁架——但正因简单，它便宜、易修、数量惊人，成了草创时代最常见的武装存在。',
      stats: [['舰长', '96 m'], ['排水', '1,120 t'], ['主炮', '1 × 180 mm 线圈炮'], ['推进', '化学火箭 ×2'], ['乘员', '24']]
    };
    return g;
  }

  /* ==================== 舰种 3：驮岳级 运矿驳船（武装型） ====================
     草创时代的矿业命脉，庞大、笨重、模块化货舱，
     临时加装了防御炮，是"商船改造军舰"的典型。 */
  function buildHauler() {
    var g = new T.Group();
    var iron = paint(PALETTE.iron), rust = paint(PALETTE.rust), olive = paint(PALETTE.olive);
    var dark = paint(PALETTE.dark), ti = paint(PALETTE.ti), tank = paint(PALETTE.tank);
    var cream = paint(PALETTE.cream);

    // 中央脊柱
    cyl(g, 6, 6, 210, 8, 0, 0, 0, dark, [0, 0, Math.PI / 2]);

    // 模块化货舱：一串方形矿仓
    [-70, -42, -14, 14, 42, 70].forEach(function (x, i) {
      var w = i % 2 === 0 ? rust : cream;
      box(g, 26, 30, 30, x, 0, 0, w);
      // 货舱加强筋
      [-13, 13].forEach(function (d) { box(g, 1.5, 31, 31, x + d, 0, 0, ti); });
      // 舱门方块
      box(g, 8, 8, 1, x, 0, 15.5, dark);
    });

    // 侧面巨型储液罐
    [-56, 0, 56].forEach(function (x) {
      [-1, 1].forEach(function (s) {
        cyl(g, 9, 9, 40, 10, x, -4, s * 26, tank, [0, 0, Math.PI / 2]);
        torus(g, 9.4, 0.8, x - 12, -4, s * 26, dark, [0, Math.PI / 2, 0]);
        torus(g, 9.4, 0.8, x + 12, -4, s * 26, dark, [0, Math.PI / 2, 0]);
      });
    });

    // 舰艏：钝重推矿铲 + 临时加装的防御炮
    box(g, 20, 34, 34, 108, 0, 0, iron);
    cyl(g, 2.2, 2.2, 30, 10, 126, 8, 0, ti, [0, 0, Math.PI / 2]);
    [-1, 1].forEach(function (s) {
      cyl(g, 1.6, 1.6, 22, 8, 116, -10, s * 12, rust, [0, 0, Math.PI / 2]);
    });

    // 尾部：六联装粗发动机阵列
    var eys = [-14, 0, 14], ezs = [-11, 11];
    eys.forEach(function (ey) {
      ezs.forEach(function (ez) {
        cyl(g, 5, 7, 20, 8, -118, ey, ez, dark, [0, 0, Math.PI / 2]);
        cyl(g, 4.4, 4.4, 1.8, 8, -129, ey, ez, glowPaint(PALETTE.engine, 0.9, true), [0, 0, Math.PI / 2]);
      });
    });

    // 桁架与舰桥
    [-80, 80].forEach(function (x) {
      truss(g, x, 15, 0, x, 0, 26, 1.2, ti);
      truss(g, x, 15, 0, x, 0, -26, 1.2, ti);
    });
    box(g, 20, 12, 18, 84, 20, 0, olive);
    box(g, 16, 4, 2, 84, 21, 9.5, glowPaint(PALETTE.glow, 0.6));

    // 警示涂装
    box(g, 3, 2, 34, 92, 17, 0, paint(PALETTE.warn));

    g.userData.meta = {
      name: '驮岳级 · 武装运矿驳船', code: 'HR-12', era: '草创纪元 · 公元 2185',
      role: '矿业运输 / 临时武装',
      desc: '支撑早期矿业殖民的运矿巨兽。六节标准矿仓串联，侧面挂着巨型推进剂罐，尾部六台发动机咆哮着把它推离引力井。面对海盗，工人们只是把地质勘探线圈炮焊在了船头——这就是草创时代"军舰"的真相。',
      stats: [['舰长', '302 m'], ['排水', '46,000 t'], ['武装', '1 × 220 mm + 2 × 近防'], ['推进', '核热发动机 ×6'], ['载货', '18,000 t 矿石']]
    };
    return g;
  }

  /* ==================== 舰种 4：启明星级 轨道炮试验艇 ====================
     草创纪元末期的激进实验舰，为后来的"长矛级"验证了轨道炮与装甲布局。
     半裸的骨架 + 一门巨大的舰艏轨道炮 + 早期主动散热鳍。 */
  function buildSpark() {
    var g = new T.Group();
    var iron = paint(PALETTE.iron), rust = paint(PALETTE.rust), olive = paint(PALETTE.olive);
    var dark = paint(PALETTE.dark), ti = paint(PALETTE.ti), tank = paint(PALETTE.tank);
    var cream = paint(PALETTE.cream);

    // 楔形核心舰体
    cyl(g, 12, 14, 120, 8, 0, 0, 0, iron, [0, 0, Math.PI / 2]);
    cyl(g, 3, 12, 30, 8, 74, 0, 0, cream, [0, 0, -Math.PI / 2]);

    // 外露主骨架（向后延伸的桁架尾）
    [-1, 1].forEach(function (s) {
      truss(g, -20, 8, s * 8, -78, 2, s * 10, 1.0, ti);
      truss(g, 20, 8, s * 8, -78, 2, s * 10, 1.0, ti);
    });

    // 巨型舰艏轨道炮：两根平行导轨 + 电源线圈
    [-4, 4].forEach(function (z) {
      box(g, 90, 2.4, 2.4, 92, 6, z, ti);
    });
    [50, 66, 82, 98].forEach(function (x) {
      torus(g, 5, 1.0, x, 6, 0, rust, [0, Math.PI / 2, 0]);
    });
    box(g, 20, 14, 18, 44, 6, 0, dark);

    // 早期主动散热鳍片（竖直板阵列）——后世散热翼的雏形
    [-30, -10, 10].forEach(function (x) {
      [-1, 1].forEach(function (s) {
        for (var i = 0; i < 4; i++) {
          box(g, 14, 0.6, 12, x, 14 + i * 3.5, s * 12, ti);
        }
      });
    });

    // 球形燃料罐
    [-40, -16, 10].forEach(function (x) {
      [-1, 1].forEach(function (s) {
        ball(g, 7, x, -4, s * 16, tank);
        torus(g, 7.3, 0.6, x, -4, s * 16, dark, [Math.PI / 2, 0, 0]);
      });
    });

    // 尾部双大喷口
    [-1, 1].forEach(function (s) {
      cyl(g, 6, 9, 24, 10, -72, 0, s * 8, dark, [0, 0, Math.PI / 2]);
      cyl(g, 5.4, 5.4, 2, 10, -85, 0, s * 8, glowPaint(PALETTE.engine, 0.95, true), [0, 0, Math.PI / 2]);
    });

    // 铆接装甲带
    [-24, 0, 24].forEach(function (x) {
      rivetPlate(g, 22, 16, x, 12, 0, olive);
    });
    box(g, 3, 1.8, 28, 36, 12.5, 0, paint(PALETTE.warn));

    g.userData.meta = {
      name: '启明星级 · 轨道炮试验艇', code: 'EX-03', era: '草创纪元 · 公元 2204',
      role: '技术验证 / 炮舰原型',
      desc: '草创纪元末期最激进的试验舰。它第一次把"炮、装甲、散热"按后来深空主力舰的逻辑整合在一起：巨型舰艏轨道炮、竖直主动散热鳍、楔形装甲核心。它战绩平平，却是"长矛级"等后世主力舰所有设计语言的直系祖先。',
      stats: [['舰长', '178 m'], ['排水', '9,800 t'], ['主炮', '1 × 舰艏轨道炮'], ['推进', '核热发动机 ×2'], ['乘员', '86']]
    };
    return g;
  }

  var SHIPS = [
    { key: 'forge', build: buildForge },
    { key: 'sable', build: buildSable },
    { key: 'hauler', build: buildHauler },
    { key: 'spark', build: buildSpark }
  ];

  function build(key) {
    var def = SHIPS.filter(function (s) { return s.key === key; })[0] || SHIPS[0];
    return def.build();
  }

  global.EarlyShipBuilder = {
    build: build,
    list: SHIPS.map(function (s) { return s.key; }),
    palette: PALETTE
  };
})(window);
