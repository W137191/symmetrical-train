// ===== 动作驱动时间引擎（纯数据 + 纯函数，不依赖 store）=====
// 设计约定：时间不会自然流逝，只有「执行行动」才扣分钟；跨核心节点先弹阶段结算，
// 玩家点【确认】才真正进入下一阶段；长行动会被突发事件强制打断；托管只跑无风险时段且可能被 QTE 拦截。
// 所有阈值、文案、概率集中在本文件，store 与组件只消费。
import { TimeNode, type Stats, type Physiology, type PendingEventOption } from '../store/types';
import type { ActionOption } from './actions';

// ===== 一、阶段边界：离开这些节点时强制结算 =====
export const STAGE_TITLES: Partial<Record<TimeNode, string>> = {
  [TimeNode.WAKE_UP]: '起床',
  [TimeNode.MORNING_READ]: '早读',
  [TimeNode.CLASS_MORNING]: '上午五节课',
  [TimeNode.FLAG_CEREMONY]: '升旗仪式',
  [TimeNode.MORNING_RUN]: '大课间',
  [TimeNode.CLASS_AFTERNOON]: '下午三节课',
  [TimeNode.SUBJECT_STUDY]: '学科自习',
  [TimeNode.EVENING_EXERCISE]: '晚练小测',
  [TimeNode.EVENING_STUDY]: '晚修',
  [TimeNode.LIGHTS_OUT]: '熄灯',
  [TimeNode.NOON_BREAK]: '午休',
  [TimeNode.LUNCH]: '午餐',
  [TimeNode.MILITARY_TRAINING]: '操练',
  [TimeNode.DORM_CHAT]: '宿舍夜聊',
  [TimeNode.WEEKEND]: '周末放风',
};

// 核心节点：早读结束 / 上午五节课结束 / 下午课结束 / 晚修结束 / 熄灯 等都要停下来算账。
export const STAGE_NODES: TimeNode[] = [
  TimeNode.MORNING_READ,
  TimeNode.CLASS_MORNING,
  TimeNode.CLASS_AFTERNOON,
  TimeNode.SUBJECT_STUDY,
  TimeNode.EVENING_STUDY,
  TimeNode.LIGHTS_OUT,
  TimeNode.NOON_BREAK,
  TimeNode.MILITARY_TRAINING,
  TimeNode.DORM_CHAT,
  TimeNode.WEEKEND,
];

export function isStageNode(node: TimeNode): boolean {
  return STAGE_NODES.includes(node);
}

export function stageTitle(node: TimeNode, label: string): string {
  return STAGE_TITLES[node] ?? label;
}

// ===== 二、生理状态对时间的恶性修正（Debuff）=====
export const TIME_DEBUFF = {
  // 疲劳：学习行动耗时 +30%，且极易触发「走神」打断
  FATIGUE_THRESHOLD: 70,
  FATIGUE_DURATION_MULT: 1.3,
  FATIGUE_ZONE_CHANCE: 0.35,
  // 饥饿：智力行动收益减半，时间流速不变
  HUNGER_THRESHOLD: 20,
  HUNGER_INTELLECT_MULT: 0.5,
  HUNGER_HINT_THRESHOLD: 30,
  // 憋尿：上课期间又喝过水，专注判定减半且极易被点名
  BLADDER_THRESHOLD: 60,
  BLADDER_FOCUS_MULT: 0.5,
  BLADDER_CALL_CHANCE: 0.3,
  // 生理量的日常演化
  HUNGER_PER_DAY: 18,
  HUNGER_PER_MEAL: 35,
  HUNGER_PER_DRILL: 6,
  BLADDER_PER_WATER: 35,
  BLADDER_PER_CLASS: 8,
  BLADDER_MORNING: 10,
} as const;

// 智力 / 学习行动：听讲、背书、刷题、做卷、补课。走神、闲聊、摸鱼不算。
const STUDY_ACTION_IDS = new Set([
  'aloud', 'silent', 'listen', 'listen2', 'self', 'test', 'grind', 'word',
  'study', 'meditate', 'cram', 'ask', 'rep',
]);

