// 空间与进度系统数据（数据驱动）：校园地图、资源节点、书山雪崩 QTE
// 所有文案与数值集中在此，逻辑只消费
import { TimeNode } from '../store/types';
import type {
  Location, ResourcePoint, PendingEvent, Stats, Economy,
  TeacherPosition, OuterItem, DrawerItem,
} from '../store/types';

// ===== 资源点 =====
const R_DESK_TOP: ResourcePoint = {
  id: 'desk-top',
  name: '课桌顶层',
  desc: '叠得最高的那摞教辅，最外面那本《五三》已经卷了角。翻翻看，也许能找到上个月丢的答案。',
  type: 'scavenge',
  effects: { stats: { focus: 3 }, economy: { cash: 2 } },
  deskRisk: 0.35,
};

const R_DESK_BOTTOM: ResourcePoint = {
  id: 'desk-bottom',
  name: '课桌底层',
  desc: '塞在最下面的旧课本和试卷。偶尔能翻出小卖部的零食包装袋。',
  type: 'scavenge',
  effects: { stats: { focus: 2, stress: -3 } },
  deskRisk: 0.25,
};

const R_DESK_NAP: ResourcePoint = {
  id: 'desk-nap',
  name: '趴桌',
  desc: '趴在桌上眯一会儿。教室的日光灯隔着眼皮还是白晃晃的。',
  type: 'rest',
  effects: { stats: { fatigue: -10, stamina: 5 } },
};

const R_BED_SLEEP: ResourcePoint = {
  id: 'bed-sleep',
  name: '床铺',
  desc: '八人间的铁架床。只有熄灯后才能躺下去，被褥有洗衣粉的气味。',
  type: 'rest',
  effects: { stats: { fatigue: -18, stress: -5, stamina: 8 } },
};

const R_BED_CHAT: ResourcePoint = {
  id: 'bed-chat',
  name: '宿舍夜聊',
  desc: '熄灯后的宿舍才是活的。摸黑聊八卦，聊到宿管拍门。',
  type: 'social',
  effects: { stats: { stress: -10, fatigue: 4 }, ecology: 3 },
};

const R_STORE_SNACK: ResourcePoint = {
  id: 'store-snack',
  name: '烤肠柜',
  desc: '热气腾腾的烤肠，一块五一根。下课铃响之前就得想好跑哪条路最快。',
  type: 'shop',
  effects: { stats: { stamina: 8, stress: -5 }, economy: { cash: -3 } },
};

const R_STORE_NOTEBOOK: ResourcePoint = {
  id: 'store-notebook',
  name: '文具架',
  desc: '校门口小卖部的文具架。红笔芯比食堂的菜还容易断货。',
  type: 'shop',
  effects: { stats: { focus: 4 }, economy: { cash: -5 } },
};

const R_CANTEEN_MEAL: ResourcePoint = {
  id: 'canteen-meal',
  name: '打饭窗口',
  desc: '阿姨的手总在抖，荤菜一勺下去抖三抖。好在米饭管饱。',
  type: 'shop',
  effects: { stats: { stamina: 12 }, economy: { mealCard: -8 } },
};

const R_CANTEEN_CHAT: ResourcePoint = {
  id: 'canteen-chat',
  name: '食堂角落',
  desc: '和别人拼桌。隔壁班那个戴眼镜的又在讲上次的月考。',
  type: 'social',
  effects: { stats: { stress: -6, focus: 2 }, ecology: 2 },
};

const R_HALLWAY_BULLETIN: ResourcePoint = {
  id: 'hallway-bulletin',
  name: '公告栏',
  desc: '走廊尽头的公告栏，贴着最新月考排名和扣分通报。有人用红笔圈了自己的名字。',
  type: 'info',
  effects: { stats: { stress: 4, focus: 5 } },
};

const R_HALLWAY_LEAN: ResourcePoint = {
  id: 'hallway-lean',
  name: '走廊栏杆',
  desc: '趴在走廊栏杆上看着楼下。风把试卷吹得哗哗响，暂时不用想那些题。',
  type: 'rest',
  effects: { stats: { stress: -6, focus: -2 } },
};

const R_PLAYGROUND_READ: ResourcePoint = {
  id: 'playground-read',
  name: '操场看台',
  desc: '没人的时候可以坐在看台上，摊开一本和考试无关的书。',
  type: 'rest',
  effects: { stats: { stress: -8, fatigue: -5, focus: -3 } },
};

const R_PLAYGROUND_RUN: ResourcePoint = {
  id: 'playground-run',
  name: '跑道',
  desc: '塑胶跑道被晒出一股味道。跑两圈把闷气跑掉。',
  type: 'rest',
  effects: { stats: { stamina: -10, stress: -8, fatigue: -5 } },
};

