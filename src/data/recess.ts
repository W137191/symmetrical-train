// 课间 10 分钟互动系统数据层（数据驱动）：行动池、眼保健操选项、突发概率、结算辅助
// 文案与数值集中在此，store 只消费，不写死具体句子。
import { TimeNode } from '../store/types';
import type { RecessAction, EyeExerciseOption, Stats } from '../store/types';

// ===== 课间行动池（常规课间 10 分钟 / 大课间 15 分钟共用）=====
// 三类：急救（生理） / 社交（情报） / 卷王（学习）。每条都带耗时与属性变化。
export const RECESS_ACTIONS: RecessAction[] = [
  // —— 生理急救 ——
  {
    id: 'toilet', label: '冲刺去厕所', category: '急救', duration: 3, durRand: [3, 5],
    toilet: true,
    desc: '下课铃一响就百米冲刺。排队看运气，去成了下半节课安心；不去，下一节就憋着。',
    effects: { focus: 2, stress: -3 },
  },
  {
    id: 'water', label: '去水房接水', category: '急救', duration: 3,
    refillWater: true,
    desc: '灌满水壶，顺手补一口专注。代价最小、收益稳的一档。',
    effects: { focus: 4, stress: -2 },
  },
  {
    id: 'nap', label: '趴桌补觉', category: '急救', duration: 10,
    desc: '把脸埋进臂弯眯一会儿。十分钟只能回一点点体力，但总比不睡强。',
    effects: { stamina: 6, fatigue: -4 },
  },
  // —— 社交情报 ——
  {
    id: 'chat', label: '和前后桌闲聊', category: '社交', duration: 5,
    falseIntel: true,
    desc: '压低声音扯闲篇，压力掉了，但听到的"情报"有可能是假的。',
    effects: { stress: -6, focus: -2 },
  },
  {
    id: 'bestie', label: '跨班找死党', category: '社交', duration: 8, durRand: [8, 10],
    crossClass: true,
    desc: '跑去隔壁班找死党，体力消耗大，但能摸到零食或跨班小道消息。',
    effects: { stamina: -10, stress: -8 },
  },
  {
    id: 'note', label: '传纸条 / 对答案', category: '社交', duration: 3,
    desc: '和三两朋友飞快对一下刚才的作业，关系近了，专注略掉。',
    effects: { stress: -3, focus: -1 },
  },
  // —— 学习卷王 ——
  {
    id: 'ask', label: '去办公室问问题', category: '卷王', duration: 8,
    overrunRisk: true,
    desc: '追着老师问两题，专注拉满；但老师一高兴把你留下来多讲，可能上课迟到。',
    effects: { focus: 6, fatigue: 4 },
  },
  {
    id: 'rep', label: '找课代表提前看作业', category: '卷王', duration: 5,
    desc: '提前瞄一眼今天要收什么，心里有底，专注小涨。',
    effects: { focus: 3 },
  },
  {
    id: 'cram', label: '疯狂补作业', category: '卷王', duration: 10,
    advanceHomework: true,
    desc: '把整个课间 all-in 在推进作业上，疲劳上升，但作业进度猛涨。',
    effects: { fatigue: 6, focus: 2 },
  },
];

// ===== 眼保健操（5 分钟，三选一）=====
export const EYE_EXERCISE_ACTIONS: EyeExerciseOption[] = [
  {
    id: 'eye-serious', label: 'A · 闭眼认真做',
    desc: '老老实实跟着广播按揉。微量恢复体力，疲劳略降，最稳。',
    effects: { stamina: 3, fatigue: -3 },
  },
  {
    id: 'eye-cheat', label: 'B · 睁眼偷偷写作业',
    qte: true, advanceHomework: true,
    desc: '赌一把：闭着眼偷写两笔推进作业。被巡课逮到要被记一笔。',
    effects: { focus: 5 }, // 成功躲过结算
  },
  {
    id: 'eye-rest', label: 'C · 趁机趴下闭目养神',
    risk: 0.3,
    desc: '借机趴下回血，恢复最多。但巡课路过可能点名批评。',
    effects: { fatigue: -8, stamina: 5 },
    caughtEffects: { stress: 4 }, // 被点名批评
    caughtLabel: '巡课老师敲了敲你的桌子："做眼操呢还是睡觉呢？站起来！"',
  },
];

// ===== 节点归类（数据驱动，供 store / UI 共用）=====
export function isRecessPoolNode(node: TimeNode): boolean {
  return node === TimeNode.RECESS || node === TimeNode.MORNING_RUN;
}
export function isEyeNode(node: TimeNode): boolean {
  return node === TimeNode.EYE_EXERCISE;
}
export function isTeachingNode(node: TimeNode): boolean {
  return node === TimeNode.CLASS_MORNING || node === TimeNode.CLASS_AFTERNOON;
}

// 老师拖堂：进入常规课间 / 大课间时，30% 概率被上一节课拖掉 3 分钟
export const OVERUN_CHANCE = 0.3;
export function recessOverrun(node: TimeNode): number {
  if (isRecessPoolNode(node) && Math.random() < OVERUN_CHANCE) return 3;
  return 0;
}

// 可变耗时：冲刺去厕所（3-5）、跨班找死党（8-10）按区间随机
export function rollActionDuration(a: RecessAction): number {
  if (a.durRand) {
    const [lo, hi] = a.durRand;
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  }
  return a.duration;
}

// 狂奔 QTE 窗口：体力越低窗口越短（越难躲过）
export function sprintWindowMs(stamina: number): number {
  const ms = 1700 - (60 - stamina) * 14;
  return Math.max(850, Math.min(1850, Math.round(ms)));
}

// ===== 突发事件与判定概率（数据驱动，store 消费）=====
export const PAPER_DIST_CHANCE = 0.12;   // 课代表发卷子：每次执行有概率白耗 2 分钟
export const PATROL_CATCH_CHANCE = 0.25; // 班主任后窗巡视：本次选了"闲聊"才有概率被抓
export const FALSE_INTEL_CHANCE = 0.3;   // 闲聊假情报
export const CROSS_SNACK_CHANCE = 0.5;   // 跨班摸到零食
export const CROSS_INTEL_CHANCE = 0.3;   // 跨班探到情报（与零食互斥，按区间判定）
export const OFFICE_DETAIN_CHANCE = 0.4;  // 办公室问问题被留下

// 突发事件文案（store 在结算时取用，不写死数值到逻辑里）
export const RUN_RECESS_EVENTS = {
  paper: '课代表抱着一摞卷子挨个发，两分钟就这么没了。',
  patrolCaught: '班主任在后窗盯着你，你装作在整理卷子，心跳漏了一拍——剩下的课间全没了。',
  falseIntel: '前后桌信誓旦旦说下周不月考，结果……（假情报，你白高兴一场）。',
  crossSnack: '死党从校服口袋里摸出一根烤肠塞给你，体力回了一点。',
  crossIntel: '死党悄悄透了点隔壁班的风声，你心里有数了。',
  officeDetain: '老师一高兴把你留下来多讲了三道题，上课铃响了你才冲出办公室。',
};

// 属性合并辅助（与 applyActionEffects 同构，供 store 复用）
export function applyStatDelta(stats: Stats, delta?: Partial<Stats>): Stats {
  if (!delta) return stats;
  const s: Stats = { ...stats };
  (Object.keys(delta) as (keyof Stats)[]).forEach((k) => {
    const d = delta[k];
    if (typeof d === 'number') s[k] = Math.max(0, Math.min(100, s[k] + d));
  });
  return s;
}
