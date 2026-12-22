/* 数据层：尺度、舰船表、部位损伤表、气象、剧本、史实文本 */
window.IB = window.IB || {};
(function (IB) {
  'use strict';

  /* ---------- 全局配置：尽量贴近《铁底湾的回响 IV》 ---------- */
  IB.CONFIG = {
    SCALE: { hex: '600 码 / 约 550 米', turn: '3 分钟', unit: '1 算子 = 1 舰' },
    MAX_TURN: 12,
    CP_BASE: 2,              // 每回合照明弹 / 损管指挥点
    GUN_RANGE: 12,           // 舰炮最大射程（格）
    TORP_HIT_BASE: 0.64,     // 鱼雷进入舰格时的基础命中率
    ILLUM_RADIUS: 2,         // 照明弹照亮半径
    ILLUM_TURNS: 2,          // 照明持续回合
    GHOST_TURNS: 3,          // 最后已知舰影保留回合
    AI_HARD_GUN_DRM: 1,      // 困难 AI 的火控难度补偿（仅 AI 方）
    VP: { BB: 4, CA: 3, CL: 2, DD: 1 },
    // 原版基础流程：增援 → 移动计划 → 鱼雷发射 → 移动执行 → 炮击 → 雷击影响 → 灭火
    PHASES: [
      { key: 'reinforce', name: 'A 增援', hint: '按剧本将增援舰艇放入战场' },
      { key: 'plan', name: 'B 指令', hint: '双方同时写下航向、航速、炮击与鱼雷指令' },
      { key: 'launch', name: 'C 鱼雷发射', hint: '按指令布设独立鱼雷算子' },
      { key: 'move', name: 'D 移动执行', hint: '舰艇与鱼雷逐格同步推进，判定雷击接触' },
      { key: 'gun', name: 'E 炮击实行', hint: '按移动后位置同时结算双方齐射' },
      { key: 'torp', name: 'F 雷击影响', hint: '结算本回合命中的鱼雷' },
      { key: 'damage', name: 'G 灭火整备', hint: '火势、进水、损管、装填、胜负与速度轮转' }
    ]
  };

  /* ---------- 舰船实心剪影：按舰船模板 × 侧视 / 俯视 ----------
     贴合原版 IV 的双面算子：一面侧视轮廓、一面俯视轮廓，舰型各不相同。
     统一坐标系 viewBox "0 0 60 26"，舰艏朝右；海图上算子整体按航向旋转。
     侧视 = 水线以上轮廓（舰桥 / 烟囱 / 桅杆 / 炮塔 / 鱼雷发射管）；
     俯视 = 纺锤形舰体 + 甲板炮塔与舰桥，右端尖首即舰艏。
     雷达天线只画在装备雷达的舰上；日舰用塔式舰桥与多组鱼雷管区分。 */
  function box(x, y, w, h, r) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
      '" rx="' + (r == null ? 0.6 : r) + '"/>';
  }
  function makeSilhouette(p) {
    var cy = 13, L = p.len, b = p.beam, i, x;
    var top = '<path d="M2 ' + cy + ' L8 ' + (cy - b) + ' L' + (L - 9) + ' ' +
      (cy - b * 0.8).toFixed(1) + ' L' + L + ' ' + cy + ' L' + (L - 9) + ' ' +
      (cy + b * 0.8).toFixed(1) + ' L8 ' + (cy + b) + ' Z"/>';
    for (i = 0; i < p.turrets.length; i++) {
      x = p.turrets[i];
      top += box(x - 2.4, cy - b * 0.6, 4.8, (b * 1.2).toFixed(1), 1);
    }
    top += box(p.bridge - 3, cy - b * 0.85, 6, (b * 1.7).toFixed(1), 1);
    if (p.radar) top += box(p.bridge - 2.2, cy - b * 1.7, 4.4, 1.8, 0.3);
    for (i = 0; i < p.torp.length; i++) {
      x = p.torp[i];
      top += box(x - 3, cy - b - 1.2, 6, 1.5, 0.3);
      top += box(x - 3, cy + b - 0.3, 6, 1.5, 0.3);
    }
    var deck = 15;
    var side = '<path d="M2 ' + (deck - 1) + ' L' + (L - 6) + ' ' + (deck - 1) +
      ' L' + L + ' ' + (deck - 5) + ' L' + L + ' ' + (deck + 1) +
      ' L' + (L - 8) + ' 20 L6 20 L2 18 Z"/>';
    var bx = p.bridge - 5;
    if (p.pagoda) {
      side += '<path d="M' + bx + ' ' + deck + ' L' + (bx + 1) + ' 4.5 L' +
        (bx + 7) + ' 4.5 L' + (bx + 9) + ' ' + deck + ' Z"/>';
    } else {
      side += '<path d="M' + bx + ' ' + deck + ' L' + (bx + 1.5) + ' 8.5 L' +
        (bx + 8) + ' 8.5 L' + (bx + 9.5) + ' ' + deck + ' Z"/>';
    }
    for (i = 0; i < p.funnels.length; i++) {
      x = p.funnels[i];
      side += '<path d="M' + x + ' ' + deck + ' L' + (x + 0.8) + ' 8.5 L' +
        (x + 3.2) + ' 8.5 L' + (x + 4) + ' ' + deck + ' Z"/>';
    }
    var mx = p.bridge + (p.pagoda ? 2 : 0);
    if (p.radar) {
      side += box(mx - 2.5, 2.5, 5, 2.4, 0.3) +
        '<path d="M' + (mx - 0.4) + ' 4.9 L' + (mx - 0.4) + ' 8.5 L' +
        (mx + 0.4) + ' 8.5 L' + (mx + 0.4) + ' 4.9 Z"/>';
    } else {
      side += '<path d="M' + (mx - 0.4) + ' 3 L' + (mx - 0.4) + ' 8.5 L' +
        (mx + 0.4) + ' 8.5 L' + (mx + 0.4) + ' 3 Z"/>';
    }
    for (i = 0; i < p.turrets.length; i++) {
      x = p.turrets[i];
      side += '<path d="M' + (x - 3) + ' ' + deck + ' L' + (x - 2.2) + ' ' + (deck - 2.6) +
        ' L' + (x + 2.2) + ' ' + (deck - 2.6) + ' L' + (x + 3) + ' ' + deck + ' Z"/>';
    }
    for (i = 0; i < p.torp.length; i++) {
      x = p.torp[i];
      side += box(x - 3.4, deck - 3.4, 6.8, 2.2, 0.3);
    }
    return { side: side, top: top };
  }
  var SIL_SPEC = {
    BB_US:         { len: 58, beam: 6.2, turrets: [11, 17, 43, 49], bridge: 29, funnels: [36], radar: true,  pagoda: false, torp: [] },
    BB_US_DAMAGED: { len: 58, beam: 6.2, turrets: [11, 17, 43],    bridge: 29, funnels: [36], radar: false, pagoda: false, torp: [] },
    BB_IJ:         { len: 58, beam: 5.8, turrets: [10, 15, 42, 48], bridge: 27, funnels: [35], radar: false, pagoda: true,  torp: [] },
    CA_IJ:         { len: 54, beam: 4.9, turrets: [11, 44],         bridge: 26, funnels: [34], radar: false, pagoda: true,  torp: [31, 37] },
    CA_US:         { len: 54, beam: 4.9, turrets: [11, 44],         bridge: 26, funnels: [34], radar: true,  pagoda: false, torp: [] },
    CL_IJ:         { len: 50, beam: 4.0, turrets: [10, 40],         bridge: 24, funnels: [32], radar: false, pagoda: true,  torp: [28, 34] },
    CL_US:         { len: 50, beam: 4.0, turrets: [10, 40],         bridge: 24, funnels: [32], radar: true,  pagoda: false, torp: [29] },
    DD_IJ:         { len: 46, beam: 3.2, turrets: [9, 37],          bridge: 22, funnels: [30], radar: false, pagoda: false, torp: [26, 32] },
    DD_US:         { len: 46, beam: 3.2, turrets: [9, 37],          bridge: 22, funnels: [30], radar: true,  pagoda: false, torp: [27] }
  };
  IB.SILHOUETTE = {};
  Object.keys(SIL_SPEC).forEach(function (k) { IB.SILHOUETTE[k] = makeSilhouette(SIL_SPEC[k]); });
  IB.SILHOUETTE_DEFAULT = 'CA_US';
  IB.CLASS_INFO = {
    BB: { name: '战列舰', short: 'BB' }, CA: { name: '重巡洋舰', short: 'CA' },
    CL: { name: '轻巡洋舰', short: 'CL' }, DD: { name: '驱逐舰', short: 'DD' }
  };
  IB.FACTIONS = {
    us: { key: 'us', name: '美国海军', short: '美军', tag: 'USN', color: 'var(--us)',
      trait: 'SG / SC 舰载雷达 · 雷达火控 · 损管优秀',
      desc: '普遍装备舰载雷达，索敌距离与炮击修正占优，16 英寸主炮命中即致命；但夜战训练与鱼雷逊于对手，南达科他号因配电故障整夜雷达失效。' },
    ij: { key: 'ij', name: '日本海军', short: '日军', tag: 'IJN', color: 'var(--ij)',
      trait: '夜视观测 · 探照灯 · 九三式氧气鱼雷', desc: '目视夜战训练精良，鱼雷射程远、威力大；缺乏雷达。' }
  };

  /* ---------- 射界常量：相对舰艏 0 正前 / 1,2 右舷 / 3 正后 / 4,5 左舷 ---------- */
  var BOW = [0, 1, 5], STERN = [3, 2, 4];
  var STAR = [0, 1, 2], PORT = [0, 5, 4], ALL = [0, 1, 2, 3, 4, 5];

  /* ---------- 舰船表模板 ----------
     hull 船体耐久格 / float 浮力系数（越大抗雷越强）/ armor 部位装甲 /
     speeds 三段速度序列（3 回合一循环，随损伤递减）/ turrets 炮塔分组与射界 /
     torp 鱼雷发射组（tubes 组数、ammo 备雷、warhead 威力、speed 格/回合、
     range 航程格、reload 装填回合）/ detect 目视 / radar 雷达 / nightVision 夜视   */
  IB.TEMPLATES = {
    BB_US: {
      cls: 'BB', hull: 21, float: 3.6, armor: { belt: 12, turret: 11, deck: 5, bridge: 4 },
      speeds: [4, 4, 3], detect: 5, radar: 2, nightVision: 0, torp: null,
      turrets: [
        { id: 'A', name: '前主炮 I', fire: 9, cal: 16, arcs: BOW },
        { id: 'B', name: '前主炮 II', fire: 9, cal: 16, arcs: BOW },
        { id: 'C', name: '后主炮', fire: 9, cal: 16, arcs: STERN },
        { id: 'SR', name: '右舷副炮', fire: 4, cal: 5, arcs: STAR },
        { id: 'SL', name: '左舷副炮', fire: 4, cal: 5, arcs: PORT }
      ],
      note: '北卡罗来纳级。SG 雷达与雷达火控是夜战最大优势，三座三联 16 英寸主炮。'
    },
    BB_US_DAMAGED: {
      cls: 'BB', hull: 18, float: 3.5, armor: { belt: 12, turret: 11, deck: 5, bridge: 4 },
      speeds: [4, 3, 3], detect: 4, radar: 0, nightVision: 0, torp: null,
      turrets: [
        { id: 'A', name: '前主炮 I', fire: 9, cal: 16, arcs: BOW },
        { id: 'B', name: '前主炮 II', fire: 9, cal: 16, arcs: BOW },
        { id: 'C', name: '后主炮', fire: 9, cal: 16, arcs: STERN },
        { id: 'SR', name: '右舷副炮', fire: 4, cal: 5, arcs: STAR }
      ],
      note: '南达科他号。配电故障使 SG 雷达全夜失效，只能靠目视与友舰通报，开局耐久未满。'
    },
    BB_IJ: {
      cls: 'BB', hull: 19, float: 3.2, armor: { belt: 9, turret: 8, deck: 4, bridge: 3 },
      speeds: [4, 4, 3], detect: 4, radar: 0, nightVision: 2, torp: null,
      turrets: [
        { id: 'A', name: '前主炮 I', fire: 8, cal: 14, arcs: BOW },
        { id: 'B', name: '前主炮 II', fire: 8, cal: 14, arcs: BOW },
        { id: 'C', name: '后主炮 I', fire: 8, cal: 14, arcs: STERN },
        { id: 'D', name: '后主炮 II', fire: 8, cal: 14, arcs: STERN },
        { id: 'SR', name: '右舷副炮', fire: 3, cal: 6, arcs: STAR },
        { id: 'SL', name: '左舷副炮', fire: 3, cal: 6, arcs: PORT }
      ],
      note: '金刚级高速战舰雾岛。夜战观测训练精良，但无雷达、装甲较旧。'
    },
    CA_IJ: {
      cls: 'CA', hull: 14, float: 2.9, armor: { belt: 6, turret: 5, deck: 2, bridge: 2 },
      speeds: [5, 4, 4], detect: 5, radar: 0, nightVision: 2,
      torp: { tubes: 4, ammo: 8, warhead: 9, speed: 3, range: 10, reload: 3 },
      turrets: [
        { id: 'F1', name: '前主炮群', fire: 10, cal: 8, arcs: BOW },
        { id: 'R1', name: '后主炮群', fire: 8, cal: 8, arcs: STERN },
        { id: 'S1', name: '右舷副炮', fire: 3, cal: 5, arcs: STAR },
        { id: 'S2', name: '左舷副炮', fire: 3, cal: 5, arcs: PORT }
      ],
      note: '高雄级。四组九三式氧气鱼雷发射管，夜间雷击的主力。'
    },
    CA_US: {
      cls: 'CA', hull: 14, float: 2.9, armor: { belt: 5, turret: 4, deck: 2, bridge: 2 },
      speeds: [5, 4, 4], detect: 5, radar: 2, nightVision: 0, torp: null,
      turrets: [
        { id: 'F1', name: '前主炮群', fire: 10, cal: 8, arcs: BOW },
        { id: 'R1', name: '后主炮群', fire: 8, cal: 8, arcs: STERN },
        { id: 'S1', name: '右舷副炮', fire: 3, cal: 5, arcs: STAR },
        { id: 'S2', name: '左舷副炮', fire: 3, cal: 5, arcs: PORT }
      ],
      note: '条约型重巡。8 英寸主炮威力足，但没有鱼雷。'
    },
    CL_IJ: {
      cls: 'CL', hull: 11, float: 2.3, armor: { belt: 4, turret: 3, deck: 1, bridge: 2 },
      speeds: [5, 5, 4], detect: 6, radar: 0, nightVision: 3,
      torp: { tubes: 4, ammo: 8, warhead: 9, speed: 3, range: 10, reload: 3 },
      turrets: [
        { id: 'F', name: '前主炮', fire: 5, cal: 5.5, arcs: BOW },
        { id: 'R', name: '后主炮', fire: 5, cal: 5.5, arcs: STERN },
        { id: 'S', name: '舷侧炮', fire: 3, cal: 5.5, arcs: ALL }
      ],
      note: '长良级，夜战部队旗舰之一，瞭望与探照灯协同出色。'
    },
    CL_US: {
      cls: 'CL', hull: 11, float: 2.3, armor: { belt: 4, turret: 3, deck: 1, bridge: 2 },
      speeds: [5, 5, 4], detect: 5, radar: 2, nightVision: 0,
      torp: { tubes: 2, ammo: 4, warhead: 6, speed: 2, range: 6, reload: 3 },
      turrets: [
        { id: 'F', name: '前主炮群', fire: 8, cal: 5, arcs: BOW },
        { id: 'R', name: '后主炮群', fire: 8, cal: 5, arcs: STERN },
        { id: 'S', name: '舷侧炮', fire: 4, cal: 5, arcs: ALL }
      ],
      note: '亚特兰大级防空轻巡，高平两用 5 英寸炮密集，配备 SG 雷达。'
    },
    DD_IJ: {
      cls: 'DD', hull: 8, float: 2.1, armor: { belt: 2, turret: 2, deck: 1, bridge: 1 },
      speeds: [6, 5, 5], detect: 4, radar: 0, nightVision: 2,
      torp: { tubes: 4, ammo: 8, warhead: 9, speed: 3, range: 10, reload: 3 },
      turrets: [
        { id: 'F', name: '前主炮', fire: 4, cal: 5, arcs: BOW },
        { id: 'R', name: '后主炮', fire: 4, cal: 5, arcs: STERN },
        { id: 'S', name: '舷侧炮', fire: 2, cal: 5, arcs: ALL }
      ],
      note: '九三式氧气鱼雷射程远、痕迹小，是夜战最危险的单位。'
    },
    DD_US: {
      cls: 'DD', hull: 8, float: 2.1, armor: { belt: 2, turret: 2, deck: 1, bridge: 1 },
      speeds: [6, 5, 5], detect: 4, radar: 2, nightVision: 0,
      torp: { tubes: 4, ammo: 8, warhead: 6, speed: 2, range: 6, reload: 3 },
      turrets: [
        { id: 'F', name: '前主炮群', fire: 5, cal: 5, arcs: BOW },
        { id: 'R', name: '后主炮群', fire: 5, cal: 5, arcs: STERN },
        { id: 'S', name: '舷侧炮', fire: 2, cal: 5, arcs: ALL }
      ],
      note: '舰队前卫，装备 SG 对海警戒雷达。鱼雷射程较短，需贴近才能发挥。'
    }
  };

  /* ---------- 命中部位表：2D6 + 口径修正，钳制 2..12 ---------- */
  IB.HIT_TABLE = [
    { lo: 2, hi: 4, part: 'hull', hull: 1, text: '船体命中' },
    { lo: 5, hi: 5, part: 'bridge', hull: 1, text: '舰桥 / 火控受损' },
    { lo: 6, hi: 6, part: 'turret', hull: 1, text: '主炮塔损坏' },
    { lo: 7, hi: 7, part: 'engine', hull: 1, text: '机关室受损' },
    { lo: 8, hi: 8, part: 'rudder', hull: 1, text: '舵机受损' },
    { lo: 9, hi: 9, part: 'torp', hull: 1, text: '鱼雷发射组被击毁' },
    { lo: 10, hi: 10, part: 'magazine', hull: 3, fire: true, text: '弹药库殉爆' },
    { lo: 11, hi: 12, part: 'hull', hull: 2, fire: true, text: '船体大破并起火' }
  ];
  IB.PART_ARMOR = {
    hull: 'belt', bridge: 'bridge', turret: 'turret', engine: 'belt',
    rudder: 'belt', torp: 'deck', magazine: 'belt'
  };
  IB.PART_NAME = {
    hull: '船体', bridge: '舰桥 / 火控', turret: '主炮塔', engine: '机关室',
    rudder: '舵机', torp: '鱼雷发射组', magazine: '弹药库'
  };

  /* ---------- 气象（夜间能见度） ---------- */
  IB.WEATHER = [
    { key: 'moon', name: '弦月', desc: '夜色清朗，目视 5 格', vis: 5, gunDRM: 0, weight: 5 },
    { key: 'dark', name: '无月', desc: '几乎全黑，目视 3 格，炮击 -2', vis: 3, gunDRM: -2, weight: 3 },
    { key: 'squall', name: '阵雨', desc: '暴雨遮蔽，目视 2 格，炮击 -3', vis: 2, gunDRM: -3, weight: 2 }
  ];

  /* ---------- 史实旁白 ---------- */
  var GC_EVENTS = {
    1: '【铁底湾】瓜岛海峡因沉舰过多得名。近藤信竹率夜间炮击部队南下，意图炮击亨德森机场；李少将第 64 特混舰队以两艘新型战列舰迎击。',
    2: '【雷达接触】华盛顿号的 SG 雷达在夜色中先一步捕捉到敌舰影，但四艘驱逐舰尚未完成编队。',
    3: '【探照灯】日军打开探照灯照亮南达科他号，长良与驱逐舰队趁机逼近，发射九三式氧气鱼雷。',
    5: '【华盛顿的齐射】雷达火控引导 16 英寸主炮连续命中雾岛，舵机与机关室相继受损。',
    8: '【撤离】近藤放弃炮击机场，率残部北撤；瓜岛的海上补给线保住了。'
  };
  var SAVO_EVENTS = {
    1: '【萨沃岛夜袭】三川军一率第八舰队借夜色突入铁底湾，美军南区警戒舰队尚未完成战斗部署。',
    3: '【探照灯与鱼雷】日军巡洋舰以探照灯锁定目标，九三式鱼雷与 8 英寸主炮接连命中。',
    6: '【未竟的登陆场】日军重创盟军巡洋舰，却未攻击运输船团——战术大胜，战略失机。'
  };

  IB.BRIEF_HTML = `
    <div class="brief-head">
      <div class="brief-kicker">1942 年 11 月 14–15 日深夜 · 瓜达尔卡纳尔海峡</div>
      <div class="brief-title">铁底湾的回响 · 人机对战</div>
      <div class="brief-sub">美国海军第 64 特混舰队　—　日本海军近藤夜间炮击部队</div>
    </div>
    <p>瓜岛拉锯三个月后，日军决定以战列舰在夜间炮击亨德森机场。近藤信竹率<b>雾岛号</b>、高雄 / 爱宕重巡、长良轻巡与驱逐舰队南下；李少将率<b>华盛顿号、南达科他号</b>两艘新型战列舰与四艘驱逐舰迎击。</p>
    <p>这是一场<b>没有航母、没有飞机、没有白昼</b>的纯水面夜战：美军普遍装备 SG / SC 雷达与雷达火控，日军则普遍精于夜视观测、探照灯与射程极远的<b>九三式氧气鱼雷</b>。史上华盛顿号以雷达引导的齐射重创雾岛，日军放弃炮击北撤。</p>
    <p>本作按经典战术级海战兵棋《铁底湾的回响 IV》（Jack Greene，1981；中文四版 2021）的尺度与流程制作：<b>1 格 600 码、1 回合 3 分钟、1 算子 1 舰</b>，双方<b>同时写指令、同时结算</b>，舰船表分炮塔与射界，命中后按部位判定损伤，鱼雷作为独立算子逐格推进。原作是多人+裁判推演，这里补上<b>日军 AI</b>，一个人也能开一局。</p>
    <div class="brief-grid">
      <div><span class="brief-tag">历史时期</span>二战 · 瓜达尔卡纳尔战役（1942.11）</div>
      <div><span class="brief-tag">参战势力</span>美国海军第 64 特混舰队 / 日本海军第八舰队</div>
      <div><span class="brief-tag">主要战役</span>第二次瓜岛海战 · 萨沃岛海战</div>
      <div><span class="brief-tag">尺度标尺</span>1 格 600 码 / 1 回合 3 分钟 / 1 算子 1 舰</div>
    </div>
    <p class="brief-note">你的任务：击沉敌方旗舰，或在剧本回合上限（瓜岛 12 / 萨沃岛 10）结束时以战果积分领先。顶栏可切换剧本、执掌阵营与 AI 难度，「视图」按钮可把舰船算子在俯视 / 侧视两面之间翻面；史实旁白仅作氛围提示。</p>`;

  IB.RULES_HTML = `
    <h4>一、尺度与单位</h4>
    <p><b>1 格 = 600 码（约 550 米）· 1 回合 = 3 分钟 · 1 算子 = 1 艘舰</b>。每艘舰拥有独立「舰船表」：船体耐久格、浮力等级、水线/炮塔/甲板/舰桥装甲、按炮塔分组的火力与射界、鱼雷发射组、三段速度序列。</p>
    <h4>二、回合流程（双方同步）</h4>
    <p>你为每艘舰写下指令，AI 同时为日军写下指令（<b>双盲，互不可见</b>），点「执行回合」后按七阶段同时结算：<br>
    <b>A 增援</b> → <b>B 指令</b> → <b>C 鱼雷发射</b> → <b>D 移动执行</b>（舰与鱼雷逐格同步推进，判定雷击接触）→ <b>E 炮击实行</b>（按移动后的位置同时开火，先全部计算再统一落账，沉没前仍能还击）→ <b>F 雷击影响</b> → <b>G 灭火整备</b>。</p>
    <h4>三、机动与三段速度</h4>
    <p>每舰有 <code>speeds [s1,s2,s3]</code>，三回合一循环，第 N 回合取第 <code>(N-1)%3</code> 段作为本回合最大航速（格）。转向 60° 免费，转向 120° 额外消耗 1 格，180° 额外消耗 2 格。舰艏方向决定哪些炮塔能开火（舰首 / 舰尾 / 左右舷）。机关室受损会降低可用速度。</p>
    <h4>四、索敌与夜战</h4>
    <p>夜间目视距离由气象决定（弦月 5 格 / 无月 3 格 / 阵雨 2 格），各舰再加夜视训练修正；装备雷达的舰以雷达距离（5 + 2×雷达值）为准，不受夜色限制。<b>起火</b>或<b>打开探照灯</b>的舰格外显眼；<b>照明弹</b>可照亮 2 格半径、持续 2 回合。岛屿遮挡视线。</p>
    <h4>五、炮击与部位损伤</h4>
    <p>同舰同口径且射界允许的炮塔合并为一次齐射。<code>判定值 = 2D6 + DRM</code>，DRM 含距离、雷达火控、T 字有利（目标侧舷对己）、起火/照明显眼、夜视观测、目标航速、集火烟雾、舰桥与主炮战损、首次/持续校射、友舰探照灯、气象、困难 AI 火控补偿。<code>判定值 ≤ 4 为脱靶；否则命中数 = 火力 × 判定值 / 100</code>（四舍五入，单组齐射上限 3）。<br>
    每次命中再掷 <code>2D6 + 口径修正</code> 查<b>部位表</b>：船体 / 舰桥火控 / 主炮塔 / 机关室 / 舵机 / 鱼雷发射组 / 弹药库殉爆 / 船体大破。掷点未穿透该部位装甲则降级为普通船体命中；口径越大越易穿甲，<b>伤害也按口径缩放</b>（14 英寸以上全额、8 英寸约七成、5 英寸约五成）——副炮只能擦伤重甲舰，主炮才打得穿大破与殉爆。船体格归零即沉没。</p>
    <h4>六、鱼雷</h4>
    <p>发射时指定六个<b>绝对航向</b>之一（东 / 东北 / 西北 / 西 / 西南 / 东南），按扇面 <code>[中线, -60°, +60°, -120°, +120°]</code> 布设独立鱼雷算子，逐枚消耗备雷。每回合按速度逐格推进（九三式 3 格/回合、射程 10 格；美舰 2 格/回合、射程 6 格）。舰与鱼雷同步推进，在<b>移动前、舰移动后、雷移动后、以及双方换位穿越</b>四种情形判定接触：鱼雷进入敌舰格即按 <code>0.64 − 目标航速×0.04</code> 判定命中，伤害按 <code>装药 / 浮力系数</code> 计算，附带进水、减速与可能起火。发射管需 3 回合装填。</p>
    <h4>七、探照灯与损管</h4>
    <p>打开探照灯：己方对距其 3 格内目标炮击 DRM +2，但该舰暴露、更易被发现。每回合有 2 点指挥点可用于<b>照明弹</b>与<b>紧急损管</b>（扑灭火势、止住进水、修复一个部位）。起火与进水在 G 阶段持续扣船体格。</p>
    <h4>八、胜负</h4>
    <p>击沉敌方旗舰即获决定性胜利（瓜岛：美军目标雾岛号 / 日军目标华盛顿号；萨沃岛：美军目标鸟海号 / 日军目标堪培拉号）；一方全舰沉没判负；到达剧本回合上限（瓜岛 12 回合 / 萨沃岛 10 回合）则按 VP 裁定（战列舰 4 / 重巡 3 / 轻巡 2 / 驱逐舰 1）。</p>
    <h4>九、AI 难度</h4>
    <p><b>普通</b>：AI 两回合组织一轮雷击，按当前位置直瞄。<b>困难</b>：AI 按目标上回合航迹预测提前量、装备远程重雷的部队每回合连续雷击，并额外获得 <code>+1 炮击 DRM</code> 作为单机难度补偿（仅 AI 方齐射生效，会在战报 DRM 明细中列出）。「建议指令」按钮始终使用基础规划，不会随难度一起变强。</p>
    <h4>十、说明</h4>
    <p>本作是参照桌上版规则制作的<b>可玩简化复刻</b>：保留尺度、双盲同步结算、炮塔射界、三段速度、独立鱼雷算子与部位损伤表；为单机人机对战，把原版的「裁判作图 + 查表」改为自动结算，掷点用可复现的伪随机数。兵力与初始位置为可玩性做了平衡化处理，不追求逐舰史料复原；舰体耐久格经过放大，让一个夜晚能打满 8~12 个回合而不是两三回合互秒。</p>
    <p>两个剧本保留了史实的强弱差：瓜岛美军凭雷达与两艘新型战列舰占优，萨沃岛日军凭夜战训练与九三式鱼雷占优。想挑难度可以换阵营或换 AI 等级。</p>
    <p>史实差异提示：萨沃岛一役盟军虽已装备雷达，却因警戒部署与训练不足未能发挥，本作按「雷达被正常运用」的理想化处理；南达科他号在第二次瓜岛海战中配电故障、雷达全程失效，这一点按史实保留。</p>
    <h4>十一、算子与视图</h4>
    <p>海图算子采用原版<b>双面方形纸算子</b>形制：浅灰纸底、左侧阵营色带、按舰型绘制的<b>实心舰船剪影</b>、左上角舰种缩写（BB / CA / CL / DD）、右上角三段速度序列；算子整体<b>随舰艏航向旋转</b>，剪影尖端即舰艏。顶栏「<b>视图：俯视 / 侧视</b>」可把全部算子整批翻面，对应原版算子的俯视轮廓面与侧视水线面；翻面只改变显示，不影响指令、结算或存档。角标、航向箭头、血条与舰名属于电子化 HUD，不随算子旋转，保证任何航向都能水平阅读。所有剪影均为本项目自绘内联 SVG，不是原版美术素材。</p>
    <h4>十二、海图</h4>
    <p>海图按原版<b>深蓝色硬板地图</b>形制绘制：平涂夜海、双层印刷图廓与四角刻度、行列索引（A–P / 1–10）、每格格号、左下 600 码条形比例尺、右上罗盘玫瑰与右下图名条。原版另附<b>剪下来的独立岛屿纸片</b>，本作把陆地格合并成一片不规则海岸轮廓，加白色裁切边、斜线阴影与投影，表现「放在板图上的一张纸」；岛名印在纸片上。原版海面除岛屿外没有其他特殊地形，本作也不设浅滩、礁石或水深。海图形制只影响绘制，<b>岛屿格、通行与视线遮挡规则一格未改</b>。</p>`;

  /* ---------- 剧本注册表 ----------
     units: sheet 指向 TEMPLATES；heading 为舰艏方向 0..5（0 东 / 3 西）。
     targets.us = 美军需击沉的日军目标 id；targets.ij = 日军需击沉的美军目标 id。 */
  IB.SCENARIOS = {
    guadalcanal: {
      id: 'guadalcanal',
      name: '第二次瓜岛海战 · 铁底湾',
      subtitle: '1942.11.15 · 瓜岛海峡 · 第 64 特混舰队 对 近藤夜间炮击部队',
      era: '1942.11', tagline: '雷达对夜视，16 英寸主炮对九三式鱼雷——十二个三分钟的决斗。',
      forces: '美军 TF64（华盛顿、南达科他 + 2 重巡 + 1 轻巡 + 4 驱逐）　/　日军近藤部队（雾岛 + 2 重巡 + 长良 + 5 驱逐）',
      maxTurn: 12,
      land: ['6,4', '6,5', '7,4', '7,5'],
      islandLabel: { col: 6, row: 4, text: '萨沃岛' }, islandSub: 'SAVO ISLAND',
      events: GC_EVENTS,
      targets: { us: ['i01'], ij: ['u01'] },
      units: [
        { id: 'u01', side: 'us', sheet: 'BB_US', name: '华盛顿号', code: 'BB-56', col: 12, row: 3, heading: 3, flag: true },
        { id: 'u02', side: 'us', sheet: 'BB_US_DAMAGED', name: '南达科他号', code: 'BB-57', col: 11, row: 5, heading: 3 },
        { id: 'u03', side: 'us', sheet: 'CA_US', name: '北安普顿号', code: 'CA-26', col: 12, row: 6, heading: 3 },
        { id: 'u04', side: 'us', sheet: 'CA_US', name: '彭萨科拉号', code: 'CA-24', col: 13, row: 7, heading: 3 },
        { id: 'u05', side: 'us', sheet: 'CL_US', name: '朱诺号', code: 'CL-52', col: 10, row: 7, heading: 3 },
        { id: 'u06', side: 'us', sheet: 'DD_US', name: '沃尔克号', code: 'DD-416', col: 10, row: 2, heading: 3 },
        { id: 'u07', side: 'us', sheet: 'DD_US', name: '本汉姆号', code: 'DD-397', col: 10, row: 4, heading: 3 },
        { id: 'u08', side: 'us', sheet: 'DD_US', name: '格温号', code: 'DD-433', col: 11, row: 1, heading: 3 },
        { id: 'u09', side: 'us', sheet: 'DD_US', name: '普雷斯顿号', code: 'DD-379', col: 13, row: 2, heading: 3 },
        { id: 'i01', side: 'ij', sheet: 'BB_IJ', name: '雾岛号', code: '旗舰', col: 2, row: 4, heading: 0, flag: true },
        { id: 'i02', side: 'ij', sheet: 'CA_IJ', name: '高雄号', code: 'CA', col: 2, row: 6, heading: 0 },
        { id: 'i03', side: 'ij', sheet: 'CA_IJ', name: '爱宕号', code: 'CA', col: 1, row: 5, heading: 0 },
        { id: 'i04', side: 'ij', sheet: 'CL_IJ', name: '长良号', code: 'CL', col: 3, row: 7, heading: 0 },
        { id: 'i05', side: 'ij', sheet: 'DD_IJ', name: '照月号', code: 'DD', col: 3, row: 2, heading: 0 },
        { id: 'i06', side: 'ij', sheet: 'DD_IJ', name: '五月雨号', code: 'DD', col: 1, row: 2, heading: 0 },
        { id: 'i07', side: 'ij', sheet: 'DD_IJ', name: '朝云号', code: 'DD', col: 2, row: 8, heading: 0 },
        { id: 'i08', side: 'ij', sheet: 'DD_IJ', name: '白雪号', code: 'DD', col: 4, row: 5, heading: 0 },
        { id: 'i09', side: 'ij', sheet: 'DD_IJ', name: '电号', code: 'DD', col: 4, row: 1, heading: 0 }
      ]
    },
    savo: {
      id: 'savo',
      name: '萨沃岛海战 · 夜袭',
      subtitle: '1942.08.09 · 铁底湾 · 三川第八舰队 对 盟军南区警戒舰队',
      era: '1942.08', tagline: '日军夜战教科书式的一击：探照灯、鱼雷与八英寸主炮的近距离突袭。',
      forces: '日军第八舰队（鸟海、青叶、古鹰、天龙、夕张、夕凪）　/　盟军南区舰队（堪培拉、芝加哥、帕特森、巴格利、蓝号、拉尔夫·塔尔博特）',
      maxTurn: 10,
      land: ['7,3', '7,4', '8,3'],
      islandLabel: { col: 7, row: 3, text: '萨沃岛' }, islandSub: 'SAVO ISLAND',
      events: SAVO_EVENTS,
      targets: { us: ['s01'], ij: ['v01'] },
      units: [
        { id: 'v01', side: 'us', sheet: 'CA_US', name: '堪培拉号', code: 'CA', col: 11, row: 5, heading: 3, flag: true },
        { id: 'v02', side: 'us', sheet: 'CA_US', name: '芝加哥号', code: 'CA-29', col: 12, row: 4, heading: 3 },
        { id: 'v03', side: 'us', sheet: 'CL_US', name: '帕特森号', code: 'DD', col: 10, row: 3, heading: 3 },
        { id: 'v04', side: 'us', sheet: 'CL_US', name: '巴格利号', code: 'DD', col: 10, row: 6, heading: 3 },
        { id: 'v05', side: 'us', sheet: 'DD_US', name: '蓝号', code: 'DD', col: 12, row: 2, heading: 3 },
        { id: 'v06', side: 'us', sheet: 'DD_US', name: '拉尔夫·塔尔博特号', code: 'DD', col: 13, row: 7, heading: 3 },
        { id: 's01', side: 'ij', sheet: 'CA_IJ', name: '鸟海号', code: '旗舰', col: 2, row: 4, heading: 0, flag: true },
        { id: 's02', side: 'ij', sheet: 'CA_IJ', name: '青叶号', code: 'CA', col: 2, row: 5, heading: 0 },
        { id: 's03', side: 'ij', sheet: 'CA_IJ', name: '古鹰号', code: 'CA', col: 1, row: 6, heading: 0 },
        { id: 's04', side: 'ij', sheet: 'CL_IJ', name: '天龙号', code: 'CL', col: 3, row: 6, heading: 0 },
        { id: 's05', side: 'ij', sheet: 'CL_IJ', name: '夕张号', code: 'CL', col: 3, row: 3, heading: 0 },
        { id: 's06', side: 'ij', sheet: 'DD_IJ', name: '夕凪号', code: 'DD', col: 4, row: 2, heading: 0 }
      ]
    }
  };

  IB.useScenario = function (id) {
    IB.SCENARIO = IB.SCENARIOS[id] || IB.SCENARIOS.guadalcanal;
    return IB.SCENARIO;
  };
  IB.SCENARIO = IB.SCENARIOS.guadalcanal;
  IB.scenarioList = function () {
    return Object.keys(IB.SCENARIOS).map(function (k) {
      var s = IB.SCENARIOS[k];
      return { id: k, name: s.name, subtitle: s.subtitle, era: s.era, tagline: s.tagline,
        forces: s.forces, maxTurn: s.maxTurn, units: s.units.length };
    }).sort(function (a, b) { return a.era.localeCompare(b.era); });
  };
})(window.IB);