// ===== 校园地点地图 =====
export const LOCATIONS: Location[] = [
  {
    id: 'classroom',
    name: '教室',
    desc: '第四组倒数第三排，你的课桌。书山从桌面叠到下巴，过道只够侧身走。',
    resources: [R_DESK_TOP, R_DESK_BOTTOM, R_DESK_NAP],
  },
  {
    id: 'dorm',
    name: '宿舍',
    desc: '八人间，没有床帘。隔壁床的呼噜声穿透力极强，但熄灯后的宿舍才是真正活着的。',
    resources: [R_BED_SLEEP, R_BED_CHAT],
  },
  {
    id: 'store',
    name: '小卖部',
    desc: '下课铃响的瞬间，走廊上已经有脚步声在冲刺了。烤肠的气味从门缝里钻出来。',
    resources: [R_STORE_SNACK, R_STORE_NOTEBOOK],
  },
  {
    id: 'canteen',
    name: '食堂',
    desc: '油光锃亮的地面，永远排不完的队。阿姨的手在抖，米饭管饱。',
    resources: [R_CANTEEN_MEAL, R_CANTEEN_CHAT],
  },
  {
    id: 'hallway',
    name: '走廊',
    desc: '课间十分钟的放风地。靠墙站一排人，有人背书，有人只是发呆。',
    resources: [R_HALLWAY_BULLETIN, R_HALLWAY_LEAN],
  },
  {
    id: 'playground',
    name: '操场',
    desc: '四百米标准跑道围着一片杂草足球场。傍晚阳光斜照的时候最好看。',
    resources: [R_PLAYGROUND_READ, R_PLAYGROUND_RUN],
  },
];

// ===== 书山雪崩 QTE 事件（纯数据，不写死在逻辑里）=====
export const DESK_COLLAPSE_EVENT: PendingEvent = {
  id: 'desk-collapse',
  title: '书山雪崩！',
  desc: '你刚抽走底下那本教辅，整摞书轰然倒塌。课本、试卷、笔散落一地，前后桌都转头看过来。教室里安静了一秒。',
  options: [
    { label: '狼狈地捡起来', stress: 5, focus: -3 },
    { label: '自嘲一句，笑着捡', stress: -3, ecology: 2 },
  ],
};

// 翻找课桌时触发雪崩的判定：基础概率 ×（1 - 稳定性/200）
// 稳定性越低越危险；雪崩后稳定性回满但清空本次翻找收益（不出奖励）
export function calcCollapseRisk(deskRisk: number, stability: number): number {
  return deskRisk * (1 - stability / 200);
}

// 翻找后课桌稳定性自然下降（越翻越不稳）
export const DESK_STABILITY_DECAY = 14;

// 过夜恢复课桌稳定性
export const DESK_STABILITY_RECOVER = 40;

// ===== 第一人称视角遮挡与空间几何：教师站位 + 柜筒视线博弈 =====

// 课堂上老师常驻教室盯着；非上课时段（课间 / 午休 / 周末 / 宿舍）多不在教室
// 早读（MORNING_READ）亦为受监督时段：班主任 / 科任老师在前排盯，故纳入课堂情境
const CLASS_NODES = new Set<TimeNode>([
  TimeNode.MORNING_READ, TimeNode.CLASS_MORNING, TimeNode.CLASS_AFTERNOON,
  TimeNode.EVENING_STUDY, TimeNode.SUBJECT_STUDY, TimeNode.FLAG_CEREMONY, TimeNode.MORNING_RUN,
]);

// 当前时间节点是否处于"老师在教室盯着"的课堂情境
export function isClassNode(node: TimeNode): boolean {
  return CLASS_NODES.has(node);
}