export function isStudyAction(opt: ActionOption): boolean {
  return !!opt.classSubjects?.length || STUDY_ACTION_IDS.has(opt.id);
}

export const MEAL_ACTION_IDS = new Set(['canteen', 'store', 'to-canteen']);
export const WATER_ACTION_IDS = new Set(['water', 'drill-slack']);
export const TOILET_ACTION_IDS = new Set(['toilet']);

// 行动实耗时：学习行动在疲劳 >70 时强制 +30%（20 分钟 -> 26 分钟）；
// resumePenalty 是被打断过的长行动下次要额外花的「找回手感」时间。
export function effectiveDuration(
  base: number,
  stats: Stats,
  opt: ActionOption,
  resumePenalty = 0,
): { minutes: number; tags: string[] } {
  let minutes = Math.max(1, Math.round(base));
  const tags: string[] = [];
  if (isStudyAction(opt) && stats.fatigue > TIME_DEBUFF.FATIGUE_THRESHOLD) {
    minutes = Math.ceil(minutes * TIME_DEBUFF.FATIGUE_DURATION_MULT);
    tags.push(`疲劳惩罚 · 耗时 +30%（${Math.round(base)} → ${minutes} 分钟）`);
  }
  if (resumePenalty > 0) {
    minutes += resumePenalty;
    tags.push(`思路断过 · 找回手感额外 +${resumePenalty} 分钟`);
  }
  return { minutes, tags };
}

// 饥饿：智力收益减半（消耗不减免，时间流速不变）
export function intellectMultiplier(phys: Physiology): number {
  return phys.hunger < TIME_DEBUFF.HUNGER_THRESHOLD ? TIME_DEBUFF.HUNGER_INTELLECT_MULT : 1;
}

// 憋尿 + 上课喝水：专注判定减半
export function focusMultiplier(phys: Physiology, pendingToilet: boolean): number {
  return phys.bladder >= TIME_DEBUFF.BLADDER_THRESHOLD && pendingToilet
    ? TIME_DEBUFF.BLADDER_FOCUS_MULT : 1;
}

// 只压缩「对玩家有利的收益」：focus / stamina 上涨，fatigue / stress 下降。
// 消耗（疲劳上涨、精力下降等）一律不减免 —— 饿着肚子不会让疲劳少涨。
// 托管 80% 时，focus +6 → +5、fatigue -8 → -6，正是「精力恢复减慢」的手感。
export function scaleStatGains(effects: Partial<Stats> | undefined, mult: number): Partial<Stats> | undefined {
  if (!effects || mult >= 1) return effects;
  const out: Partial<Stats> = {};
  (Object.keys(effects) as (keyof Stats)[]).forEach((k) => {
    const v = effects[k];
    if (typeof v !== 'number') return;
    const beneficial = (k === 'focus' || k === 'stamina') ? v > 0 : v < 0;
    if (!beneficial || v === 0) { out[k] = v; return; }
    const scaled = Math.round(v * mult);
    out[k] = v > 0 ? Math.max(1, scaled) : Math.min(-1, scaled);
  });
  return out;
}

export function debuffNotes(stats: Stats, phys: Physiology, pendingToilet: boolean): string[] {
  const out: string[] = [];
  if (stats.fatigue > TIME_DEBUFF.FATIGUE_THRESHOLD) out.push('疲劳 > 70：学习行动耗时 +30%，容易走神');
  if (phys.hunger < TIME_DEBUFF.HUNGER_THRESHOLD) out.push('饥饿 < 20：做题 / 背书收益减半');
  if (phys.bladder >= TIME_DEBUFF.BLADDER_THRESHOLD && pendingToilet) out.push('憋尿 + 喝过水：专注减半，容易被点名');
  return out;
}

// ===== 三、阶段台账与结算快照 =====
export interface StatDelta {
  stamina: number;
  fatigue: number;
  focus: number;
  stress: number;
}

