/* 数据层：全局配置、舰种表、阵营、剧本、气象、史实旁白、规则与简报文本 */
window.NW = window.NW || {};
(function (NW) {
  'use strict';

  /* ---------- 全局配置 ---------- */
  NW.CONFIG = {
    COLS: 14,
    ROWS: 10,
    HEX_R: 38,               // 六角格外接圆半径（像素）
    MAX_TURN: 12,
    CP_BASE: 3,              // 每回合基础指挥点
    SCOUT_RADIUS: 3,         // 航空侦察揭示半径
    STRIKE_COST: 2,          // 每次航空出击消耗的舰载机
    RELOAD_AIR: 2,           // 整备阶段航母补充的预备机
    RELOAD_BASE_AIR: 3,      // 陆基机场补充的飞机
    RELOAD_AMMO: 1,          // 整备阶段补充的鱼雷
    CRIT_RATE: 0.12,
    HP_WARN: 0.75,           // 中破阈值
    HP_CRIT: 0.5,            // 大破阈值
    GHOST_TURNS: 3,          // 最后已知舰影保留回合数
    VP: { CV: 4, BB: 2, BASE: 3, OTHER: 1 },
    PHASES: [
      { key: 'intel', name: '索敌', hint: '判定接触、刷新气象与指挥点' },
      { key: 'us', name: '美军行动', hint: '机动、攻击、下达战术指令' },
      { key: 'ij', name: '日军行动', hint: '敌方舰队行动' },
      { key: 'refit', name: '整备', hint: '补给、结算状态、判定胜负' }
    ]
  };

  /* ---------- 内联 SVG 字形（24×24 线稿，stroke=currentColor） ---------- */
  NW.GLYPH = {
    CV: '<path d="M1.5 13.5h21l-2.5 3.5H4z"/><path d="M4 11.5h16v2H4z"/><path d="M13.5 11.5v-4h3.5v4"/><path d="M6 8.5l3-2 3 2"/>',
    BB: '<path d="M1.5 15h21l-2.5 3H4z"/><path d="M6 15v-4h4v4M14 15v-4h4v4"/><path d="M11 11V5h2v6"/><path d="M9 5h6"/>',
    CA: '<path d="M2 15h20l-2.5 3H4.5z"/><path d="M6.5 15v-3.5h3.5V15M14 15v-3.5h3.5V15"/><path d="M11 11.5V7h2v4.5"/>',
    CL: '<path d="M2 15h20l-2.5 3H4.5z"/><path d="M8 15v-3h3v3M13 15v-3h3v3"/><path d="M12 9V4M9.5 6.5L8 5M14.5 6.5L16 5"/>',
    DD: '<path d="M1.5 15.5h21l-2 2.5h-17z"/><path d="M8 15.5v-3h2.5v3M13.5 15.5v-3H16v3"/><path d="M11 12.5V8h2v4.5"/>',
    SS: '<path d="M2 14c3-3 17-3 20 0-3 3-17 3-20 0z"/><path d="M10 11V8h4v3"/><path d="M12 8V5"/>',
    BASE: '<path d="M2 18h20"/><path d="M3.5 14.5l17-4.5"/><path d="M4 9h5v4H4z"/>'
  };

  /* ---------- 舰种表 ----------
     hp 耐久 / armor 装甲 / fire 炮击火力 / gunRange 炮击射程 / acc 命中 /
     eva 规避 / mp 机动点 / detect 索敌 / aa 对空 / torp 雷击火力 /
     torpRange 雷击射程 / ammo 鱼雷备弹 / air 舰载机 / airRange 航空射程 /
     airPower 航空威力 / asw 反潜 / sub 可潜航 / immobile 不可机动            */
  NW.CLASSES = {
    CV: {
      key: 'CV', name: '航空母舰', code: 'CV', glyph: 'CV',
      desc: '舰队主力打击手。航空攻击射程最远，但装甲薄弱、舰载机有限。',
      hp: 110, armor: 6, fire: 10, gunRange: 2, acc: 52, eva: 12, mp: 3,
      detect: 5, aa: 12, torp: 0, torpRange: 0, ammo: 0,
      air: 16, airRange: 8, airPower: 24, asw: 0, sub: false, immobile: false
    },
    BB: {
      key: 'BB', name: '战列舰', code: 'BB', glyph: 'BB',
      desc: '炮战核心。耐久与装甲最高，主炮射程 5 格，机动迟缓。',
      hp: 145, armor: 17, fire: 48, gunRange: 5, acc: 58, eva: 8, mp: 2,
      detect: 3, aa: 9, torp: 0, torpRange: 0, ammo: 0,
      air: 0, airRange: 0, airPower: 0, asw: 0, sub: false, immobile: false
    },
    CA: {
      key: 'CA', name: '重巡洋舰', code: 'CA', glyph: 'CA',
      desc: '炮击与雷击均衡，搭载水上侦察机，兼任舰队前出搜索。',
      hp: 88, armor: 10, fire: 27, gunRange: 4, acc: 60, eva: 16, mp: 3,
      detect: 5, aa: 8, torp: 15, torpRange: 3, ammo: 2,
      air: 0, airRange: 0, airPower: 0, asw: 1, sub: false, immobile: false
    },
    CL: {
      key: 'CL', name: '轻巡洋舰', code: 'CL', glyph: 'CL',
      desc: '防空与反潜掩护舰，对空火力最高，可为友舰分担空袭。',
      hp: 72, armor: 7, fire: 18, gunRange: 4, acc: 64, eva: 19, mp: 4,
      detect: 4, aa: 18, torp: 9, torpRange: 3, ammo: 2,
      air: 0, airRange: 0, airPower: 0, asw: 5, sub: false, immobile: false
    },
    DD: {
      key: 'DD', name: '驱逐舰', code: 'DD', glyph: 'DD',
      desc: '机动最快、规避最高。鱼雷威力大，反潜能力最强。',
      hp: 50, armor: 3, fire: 13, gunRange: 3, acc: 66, eva: 28, mp: 5,
      detect: 4, aa: 6, torp: 24, torpRange: 3, ammo: 3,
      air: 0, airRange: 0, airPower: 0, asw: 9, sub: false, immobile: false
    },
    SS: {
      key: 'SS', name: '潜艇', code: 'SS', glyph: 'SS',
      desc: '潜航时几乎无法被发现，雷击后暴露位置。',
      hp: 42, armor: 2, fire: 9, gunRange: 2, acc: 56, eva: 34, mp: 3,
      detect: 3, aa: 0, torp: 28, torpRange: 2, ammo: 3,
      air: 0, airRange: 0, airPower: 0, asw: 0, sub: true, immobile: false
    },
    BASE: {
      key: 'BASE', name: '陆基航空基地', code: 'BASE', glyph: 'BASE',
      desc: '中途岛机场。不可移动，可出击陆基机并提供大范围索敌。',
      hp: 150, armor: 16, fire: 0, gunRange: 0, acc: 0, eva: 0, mp: 0,
      detect: 7, aa: 15, torp: 0, torpRange: 0, ammo: 0,
      air: 14, airRange: 7, airPower: 24, asw: 0, sub: false, immobile: true
    }
  };

  /* ---------- 阵营 ---------- */
  NW.FACTIONS = {
    us: {
      key: 'us', name: '美国太平洋舰队', short: '美军', tag: 'USN',
      color: 'var(--us)', traitName: '雷达与密码破译',
      trait: '索敌 +1 · 指挥点 +1 · 炮击命中 +5 · 对空 +3 · 舰载机补充 +1',
      detect: 1, cp: 1, gunAcc: 5, airAcc: 0, airPower: 1, aa: 3, airReload: 1
    },
    ij: {
      key: 'ij', name: '日本联合舰队', short: '日军', tag: 'IJN',
      color: 'var(--ij)', traitName: '精锐航空队',
      trait: '航空威力 +12% · 航空命中 +8',
      detect: 0, cp: 0, gunAcc: 0, airAcc: 8, airPower: 1.12, aa: 0, airReload: 0
    }
  };

  /* ---------- 剧本：中途岛 1942 ---------- */
  NW.SCENARIO = {
    name: '中途岛 1942 · AF 缺口',
    subtitle: '1942.06.04 · 太平洋 · 第 16 / 17 特混舰队 对 第一机动部队',
    land: ['11,4', '12,4', '11,5', '12,5'],
    islandLabel: { col: 11, row: 5, text: '中途岛' },
    // 美军初始情报：密码破译 + PBY 巡逻机通报，第 1 回合已判明日军航母编队方位
    intelHint: { col: 3, row: 4, turns: 3 },
    intelReveal: { us: ['j01', 'j02', 'j03', 'j04'], ij: [] },
    units: [
      // 美军：第 16 / 17 特混舰队 + 中途岛陆基航空队
      { id: 'u01', side: 'us', name: '企业号', code: 'CV-6', cls: 'CV', col: 10, row: 1, flag: true },
      { id: 'u02', side: 'us', name: '大黄蜂号', code: 'CV-8', cls: 'CV', col: 11, row: 1 },
      { id: 'u03', side: 'us', name: '约克城号', code: 'CV-5', cls: 'CV', col: 9, row: 2, hp: 95, note: '珊瑚海战损抢修后仓促出战，耐久未满' },
      { id: 'u04', side: 'us', name: '北安普顿号', code: 'CA-26', cls: 'CA', col: 9, row: 0 },
      { id: 'u05', side: 'us', name: '彭萨科拉号', code: 'CA-24', cls: 'CA', col: 12, row: 1 },
      { id: 'u06', side: 'us', name: '亚特兰大号', code: 'CL-51', cls: 'CL', col: 10, row: 2 },
      { id: 'u07', side: 'us', name: '哈曼号', code: 'DD-412', cls: 'DD', col: 8, row: 1 },
      { id: 'u08', side: 'us', name: '鹦鹉螺号', code: 'SS-168', cls: 'SS', col: 6, row: 4 },
      { id: 'u09', side: 'us', name: '中途岛航空基地', code: 'AF', cls: 'BASE', col: 11, row: 4 },
      // 日军：南云忠一第一机动部队
      { id: 'j01', side: 'ij', name: '赤城号', code: '旗舰', cls: 'CV', col: 2, row: 3, flag: true },
      { id: 'j02', side: 'ij', name: '加贺号', code: 'CV', cls: 'CV', col: 2, row: 4 },
      { id: 'j03', side: 'ij', name: '苍龙号', code: 'CV', cls: 'CV', col: 3, row: 2 },
      { id: 'j04', side: 'ij', name: '飞龙号', code: 'CV', cls: 'CV', col: 3, row: 5 },
      { id: 'j05', side: 'ij', name: '榛名号', code: 'BB', cls: 'BB', col: 1, row: 4 },
      { id: 'j06', side: 'ij', name: '利根号', code: 'CA · 侦察机', cls: 'CA', col: 4, row: 1, detect: 6 },
      { id: 'j07', side: 'ij', name: '筑摩号', code: 'CA', cls: 'CA', col: 4, row: 6, detect: 6 },
      { id: 'j08', side: 'ij', name: '野分号', code: 'DD', cls: 'DD', col: 1, row: 2 },
      { id: 'j09', side: 'ij', name: '伊-168', code: 'SS', cls: 'SS', col: 7, row: 7 }
    ]
  };

  /* ---------- 气象 ---------- */
  NW.WEATHER = [
    { key: 'clear', name: '晴朗', desc: '能见度良好，各武器无修正', detect: 0, airAcc: 0, gunAcc: 0, weight: 5 },
    { key: 'cloud', name: '层云', desc: '云层遮蔽：索敌 -1，航空命中 -8', detect: -1, airAcc: -8, gunAcc: 0, weight: 3 },
    { key: 'squall', name: '雷雨', desc: '暴雨：索敌 -2，航空命中 -18，炮击命中 -5', detect: -2, airAcc: -18, gunAcc: -5, weight: 2 }
  ];

  /* ---------- 史实旁白（仅叙述，不改变玩家自由度） ---------- */
  NW.EVENTS = {
    1: '【AF 缺水】密码破译确认日军目标为中途岛。第 16、17 特混舰队已在中途岛东北方隐蔽待机，南云机动部队自西北逼近。',
    2: '【第一波攻击】日军 108 架舰载机空袭中途岛；陆基机群起飞迎击，机场跑道与机库遭到破坏。',
    3: '【迟到的侦察机】利根号弹射器故障，搜索扇面的侦察机迟发约半小时；此时美军航母的位置仍未判明。',
    4: '【换弹令】南云部队在「换装陆用炸弹」与「保留鱼雷」之间反复变更，甲板上堆满弹药与油料。',
    5: '【五分钟】SBD 无畏式俯冲轰炸机自云隙扑向航母，赤城、加贺、苍龙相继中弹起火。',
    6: '【飞龙孤军】仅存的飞龙号组织反击，两波攻击重创约克城号。',
    8: '【回收与整备】双方回收舰载机、清点战损；夜幕将至，水面舰艇开始向战场中央靠拢。',
    10: '【夜战边缘】能见度下降，炮战与雷击成为主要手段，潜艇与前出驱逐舰的接触报告左右着下一次抉择。',
    12: '【战役落幕】中途岛海战就此定局：日本海军失去了四艘主力航母与大批精锐机组，太平洋战场的主动权就此易手。'
  };

  /* ---------- 规则速查（HTML） ---------- */
  NW.RULES_HTML = `
    <h4>一、回合结构</h4>
    <p>每回合四个阶段：<b>索敌 → 美军行动 → 日军行动 → 整备</b>。行动阶段内，每艘舰可<b>机动一次、攻击一次</b>，顺序自由。整备阶段补给鱼雷与预备机、结算起火/进水、判定胜负。</p>
    <h4>二、索敌与迷雾</h4>
    <p>接触判定：<code>索敌半径 + 阵营修正 + 气象修正</code>，取己方全部存活单位的最大值。未接触敌舰不显示，仅在最后位置保留虚线舰影（最多 3 回合）。<br>
    潜艇潜航时，只有距离 ≤2 格、进入驱逐/轻巡声呐范围（≤3 格）、或被航空侦察覆盖时才会暴露；雷击后本回合暴露。<br>
    阵营特性：美军「雷达与密码破译」索敌 +1、指挥点 +1、炮击命中 +5、对空 +3、每回合舰载机补充 +1；日军「精锐航空队」航空威力 +12%、航空命中 +8。</p>
    <h4>三、三类攻击</h4>
    <p><b>炮击</b>：射程内且视线不被中途岛陆地阻挡；命中随距离递减（每超出 2 格 -4），伤害扣减 90% 装甲。<br>
    <b>雷击</b>：射程 2–3 格，高伤且仅扣减 50% 装甲，每次消耗 1 枚鱼雷；<b>鱼雷无法攻击陆上机场</b>。<br>
    <b>航空攻击</b>：射程 7–8 格、无视地形；命中受目标对空、邻近护航舰对空与气象削减；每次出击消耗 2 架舰载机，另按对空产生 1–4 架战损。舰载机不足 2 架则无法出击，整备阶段航母补充 2 架（美军 3 架）、陆基机场 3 架。</p>
    <h4>四、命中与伤害</h4>
    <p><code>命中率 = 基础命中 - 目标规避 - 距离/气象/战损修正 - 对空修正</code>，钳制在 10%–95%。<br>
    <code>伤害 = 武器威力 × 随机波动 - 装甲 × 系数</code>（炮击 0.9 / 雷击 0.5 / 航空 0.7），最低 2 点。<br>
    12% 概率<b>暴击</b>：1.5 倍伤害并附加「起火」（每回合 -3 耐久、命中 -8）或「进水」（机动 -1、规避 -6）。<br>
    耐久低于 75% / 50% 进入<b>中破 / 大破</b>，火力与命中下降。耐久归零即沉没。</p>
    <h4>五、战术指令（消耗指挥点）</h4>
    <p><b>航空侦察</b>：揭示指定格 3 格半径内的敌军，持续本回合。<b>紧急损管</b>：指定舰恢复 10 点耐久并清除起火/进水。<b>施放烟幕</b>：指定舰本回合规避 +20。<b>集中射击</b>：指定舰下一次攻击命中 +15。</p>
    <h4>六、胜负</h4>
    <p>美军击沉<b>日军 ≥3 艘航母</b>（南云机动部队仅余 1 艘或全灭）即获决定性胜利；日军击沉<b>美军全部 3 艘航母并摧毁中途岛机场</b>则 MI 作战达成；一方全舰沉没判负。<br>
    第 12 回合结束按 VP 裁定：航母 4 分、机场 3 分、战列舰 2 分、其余 1 分。</p>
    <h4>七、说明</h4>
    <p>本作为历史题材的抽象兵棋，鱼雷/舰载机以可补给的点数抽象，双方初始位置与兵力为可玩性做了平衡化处理，不追求逐舰逐机的史料复原。</p>`;

  /* ---------- 作战简报 / 历史背景（HTML） ---------- */
  NW.BRIEF_HTML = `
    <div class="brief-head">
      <div class="brief-kicker">MI 作战 · 1942 年 6 月 4 日 · 太平洋中部</div>
      <div class="brief-title">中途岛 1942 · AF 缺口</div>
      <div class="brief-sub">美国太平洋舰队 第 16 / 17 特混舰队　—　日本联合舰队 第一机动部队</div>
    </div>
    <p>1942 年 6 月，太平洋战争进入转折点。珍珠港之后连战连捷的日本海军，以夺取中途岛、诱出并歼灭美军航母为目的发动「MI 作战」。南云忠一中将率四艘主力航母——<b>赤城、加贺、苍龙、飞龙</b>——自西北方向逼近，配属高速战列舰榛名、重巡利根与筑摩担任前出侦察。</p>
    <p>但美军已破译 JN-25 密码。以「AF 缺水」为饵确认目标后，尼米兹上将把仅有的三艘航母——<b>企业号、大黄蜂号</b>与珊瑚海战后仓促抢修的<b>约克城号</b>——隐蔽部署于中途岛东北方，与岛上陆基航空队形成夹击之势。</p>
    <p>一边是训练精良、协同熟练却近乎盲目的舰载机队；一边是情报在手、兵力处于劣势的伏击者。这一天，<b>航母第一次取代战列舰成为海战的主角</b>，而胜负将由侦察、决断与几分钟的窗口决定。</p>
    <div class="brief-grid">
      <div><span class="brief-tag">历史时期</span>二战 · 太平洋战争中期（1942.06）</div>
      <div><span class="brief-tag">参战势力</span>美国海军太平洋舰队 / 日本海军联合舰队</div>
      <div><span class="brief-tag">主要战役</span>中途岛海战（MI 作战）</div>
      <div><span class="brief-tag">战场要素</span>中途岛陆地与机场、双方航母编队、前出巡洋舰与潜艇</div>
    </div>
    <p class="brief-note">你的任务：以美军击沉日军三艘以上航母、打垮南云机动部队；或以日军击沉美军全部航母并摧毁中途岛机场，达成 MI 作战。史实旁白仅作氛围提示，战局由你决定。</p>`;

  /* ---------- 剧本注册表 ----------
     战术级规则（舰种、公式、四阶段）由全部剧本共用；每场战役只提供地图、兵力、
     情报、旁白、简报与胜利线。新增战役 = 往本表加一个对象，不改规则层。      */

  // 中途岛：补齐剧本元数据
  NW.SCENARIO.id = 'midway';
  NW.SCENARIO.islandSub = 'MIDWAY · AF';
  NW.SCENARIO.era = '1942.06';
  NW.SCENARIO.forces = '美军 第 16 / 17 特混舰队 + 中途岛陆基航空队　/　日军 南云第一机动部队';
  NW.SCENARIO.difficulty = '均衡';
  NW.SCENARIO.tagline = '密码破译下的设伏，四艘航母在五分钟内决定太平洋的主动权。';
  NW.SCENARIO.events = NW.EVENTS;
  NW.SCENARIO.brief = NW.BRIEF_HTML;
  NW.SCENARIO.victory = {
    cvRemainingToWin: 1, maxTurn: 12,
    usReason: '南云第一机动部队主力覆灭，中途岛海战决定性胜利。',
    ijReason: '美军航母尽失且中途岛机场被摧毁，MI 作战达成。'
  };
  NW.SCENARIO.rulesNote = '本剧本胜利条件：美军击沉日军 ≥3 艘航母（日军仅余 1 艘或全灭）即胜；日军击沉美军全部 3 艘航母并摧毁中途岛机场则达成 MI 作战；第 12 回合按 VP 裁定。';

  /* 第二剧本：珊瑚海 1942.05 —— 史上第一次双方舰队互不见面的航母对决，中途岛的前奏 */
  var CORAL_EVENTS = {
    1: '【MO 作战】密码破译显示日军将以海路进攻莫尔兹比港。列克星敦号与约克城号在珊瑚海会合设伏，第五航空战队自东北方向南下。',
    2: '【误报】日军侦察机把油船误报为航母，攻击机群扑空；美军机群则找到并击沉了轻型航母祥凤号。',
    3: '【第一次航母对决】双方水面舰队始终互不见面，海战史上第一次完全由舰载机决定胜负。',
    4: '【列克星敦之殇】航空汽油蒸汽引爆，列克星敦号被迫弃舰；约克城号带伤撤离。',
    5: '【战略后果】日军虽占战术上风，但翔鹤受创、瑞鹤机组损失惨重，两舰缺席一个月后的中途岛。',
    8: '【战线北移】珊瑚海之后，双方把目光转向中太平洋的 AF。'
  };
  var CORAL_BRIEF = `
    <div class="brief-head">
      <div class="brief-kicker">MO 作战 · 1942 年 5 月 7–8 日 · 珊瑚海</div>
      <div class="brief-title">珊瑚海 1942 · 莫尔兹比</div>
      <div class="brief-sub">美国海军第 17 / 11 特混舰队　—　日本海军第五航空战队 · MO 攻略部队</div>
    </div>
    <p>中途岛之前一个月，太平洋上爆发了<b>人类历史上第一次航母对航母的海战</b>。日军为夺取新几内亚的莫尔兹比港发动「MO 作战」，派出翔鹤、瑞鹤两艘精锐航母与轻型航母祥凤掩护登陆船团。</p>
    <p>美军同样破译了日军密码，以<b>列克星敦号</b>与<b>约克城号</b>两艘航母迎击。两支舰队始终没有看见对方的水面舰艇——所有的交战都由侦察机与舰载机完成。这决定了本剧本的情报权重：谁先找到对方，谁就能先出手。</p>
    <p>战术上日军击沉了列克星敦号，战略上却失去了两艘航母与大批机组，直接削弱了南云部队一个月后的中途岛兵力。这场「没有赢家的胜利」正是中途岛的序幕。</p>
    <div class="brief-grid">
      <div><span class="brief-tag">历史时期</span>二战 · 太平洋战争（1942.05）</div>
      <div><span class="brief-tag">参战势力</span>美国海军特混舰队 / 日本海军第五航空战队</div>
      <div><span class="brief-tag">主要战役</span>珊瑚海海战（MO 作战）</div>
      <div><span class="brief-tag">战场要素</span>莫尔兹比港陆基航空队、双方航母编队、前出巡洋舰与潜艇</div>
    </div>
    <p class="brief-note">你的任务：以美军击沉日军三艘航母、彻底挫败 MO 作战；或以日军击沉美军两艘航母并摧毁莫尔兹比港基地。史实旁白仅作氛围提示。</p>`;

  /* 第三剧本：东所罗门 1942.08 —— 瓜岛拉锯，陆基机场第一次成为海战主角 */
  var ES_EVENTS = {
    1: '【瓜岛增援】日军以龙骧号轻型航母前出诱敌，掩护增援船团驶向瓜达尔卡纳尔；亨德森机场的陆基机群已经进驻。',
    2: '【诱饵】龙骧号被美军侦察机发现并遭集中攻击，南云主力趁搜索扇面尚未闭合时寻找美军航母。',
    3: '【企业号重创】日军俯冲轰炸机突破防空网，企业号中弹起火；北卡罗来纳号的高炮火网首次显示价值。',
    4: '【机场不沉】亨德森机场几度遭炮击却始终未被摧毁，成为此后半年所罗门战局的支点。',
    6: '【消耗战】双方舰载机与机组损失惨重，日军增援船团被迫折返。'
  };
  var ES_BRIEF = `
    <div class="brief-head">
      <div class="brief-kicker">カ号作战 · 1942 年 8 月 24–25 日 · 所罗门群岛</div>
      <div class="brief-title">东所罗门 1942 · 亨德森</div>
      <div class="brief-sub">美军第 11 / 16 特混舰队 + 亨德森机场　—　日军南云第一机动部队</div>
    </div>
    <p>中途岛两个月后，战场南移到瓜达尔卡纳尔。美军占领了岛上的机场并命名为<b>亨德森机场</b>，从此陆基航空兵第一次成为南太平洋海战的主角：它是不沉的航母，也是日军必须拔掉的钉子。</p>
    <p>南云部队以轻型航母<b>龙骧号</b>前出充当诱饵，翔鹤、瑞鹤在后寻机决战；美军以萨拉托加、企业两艘航母迎击，并首次投入新型高速战列舰<b>北卡罗来纳号</b>担任防空掩护。</p>
    <p>本剧本的关键词是<b>机场</b>：亨德森机场既提供额外的航空出击与索敌，也是日军必须摧毁的目标。谁先掌握它，谁就掌握补给线。</p>
    <div class="brief-grid">
      <div><span class="brief-tag">历史时期</span>二战 · 瓜达尔卡纳尔战役（1942.08）</div>
      <div><span class="brief-tag">参战势力</span>美军第 11 / 16 特混舰队 / 日军第一机动部队</div>
      <div><span class="brief-tag">主要战役</span>东所罗门海战</div>
      <div><span class="brief-tag">战场要素</span>亨德森机场、防空战列舰、诱饵轻母、增援船团</div>
    </div>
    <p class="brief-note">你的任务：以美军击沉日军三艘航母、彻底挫败瓜岛增援；或以日军击沉美军两艘航母并摧毁亨德森机场。史实旁白仅作氛围提示。</p>`;

  /* 第四剧本：圣克鲁斯 1942.10 —— 无陆基支援的纯航母对决 */
  var SC_EVENTS = {
    1: '【南太平洋决战】日军以三艘航母寻求决战；美军只有企业号与大黄蜂号可用，且没有陆基机场可依靠。',
    2: '【雷达警戒】美军雷达提前发现来袭机群，但战斗机引导与防空火网仍难以完全挡住训练有素的日军机组。',
    3: '【大黄蜂之殇】大黄蜂号被鱼雷与炸弹重创，最终弃舰；企业号带伤撤离战场。',
    4: '【惨胜】日军击沉一艘美军航母，却损失了无法补充的精锐飞行员——战术上的胜利，战略上的失败。',
    7: '【转折点】此役之后，日军再也无力发动大规模航母攻势。'
  };
  var SC_BRIEF = `
    <div class="brief-head">
      <div class="brief-kicker">1942 年 10 月 26 日 · 圣克鲁斯群岛以北</div>
      <div class="brief-title">圣克鲁斯 1942 · 南太平洋</div>
      <div class="brief-sub">美军第 16 特混舰队　—　日军南云第一机动部队</div>
    </div>
    <p>瓜岛拉锯两个月后，双方航母再次在南太平洋正面相撞。这一次美军<b>没有陆基机场支援</b>：可用的航母只剩<b>企业号</b>与<b>大黄蜂号</b>，而日军投入翔鹤、瑞鹤与轻型航母瑞凤。</p>
    <p>美军拥有雷达、损管与情报优势；日军仍保有数量更多、训练更充分的舰载机队。这是四场战役中最接近「纯航母对决」的一局——没有岛屿可躲，没有机场补充飞机，每一次出击都在消耗不可再生的机组。</p>
    <p>史上日军击沉大黄蜂号，取得战术胜利，却因飞行员损失过重而在战略上彻底输掉了消耗战。游戏里你可以改写这个结局，但会打得最吃力。</p>
    <div class="brief-grid">
      <div><span class="brief-tag">历史时期</span>二战 · 瓜达尔卡纳尔战役（1942.10）</div>
      <div><span class="brief-tag">参战势力</span>美军第 16 特混舰队 / 日军第一机动部队</div>
      <div><span class="brief-tag">主要战役</span>圣克鲁斯群岛海战</div>
      <div><span class="brief-tag">战场要素</span>无陆地与机场、纯航母对决、不可再生的舰载机</div>
    </div>
    <p class="brief-note">你的任务：以劣势兵力击沉日军两艘以上航母；或以日军击沉企业号与大黄蜂号，赢得一场干净的战术胜利。史实旁白仅作氛围提示。</p>`;

  NW.SCENARIOS = {
    midway: NW.SCENARIO,
    coralSea: {
      id: 'coralSea',
      name: '珊瑚海 1942 · 莫尔兹比',
      subtitle: '1942.05.07 · 珊瑚海 · 第 17 / 11 特混舰队 对 第五航空战队',
      era: '1942.05',
      forces: '美军 第 17 / 11 特混舰队 + 莫尔兹比港　/　日军 第五航空战队 · MO 攻略部队',
      difficulty: '均衡',
      tagline: '史上第一次双方水面舰队互不见面的航母对决，中途岛的序幕。',
      land: ['12,6', '13,6', '12,7'],
      islandLabel: { col: 12, row: 7, text: '莫尔兹比' },
      islandSub: 'PORT MORESBY · MO',
      intelHint: { col: 4, row: 4, turns: 2 },
      intelReveal: { us: ['c09', 'c10'], ij: [] },
      events: CORAL_EVENTS,
      brief: CORAL_BRIEF,
      victory: {
        cvRemainingToWin: 0, maxTurn: 10,
        usReason: '日军航母编队全灭，MO 作战被彻底挫败，莫尔兹比港保住了。',
        ijReason: '美军航母尽失且莫尔兹比港基地被摧毁，MO 作战达成。'
      },
      rulesNote: '本剧本胜利条件：美军击沉日军全部 3 艘航母即胜；日军击沉美军 2 艘航母并摧毁莫尔兹比港基地则达成 MO 作战；第 10 回合按 VP 裁定。',
      units: [
        { id: 'c01', side: 'us', name: '列克星敦号', code: 'CV-2', cls: 'CV', col: 10, row: 2, flag: true },
        { id: 'c02', side: 'us', name: '约克城号', code: 'CV-5', cls: 'CV', col: 11, row: 3 },
        { id: 'c03', side: 'us', name: '新奥尔良号', code: 'CA-32', cls: 'CA', col: 9, row: 1 },
        { id: 'c04', side: 'us', name: '芝加哥号', code: 'CA-29', cls: 'CA', col: 12, row: 1 },
        { id: 'c05', side: 'us', name: '圣胡安号', code: 'CL-54', cls: 'CL', col: 10, row: 4 },
        { id: 'c06', side: 'us', name: '菲尔普斯号', code: 'DD-360', cls: 'DD', col: 8, row: 3 },
        { id: 'c07', side: 'us', name: 'S-42号', code: 'SS', cls: 'SS', col: 6, row: 6 },
        { id: 'c08', side: 'us', name: '莫尔兹比港航空基地', code: 'MO', cls: 'BASE', col: 12, row: 6 },
        { id: 'c09', side: 'ij', name: '翔鹤号', code: '旗舰', cls: 'CV', col: 3, row: 3, flag: true },
        { id: 'c10', side: 'ij', name: '瑞鹤号', code: 'CV', cls: 'CV', col: 3, row: 5 },
        { id: 'c11', side: 'ij', name: '祥凤号', code: 'CVL', cls: 'CV', col: 5, row: 7, hp: 72, note: '轻型航母，护航 MO 攻略船团' },
        { id: 'c12', side: 'ij', name: '妙高号', code: 'CA', cls: 'CA', col: 2, row: 4 },
        { id: 'c13', side: 'ij', name: '羽黑号', code: 'CA', cls: 'CA', col: 2, row: 6 },
        { id: 'c14', side: 'ij', name: '古鹰号', code: 'CA · 侦察机', cls: 'CA', col: 4, row: 1, detect: 6 },
        { id: 'c15', side: 'ij', name: '夕张号', code: 'CL', cls: 'CL', col: 4, row: 6 },
        { id: 'c16', side: 'ij', name: '时津风号', code: 'DD', cls: 'DD', col: 1, row: 3 },
        { id: 'c17', side: 'ij', name: '伊-28', code: 'SS', cls: 'SS', col: 7, row: 8 }
      ]
    },
    eastSolomons: {
      id: 'eastSolomons',
      name: '东所罗门 1942 · 亨德森',
      subtitle: '1942.08.24 · 所罗门群岛 · 第 11 / 16 特混舰队 对 第一机动部队',
      era: '1942.08',
      forces: '美军 第 11 / 16 特混舰队 + 亨德森机场　/　日军 南云第一机动部队',
      difficulty: '偏易',
      tagline: '瓜岛拉锯中的航母对决，陆基机场第一次成为海战主角。',
      land: ['11,5', '12,5', '11,6', '12,6'],
      islandLabel: { col: 11, row: 6, text: '瓜达尔卡纳尔' },
      islandSub: 'GUADALCANAL · HENDERSON',
      intelHint: { col: 3, row: 4, turns: 2 },
      intelReveal: { us: ['e10', 'e11'], ij: [] },
      events: ES_EVENTS,
      brief: ES_BRIEF,
      victory: {
        cvRemainingToWin: 0, maxTurn: 10,
        usReason: '日军航母编队全灭，瓜岛增援被彻底挫败，亨德森机场保住了。',
        ijReason: '美军航母尽失且亨德森机场被摧毁，日军掌握所罗门制海权。'
      },
      rulesNote: '本剧本胜利条件：美军击沉日军全部 3 艘航母即胜；日军击沉美军 2 艘航母并摧毁亨德森机场则达成作战目标；第 10 回合按 VP 裁定。美军编有防空战列舰北卡罗来纳号与亨德森机场。',
      units: [
        { id: 'e01', side: 'us', name: '萨拉托加号', code: 'CV-3', cls: 'CV', col: 10, row: 1, flag: true },
        { id: 'e02', side: 'us', name: '企业号', code: 'CV-6', cls: 'CV', col: 11, row: 2, hp: 95 },
        { id: 'e03', side: 'us', name: '北卡罗来纳号', code: 'BB-55', cls: 'BB', col: 9, row: 3, aa: 18, note: '新型高速战列舰，专职防空掩护' },
        { id: 'e04', side: 'us', name: '明尼阿波利斯号', code: 'CA-36', cls: 'CA', col: 9, row: 0 },
        { id: 'e05', side: 'us', name: '新奥尔良号', code: 'CA-32', cls: 'CA', col: 12, row: 1 },
        { id: 'e06', side: 'us', name: '亚特兰大号', code: 'CL-51', cls: 'CL', col: 10, row: 3 },
        { id: 'e07', side: 'us', name: '弗莱彻号', code: 'DD-445', cls: 'DD', col: 8, row: 2 },
        { id: 'e08', side: 'us', name: 'S-44号', code: 'SS', cls: 'SS', col: 6, row: 5 },
        { id: 'e09', side: 'us', name: '亨德森机场', code: 'AF', cls: 'BASE', col: 11, row: 5 },
        { id: 'e10', side: 'ij', name: '翔鹤号', code: '旗舰', cls: 'CV', col: 2, row: 3, flag: true },
        { id: 'e11', side: 'ij', name: '瑞鹤号', code: 'CV', cls: 'CV', col: 2, row: 5 },
        { id: 'e12', side: 'ij', name: '龙骧号', code: 'CVL', cls: 'CV', col: 5, row: 7, hp: 85, note: '轻型航母，前出充当诱饵' },
        { id: 'e13', side: 'ij', name: '比叡号', code: 'BB', cls: 'BB', col: 1, row: 4 },
        { id: 'e14', side: 'ij', name: '利根号', code: 'CA · 侦察机', cls: 'CA', col: 4, row: 1, detect: 6 },
        { id: 'e15', side: 'ij', name: '筑摩号', code: 'CA', cls: 'CA', col: 4, row: 6, detect: 6 },
        { id: 'e16', side: 'ij', name: '时津风号', code: 'DD', cls: 'DD', col: 1, row: 2 },
        { id: 'e17', side: 'ij', name: '伊-19', code: 'SS', cls: 'SS', col: 7, row: 8 }
      ]
    },
    santaCruz: {
      id: 'santaCruz',
      name: '圣克鲁斯 1942 · 南太平洋',
      subtitle: '1942.10.26 · 圣克鲁斯群岛 · 第 16 特混舰队 对 第一机动部队',
      era: '1942.10',
      forces: '美军 第 16 特混舰队（无陆基支援）　/　日军 南云第一机动部队',
      difficulty: '速决',
      tagline: '两艘航母对三艘，没有机场可依靠——日军战术胜利、战略失败的一战。',
      land: [],
      islandLabel: null,
      islandSub: '',
      intelHint: { col: 3, row: 4, turns: 2 },
      intelReveal: { us: [], ij: [] },
      events: SC_EVENTS,
      brief: SC_BRIEF,
      victory: {
        cvRemainingToWin: 1, maxTurn: 10,
        usReason: '日军机动部队航母损失过半，美军以劣势兵力守住了南太平洋战线。',
        ijReason: '企业号与大黄蜂号双双沉没，日军赢得一场干净的战术胜利。'
      },
      rulesNote: '本剧本胜利条件：美军以劣势兵力击沉日军 ≥2 艘航母（日军仅余 1 艘）即胜；日军击沉企业号与大黄蜂号即胜；第 10 回合按 VP 裁定。全图无陆地，炮击视线不受遮挡；美军两艘航母经雷达预警与损管强化。',
      units: [
        { id: 's01', side: 'us', name: '企业号', code: 'CV-6', cls: 'CV', col: 10, row: 2, flag: true, hp: 145, maxHp: 145, armor: 10, eva: 18, note: '雷达预警与强化损管，耐久上限提升' },
        { id: 's02', side: 'us', name: '大黄蜂号', code: 'CV-8', cls: 'CV', col: 11, row: 3, hp: 145, maxHp: 145, armor: 10, eva: 18, note: '雷达预警与强化损管，耐久上限提升' },
        { id: 's03', side: 'us', name: '南达科他号', code: 'BB-57', cls: 'BB', col: 9, row: 1, aa: 18, note: '防空战列舰，密集高炮火网' },
        { id: 's04', side: 'us', name: '北安普顿号', code: 'CA-26', cls: 'CA', col: 9, row: 4 },
        { id: 's05', side: 'us', name: '彭萨科拉号', code: 'CA-24', cls: 'CA', col: 12, row: 1 },
        { id: 's06', side: 'us', name: '朱诺号', code: 'CL-52', cls: 'CL', col: 10, row: 4 },
        { id: 's07', side: 'us', name: '莫里号', code: 'DD-401', cls: 'DD', col: 8, row: 3 },
        { id: 's08', side: 'us', name: '鹦鹉螺号', code: 'SS-168', cls: 'SS', col: 6, row: 6 },
        { id: 's09', side: 'ij', name: '翔鹤号', code: '旗舰', cls: 'CV', col: 2, row: 3, flag: true },
        { id: 's10', side: 'ij', name: '瑞鹤号', code: 'CV', cls: 'CV', col: 2, row: 5 },
        { id: 's11', side: 'ij', name: '瑞凤号', code: 'CVL', cls: 'CV', col: 4, row: 7, hp: 95, note: '轻型航母' },
        { id: 's12', side: 'ij', name: '比叡号', code: 'BB', cls: 'BB', col: 1, row: 4 },
        { id: 's13', side: 'ij', name: '利根号', code: 'CA · 侦察机', cls: 'CA', col: 4, row: 1, detect: 6 },
        { id: 's14', side: 'ij', name: '筑摩号', code: 'CA', cls: 'CA', col: 4, row: 6, detect: 6 },
        { id: 's15', side: 'ij', name: '铃谷号', code: 'CA', cls: 'CA', col: 3, row: 8 },
        { id: 's16', side: 'ij', name: '野分号', code: 'DD', cls: 'DD', col: 1, row: 2 },
        { id: 's17', side: 'ij', name: '伊-21', code: 'SS', cls: 'SS', col: 7, row: 8 }
      ]
    }
  };

  /* 切换当前剧本：所有模块仍统一读 NW.SCENARIO，避免规则层按剧本名分支 */
  NW.useScenario = function (id) {
    if (NW.SCENARIOS[id]) NW.SCENARIO = NW.SCENARIOS[id];
    return NW.SCENARIO;
  };
  NW.scenarioList = function () {
    return Object.keys(NW.SCENARIOS).map(function (k) {
      var s = NW.SCENARIOS[k];
      return {
        id: k, name: s.name, subtitle: s.subtitle, era: s.era || '',
        forces: s.forces || '', difficulty: s.difficulty || '均衡',
        tagline: s.tagline || '', maxTurn: (s.victory && s.victory.maxTurn) || 12,
        units: s.units.length
      };
    }).sort(function (a, b) { return a.era.localeCompare(b.era); }); // 按史实编年排列
  };
})(window.NW);