// ===== 场景（时段）↔ 地点权限：严格隔离，禁止跨场景调用 =====
// 每个 TimeNode（场景）只允许待在指定地点集合。宿舍 / 教室 / 小卖部等功能必须按当前
// 所处场景开放——例如教室场景绝不允许打开宿舍床铺、宿舍夜聊等专属功能。
export const NODE_LOCATIONS: Record<TimeNode, string[]> = {
  [TimeNode.WAKE_UP]: ['dorm'],
  [TimeNode.MORNING_READ]: ['classroom'],
  [TimeNode.CLASS_MORNING]: ['classroom'],
  [TimeNode.FLAG_CEREMONY]: ['classroom'],
  [TimeNode.MORNING_RUN]: ['playground', 'hallway'],
  [TimeNode.RECESS]: ['classroom'],
  [TimeNode.EYE_EXERCISE]: ['classroom'],
  [TimeNode.LUNCH]: ['canteen', 'store', 'hallway'],
  [TimeNode.NOON_BREAK]: ['classroom', 'dorm', 'hallway'],
  [TimeNode.CLASS_AFTERNOON]: ['classroom'],
  [TimeNode.SUBJECT_STUDY]: ['classroom'],
  [TimeNode.EVENING_EXERCISE]: ['playground', 'hallway', 'store'],
  [TimeNode.EVENING_STUDY]: ['classroom'],
  [TimeNode.MILITARY_TRAINING]: ['playground', 'classroom'],
  [TimeNode.DORM_CHAT]: ['dorm'],
  [TimeNode.LIGHTS_OUT]: ['dorm'],
  [TimeNode.WEEKEND]: ['classroom', 'dorm', 'store', 'canteen', 'hallway', 'playground'],
};

// 当前场景允许停留的地点集合（UI 禁用非法导航 + store 层权限校验）
export function allowedLocationsForNode(node: TimeNode): string[] {
  return NODE_LOCATIONS[node] ?? ['classroom'];
}

// 进入场景时默认落点（地点集合中的主地点）
export function primaryLocationForNode(node: TimeNode): string {
  return (NODE_LOCATIONS[node] ?? ['classroom'])[0];
}

// 老师站位演化：上课时多在讲台 / 巡视到身后，非上课多在走廊外或办公室
export function rollTeacherPosition(node: TimeNode): TeacherPosition {
  if (!CLASS_NODES.has(node)) return 'AWAY';
  const r = Math.random();
  if (r < 0.58) return 'PODIUM';   // 讲台上
  if (r < 0.85) return 'BEHIND';   // 巡视到后门 / 你背后
  return 'AWAY';                    // 暂时走开（去办公室 / 走廊）
}

// 后方视野：老师从背后能否看见最外层违禁品
// 厚书堵住最外层 -> 只看见书背；否则手机 / 小说一瞥即见
export function seenFromBehind(coverBook: boolean, outerItem: OuterItem): boolean {
  if (coverBook) return false;
  return outerItem === 'phone' || outerItem === 'novel';
}

// 柜筒初始内容（发书之前）：只有从家里带来的私人物品。
// 刻意不放《五三》/ 练习册 / 卷子 —— 教辅要到第 3-4 周、单元卷要到第 5-6 周才下发。
// 小说 / 手机为违禁品；牛津词典是自带的厚书（柜筒视线博弈里可当掩体）。
export const INITIAL_DRAWER_CONTENTS: DrawerItem[] = [
  { id: 'oxford', name: '《牛津高阶词典》', contraband: false },
  { id: 'notebook', name: '空白笔记本', contraband: false },
  { id: 'novel', name: '一本没看完的小说', contraband: true },
  { id: 'phone', name: '手机', contraband: true },
];

// UI 展示标签（集中在此，组件不写死文案）
export const TEACHER_POS_LABEL: Record<TeacherPosition, string> = {
  PODIUM: '老师在讲台上',
  BEHIND: '老师在你背后',
  AWAY: '老师不在教室',
};
export const TEACHER_POS_HINT: Record<TeacherPosition, string> = {
  PODIUM: '前方，看不到柜筒内部；但低头动作太大，极易被点名',
  BEHIND: '顺着你肩膀往下看——最外层有违禁品就人赃并获',
  AWAY: '随便看、随便摸',
};
export const OUTER_ITEM_LABEL: Record<OuterItem, string> = {
  none: '什么都没露', phone: '手机', novel: '小说', snack: '零食',
};

// 人赃并获：阻塞事件（被抓后强制处理，扣诚信 / 教师信任 / 加压）
export const DESK_CAUGHT_EVENT: PendingEvent = {
  id: 'desk-caught',
  title: '人赃并获！',
  desc: '班主任从你背后探过头，正好看见你桌斗最外层那本小说。她没说话，只把你叫去了办公室。走廊很长，你听见自己的心跳。',
  options: [
    { label: '低着头跟他去办公室', integrity: -25, teacherTrust: -15, stress: 15 },
    { label: '把书塞回去装傻', integrity: -12, teacherTrust: -10, stress: 20 },
  ],
};

// 低头被点名（无实物，仅浮层警告，被迫抬头）
export const HEAD_DOWN_WARN = '那个谁，低着头在桌子底下干嘛呢？把头抬起来！';