export interface PhaseLedger {
  day: number;
  node: TimeNode;
  label: string;
  startClock: string;
  minutes: number;       // 本阶段已消耗分钟
  delta: StatDelta;      // 属性累计变化（带符号，用于结算面板）
  achievements: string[];
  incidents: string[];
  actions: number;
}

export interface StageSettlement {
  id: string;
  day: number;
  node: TimeNode;
  title: string;
  fromClock: string;
  toClock: string;
  minutes: number;
  delta: StatDelta;
  achievements: string[];
  incidents: string[];
  nextLabel: string;
}

export function zeroDelta(): StatDelta {
  return { stamina: 0, fatigue: 0, focus: 0, stress: 0 };
}

export function freshLedger(ts: {
  day: number; node: TimeNode; label: string; clock: string;
}): PhaseLedger {
  return {
    day: ts.day, node: ts.node, label: ts.label, startClock: ts.clock,
    minutes: 0, delta: zeroDelta(), achievements: [], incidents: [], actions: 0,
  };
}

export interface LedgerTick {
  minutes: number;
  before: Stats;
  after: Stats;
  achievement?: string;
  incident?: string;
  isAction?: boolean;
}

export function accumulateLedger(ledger: PhaseLedger, tick: LedgerTick): PhaseLedger {
  const d: StatDelta = {
    stamina: (tick.after.stamina ?? 0) - (tick.before.stamina ?? 0),
    fatigue: (tick.after.fatigue ?? 0) - (tick.before.fatigue ?? 0),
    focus: (tick.after.focus ?? 0) - (tick.before.focus ?? 0),
    stress: (tick.after.stress ?? 0) - (tick.before.stress ?? 0),
  };
  return {
    ...ledger,
    minutes: ledger.minutes + Math.max(0, tick.minutes),
    delta: {
      stamina: ledger.delta.stamina + d.stamina,
      fatigue: ledger.delta.fatigue + d.fatigue,
      focus: ledger.delta.focus + d.focus,
      stress: ledger.delta.stress + d.stress,
    },
    achievements: tick.achievement
      ? [...ledger.achievements, tick.achievement].slice(-8) : ledger.achievements,
    incidents: tick.incident
      ? [...ledger.incidents, tick.incident].slice(-8) : ledger.incidents,
    actions: ledger.actions + (tick.isAction === false ? 0 : 1),
  };
}

// 结算面板：把台账 + 当前生理状态压成一份可读快照。
// 「由于没吃早饭，第四节课你饿得头晕」这类突发事件在这里按真实生理值生成，不是随机文案。
export function buildStageSettlement(
  ledger: PhaseLedger,
  nextLabel: string,
  toClock: string,
  stats: Stats,
  phys: Physiology,
): StageSettlement {
  const incidents = [...ledger.incidents];
  if (phys.hunger < TIME_DEBUFF.HUNGER_HINT_THRESHOLD) {
    incidents.push('由于没吃早饭，第四节课你饿得头晕，黑板上的字都在飘。');
  }
  if (phys.bladder >= TIME_DEBUFF.BLADDER_THRESHOLD) {
    incidents.push('一整节都在忍，老师讲了什么完全没进脑子。');
  }
  if (stats.fatigue > TIME_DEBUFF.FATIGUE_THRESHOLD) {
    incidents.push('眼皮一直往下坠，笔记本最后几行连自己都不认得。');
  }
  const achievements = ledger.achievements.length
    ? ledger.achievements
    : ['这一段什么也没做成，只是坐着把时间熬完了。'];
  return {
    id: `stage-${ledger.day}-${ledger.node}-${ledger.minutes}`,
    day: ledger.day,
    node: ledger.node,
    title: stageTitle(ledger.node, ledger.label),
    fromClock: ledger.startClock,
    toClock,
    minutes: ledger.minutes,
    delta: ledger.delta,
    achievements,
    incidents: [...new Set(incidents)].slice(-6),
    nextLabel,
  };
}

