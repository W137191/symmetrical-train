/* 深空舰船参数：照参考作品「舰队交战演示」的舰船造型语言重建。
   特征：细长棱面舰体（长径比约 10:1）、分段装甲带、4 片大型辐射散热翼、
         尾部环状引擎组、外露主炮塔与近防炮、RCS 姿控喷口——没有甲板/舰桥/桅杆。
   坐标系约定：X 轴为舰长方向（+X 舰艏 / -X 舰艉），Y 轴向上，Z 轴为舰宽方向。
   单位沿用参考作品量级，可整体缩放。 */
(function (global) {
  'use strict';

  var SHIP = {
    name: '长矛级 · 深空主力舰',

    // 配色取自参考作品的调色板：深蓝灰主装甲 + 锈红装甲带 + 钛灰结构件
    palette: {
      hull: 0x4d5460,        // 主装甲蓝灰（原作 0x252930 在无贴图时过暗，提亮两档）
      rust: 0x8c3b2e,        // 锈红装甲带 / 散热瓦
      ti: 0x565c65,          // 钛灰结构件
      tiLight: 0x8a929d,     // 浅钛灰（炮塔 / 环箍）
      dark: 0x2c3138,        // 暗部结构
      black: 0x17191d,       // 喷口内壁
      tungsten: 0x3f4349,    // 钨合金喷口
      glow: 0x8ff5ff,        // 冷色辉光
      engine: 0x9fe8ff,      // 引擎焰
      navRed: 0xff4a3a,
      navGreen: 0x4aff8a,
      navWhite: 0xf0f4ff,
      warn: 0xd6a21a
    },

    // 主舰体：沿 X 的多边形放样
    hull: {
      length: 490,           // -245 .. 245
      radius: 32,            // 中段最大半径（载人主力舰宽体舱段）
      segments: 8,           // 截面边数（8 = 棱面感）
      rings: 72,             // 沿 X 采样环数
      plateEvery: 3,         // 每隔几环画装甲缝
      rustBand: [212, 220],  // 锈红装甲带所在的 X 区间
      shadeJitter: 0.16,     // 顶点色明暗抖动，模拟装甲瓦拼接
      profile: [             // 半径轮廓控制点：舱段鼓包与头尾收束
        { x: -242, k: 0.44 }, { x: -220, k: 0.74 }, { x: -190, k: 0.94 },
        { x: -171, k: 1.00 }, { x: -120, k: 1.07 }, { x: -58, k: 1.00 },
        { x: 18, k: 1.05 }, { x: 96, k: 0.97 }, { x: 126, k: 1.01 },
        { x: 190, k: 1.00 }, { x: 218, k: 0.60 }, { x: 245, k: 0.10 }
      ]
    },

    // 环形装甲箍
    bands: {
      xs: [-120, -46, -8, 32, 96, 139.5, 168.5],
      width: 2.6,
      grow: 1.35             // 超出舰体半径
    },

    // 表面细节：沿舰体分布的装甲块、大模块、天线与传感器
    surface: {
      rows: [                // 沿 X 的装甲块环列（每列绕一圈铺满）
        { x: -160, l: 14, h: 1.0, w: 5.0, mat: 'dark' },
        { x: -140, l: 10, h: 0.8, w: 4.2, mat: 'ti' },
        { x: -96,  l: 12, h: 1.1, w: 5.6, mat: 'ti' },
        { x: -70,  l: 8,  h: 0.7, w: 3.8, mat: 'rust' },
        { x: -40,  l: 12, h: 1.0, w: 5.2, mat: 'dark' },
        { x: -14,  l: 9,  h: 0.8, w: 4.4, mat: 'ti' },
        { x: 40,   l: 13, h: 1.1, w: 5.8, mat: 'rust' },
        { x: 66,   l: 8,  h: 0.7, w: 3.6, mat: 'ti' },
        { x: 104,  l: 11, h: 0.9, w: 4.8, mat: 'dark' },
        { x: 150,  l: 9,  h: 0.8, w: 4.0, mat: 'ti' },
        { x: 176,  l: 7,  h: 0.7, w: 3.2, mat: 'rust' }
      ],
      modules: [             // 大型装甲舱段（角度用度）
        { x: -128, l: 20, h: 2.4, w: 9,   a: 0 },
        { x: -128, l: 20, h: 2.4, w: 9,   a: 180 },
        { x: -52,  l: 16, h: 2.0, w: 8,   a: 90 },
        { x: -52,  l: 16, h: 2.0, w: 8,   a: 270 },
        { x: 60,   l: 18, h: 2.2, w: 8.6, a: 0 },
        { x: 60,   l: 18, h: 2.2, w: 8.6, a: 180 }
      ],
      antennas: [
        { x: -100, a: 0,   len: 26 },
        { x: 20,   a: 180, len: 20 },
        { x: -60,  a: 90,  len: 16 }
      ],
      sensors: [
        { x: 205, a: 0 }, { x: 195, a: 90 }, { x: 195, a: 270 },
        { x: -20, a: 0 }, { x: -20, a: 180 }, { x: 130, a: 180 }
      ]
    },

    // 表面纵向管线
    pipes: {
      from: -146, to: 118,
      radius: 0.75,
      dist: 19.7,
      angles: [30, 150, 210, 330]
    },

    // 大型辐射散热翼：四片，向斜向展开
    radiators: {
      x: -122,
      angles: [45, 135, 225, 315],
      r0: 26, r1: 118,       // 从舰体半径向外延伸
      chord0: 56,            // 内缘弦长
      chord1: 38,            // 外缘弦长（梯形收窄）
      thickness: 1.4,
      glow: 0.45,
      ribs: [0.33, 0.66]     // 加强筋位置（0..1）
    },

    // 尾部主推进组
    engine: {
      x: -242,
      mainR: 25, mainLen: 4.6,
      ringR: 9, ringCount: 6, ringDist: 15,
      torusR: 28, torusTube: 2.6,
      plumeLen: 46,
      plumeRad: 22,
      coreR: 6
    },

    // 舰艏主炮塔
    mainTurret: {
      x: 225,
      baseR: 6.5, baseH: 3,
      bodyW: 12, bodyH: 6, bodyL: 11,
      barrelR: 1.35, barrelL: 46, gap: 2.4
    },

    // 近防炮：舰体中段两侧
    ciws: {
      units: [
        { x: 120, angle: 62 }, { x: 120, angle: -62 },
        { x: -78, angle: 62 }, { x: -78, angle: -62 }
      ],
      baseR: 3.4, baseH: 2,
      barrelR: 0.55, barrelL: 15, gap: 1.7
    },

    // RCS 姿控喷口
    rcs: {
      units: [
        { x: 120, y: 24.3, dir: [0, 1, 0] },
        { x: 120, y: -24.3, dir: [0, -1, 0] },
        { x: -152, y: 22.75, dir: [0, 1, 0] },
        { x: -152, y: -22.75, dir: [0, -1, 0] },
        { x: 245, dir: [1, 0, 0] },
        { x: -242, y: 14, dir: [0, 1, 0] }
      ],
      size: 2.2
    },

    // 导航灯
    lights: {
      units: [
        { x: 130, z: 20.6, c: 'navRed' },
        { x: 130, z: -20.6, c: 'navGreen' },
        { x: 238, y: 3.0, c: 'navWhite' },
        { x: -200, z: 12, c: 'navRed' },
        { x: -200, z: -12, c: 'navGreen' }
      ],
      size: 1.5
    },

    // 展示环境（深空）
    scene: {
      background: 0x03070d,
      stars: 3200,
      starInner: 900,
      starOuter: 2400,
      starSize: 2.0,
      planet: {
        enabled: true,
        radius: 260,
        pos: [-1200, -320, -1600],
        color: 0x1b2d42,
        atmosphere: 0x4f8fc2,
        ring: true,
        ringInner: 1.45,
        ringOuter: 2.30
      }
    },

    material: {
      metalness: 0.74,
      roughness: 0.44,
      flatShading: false
    }
  };

  global.SHIP = SHIP;
})(window);