// ===== 浮层文字事件（空间行动的事件感与随机性）=====
// 每个资源点配若干条"现场叙述"，found 决定这次行动有没有达成目的。
// 逻辑只负责按概率抽一条并结算，具体句子一律在此配置。
export interface SpaceEventTemplate {
  text: string;
  found: boolean;                 // 是否达成（找到 / 买到 / 睡成 / 聊上）
  effects?: { stats?: Partial<Stats>; economy?: Partial<Economy>; ecology?: number };
}

export interface SpaceEventDraft {
  title: string;
  tag: string;
  text: string;
  effects: { stats?: Partial<Stats>; economy?: Partial<Economy>; ecology?: number };
  stabilityDelta: number;
  collapse: boolean;
}

const SPACE_EVENT_POOL: Record<string, SpaceEventTemplate[]> = {
  'desk-top': [
    {
      text: '你把手伸进桌斗最深处，摸到了一手灰。该死，昨天刚发的数学卷子去哪了？你翻找了五分钟，最终在死党的英语书下面抽出了它，上面还沾着半块薯片渣。',
      found: true,
    },
    {
      text: '你把最外面那本《五三》抽出来抖了抖，掉出一张早就批完的旧卷子。你要找的答案没在，倒是翻出了上学期夹在书里的一张便利贴，上面是自己写的"别再拖了"。',
      found: false,
    },
  ],
  'desk-bottom': [
    {
      text: '你蹲下去够最底层，指尖先碰到一团皱巴巴的零食袋，再往里，摸到一本被压弯了封面的旧课本。翻开一看，上周弄丢的那页笔记正夹在里面。',
      found: true,
    },
    {
      text: '你蹲下去够最底层，只摸到一把碎纸屑和一支没盖笔帽的红笔，墨水在指腹上洇开一小块。那本要找的册子像是从来没被塞进去过。',
      found: false,
    },
  ],
  'desk-nap': [
    { text: '你刚把脸埋进臂弯，前排就有人开始收椅子。日光灯隔着眼皮白晃晃的，你迷糊了十分钟，醒来时嘴角压出一道红印，同桌没叫醒你。', found: true },
    { text: '你刚闭上眼，值日生拍了拍你桌子要擦黑板。你只好把头抬起来，装作一直在找橡皮。那十分钟的困意还压在太阳穴上，没处释放。', found: false },
  ],
  'bed-sleep': [
    { text: '你把自己摊进被褥里，洗衣粉的味道很淡。隔壁床的呼噜声还没起来，这十几分钟安静得像是整层楼只剩你一个人醒着——然后你也睡过去了。', found: true },
    { text: '你刚躺下，上铺就开始翻身，铁架床吱呀响了一串。有人摸黑找充电器，光柱扫过天花板。你把被子拉过头顶，这一觉到底没睡踏实。', found: false },
  ],
  'bed-chat': [
    { text: '熄灯后宿舍才真正活过来。有人从月考聊到食堂新来的阿姨，压着嗓子笑成一团，直到走廊尽头传来宿管的脚步声，八张床同时安静。', found: true },
    { text: '你起了个话头，只有两个人接，说完就没人吭声了。黑暗里剩下翻身的声音，话题像掉进水里，没溅起什么。', found: false },
  ],
  'store-snack': [
    { text: '你挤到柜台前，烤肠刚好翻了一轮，油光发亮。阿姨夹起最粗的那根，你一边吹气一边往回走，铃声在身后响了。', found: true },
    { text: '你冲到柜台前，最后一轮烤肠刚被前面那个班的男生全包了。铁架上只剩几滴油。你捏着三块钱站了两秒，转身往教室跑。', found: false },
  ],
  'store-notebook': [
    { text: '你在文具架最下层翻到最后一盒红笔芯，包装上落了点灰。老板娘说这个型号老断货，你赶紧揣进兜里，像抢到什么紧缺物资。', found: true },
    { text: '文具架上只剩几本花里胡哨的笔记本，红笔芯的格子空着。你用指节敲了敲空盒子，什么也没买，转身走了。', found: false },
  ],
  'canteen-meal': [
    { text: '阿姨的手抖了三抖，勺里的肉少了一半，米饭倒是给得实在。你端着盘子挤到靠墙那桌，坐下才发现今天忘了带纸巾。', found: true },
    { text: '队排到门口时，最前面那个窗口的荤菜刚好见底。你换了另一个窗口，打到的还是半勺土豆。饭卡机嘀了一声，余额又少了一截。', found: false },
  ],
  'canteen-chat': [
    { text: '你和隔壁班的人拼了桌，他一坐下就在讲上次的月考排名，讲着讲着开始算自己差几分。你扒着饭点头，一句也没插进去。', found: true },
    { text: '你端着盘子找了张空桌，刚坐下旁边的人就端起来走了。整顿饭只有勺子碰盘子的声音，倒也清净。', found: false },
  ],
  'hallway-bulletin': [
    { text: '公告栏前围了三层人。你从缝里看进去，最新月考排名贴得歪，有人用红笔在自己的名字外头画了个圈，圈得很用力，纸都皱了。', found: true },
    { text: '公告栏前只贴着一张扣分通报，最新的排名还没换上来。你站了两秒，风把纸角吹得哗哗响，什么新消息也没有。', found: false },
  ],
  'hallway-lean': [
    { text: '你趴在栏杆上，楼下有人在追着跑，风把走廊的试卷吹得哗哗响。十分钟很短，但足够把下一节课暂时忘掉。', found: true },
    { text: '你刚趴下，班主任就从楼梯口拐了上来，顺手把走廊上闲站的人往教室里赶。你直起身，跟着人流往回走。', found: false },
  ],
  'playground-read': [
    { text: '看台没别人。你摊开那本和考试无关的书，风替你翻了两页，远处跑道上有人在练八百米，喊声一阵一阵地飘过来。', found: true },
    { text: '你在看台上刚坐定，体育老师就吹哨清场，说要准备下一节课的器材。你把书合上，一个字也没看进去。', found: false },
  ],
  'playground-run': [
    { text: '塑胶跑道被晒出一股味道。你跑了两圈，第二圈末尾喉咙发紧，但闷气确实顺着汗一起跑掉了些。', found: true },
    { text: '你才跑了半圈，鞋带就散了。蹲下去系的时候腿已经开始发酸，你索性改成走，沿着最外道把这一圈晃完。', found: false },
  ],
};