// ===== 四、强制打断（Interrupt System）=====
export interface InterruptDef {
  id: string;
  title: string;
  tag: string;
  desc: string;
  minDuration: number;
  chance: number;
  onlyStudy: boolean;
  onlyActionIds?: string[];
  elapsedRatio: number;   // 打断时实际已经进行掉的比例
  resumePenalty: number;  // 下次再做要额外花的「找回手感」分钟
  qte?: { prompt: string; windowMs: number };
  options: PendingEventOption[];
}

export const INTERRUPT_EVENTS: InterruptDef[] = [
  {
    id: 'headteacher-stop',
    title: '班主任突然推门进来',
    tag: '强制打断 · 思路断了',
    desc: '你的数学卷子刚写到第三大题，班主任忽然走进教室：「大家停一下笔，我说个事。」你只好把笔搁下。等通知念完，刚才那步推导已经彻底凉了，卷子的完成度就停在这里。',
    minDuration: 25,
    chance: 0.22,
    onlyStudy: true,
    elapsedRatio: 0.65,
    resumePenalty: 8,
    options: [
      { label: '放下笔，抬头听完', fatigue: 3, stress: 2 },
      { label: '装作在听，手在草稿纸上偷偷续算', focus: -4, stress: 4 },
    ],
  },
  {
    id: 'backdoor-patrol',
    title: '后门玻璃上出现半张脸',
    tag: '强制打断 · 查岗',
    desc: '走廊那头没有脚步声，后门的小窗却暗了一块。年级主任正贴着玻璃往里看。',
    minDuration: 25,
    chance: 0.18,
    onlyStudy: false,
    elapsedRatio: 0.55,
    resumePenalty: 5,
    qte: { prompt: '后门查岗！快把摊开的东西盖住、坐直！', windowMs: 1500 },
    options: [
      { label: '立刻坐直', stress: 3 },
      { label: '赌他没看清', stress: 6, focus: -3 },
    ],
  },
  {
    id: 'teacher-call',
    title: '老师点了你的名字',
    tag: '强制打断 · 点名',
    desc: '讲台上忽然安静了两秒，你听见自己的名字。前后桌都转过头来。',
    minDuration: 20,
    chance: 0.12,
    onlyStudy: true,
    elapsedRatio: 0.6,
    resumePenalty: 6,
    qte: { prompt: '被点名了！快回神接上刚才那一句！', windowMs: 1300 },
    options: [
      { label: '硬着头皮站起来答', stress: 5, focus: -2 },
      { label: '小声说没听清', stress: 8, fatigue: 2 },
    ],
  },
  {
    id: 'zone-out',
    title: '脑子忽然断电',
    tag: '强制打断 · 走神',
    desc: '笔尖停在同一个字上很久，回过神来时，窗外的光已经换了个角度。',
    minDuration: 20,
    chance: 0, // 只由疲劳 > 70 驱动，见 rollInterrupt
    onlyStudy: true,
    elapsedRatio: 0.7,
    resumePenalty: 5,
    options: [
      { label: '掐一下虎口，硬拉回来', fatigue: 4, focus: -3 },
      { label: '干脆趴两分钟', fatigue: -4, stress: 3 },
    ],
  },
  {
    id: 'canteen-queue',
    title: '队伍被人插了一截',
    tag: '强制打断 · 排队',
    desc: '快到窗口了，两个高一新生侧身挤到你前面，勺子敲盘子的声音一下子远了。',
    minDuration: 20,
    chance: 0.2,
    onlyStudy: false,
    onlyActionIds: ['canteen', 'store'],
    elapsedRatio: 0.6,
    resumePenalty: 3,
    options: [
      { label: '忍了，重新排', stress: 5, stamina: -2 },
      { label: '出声提醒', stress: -3, fatigue: 3 },
    ],
  },
];

export interface InterruptContext {
  node: TimeNode;
  opt: ActionOption;
  minutes: number;
  stats: Stats;
  phys: Physiology;
  pendingToilet: boolean;
  rand?: () => number;
}

