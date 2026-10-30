// 空间与进度系统数据（数据驱动）：校园地图、资源节点、书山雪崩 QTE
// 所有文案与数值集中在此，逻辑只消费
import type { Location, ResourcePoint, PendingEvent } from '../store/types';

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