// 兜底叙述（新增资源点未配置文案时使用，按类型分流）
const TYPE_FALLBACK: Record<ResourcePoint['type'], SpaceEventTemplate[]> = {
  scavenge: [
    { text: '你伸手翻了一阵，指尖沾了层灰。要找的东西不在，倒翻出些早该扔掉的旧纸。', found: false },
    { text: '你翻了一阵，在最底下摸到了要找的东西，边角已经被压得卷起来。', found: true },
  ],
  rest: [
    { text: '你靠着歇了一会儿，周围的声音退远了些。', found: true },
    { text: '你刚想歇一会儿，就有人从旁边经过，只好又坐直了。', found: false },
  ],
  social: [
    { text: '你搭上两句话，对方接了，聊得不算热烈，但也不冷。', found: true },
    { text: '你开了个头，对方点点头就转回去了，话题没接起来。', found: false },
  ],
  shop: [
    { text: '你挤到柜台前，拿到了想要的东西，捏在手里往回走。', found: true },
    { text: '你挤到柜台前，货刚好没了，只好空着手往回走。', found: false },
  ],
  info: [
    { text: '你站过去看了两眼，把能记的都记下了。', found: true },
    { text: '你站过去看了两眼，上面没什么新东西。', found: false },
  ],
};

// 书山雪崩时的叙述（触发后不给翻找收益，并弹出原有阻塞事件）
const DESK_COLLAPSE_NARRATION =
  '你刚抽走底下那本教辅，整摞书轰然倒塌。课本、试卷、笔散落一地，前后桌都转头看过来。教室里安静了一秒。';

// 生成一次空间行动的浮层事件：随机抽叙述 + 判定雪崩 + 决定结算效果
export function buildSpaceEvent(res: ResourcePoint, locName: string, deskStability: number): SpaceEventDraft {
  const tag = `${locName} · ${res.name}`;

  // 翻找类：先判雪崩，命中则覆盖为雪崩叙述
  if (res.type === 'scavenge' && typeof res.deskRisk === 'number') {
    const risk = calcCollapseRisk(res.deskRisk, deskStability);
    if (Math.random() < risk) {
      return {
        title: res.name, tag, text: DESK_COLLAPSE_NARRATION,
        effects: {}, stabilityDelta: 100 - deskStability, collapse: true,
      };
    }
  }

  const pool = SPACE_EVENT_POOL[res.id] ?? TYPE_FALLBACK[res.type] ?? TYPE_FALLBACK.info;
  const tpl = pool[Math.floor(Math.random() * pool.length)] ?? { text: '你站在那儿，什么也没发生。', found: false };
  const effects = tpl.found
    ? (tpl.effects ?? res.effects ?? {})
    : (tpl.effects ?? {}); // 没达成：只消耗行动机会，不给正向收益

  return {
    title: res.name,
    tag,
    text: tpl.text,
    effects,
    stabilityDelta: res.type === 'scavenge' ? -DESK_STABILITY_DECAY : 0,
    collapse: false,
  };
}
