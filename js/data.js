/* ============================================================
   data.js — 数据层：舰船档案、美军巡逻队、战损/部位表、术语、剪影
   全部挂在全局 SN 命名空间，无 import/export，供 file:// 直接打开
   ============================================================ */
window.SN = window.SN || {};
(function (SN) {
'use strict';

/* ---------- 全局常量 ---------- */
SN.TURN_SECONDS = 60;      // 每回合推进 60 秒
SN.KNOT_MPS = 0.514444;    // 1 节 = 0.514444 米/秒
SN.MAX_RANGE = 20000;      // 海图显示半径（米）
SN.TORP_RANGE = 9000;      // 九三式鱼雷有效射程（米）
SN.TORP_SPEED = 49;        // 九三式航速（节）
SN.VISUAL_RANGE = 2000;    // 极近自动目视确认距离

/* 方位名称：0 北 / 90 东 / 180 南 / 270 西 */
SN.brgName = function (deg) {
  const names = ['北','东北偏北','东北','东北偏东','东','东南偏东','东南','东南偏南',
                 '南','西南偏南','西南','西南偏西','西','西北偏西','西北','西北偏北'];
  const i = Math.round(((deg % 360) + 360) % 360 / 22.5) % 16;
  return names[i];
};
SN.pad2 = function (n) { return String(n).padStart(2, '0'); };

/* ---------- 可选座舰 ---------- */
/* fcBonus 火控修正 / torpBonus 雷击修正 / evade 规避修正 / struct 结构完整度（内部） */
SN.PLAYABLE = [
  {
    id: 'chokai', name: '鸟海', type: 'CA', typeName: '重巡洋舰', klass: '高雄型',
    speed: 26, maxSpeed: 34, guns: 10, caliber: 203, caliberName: '203mm/50',
    torpTubes: 8, torpCaliber: '610mm', torpType: '九三式酸素鱼雷',
    fcBonus: 2, torpBonus: 0, evade: 0, struct: 10, nightVision: 1,
    desc: '火力均衡，综合防空与火控优秀。适合稳扎稳打抢占T字头。',
    trait: '火控 +2'
  },
  {
    id: 'kako', name: '古鹰', type: 'CA', typeName: '重巡洋舰', klass: '古鹰型（老旧）',
    speed: 24, maxSpeed: 33, guns: 6, caliber: 200, caliberName: '200mm/50',
    torpTubes: 8, torpCaliber: '610mm', torpType: '九三式酸素鱼雷',
    fcBonus: -1, torpBonus: 3, evade: 0, struct: 7, nightVision: 0,
    desc: '老旧舰艇，主炮射速较慢，但拥有极其致命的九三式鱼雷发射管。',
    trait: '雷击 +3 / 火控 -1'
  },
  {
    id: 'yubari', name: '夕张', type: 'CL', typeName: '轻巡洋舰', klass: '夕张型（实验舰）',
    speed: 30, maxSpeed: 35.5, guns: 4, caliber: 140, caliberName: '140mm/50',
    torpTubes: 6, torpCaliber: '610mm', torpType: '九三式酸素鱼雷',
    fcBonus: 0, torpBonus: 4, evade: 2, struct: 5, nightVision: 1,
    desc: '轻装高速，密集鱼雷发射管，适合高速切入雷击后脱离。',
    trait: '雷击 +4 / 规避 +2'
  },
  {
    id: 'yunagi', name: '夕凪', type: 'DD', typeName: '驱逐舰', klass: '神风型',
    speed: 32, maxSpeed: 37, guns: 4, caliber: 120, caliberName: '120mm/45',
    torpTubes: 6, torpCaliber: '533mm', torpType: '九三式酸素鱼雷（改）',
    fcBonus: -2, torpBonus: 2, evade: 3, struct: 4, nightVision: 2,
    desc: '隐蔽性极高，皮薄馅大，完全依赖雷击和烟幕求生。',
    trait: '规避 +3 / 隐蔽 +2 / 火控 -2'
  }
];

/* ---------- 僚舰序列（第八舰队，除玩家座舰外自动作战） ----------
   followOffset 为单纵阵中相对旗舰的阵位序号（1=紧随旗舰之后） */
SN.ALLIES = [
  { id:'kako',      name:'古鹰',   type:'CA', typeName:'重巡洋舰', klass:'古鹰型',
    guns:6, caliber:200, torpTubes:8, fcBonus:-1, torpBonus:3, speed:33, struct:7, followOffset:1 },
  { id:'aoba',      name:'青叶',   type:'CA', typeName:'重巡洋舰', klass:'青叶型',
    guns:6, caliber:203, torpTubes:8, fcBonus:0, torpBonus:2, speed:33, struct:8, followOffset:2 },
  { id:'kinugasa',  name:'衣笠',   type:'CA', typeName:'重巡洋舰', klass:'青叶型',
    guns:6, caliber:203, torpTubes:8, fcBonus:0, torpBonus:2, speed:33, struct:8, followOffset:3 },
  { id:'chokai',    name:'鸟海',   type:'CA', typeName:'重巡洋舰', klass:'高雄型',
    guns:10, caliber:203, torpTubes:8, fcBonus:2, torpBonus:0, speed:34, struct:10, followOffset:4 },
  { id:'yubari',    name:'夕张',   type:'CL', typeName:'轻巡洋舰', klass:'夕张型',
    guns:4, caliber:140, torpTubes:6, fcBonus:0, torpBonus:4, speed:35.5, struct:5, followOffset:5 },
  { id:'yunagi',    name:'夕凪',   type:'DD', typeName:'驱逐舰', klass:'神风型',
    guns:4, caliber:120, torpTubes:6, fcBonus:-2, torpBonus:2, speed:37, struct:4, followOffset:6 },
  { id:'shiratsuyu',name:'白露',   type:'DD', typeName:'驱逐舰', klass:'白露型',
    guns:5, caliber:127, torpTubes:8, fcBonus:-2, torpBonus:3, speed:34, struct:4, followOffset:7 },
  { id:'shigure',   name:'时雨',   type:'DD', typeName:'驱逐舰', klass:'白露型',
    guns:5, caliber:127, torpTubes:8, fcBonus:-2, torpBonus:3, speed:34, struct:4, followOffset:8 }
];
/* 依玩家座舰 id 生成僚舰列表（排除玩家所选，按 followOffset 排序重编号） */
SN.alliesFor = function (playerId) {
  const picked = SN.PLAYABLE.find(function (s) { return s.id === playerId; });
  // 玩家座舰的 type/guns/caliber 决定其本体；僚舰用 ALLIES 中同 id 的条目或按 type 匹配
  let playerAlliesId = playerId;
  return SN.ALLIES.filter(function (a) { return a.id !== playerAlliesId; })
    .map(function (a, i) { return Object.assign({}, a, { followOffset: i + 1 }); });
};

/* ---------- 美军巡逻舰队（ SOG 巡逻队，夜战史实序列简化 ） ---------- */
/* 初始置于方位 030 附近散开；heading 为美舰航向（度，顺时针）；speed 节 */
SN.US_SHIPS = [
  { id:'us-chicago', name:'芝加哥', type:'CA', typeName:'重巡洋舰', x:4050, y:7250, heading:205, speed:15,
    radar:1, guns:9, caliber:203, struct:6, contact:'radar', damage:[], gunsState:'normal', speedState:'normal', alive:true },
  { id:'us-astoria', name:'阿斯托利亚', type:'CA', typeName:'重巡洋舰', x:4620, y:7700, heading:205, speed:15,
    radar:1, guns:8, caliber:203, struct:6, contact:'radar', damage:[], gunsState:'normal', speedState:'normal', alive:true },
  { id:'us-vincennes', name:'文森斯', type:'CA', typeName:'重巡洋舰', x:5280, y:7980, heading:200, speed:14,
    radar:1, guns:8, caliber:203, struct:6, contact:'radar', damage:[], gunsState:'normal', speedState:'normal', alive:true },
  { id:'us-helena', name:'海伦娜', type:'CL', typeName:'轻巡洋舰', x:4380, y:6880, heading:210, speed:16,
    radar:2, guns:12, caliber:152, struct:5, contact:'radar', damage:[], gunsState:'normal', speedState:'normal', alive:true },
  { id:'us-blue', name:'蓝', type:'DD', typeName:'驱逐舰', x:3600, y:6900, heading:210, speed:20,
    radar:1, guns:5, caliber:127, struct:3, contact:'radar', damage:[], gunsState:'normal', speedState:'normal', alive:true },
  { id:'us-ralph', name:'拉尔夫·塔尔博特', type:'DD', typeName:'驱逐舰', x:4980, y:6820, heading:200, speed:20,
    radar:1, guns:5, caliber:127, struct:3, contact:'radar', damage:[], gunsState:'normal', speedState:'normal', alive:true }
];

/* ---------- 战损条目表 ----------
   key -> { name, severity, effect }
   severity: 1 轻 / 2 中 / 3 重；effect 由 game.js 结算时应用 */
SN.DAMAGE_TABLE = {
  nearMiss:   { name:'至近弹',       severity:1, effect:'无实质损伤，震动舰体' },
  ricochet:   { name:'未击穿（跳弹）', severity:1, effect:'弹丸跳飞，无穿透' },
  waterline:  { name:'水线击穿',     severity:2, effect:'侧舷进水，航速下降' },
  turretJam:  { name:'炮塔卡死',     severity:3, effect:'主炮火力下降' },
  fcDamage:   { name:'火控塔受损',   severity:3, effect:'火控解算修正下降' },
  flooding:   { name:'侧舷进水',     severity:2, effect:'航速下降' },
  rudderJam:  { name:'舵机卡死',     severity:3, effect:'无法转向' },
  torpExplode:{ name:'鱼雷发射管殉爆', severity:3, effect:'鱼雷丧失，舰体重创' },
  speedDrop:  { name:'航速下降',     severity:2, effect:'最大航速受限' },
  abandoned:  { name:'弃舰',         severity:3, effect:'舰艇退出战斗' }
};

/* ---------- 命中部位表（穿透后 2d6 判定） ---------- */
/* min/max 为 2d6+穿透修正 落点区间 */
SN.HIT_TABLE = [
  { min:2,  max:4,  key:'ricochet',   text:'弹着角过平，未击穿（跳弹）' },
  { min:5,  max:7,  key:'waterline',  text:'水线装甲被击穿，侧舷进水' },
  { min:8,  max:9,  key:'turretJam',  text:'命中炮塔基座，炮塔卡死' },
  { min:10, max:11, key:'fcDamage',   text:'命中火控塔，火控解算受损' },
  { min:12, max:99, key:'torpExplode',text:'诱爆鱼雷发射管，殉爆' }
];

/* ---------- 术语（战报措辞） ---------- */
SN.TERM = {
  radar:'雷达接触', visual:'目视确认', shadow:'模糊暗影',
  straddle:'夹叉（跨射）', hit:'命中', miss:'未命中', near:'至近弹',
  salvo:'齐射', ranging:'试射', flame:'探照灯照射', illum:'照明弹',
  type89:'九三式酸素鱼雷', wake:'航迹暴露', lead:'预判航向',
  flood:'注排水', evade:'规避运动', abandon:'弃舰'
};

/* ---------- 舰船剪影（俯视，舰艏朝右，viewBox 0 0 60 26） ---------- */
/* 各舰种纺锤形轮廓；severity 不改形，仅由阵营色填充 */
SN.SIL_SPEC = {
  CA: { len:56, beam:13, path:'M2 13 L10 7 L34 5 L50 9 L58 13 L50 17 L34 21 L10 19 Z', super:'M20 9 L30 7 L40 11 L40 15 L30 19 L20 17 Z' },
  CL: { len:56, beam:10, path:'M2 13 L12 9 L36 7 L52 11 L58 13 L52 15 L36 19 L12 17 Z', super:'M22 10 L32 8 L42 12 L42 14 L32 18 L22 16 Z' },
  DD: { len:56, beam:7,  path:'M2 13 L14 11 L40 10 L54 12 L58 13 L54 14 L40 16 L14 15 Z', super:'M26 11 L36 11 L42 13 L42 14 L36 15 L26 15 Z' }
};

/* 生成俯视剪影 SVG 内部路径字符串（不含 <svg> 外壳） */
SN.silhouette = function (type) {
  const s = SN.SIL_SPEC[type] || SN.SIL_SPEC.CA;
  return '<path d="' + s.path + '"/><path class="sil-super" d="' + s.super + '"/>';
};

})(window.SN);