// 长耗时行动后台持续掷骰：疲劳 / 憋尿会显著抬高「走神 / 被点名」的概率。
// 返回 null 表示这一分钟平安无事；返回事件则 store 立刻冻结该行动并弹 Modal。
export function rollInterrupt(ctx: InterruptContext): InterruptDef | null {
  const r = ctx.rand ?? Math.random;
  if (ctx.minutes < 20) return null;
  const fatigueZone = ctx.stats.fatigue > TIME_DEBUFF.FATIGUE_THRESHOLD;
  const bladderCall = ctx.phys.bladder >= TIME_DEBUFF.BLADDER_THRESHOLD && ctx.pendingToilet;
  for (const d of INTERRUPT_EVENTS) {
    if (ctx.minutes < d.minDuration) continue;
    if (d.onlyStudy && !isStudyAction(ctx.opt)) continue;
    if (d.onlyActionIds && !d.onlyActionIds.includes(ctx.opt.id)) continue;
    let p = d.chance;
    if (d.id === 'zone-out') p = fatigueZone ? TIME_DEBUFF.FATIGUE_ZONE_CHANCE : 0;
    if (d.id === 'teacher-call' && bladderCall) p += TIME_DEBUFF.BLADDER_CALL_CHANCE;
    if (d.id === 'backdoor-patrol' && fatigueZone) p += 0.08;
    if (p > 0 && r() < p) return d;
  }
  return null;
}

// ===== 五、托管与快进（Auto-Skip）=====
// 只开放「枯燥且无风险」的时段：无聊的课、无老师坐班的自习、升旗罚站、午休、熄灯、周末。
export const AUTO_SKIP_NODES: TimeNode[] = [
  TimeNode.CLASS_MORNING,
  TimeNode.CLASS_AFTERNOON,
  TimeNode.SUBJECT_STUDY,
  TimeNode.FLAG_CEREMONY,
  TimeNode.NOON_BREAK,
  TimeNode.LIGHTS_OUT,
  TimeNode.WEEKEND,
];

export function canAutoSkip(node: TimeNode): boolean {
  return AUTO_SKIP_NODES.includes(node);
}

export const AUTO_SKIP = {
  GAIN: 0.8,                 // 基础收益按 80% 结算
  INTERRUPT_CHANCE: 0.28,    // 托管期间触发重大事件、强行暂停并弹 QTE 的概率
  MASK_MS: 1200,             // 灰色遮罩「⏩ 时间飞逝...」的显示时长
  LINES: [
    '你趴在桌上发了一整节课的呆，老师的声音像白噪音。',
    '你把下巴搁在摞起的书上，粉笔灰在光柱里慢慢落，一节课就这么过去了。',
    '你盯着窗外的梧桐数叶子，回过神来时，铃已经响了。',
    '你在草稿纸边缘画满没有意义的小格子，黑板换了三遍，一次也没抬头。',
  ],
  // 托管基础收益（发呆：精力略回、疲劳略降、体力微涨），实际结算乘 GAIN
  BASE_STATS: { focus: 6, fatigue: -8, stamina: 4 } as Partial<Stats>,
} as const;

export function autoSkipLine(rand: () => number = Math.random): string {
  return AUTO_SKIP.LINES[Math.floor(rand() * AUTO_SKIP.LINES.length)];
}

// 托管拦截 QTE：绝不是「快进吞掉事件」，时间立刻停在半途。
export const AUTO_SKIP_QTES = [
  { id: 'auto-skip-patrol', prompt: '托管中 · 后门查岗！班主任正盯着你的座位，快坐直！', windowMs: 1500 },
  { id: 'auto-skip-call', prompt: '托管中 · 老师点了你的名字，快回神！', windowMs: 1300 },
  { id: 'auto-skip-headteacher', prompt: '托管中 · 班主任走进教室说个事，快把摊开的书合上！', windowMs: 1400 },
];

export function rollAutoSkipInterrupt(rand: () => number = Math.random): typeof AUTO_SKIP_QTES[number] | null {
  if (rand() >= AUTO_SKIP.INTERRUPT_CHANCE) return null;
  return AUTO_SKIP_QTES[Math.floor(rand() * AUTO_SKIP_QTES.length)];
}
