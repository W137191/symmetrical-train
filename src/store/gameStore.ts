import { create } from 'zustand';
import {
  TimeNode, type PlayerProfile, type TimeState, type Stats, type Economy,
  type ClassEco, type MeditationFragment, type Grade, type ClassType, type NpcNetwork,
  type Physiology, type PendingEvent, type Performance, type SpaceState,
  type CommitteeState, type ConductState, type RoutinePlan, type LogEntry, type MemoirData,
  type AssignmentPool, type AssignmentEvent, type SubjectData, type ActionLogEntry, type ActionLogDraft,
  type DialogueEntry, type DialogueIntent, type EventOverlay,
  type TeacherPosition, type OuterItem, type RecessLogLine,
  type InterruptedTask, type AutoSkipMask, type TimeFxState,
  type NpcBond, type FreeInputEntry, type FreeInputMode, type PendingNote,
} from './types';
import {
  isStageNode, stageTitle, effectiveDuration, intellectMultiplier, focusMultiplier,
  scaleStatGains, MEAL_ACTION_IDS, WATER_ACTION_IDS, TOILET_ACTION_IDS, TIME_DEBUFF,
  freshLedger, accumulateLedger, buildStageSettlement, rollInterrupt,
  canAutoSkip, AUTO_SKIP, autoSkipLine, rollAutoSkipInterrupt,
  type PhaseLedger, type StageSettlement,
} from '../data/timeEngine';
import {
  getDaySchedule, WEEKDAY_LABELS, gradeFromDay, NODE_DURATION, addMinutes, canSelfStudy,
  BOOK_DISTRIBUTION_DAY, MILITARY_TRAINING_DAYS, HIGH_ONE_SECOND_START_DAY, TRACK_ASSIGN_DAY,
} from '../data/schedule';
import { getBookBatch, findPurchasableBook, buildAdvancedBookBatch } from '../data/desk';
import { useDeskStore } from './deskStore';
import {
  RECESS_ACTIONS, EYE_EXERCISE_ACTIONS, isRecessPoolNode, isEyeNode, isTeachingNode,
  recessOverrun, rollActionDuration, sprintWindowMs, RUN_RECESS_EVENTS, applyStatDelta,
  CROSS_SNACK_CHANCE, CROSS_INTEL_CHANCE, FALSE_INTEL_CHANCE, OFFICE_DETAIN_CHANCE,
  PAPER_DIST_CHANCE, PATROL_CATCH_CHANCE,
} from '../data/recess';
import { NODE_ACTIONS, FANTASY_LINES, buildActionEvent, TIME_SHORT_EVENT, WAIT_OUT_ACTION, type ActionOption } from '../data/actions';
import {
  GAME_OVER_DAY, pickRoutineAction, buildMemoir,
} from '../data/autopilot';
import {
  EVENING_TOTAL, BLOCK_EFF, BLOCK_FATIGUE_MULT, ASSIGN_COST, HARD_SUBJECTS, STUCK_CHANCE,
  STUCK_FIGHT_SUCCESS, STUCK_FIGHT_GAIN, COPY_DETECT, generateAssignments, STUCK_EVENT,
  COPY_CAUGHT_EVENT, MEETING_EVENT, gradeAssignmentSummary, blockOf,
} from '../data/assignments';
import { INITIAL_NPC_NETWORK, makeGossip, tickNpcForgetting } from '../data/npcs';
import {
  runIntentEngine, parseDeskCommand, intentOf, environmentOf, NOTE_BLOCK_LINE,
  type EngineOutcome,
} from '../data/intentEngine';
import { ACTIVITIES, isActivityAvailable, type ActivityDef } from '../data/activities';
import { PHYSIO, IMPULSE_EVENT, STOMACH_EVENT } from '../data/physiology';
import { TRACK_CHOICE_EVENT } from '../data/track';
import { runExam } from '../data/exam';
import {
  buildInitialSubjects, buildInitialProgress, scanSubjects, markStudied,
  applyMasteryFloor, reviewStateOf, inheritSubjectsAtTracking,
  FRESHMAN_TERM_FLOOR, TRACKING_FLOOR,
  type SubjectProgressMap,
} from '../data/subjects';
import { buildRomanceEvent, ROMANCE_THRESHOLD } from '../data/romance';
import {
  LOCATIONS, DESK_STABILITY_RECOVER, DESK_COLLAPSE_EVENT, buildSpaceEvent,
  DESK_CAUGHT_EVENT, HEAD_DOWN_WARN, seenFromBehind, rollTeacherPosition, isClassNode,
  allowedLocationsForNode, primaryLocationForNode, INITIAL_DRAWER_CONTENTS,
} from '../data/space';
import {
  COMMITTEE, COMMITTEE_INCIDENTS, ASSIGN_EVENT, findPosition, findDuty,
} from '../data/committee';
import { BURNOUT, CHEAT, CHEAT_EVENT, BURNOUT_EVENT, SUSPEND_EVENT } from '../data/darkside';

// 课间事件流条目构造（保证 RecessLogLine 类型，避免字面量被推断为 string）
const rl = (kind: RecessLogLine['kind'], text: string): RecessLogLine => ({ kind, text });

// ===== 初始数值（集中配置，便于后续数据化 / 平衡调整）=====
const INITIAL_PROFILE: PlayerProfile = {
  grade: '高一上',
  classType: '平行班',
  mbti: '—',            // 开局问卷生成，此处为占位
  hidden: {},
  track: '未分科',       // 文理分科（选科系统）
};

const INITIAL_STATS: Stats = { stamina: 80, fatigue: 20, focus: 75, stress: 30 };
const INITIAL_ECONOMY: Economy = { mealCard: 200, cash: 50 };
const INITIAL_CLASSECO: ClassEco = { classType: '平行班', avgScore: 460, teacherPressure: 30, rank: 0, cohesion: 50 };
// 动作驱动时间引擎：hunger=饱腹度（越低越饿）、bladder=尿意（越高越急）
const INITIAL_PHYSIOLOGY: Physiology = {
  impulse: 20, stomach: 100, burnout: 0, burnoutStage: 0,
  hunger: 70, bladder: TIME_DEBUFF.BLADDER_MORNING,
};
const INITIAL_PERFORMANCE: Performance = { score: 460, rank: 25 };
const INITIAL_SUBJECTS: Record<string, SubjectData> = buildInitialSubjects();
// 开局全部处于「高一打基础」；分班时由 inheritSubjectsAtTracking 一次性切换为按选科分化的成长曲线
const INITIAL_PROGRESS: SubjectProgressMap = buildInitialProgress();
const INITIAL_SPACE: SpaceState = {
  // 开局是军训期第 1 天的「起床」，主场景为宿舍（不再是旧设定的"开学即上课·教室"）
  currentLocationId: primaryLocationForNode(TimeNode.WAKE_UP),
  desk: {
    stability: 80, books: 2, // 发书之前桌上几乎没有书堆，书山是分批次发下来后才长起来的
    coverBook: false, outerItem: 'none',
    contents: INITIAL_DRAWER_CONTENTS.map((x) => ({ ...x })),
    peekingItem: null, holding: null, drawerView: false,
  },
  usedResourcesToday: [],
};

// 教师初始站位：开局是军训期，教官在操场上，教室里没有任课老师
const INITIAL_TEACHER_POS: TeacherPosition = 'AWAY';
const INITIAL_COMMITTEE: CommitteeState = {
  positionId: null, teacherTrust: 50, discipline: 50, incidentsHandled: 0, assignOffered: false,
};
const INITIAL_CONDUCT: ConductState = { integrity: 100, cheatStrikes: 0, leaveDays: 0 };
const INITIAL_ASSIGNMENT: AssignmentPool = {
  active: false, generatedDay: 0, settledDay: 0, clock: 0, block: 1, deathline: false,
  tasks: [], event: null, stuckTaskId: null, mastery: 0, lastSettlement: null,
};

// ===== 开学时间线事件（数据驱动）=====
// 发书日（军训结束）：课代表推车砸下 9 门必修教科书 + 一大叠基础作业本，
// 崭新的书、油墨味，桌面与柜筒第一次被塞满 —— 强制触发，不参与随机事件竞争。
const BOOK_DISTRIBUTION_EVENT: PendingEvent = {
  id: 'book-distribution',
  title: '发书日 · 课代表推车进来了',
  desc: '操场晒了五天，刚回教室，课代表就推着小车进来。一摞摞崭新的教科书"咚"地砸在桌面上——语文、数学、英语、政治、历史、地理、物理、化学、生物，一本不少，油墨味直冲鼻子。跟着又发下来一大叠薄薄的作业本。你把书一本本往桌斗里塞，抽屉第一次合不上了。',
  options: [
    { label: '硬塞进桌斗，腾出写字的地方', stamina: -6, fatigue: 6, stress: 3 },
    { label: '先摊在桌面上，下课再慢慢收', stress: -4, focus: -3 },
  ],
};

// 军训中暑：站军姿 / 走正步按 heatRisk 掷骰命中时触发的阻塞事件
const HEATSTROKE_EVENT: PendingEvent = {
  id: 'heatstroke',
  title: '眼前一黑 · 中暑了',
  desc: '太阳把操场晒得发白，你忽然听不清教官的口令，耳朵里嗡嗡响，膝盖一软往下沉。前后排有人扶了你一把。',
  options: [
    { label: '打报告，去树荫下缓一缓', stamina: 8, fatigue: -6, stress: 2, cohesion: -1 },
    { label: '咬牙站完这一动', stamina: -14, fatigue: 14, stress: 8, cohesion: 3 },
  ],
};

// 任职事件选项 -> 职务 id（数据驱动映射，逻辑不写死职务文案）
const POSITION_BY_ACTION: Record<string, string | null> = {
  'pos-monitor': 'monitor',
  'pos-discipline': 'discipline',
  'pos-av': 'av',
  'pos-study': 'study',
  'pos-none': null,
};

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));

// 活动效果结算：体力 / 压力 / 班级凝聚力（带钳制）
function applyActivityEffects(stats: Stats, eco: ClassEco, eff: ActivityDef['effects']): { stats: Stats; classEco: ClassEco } {
  const s: Stats = { ...stats };
  if (typeof eff.stamina === 'number') s.stamina = clamp(s.stamina + eff.stamina);
  if (typeof eff.stress === 'number') s.stress = clamp(s.stress + eff.stress);
  const c: ClassEco = { ...eco };
  if (typeof eff.ecology === 'number') c.cohesion = clamp(c.cohesion + eff.ecology);
  return { stats: s, classEco: c };
}

// ===== 沙盒系统辅助 =====

// NPC 自动社交：压力自然漂移 + 关系随机微调 + 生成一条八卦
function tickNpcNetwork(net: NpcNetwork): NpcNetwork {
  const npcs = net.npcs.map((n) => ({
    ...n,
    stress: clamp(n.stress + (Math.random() * 10 - 5)),
    relations: { ...n.relations },
  }));
  const nudges = 1 + Math.floor(Math.random() * 2);
  for (let i = 0; i < nudges; i++) {
    const a = npcs[Math.floor(Math.random() * npcs.length)];
    const b = npcs[Math.floor(Math.random() * npcs.length)];
    if (a && b && a.id !== b.id && b.id in a.relations) {
      a.relations[b.id] = clamp(a.relations[b.id] + (Math.random() * 16 - 8), -100, 100);
    }
  }
  const gossip = makeGossip(npcs);
  const gossips = [gossip, ...net.gossips].slice(0, 6);
  return { npcs, gossips };
}

// 睡眠时生理恢复；压力过高则胃健康受损（医学客观，躯体化）
function recoverPhysiology(state: GameState, stats: Stats): Physiology {
  const stressHigh = stats.stress > PHYSIO.STRESS_HIGH;
  const delta = stressHigh ? -PHYSIO.STOMACH_DAMAGE_WHEN_STRESS_HIGH : PHYSIO.STOMACH_RECOVER_PER_DAY;
  return {
    ...state.physiology,
    impulse: clamp(state.physiology.impulse - PHYSIO.IMPULSE_DECAY_PER_DAY),
    stomach: clamp(state.physiology.stomach + delta),
    // 睡一夜会饿、尿意回到早晨基线；饿过头 / 憋着不处理会在白天持续压着智力与专注。
    hunger: clamp(state.physiology.hunger - TIME_DEBUFF.HUNGER_PER_DAY),
    bladder: TIME_DEBUFF.BLADDER_MORNING,
  };
}

// 暗面 · 情绪耗竭：高压 / 高疲劳持续累积，状态好转时消退；明显好转后重置阶段允许再次预警
function tickBurnout(stats: Stats, phys: Physiology): Physiology {
  let d = 0;
  if (stats.stress >= BURNOUT.STRESS_HIGH) d += BURNOUT.ACCUMULATE_STRESS;
  if (stats.fatigue >= BURNOUT.FATIGUE_HIGH) d += BURNOUT.ACCUMULATE_FATIGUE;
  if (stats.stress < BURNOUT.STRESS_RECOVER && stats.fatigue < BURNOUT.FATIGUE_RECOVER) d -= BURNOUT.DECAY;
  const burnout = clamp(phys.burnout + d);
  const burnoutStage = burnout < BURNOUT.WARN_THRESHOLD / 2 ? 0 : phys.burnoutStage;
  return { ...phys, burnout, burnoutStage };
}

// 群体好感结算：班委的"管 / 不管"会同时影响全班对你的态度
function applyRelationAll(relations: Record<string, number>, ids: string[], delta: number): Record<string, number> {
  if (ids.length === 0 || !delta) return relations;
  const out: Record<string, number> = { ...relations };
  ids.forEach((id) => { out[id] = clamp((out[id] ?? 0) + delta, -100, 100); });
  return out;
}

// 阻塞事件优先级：耗竭（健康优先）> 分科（分班日触发）> 胃病 > 物理暴击 > 班委任命 > 班委突发事件
function maybeTriggerEvent(
  state: GameState, grade: Grade, track: PlayerProfile['track'], nextDay?: number,
): PendingEvent | null {
  if (state.pendingEvent) return state.pendingEvent; // 已有事件则不覆盖
  const day = nextDay ?? state.timeState.day;
  // 暗面：耗竭触顶 / 越线（按阶段只触发一次，避免重复弹窗）
  if (state.physiology.burnout >= BURNOUT.SUSPEND_THRESHOLD && state.physiology.burnoutStage < 2) return SUSPEND_EVENT;
  if (state.physiology.burnout >= BURNOUT.WARN_THRESHOLD && state.physiology.burnoutStage < 1) return BURNOUT_EVENT;
  // 选科分班：以 schedule.ts 的 TRACK_ASSIGN_DAY 为唯一时间源（高一下末填志愿、高二开学落地）。
  // 事件未处理前持续优先补触发，避免被发书日 / 月考等事件覆盖后玩家永远分不了班。
  if ((grade === '高二' || day >= TRACK_ASSIGN_DAY) && track === '未分科') return TRACK_CHOICE_EVENT;
  if (state.physiology.stomach < PHYSIO.STOMACH_EVENT_THRESHOLD) return STOMACH_EVENT;
  if (state.stats.stress > PHYSIO.IMPULSE_EVENT_STRESS && state.physiology.impulse > PHYSIO.IMPULSE_EVENT_IMPULSE) {
    return IMPULSE_EVENT;
  }
  // 班委任命邀请：仅一次，且尚未任职
  if (!state.committee.assignOffered && !state.committee.positionId && day >= COMMITTEE.ASSIGN_DAY) {
    return ASSIGN_EVENT;
  }
  // 班委突发事件：任职期间按概率随机触发
  if (state.committee.positionId && Math.random() < COMMITTEE.INCIDENT_CHANCE) {
    return COMMITTEE_INCIDENTS[Math.floor(Math.random() * COMMITTEE_INCIDENTS.length)];
  }
  return null;
}

// 社交类地下活动成功后，向信息网络注入一条八卦
const SOCIAL_UNDERGROUND = new Set(['nightwalk', 'snack', 'club']);
function maybeSocialGossip(act: ActivityDef, net: NpcNetwork): NpcNetwork | null {
  if (act.category !== 'underground' || !SOCIAL_UNDERGROUND.has(act.id)) return null;
  return { ...net, gossips: [makeGossip(net.npcs), ...net.gossips].slice(0, 6) };
}

// 随机提升玩家与某 NPC 的好感（社交类地下活动的附加效果）
function bumpRandomRelation(relations: Record<string, number>, ids: string[]): Record<string, number> {
  if (ids.length === 0) return relations;
  const id = ids[Math.floor(Math.random() * ids.length)];
  return { ...relations, [id]: clamp((relations[id] ?? 0) + 10) };
}

// 社交类地下活动：同时注入八卦 + 提升玩家随机好感
function applySocial(state: GameState, act: ActivityDef): Partial<GameState> {
  if (act.category !== 'underground' || !SOCIAL_UNDERGROUND.has(act.id)) return {};
  const npcNetwork = maybeSocialGossip(act, state.npcNetwork);
  const ids = state.npcNetwork.npcs.map((n) => n.id);
  const playerRelations = bumpRandomRelation(state.playerRelations, ids);
  return { ...(npcNetwork ? { npcNetwork } : {}), playerRelations };
}

// 取某天的首个时间节点，构造初始 / 重置用 TimeState
function buildTimeState(grade: Grade, classType: ClassType, day: number, weekday: number): TimeState {
  const sched = getDaySchedule(grade, classType, weekday, day);
  const entry = sched[0];
  return {
    day, weekday, node: entry.node, nodeIndex: 0,
    clock: entry.clock, label: entry.label, isWeekend: entry.node === TimeNode.WEEKEND,
    timeLeft: NODE_DURATION[entry.node],
  };
}

const INITIAL_TIME: TimeState = buildTimeState(INITIAL_PROFILE.grade, INITIAL_PROFILE.classType, 1, 1);

// 睡前冥想：依据当日状态挑选碎片类型（克制、医学客观）
function pickFragment(day: number, stats: Stats): MeditationFragment {
  let type: MeditationFragment['type'];
  if (stats.stress > 60) type = '焦虑';
  else if (stats.fatigue > 70) type = '放空';
  else type = (['复盘', '人际', '焦虑', '放空'] as const)[Math.floor(Math.random() * 4)];
  const pool: Record<MeditationFragment['type'], string[]> = {
    复盘: ['今天那道函数题又卡了十分钟，明天得换种思路。', '错题本又厚了一页，红笔划掉的都是同样的坑。'],
    人际: ['他和我对视一眼，又各自把头转回卷子上。', '同桌递来的半块饼干，谁都没说话。'],
    焦虑: ['排名表贴在后墙，胸口像被攥了一下。', '上次月考的位数，今晚又浮上来了。'],
    放空: ['盯着上铺的床板，脑子里一片空白。', '熄灯后的黑暗里，时间好像停了几秒。'],
  };
  const text = pool[type][Math.floor(Math.random() * pool[type].length)];
  return { day, type, text };
}

// 时间节点中文短标签（日志流用，不写死在组件里）
const NODE_LABEL: Partial<Record<TimeNode, string>> = {
  [TimeNode.WAKE_UP]: '起床', [TimeNode.MORNING_READ]: '早读', [TimeNode.CLASS_MORNING]: '上午课',
  [TimeNode.FLAG_CEREMONY]: '升旗', [TimeNode.MORNING_RUN]: '跑操', [TimeNode.LUNCH]: '午餐',
  [TimeNode.NOON_BREAK]: '午休', [TimeNode.CLASS_AFTERNOON]: '下午课', [TimeNode.SUBJECT_STUDY]: '自习',
  [TimeNode.EVENING_EXERCISE]: '晚练',   [TimeNode.EVENING_STUDY]: '晚修', [TimeNode.LIGHTS_OUT]: '熄灯',
  [TimeNode.MILITARY_TRAINING]: '军训', [TimeNode.DORM_CHAT]: '宿舍夜聊',
  [TimeNode.WEEKEND]: '周末',
};

// 进入某时段时的系统叙述（文字事件流的"场景切换"行）
const NODE_ENTRY_TEXT: Partial<Record<TimeNode, string>> = {
  [TimeNode.WAKE_UP]: '闹钟炸响，新的一天被强行开机。',
  [TimeNode.MORNING_READ]: '晨光漫进教室，早读开始了。',
  [TimeNode.CLASS_MORNING]: '上午的课程一节接一节压过来。',
  [TimeNode.FLAG_CEREMONY]: '全校挤在操场，国旗在风里展开。',
  [TimeNode.MORNING_RUN]: '大课间，跑操的鼓点敲在操场上。',
  [TimeNode.LUNCH]: '下课铃一响，食堂方向涌起人流。',
  [TimeNode.NOON_BREAK]: '午休铃响，世界压低了音量。',
  [TimeNode.CLASS_AFTERNOON]: '下午的困意像潮水，一波接一波。',
  [TimeNode.SUBJECT_STUDY]: '某科老师背着手在过道里踱步，自由但不完全。',
  [TimeNode.EVENING_EXERCISE]: '一张小测卷拍在桌上，倒计时开始。',
  [TimeNode.EVENING_STUDY]: '晚修的日光灯惨白，笔尖沙沙。',
  [TimeNode.LIGHTS_OUT]: '灯灭了。八张床，没有人拉床帘。',
  [TimeNode.MILITARY_TRAINING]: '烈日下，教官的哨声像刀片刮过操场。',
  [TimeNode.DORM_CHAT]: '熄灯后，八张床之间压低声音的夜谈开始了。',
  [TimeNode.WEEKEND]: '难得的放风，空气里有自由的味道。',
};

// ===== 日志分发器（Event Dispatcher）：统一发号 + 防抖去重 =====
// 每条日志由这里发一个全局唯一 id；若新条目与数组最后一条的【时间戳(day+clock) + 文本】
// 完全一致，则直接拦截不予推入 —— 兜住双击 / 连点 / 重复渲染造成的重复叙述。
// 纯函数：调用方在各自的 set 回调里同步使用它，保证「扣时 + 结算 + 推日志」仍是一次原子更新。
let logSeq = 0;
function appendLogs(log: ActionLogEntry[], drafts: ActionLogDraft[]): ActionLogEntry[] {
  let out = log;
  for (const d of drafts) {
    const last = out[out.length - 1];
    if (last && last.day === d.day && last.clock === d.clock && last.text === d.text) continue;
    out = [...out, { ...d, id: `log-${++logSeq}` }];
  }
  return out.length > 80 ? out.slice(-80) : out;
}

// 行为发生时刻 = 时段起始 + 累计已消耗分钟。
// 旧实现误用「本次耗时」addMinutes(clock, dur)，导致同一时段连续行动都被记成同一时刻（06:40 两条）。
function clockAfter(ts: TimeState, newLeft: number): string {
  const total = NODE_DURATION[ts.node] ?? 0;
  return addMinutes(ts.clock, Math.max(0, total - newLeft));
}

// ===== 自由文字互动（IntentEngine）的 store 辅助 =====
let freeSeq = 0;

// 初始三维隐藏关系：好感从 0 起、信任略高于陌生人、张力由 NPC 自身压力派生。
// 注意：affection 的真相始终是 playerRelations（旧系统也改它），这里额外承载 trust / tension。
const INITIAL_NPC_BONDS: Record<string, NpcBond> = Object.fromEntries(
  INITIAL_NPC_NETWORK.npcs.map((n) => [n.id, {
    affection: 0,
    trust: 20,
    tension: Math.round(n.stress * 0.35),
  }]),
);

function currentBond(state: GameState, npcId: string): NpcBond {
  const base = state.npcBonds[npcId] ?? { affection: 0, trust: 20, tension: 0 };
  // 好感以旧系统的 playerRelations 为准，避免 befriend / 事件奖励与三维关系脱节
  return { ...base, affection: state.playerRelations[npcId] ?? base.affection };
}

function pushFree(log: FreeInputEntry[], entry: Omit<FreeInputEntry, 'id'>): FreeInputEntry[] {
  return [...log, { ...entry, id: `fi-${++freeSeq}` }].slice(-16);
}

// 把一次社交回复原子结算：NPC 压力 / 对话记忆 / 三维关系 / 反馈流 / 主日志
function settleSocialReply(
  state: GameState,
  npcId: string,
  outcome: EngineOutcome,
  text: string,
  intent: DialogueIntent,
  channel: 'voice' | 'note',
  mode: FreeInputMode,
): Partial<GameState> {
  const npc = state.npcNetwork.npcs.find((n) => n.id === npcId);
  if (!npc) return {};
  const bond = currentBond(state, npcId);
  const next: NpcBond = {
    affection: clamp(bond.affection + (outcome.bondDelta.affection ?? 0), -100, 100),
    trust: clamp(bond.trust + (outcome.bondDelta.trust ?? 0)),
    tension: clamp(bond.tension + (outcome.bondDelta.tension ?? 0)),
  };
  const playerText = channel === 'note' ? `（纸条）${text}` : text;
  const dialogue: DialogueEntry = {
    day: state.timeState.day, node: state.timeState.label, intent,
    playerText, npcText: outcome.reply, tone: outcome.tone, channel,
  };
  const npcs = state.npcNetwork.npcs.map((n) => n.id === npcId
    ? {
        ...n,
        stress: clamp(n.stress + outcome.stressDelta),
        dialogue: [...(n.dialogue ?? []), dialogue].slice(-12),
      }
    : n);
  return {
    npcNetwork: { ...state.npcNetwork, npcs },
    playerRelations: { ...state.playerRelations, [npcId]: next.affection },
    npcBonds: { ...state.npcBonds, [npcId]: next },
    freeInputLog: pushFree(state.freeInputLog, {
      day: state.timeState.day, node: state.timeState.label, mode, channel, intent,
      playerText, reply: outcome.reply, tone: outcome.tone, hint: outcome.hint,
    }),
    actionLog: appendLogs(state.actionLog, [{
      day: state.timeState.day, clock: state.timeState.clock,
      timeLeft: state.timeState.timeLeft, nodeLabel: state.timeState.label,
      kind: outcome.reveal ? 'fantasy' : 'action',
      text: channel === 'note'
        ? `纸条递到${npc.name}手里。${outcome.reply}`
        : `你找${npc.name}说了句「${text.slice(0, 30)}」。${outcome.reply}`,
    }]),
  };
}

// 生成一条"进入时段"的系统日志（手动推进节点时推入文字事件流）
// 阶段闸门生效时，时间【还没】进入下一阶段，日志改成结算提示，确认后再由 confirmStageSettlement 补推真正的入场日志。
function makeNodeEntry(state: GameState, adv: Partial<GameState>): ActionLogDraft {
  const ts = adv.timeState ?? state.timeState;
  if (adv.stageGate) {
    return {
      day: ts.day, clock: ts.clock, timeLeft: 0, nodeLabel: ts.label,
      kind: 'system',
      text: `【${stageTitle(ts.node, ts.label)}结束】阶段结算已弹出，确认之后才进入下一阶段。`,
    };
  }
  return {
    day: ts.day, clock: ts.clock, timeLeft: ts.timeLeft, nodeLabel: ts.label,
    kind: 'system', text: NODE_ENTRY_TEXT[ts.node] ?? `你进入了${ts.label}。`,
  };
}

// ===== 阶段闸门：跨核心节点时冻结时间，先弹【阶段结算面板】=====
// 关键：确认前 timeState 仍是旧节点（timeLeft=0），下一节点的完整 patch 被存进 pendingStagePatch，
// 玩家点【确认】由 confirmStageSettlement 一次性应用 —— 真正做到「确认后才正式进入下一阶段」。
// 所有推进入口（applyAction / advanceNode / 课间 / 作业 / 托管 / QTE）都经过 advanceTimeOnce，
// 因此只需在这一个纯函数里加闸门，不必逐个改调用点。
function withStageGate(state: GameState, adv: Partial<GameState>): Partial<GameState> {
  const cur = state.timeState;
  // 结算未确认：任何推进入口都在这里被硬冻结，绝不出现「跳过结算直接到下节课」。
  // 覆盖所有调用点（行为 / 作业 / 课间 / 眼操 / 活动 / 托管 / QTE），不必逐个加守卫。
  if (state.stageGate || state.stageSettlement) {
    return { timeState: { ...cur, timeLeft: 0 }, eventOverlay: null };
  }
  const next = adv.timeState;
  if (adv.graduated || !next) return adv;
  const crossing = next.day !== cur.day || next.node !== cur.node || next.nodeIndex !== cur.nodeIndex;
  if (!crossing || !isStageNode(cur.node)) return adv;
  const toClock = addMinutes(cur.clock, NODE_DURATION[cur.node] ?? 0);
  const settlement = buildStageSettlement(
    state.stageLedger, next.label, toClock, state.stats, state.physiology,
  );
  return {
    stageGate: true,
    stageSettlement: settlement,
    pendingStagePatch: adv,
    timeState: { ...cur, timeLeft: 0 },
    // 结算面板是半透明 Modal，浮层文字事件 / 幻想台词先让位
    eventOverlay: null,
    fantasyText: null,
  };
}

// 纯净时间推进的统一入口：真正的节点推进逻辑在 advanceTimeOnceRaw，出来后统一过阶段闸门。
function advanceTimeOnce(state: GameState): Partial<GameState> {
  return withStageGate(state, advanceTimeOnceRaw(state));
}

// ===== 纯净时间推进：把 advanceNode 的逻辑抽成无副作用函数，供手动与自动托管共用 =====
function advanceTimeOnceRaw(state: GameState): Partial<GameState> {
  const { classType } = state.playerProfile;
  const grade = state.playerProfile.grade;
  const sched = getDaySchedule(grade, classType, state.timeState.weekday, state.timeState.day);
  const nextIdx = state.timeState.nodeIndex + 1;
  // 暗面：情绪耗竭按当前压力 / 疲劳累积或消退（每次推进节点结算一次）
  const physiologyTick = tickBurnout(state.stats, state.physiology);

  // 当天还有节点：推进到下一个（不结算睡眠）
  if (nextIdx < sched.length) {
    const entry = sched[nextIdx];
    // 拖堂：进入常规课间 / 大课间时，上一节课可能拖掉几分钟（突发冲突一）
    const overrun = recessOverrun(entry.node);
    const timeState: TimeState = {
      ...state.timeState,
      node: entry.node,
      nodeIndex: nextIdx,
      clock: entry.clock,
      label: entry.label,
      isWeekend: entry.node === TimeNode.WEEKEND,
      timeLeft: Math.max(0, NODE_DURATION[entry.node] - overrun),
    };
    const meditation = entry.node === TimeNode.LIGHTS_OUT
      ? pickFragment(state.timeState.day, state.stats)
      : null;
    const ev = maybeTriggerEvent({ ...state, physiology: physiologyTick }, grade, state.playerProfile.track);
    // 课间行动点：进入即激活面板、重置事件流；非课间则关闭面板
    const enteringRecess = isRecessPoolNode(entry.node) || isEyeNode(entry.node);
    const recessLog: RecessLogLine[] = enteringRecess
      ? [{
          kind: 'system',
          text: overrun > 0
            ? `上课铃拖了 3 分钟才响，课间只剩 ${timeState.timeLeft} 分钟。抢吧。`
            : `课间到了，你有 ${timeState.timeLeft} 分钟，怎么花？`,
        }]
      : [];
    // 进入教学节点：结算上一段课间遗留的 DeBuff（憋尿 / 迟到），随后清除标记
    let statsForNode: Stats = state.stats;
    const debuffLog: ActionLogDraft[] = [];
    if (isTeachingNode(entry.node)) {
      if (state.pendingToilet) {
        statsForNode = applyStatDelta(statsForNode, { focus: -25 });
        debuffLog.push({
          day: timeState.day, clock: timeState.clock, timeLeft: timeState.timeLeft,
          nodeLabel: timeState.label, kind: 'warn',
          text: '你憋了一节课，前半节根本集中不起来，专注被削掉一截。',
        });
      }
      if (state.lateNextClass) {
        statsForNode = applyStatDelta(statsForNode, { stress: 6, focus: -5 });
        debuffLog.push({
          day: timeState.day, clock: timeState.clock, timeLeft: timeState.timeLeft,
          nodeLabel: timeState.label, kind: 'warn',
          text: '你踩着上课铃冲进教室，全班都看了你一眼。',
        });
      }
    }
    return {
      // 节点切换：清空本时段已用行动，让新时段的行动重新可用（唯一性按节点计，不跨节点累积）
      usedActionIds: [],
      timeState, physiology: physiologyTick,
      // 越权防护：节点切换时强制把所在位置重置到该时段的主场景，
      // 防止玩家滞留在教室却仍在调用宿舍/食堂等其它场景功能。
      space: { ...state.space, currentLocationId: primaryLocationForNode(entry.node) },
      teacherPos: rollTeacherPosition(entry.node),
      ...(meditation ? { meditation } : {}),
      ...(ev ? { pendingEvent: ev } : {}),
      recessActive: enteringRecess,
      recessLog,
      recessToileted: enteringRecess ? false : state.recessToileted,
      pendingToilet: isTeachingNode(entry.node) ? false : state.pendingToilet,
      lateNextClass: isTeachingNode(entry.node) ? false : state.lateNextClass,
      recessDebuffLog: debuffLog,
      ...(statsForNode !== state.stats ? { stats: statsForNode } : {}),
    };
  }

  // 当天结束 -> 进入次日（周循环 + 睡眠结算 + 沙盒系统推进）
  const day = state.timeState.day + 1;
  // 三年终点：走到毕业日之后不再推进（交由回忆录收尾）
  if (day > GAME_OVER_DAY) return { graduated: true };

  const weekday = (state.timeState.weekday % 7) + 1;
  const newGrade = gradeFromDay(day);
  const nextSched = getDaySchedule(newGrade, classType, weekday, day);
  const entry = nextSched[0];

  // ===== 发书队列：按真实开学时间线分批次把物品砸到桌面 / 塞进柜筒 =====
  // 这是"跨日结算"的一部分（与月考/作业批改同级）。去重由 deskStore.applyBookBatch 的批次 id
  // 与物品 id 双重保证，重复推进 / 存读档都不会把抽屉塞两遍。
  // 第 36 天的卷子批次在分班后改发「一轮复习专攻卷」，书页状态跟着各科真实熟练度走
  const bookBatch = getBookBatch(day, state.playerProfile.track, reviewStateOf(state.subjects));
  if (bookBatch) useDeskStore.getState().applyBookBatch(bookBatch);

  const economy: Economy = { ...state.economy };
  const parentStress = economy.mealCard < 15 ? 6 : 0; // 饭卡见底，家长发现异常流水施压
  const stats: Stats = {
    ...state.stats,
    fatigue: clamp(state.stats.fatigue - 30),
    stress: clamp(state.stats.stress - 15 + parentStress),
  };
  // 睡眠恢复冲动 / 胃健康，再结算情绪耗竭（睡得好则消退）
  const physiology = tickBurnout(stats, recoverPhysiology(state, stats));
  const npcNetwork = tickNpcForgetting(tickNpcNetwork(state.npcNetwork), day);
  // 遗忘曲线按阶段成长曲线衰减（维持科目放缓）；并按年级里程碑托底——
  // 高一下开学后不可能再是【一片空白】，分班后至少【一知半解】。这是纯增量、幂等的，绝不清零高一成果。
  const masteryFloor = day >= TRACK_ASSIGN_DAY
    ? TRACKING_FLOOR
    : day >= HIGH_ONE_SECOND_START_DAY ? FRESHMAN_TERM_FLOOR : 0;
  const subjects = applyMasteryFloor(
    scanSubjects(state.subjects, day, state.subjectProgress),
    masteryFloor,
  );
  const profile: PlayerProfile = { ...state.playerProfile, grade: newGrade };
  const timeState: TimeState = {
    day, weekday,
    node: entry.node, nodeIndex: 0,
    clock: entry.clock, label: entry.label,
    isWeekend: entry.node === TimeNode.WEEKEND,
    timeLeft: NODE_DURATION[entry.node],
  };
  // 逢 10 天一次月考：依据本月状态结算成绩与排名（选科方向加权）
  let performance: Performance = state.performance;
  let examEvent: PendingEvent | null = null;
  if (day % 10 === 0) {
    const r = runExam(state.stats, profile.track, state.classEco.avgScore, day, state.subjects);
    performance = r.performance;
    examEvent = r.event;
  }
  // 地下恋爱：好感越过阈值且未处理过的 NPC，触发心动事件
  let romanceEvent: PendingEvent | null = null;
  const romanceNpc = state.npcNetwork.npcs.find(
    (n) => (state.playerRelations[n.id] ?? 0) >= ROMANCE_THRESHOLD && !state.romanceDone.includes(n.id),
  );
  const ev = maybeTriggerEvent({ ...state, playerProfile: profile, stats, physiology }, newGrade, profile.track, day);
  let evMutable: PendingEvent | null = ev;
  // 发书日：强制触发【发书事件】，不与恋爱 / 月考 / 班委等随机事件竞争。
  // 若此刻恰好有耗竭/胃病等健康事件被覆盖，maybeTriggerEvent 会在下一节点重新补触发。
  if (day === BOOK_DISTRIBUTION_DAY) evMutable = { ...BOOK_DISTRIBUTION_EVENT };
  let romanceNpcId: string | null = null;
  if (!evMutable && romanceNpc) {
    romanceEvent = buildRomanceEvent(romanceNpc.name);
    evMutable = romanceEvent;
    romanceNpcId = romanceNpc.id;
  }
  if (!evMutable && examEvent) evMutable = examEvent;
  // 空间系统：过夜恢复课桌稳定性、清空当日已用资源；并重置到次日首节点的主场景
  const space: SpaceState = {
    ...state.space,
    currentLocationId: primaryLocationForNode(entry.node),
    desk: { ...state.space.desk, stability: clamp(state.space.desk.stability + DESK_STABILITY_RECOVER) },
    usedResourcesToday: [],
  };
  // 作业批改：昨日生成的强制作业，今晨收齐结算（仅在跨入"次日"时触发一次）
  let committee: CommitteeState = state.committee;
  let npcNetworkGraded = npcNetwork;
  const poolGraded = { ...state.assignmentPool };
  if (poolGraded.generatedDay === day - 1 && poolGraded.settledDay < day && poolGraded.tasks.length > 0) {
    const origTasks = poolGraded.tasks;
    const gr = gradeAssignmentSummary(origTasks);
    stats.stress = clamp(stats.stress + gr.stressDelta);
    stats.focus = clamp(stats.focus + gr.focusDelta);
    if (gr.teacherTrustDelta) committee = { ...committee, teacherTrust: clamp(committee.teacherTrust + gr.teacherTrustDelta) };
    if (gr.gossip) npcNetworkGraded = { ...npcNetworkGraded, gossips: [gr.gossip, ...npcNetworkGraded.gossips].slice(0, 6) };
    const forcedTotal = origTasks.filter((t) => t.type === 'forced').reduce((s, t) => s + t.total, 0);
    const forcedDone = origTasks
      .filter((t) => t.type === 'forced' && (t.status === 'done' || t.done >= t.total))
      .reduce((s, t) => s + t.done, 0);
    poolGraded.settledDay = day;
    poolGraded.tasks = [];
    poolGraded.lastSettlement = {
      day: poolGraded.generatedDay, forcedDone, forcedTotal,
      praised: gr.praised, incomplete: gr.incomplete,
    };
    if (gr.needsMeeting && !evMutable) evMutable = MEETING_EVENT;
  }
  return {
    // 跨天进入次日首节点：同样按新时段重置已用行动
    usedActionIds: [],
    timeState, stats, economy, physiology, npcNetwork: npcNetworkGraded, playerProfile: profile,
    performance, committee, assignmentPool: poolGraded, subjects,
    teacherPos: rollTeacherPosition(entry.node),
    ...(evMutable ? { pendingEvent: evMutable } : {}), romanceNpcId, space, meditation: null,
  };
}

// 课堂投入累计：认真听讲 / 早读 / 刷题等行动给对应科目加一次「有效学习」，
// 供 inheritSubjectsAtTracking 折算高一学年成果。走神 / 作弊 / 摸鱼没有 classSubjects，不算积累。
function accumulateClassEffort(
  subjects: Record<string, SubjectData>,
  classSubjects: string[],
): Record<string, SubjectData> {
  const out: Record<string, SubjectData> = { ...subjects };
  for (const id of classSubjects) {
    const s = out[id];
    if (s) out[id] = { ...s, effort: s.effort + 1 };
  }
  return out;
}

// ===== 纯净行为结算：把 applyAction 第一步（效果应用 + 作弊判定）抽成无副作用函数 =====
// gainMul：生理 Debuff 对「正向收益」的压缩系数（饥饿 0.5 / 憋尿 0.5，可叠加）。
// 负向消耗不减免 —— 饿着肚子不会让疲劳少涨；被压收益的学习行动也不再累计有效投入。
function applyActionEffects(state: GameState, opt: ActionOption, gainMul = 1): Partial<GameState> {
  const effortSubjects = opt.classSubjects?.length && gainMul >= 1
    ? accumulateClassEffort(state.subjects, opt.classSubjects)
    : null;
  const scaled = scaleStatGains(opt.effects.stats, gainMul);
  const stats: Stats = { ...state.stats };
  if (scaled) {
    (Object.keys(scaled) as (keyof Stats)[]).forEach((k) => {
      const d = scaled[k];
      if (typeof d === 'number') stats[k] = clamp(stats[k] + d);
    });
  }
  const economy: Economy = { ...state.economy };
  const me = opt.effects.economy?.mealCard;
  const ca = opt.effects.economy?.cash;
  if (typeof me === 'number') economy.mealCard = Math.max(0, economy.mealCard + me);
  if (typeof ca === 'number') economy.cash = Math.max(0, economy.cash + ca);
  // 班级凝聚力（军训等集体活动影响）
  const ecologyDelta = opt.effects.ecology;
  const classEco = ecologyDelta
    ? { ...state.classEco, cohesion: clamp(state.classEco.cohesion + ecologyDelta) }
    : state.classEco;
  // 军训 / 宿舍夜聊社交加成：随机提升某位同学好感（缔结死党），并往信息网络注入一条八卦
  let playerRelations = state.playerRelations;
  let npcNetwork = state.npcNetwork;
  const socialGain = opt.bumpRelation;
  if (socialGain) {
    const ids = state.npcNetwork.npcs.map((n) => n.id);
    if (ids.length) {
      const id = ids[Math.floor(Math.random() * ids.length)];
      playerRelations = { ...playerRelations, [id]: clamp((playerRelations[id] ?? 0) + socialGain) };
      // 只有"真聊起来"的动作（社交加成够大）才解锁一条同学情报，避免每天两场操练刷屏八卦
      if (socialGain >= 5) {
        npcNetwork = { ...npcNetwork, gossips: [makeGossip(npcNetwork.npcs), ...npcNetwork.gossips].slice(0, 6) };
      }
    }
  }
  // 军训中暑：烈日下站军姿 / 走正步按 heatRisk 掷骰，命中则弹出阻塞事件
  const heatEvent = opt.heatRisk && Math.random() < opt.heatRisk
    ? { ...HEATSTROKE_EVENT } : null;
  // 生理量随行动演化：吃饭回饱腹、接水涨尿意、上厕所清空、上课持续憋、操练额外耗饿。
  // 这三个量驱动时间引擎的恶性修正（疲劳 +30% 耗时 / 饥饿收益减半 / 憋尿专注减半）。
  const p0 = state.physiology;
  const physiology: Physiology = {
    ...p0,
    impulse: clamp(p0.impulse + Math.round((stats.fatigue + stats.stress) / 20)),
    hunger: clamp(
      p0.hunger
      + (MEAL_ACTION_IDS.has(opt.id) ? TIME_DEBUFF.HUNGER_PER_MEAL : 0)
      - (opt.heatRisk ? TIME_DEBUFF.HUNGER_PER_DRILL : 0)
      - ((opt.duration ?? 0) >= 30 ? 3 : 0),
    ),
    bladder: clamp(
      p0.bladder
      + (WATER_ACTION_IDS.has(opt.id) ? TIME_DEBUFF.BLADDER_PER_WATER : 0)
      - (TOILET_ACTION_IDS.has(opt.id) ? 100 : 0)
      + (isTeachingNode(state.timeState.node) ? TIME_DEBUFF.BLADDER_PER_CLASS : 0),
    ),
  };
  // 暗面 · 作弊：先掷骰判定是否被发现。被抓则诚信下降、本次成绩作废并弹出处理事件
  if (opt.cheat) {
    if (Math.random() < CHEAT.DETECT_CHANCE) {
      return {
        stats, economy, physiology,
        ...(effortSubjects ? { subjects: effortSubjects } : {}),
        conduct: {
          integrity: clamp(state.conduct.integrity - CHEAT.INTEGRITY_LOSS),
          cheatStrikes: state.conduct.cheatStrikes + 1,
          leaveDays: state.conduct.leaveDays,
        },
        performance: {
          ...state.performance,
          score: Math.max(0, state.performance.score - CHEAT.SCORE_PENALTY),
        },
        pendingEvent: state.pendingEvent ?? { ...CHEAT_EVENT },
      };
    }
    // 没被抓：短期得利，但诚信仍有轻微自损（长期代价）
    return {
      stats, economy, physiology, classEco,
      ...(effortSubjects ? { subjects: effortSubjects } : {}),
      conduct: { ...state.conduct, integrity: clamp(state.conduct.integrity - 2) },
    };
  }
  return {
    stats, economy, physiology, classEco,
    ...(effortSubjects ? { subjects: effortSubjects } : {}),
    ...(socialGain ? { playerRelations, npcNetwork } : {}),
    ...(heatEvent ? { pendingEvent: state.pendingEvent ?? heatEvent } : {}),
  };
}

// ===== 自动托管 / 快进引擎 =====
// mode: 'day' = 托管日（跑到晚练/晚修前交还手动）；'evening' = 日快进（跑完当晚晚修）；
//       'week' = 周快进（连续跑到周末）。遇阻塞事件 / QTE / 毕业 强制停止。
interface RunResult {
  state: GameState;
  logs: LogEntry[];
  paused: boolean;
  pausedReason: string;
  graduated: boolean;
}
function runRoutine(start: GameState, plan: RoutinePlan, mode: 'day' | 'evening' | 'week'): RunResult {
  let s: GameState = start;
  const logs: LogEntry[] = [];
  const startDay = s.timeState.day;
  const GUARD = 500;
  let paused = false;
  let pausedReason = '';
  let graduated = false;

  for (let i = 0; i < GUARD && !paused; i++) {
    if (s.graduated) { graduated = true; break; }
    const node = s.timeState.node;
    // 托管日：晚练 / 晚修为"高光手动"节点，到达即交还控制权
    if (mode === 'day' && (node === TimeNode.EVENING_EXERCISE || node === TimeNode.EVENING_STUDY)) {
      paused = true; pausedReason = 'evening-sprint'; break;
    }
    // 按模板选动作并结算
    const actId = pickRoutineAction(node, plan);
    const opt = actId ? (NODE_ACTIONS[node]?.find((a) => a.id === actId) ?? null) : null;
    const actionLabel = opt?.label ?? '（空转）';
    if (opt) s = { ...s, ...applyActionEffects(s, opt) };
    const dayBefore = s.timeState.day;
    s = { ...s, ...advanceTimeOnce(s) };
    logs.push({
      day: s.timeState.day, weekday: s.timeState.weekday, clock: s.timeState.clock,
      node: s.timeState.node, label: s.timeState.label,
      text: `${NODE_LABEL[node] ?? s.timeState.label} · ${actionLabel}`,
    });
    if (s.timeState.day !== dayBefore) {
      logs.push({
        day: s.timeState.day, weekday: s.timeState.weekday, clock: '--:--',
        node: TimeNode.WEEKEND, label: '日终结算',
        text: `第 ${dayBefore} 天结束，睡了一觉。`,
      });
    }
    // 强制停止：阶段结算面板 / 阻塞事件 / QTE（这些属于"不能被快进吞掉"的高光时刻）
    if (s.stageGate || s.stageSettlement) { paused = true; pausedReason = 'stage-settlement'; break; }
    if (s.interruptEvent) { paused = true; pausedReason = 'interrupt'; break; }
    if (s.pendingEvent) { paused = true; pausedReason = s.pendingEvent.id; break; }
    if (s.qte) { paused = true; pausedReason = 'qte'; break; }
    if (s.graduated) { graduated = true; break; }
    // 日界：day / evening 模式跑完当天即停；week 模式继续跑到周末
    if (s.timeState.day !== startDay) {
      if (mode === 'week') {
        if (s.timeState.weekday === 7) break; // 到达周日放风
      } else {
        break;
      }
    }
  }
  return { state: s, logs, paused, pausedReason, graduated };
}

// 把一次自动运行的结果合并进 store（日志最新在前，上限 200）
function finalizeAuto(prev: GameState, res: RunResult): Partial<GameState> {
  const merged = { ...prev, ...res.state };
  const logStream = [...res.logs.reverse(), ...prev.logStream].slice(0, 200);
  return {
    ...merged,
    logStream,
    paused: res.paused,
    pausedReason: res.pausedReason,
    graduated: res.graduated || !!res.state.graduated,
  };
}

// ===== Store 接口 =====
interface GameState {
  playerProfile: PlayerProfile;
  timeState: TimeState;
  stats: Stats;
  economy: Economy;
  classEco: ClassEco;
  npcNetwork: NpcNetwork;          // NPC 名册与关系网（沙盒核心）
  physiology: Physiology;          // 生理限制器（冲动 / 胃健康）
  performance: Performance;        // 学业表现（总分 / 班级排名）
  subjects: Record<string, SubjectData>; // 遗忘曲线系统：各科双维度掌握度与衰减追踪
  subjectProgress: SubjectProgressMap; // 学科熟练度的阶段成长曲线（高一打基础 / 核心 / 选科加速 / 合格考维持）
  trackingDone: boolean;               // 是否已完成分班继承（幂等闸：换书与学年成果只结算一次）
  playerRelations: Record<string, number>; // 玩家对各 NPC 的好感（-100~100，0 起；也是三维关系里 affection 的真相）
  npcBonds: Record<string, NpcBond>;   // 三维隐藏关系（好感 / 信任 / 张力），数值绝不直接展示
  freeInputTarget: string | null;      // 常驻自由输入框当前对着谁说话
  freeInputLog: FreeInputEntry[];      // 自由文字互动反馈流（社交 / 书桌共用，最新在后）
  pendingNote: PendingNote | null;     // 上课被拦截、等传纸条 QTE 结算的内容
  romanceDone: string[];           // 已处理过恋爱事件的 NPC id（避免重复触发）
  romanceNpcId: string | null;     // 当前恋爱事件对应的 NPC id（结算时定向处理）
  meditation: MeditationFragment | null;
  lastActivity: { name: string; caught: boolean; resultText: string } | null;
  // 隐蔽 QTE：有风险活动被查时激活，UI 倒计时，玩家点"隐蔽"决定成败
  // buttonLabel 可选：传纸条 QTE 显示「按住纸条」而不是「隐蔽！」
  qte: { activityId: string; prompt: string; windowMs: number; buttonLabel?: string } | null;
  // 阻塞事件：选科 / 胃病 / 物理暴击；出现时操作栏被其选项占据
  pendingEvent: PendingEvent | null;
  space: SpaceState;               // 空间与进度系统（地图、资源点、课桌）
  teacherPos: TeacherPosition;     // 教师当前站位（第一人称视角遮挡 / 柜筒视线博弈）
  committee: CommitteeState;       // 班委权力系统（职务 / 教师信任 / 班级纪律）
  conduct: ConductState;           // 操行与暗面（学术诚信 / 作弊记录 / 请假天数）
  started: boolean;                // 是否已完成开局问卷（人物卡生成）

  // ===== 时间托管与快进系统 =====
  autoPilotMode: boolean;          // 是否已设置并启用作息模板（托管模式）
  currentRoutinePlan: RoutinePlan | null; // 当前周作息模板
  logStream: LogEntry[];           // 托管 / 快进时生成的日志流（最新在前，上限 200）
  actionLog: ActionLogEntry[];     // 手动游玩的文字事件流（沉浸叙述，最新在后，上限 80）
  usedActionIds: string[];         // 本时段已执行过的行动 id：同一时段同一行动只许执行一次（防连洗两次脸）

  // ===== 动作驱动时间引擎（TimeStore 编排态，数据层见 data/timeEngine.ts）=====
  stageLedger: PhaseLedger;        // 当前阶段的台账：耗时 / 属性 delta / 完成事项 / 突发事件
  stageSettlement: StageSettlement | null; // 待确认的阶段结算面板（半透明 Modal）
  stageGate: boolean;              // 结算未确认：时间锁，所有行动与推进一律冻结
  pendingStagePatch: Partial<GameState> | null; // 确认后才应用的「下一阶段」完整状态补丁
  autoSkipMask: AutoSkipMask | null;  // 托管遮罩：灰色蒙层 + ⏩ 时间飞逝...
  timeFx: TimeFxState;             // 挂钟快转 / 快进跳字信号
  interruptEvent: PendingEvent | null;  // 强制打断的 Modal（长行动被班主任 / 查岗 / 点名截断）
  interruptedTask: InterruptedTask | null; // 被打断的卷子：完成度停滞，下次要额外时间找回手感

  fantasyText: string | null;      // 走神 / 发呆触发的幻想台词（UI 以滤镜呈现，短暂显示）
  paused: boolean;                 // 自动运行是否被强制中断（事件 / QTE / 晚练冲刺）
  pausedReason: string;            // 中断原因标签（供 UI 提示）
  graduated: boolean;              // 是否已走到三年终点（毕业）
  memoir: MemoirData | null;       // 终局回忆录（毕业时生成）
  assignmentPool: AssignmentPool;  // 作业处理与任务分配系统（晚修专属）

  // ===== 课间 10 分钟互动系统（限时行动点博弈）=====
  recessActive: boolean;            // 当前是否处于课间行动点（RECESS / 大课间 / 眼保健操）
  recessLog: RecessLogLine[];       // 课间倒计时面板内的事件流（每次进入课间重置）
  recessToileted: boolean;          // 本次课间是否已上厕所（决定憋尿 DeBuff）
  pendingToilet: boolean;           // 憋尿 DeBuff：进入下一节课时结算（专注减半）
  lateNextClass: boolean;           // 迟到 DeBuff：进入下一节课时结算（踩铃冲进教室）
  recessDebuffLog: ActionLogDraft[]; // 推进节点时由 advanceTimeOnce 埋入的课间 DeBuff 叙述，调用方并入 actionLog 后清空
  addLog: (draft: ActionLogDraft) => void; // 统一的日志推入口（内部带时间戳+文本去重）

  // ===== 交互与沉浸感（自由对话 + 浮层文字事件）=====
  dialogueNpcId: string | null;      // 当前打开的对话对象（null = 未打开）
  eventOverlay: EventOverlay | null; // 浮层文字事件（点击行为 / 空间资源点后弹出）

  openDialogue: (npcId: string) => void;
  closeDialogue: () => void;
  // ===== 自由文字互动与意图解析系统（IntentEngine）=====
  // 唯一派发口：自然语言 → 书桌动作 / 意图交叉判定 / 上课拦截 + 传纸条 QTE；含状态结算副作用。
  IntentEngine: (
    raw: string, chosen?: DialogueIntent | null, npcId?: string | null, mode?: FreeInputMode,
  ) => EngineOutcome;
  // UI 的薄封装（参数顺序贴合输入框：文本 → 意图 → 模式 → 对象）
  submitFreeInput: (
    raw: string, chosen?: DialogueIntent | null, mode?: FreeInputMode, npcId?: string | null,
  ) => EngineOutcome;
  setFreeInputTarget: (npcId: string) => void;
  // 旧对话入口：保留接口契约，内部委托 IntentEngine，避免两套判定逻辑分叉
  talkToNpc: (npcId: string, text: string, chosenIntent?: DialogueIntent | null) => void;
  // 关闭浮层；空间事件在此时才结算（制造"事件感"，而非点击即加数值）
  dismissEventOverlay: () => void;

  advanceNode: () => void;
  applyAction: (opt: ActionOption) => void;
  // 动作驱动：时间不会自然流逝，只有执行行动才按 duration 扣分钟。传 actionId 查当前时段行动表。
  advanceTime: (actionId: string, duration: number) => void;
  // 托管当前无风险时段：80% 基础收益；重大事件会立刻暂停并强行弹 QTE。
  autoSkipPhase: () => void;
  // 确认阶段结算：点过【确认】才把 pendingStagePatch 应用，正式进入下一阶段。
  confirmStageSettlement: () => void;
  // 处理强制打断 Modal 的选项；被打断的任务留着「找回手感」惩罚。
  resolveInterrupt: (index: number) => void;
  // 关闭托管遮罩（UI 定时器调用，store 不持有计时器）。
  clearAutoSkipMask: () => void;
  clearFantasy: () => void;        // 清除走神 / 发呆的幻想台词（UI 计时后调用）
  runActivity: (id: string) => void;
  resolveQte: (success: boolean) => void;
  resolveEvent: (index: number) => void;
  befriend: (npcId: string) => void;
  navigateLocation: (locId: string, dayOver?: boolean) => void;
  useResource: (resId: string) => void;
  // 第一人称视角遮挡系统：柜筒视线博弈（教师站位联动）
  lookIntoDrawer: () => void;      // 低头看柜筒（动作幅度大；讲台 90% 被点名，背后 = 人赃并获）
  blindReach: () => void;          // 盲摸（坐姿正常手伸进柜筒；前方看不出异常，后方暴露违禁品仍被抓）
  takeDrawerItem: (itemId: string) => void; // 低头视角下精准取出物品
  closeDrawerView: () => void;     // 抬起头，关闭第一人称视角
  setCoverBook: (on: boolean) => void;      // 用厚书堵最外层（后方隐蔽度 +80%）
  setOuterItem: (item: OuterItem) => void;  // 把某物塞到最外面 / 收起
  discardHolding: () => void;      // 把手中物品放回柜筒
  useDuty: (dutyId: string) => void;
  resignPosition: () => void;
  // 时间托管 / 快进
  setRoutinePlan: (plan: RoutinePlan) => void;   // 保存并启用本周作息模板
  clearRoutinePlan: () => void;                  // 清空模板（退出托管）
  startDay: () => void;                          // 自动托管：跑完当日白天，晚练/晚修交还手动
  skipToEvening: () => void;                     // 日快进：一键跳到当晚晚修结束
  skipToWeekend: () => void;                     // 周快进：快进到周末（遇事件强制停止）
  generateMemoir: () => void;                    // 生成高中回忆录（毕业时）
  // 作业处理与任务分配系统（晚修）
  enterEvening: () => void;                       // 进入晚修作业冲刺（生成今日作业）
  doAssignment: (actionId: string, taskId?: string) => void; // 写/糊弄/抄/复习/趴
  resolveAssignmentEvent: (index: number) => void; // 结算卡题 / 抄作业被发现
  settleEvening: () => void;                      // 交作业并结束晚修
  // 遗忘曲线系统：学习 / 复习（回写 lastStudiedDay，提升掌握度）
  studySubject: (subjectId: string, mode: 'study' | 'review') => void;
  // 自购教辅：《五三》《必刷题》等学校不发的书，花现金去书店买（返回是否买成）
  buyWorkbook: (id: string) => boolean;
  // 课间互动系统：限时行动点博弈
  runRecess: (ids: string[]) => void;       // 在行动池中勾选组合并执行（结算时间 / 属性 / 突发事件）
  endRecess: () => void;                     // 点击【上课了】结束课间，结算憋尿 DeBuff 并推进
  runEyeExercise: (optionId: string) => void; // 眼保健操三选一结算（B 走隐蔽 QTE，C 走掷骰被抓）
  beginGame: (profile: { mbti: string; hidden: Record<string, number> }) => void;
  reset: () => void;
}

export const useGameStore = create<GameState>((set, get) => ({
  playerProfile: INITIAL_PROFILE,
  timeState: INITIAL_TIME,
  stats: INITIAL_STATS,
  economy: INITIAL_ECONOMY,
  classEco: INITIAL_CLASSECO,
  npcNetwork: INITIAL_NPC_NETWORK,
  physiology: INITIAL_PHYSIOLOGY,
  performance: INITIAL_PERFORMANCE,
  subjects: INITIAL_SUBJECTS,
  subjectProgress: INITIAL_PROGRESS,
  trackingDone: false,
  playerRelations: {},
  npcBonds: { ...INITIAL_NPC_BONDS },
  freeInputTarget: null,
  freeInputLog: [],
  pendingNote: null,
  romanceDone: [],
  romanceNpcId: null,
  meditation: null,
  lastActivity: null,
  qte: null,
  pendingEvent: null,
  space: INITIAL_SPACE,
  teacherPos: INITIAL_TEACHER_POS,
  committee: INITIAL_COMMITTEE,
  conduct: INITIAL_CONDUCT,
  started: false,
  // ===== 时间托管与快进系统初始值 =====
  autoPilotMode: false,
  currentRoutinePlan: null,
  logStream: [],
  actionLog: [],
  usedActionIds: [],
  // 动作驱动时间引擎初始态
  stageLedger: freshLedger(INITIAL_TIME),
  stageSettlement: null,
  stageGate: false,
  pendingStagePatch: null,
  autoSkipMask: null,
  timeFx: { token: 0, fastForward: false, label: '' },
  interruptEvent: null,
  interruptedTask: null,
  fantasyText: null,
  paused: false,
  pausedReason: '',
  graduated: false,
  memoir: null,
  assignmentPool: INITIAL_ASSIGNMENT,
  recessActive: false,
  recessLog: [],
  recessToileted: false,
  pendingToilet: false,
  lateNextClass: false,
  recessDebuffLog: [],
  dialogueNpcId: null,
  eventOverlay: null,

  // 统一的日志推入口：任何新增系统只需调 addLog，发号与「时间戳+文本」去重由分发器负责
  addLog: (draft) => set((state) => ({ actionLog: appendLogs(state.actionLog, [draft]) })),

  // 手动推进节点（保留给作业 / 课间等内部结算调用）。阶段结算未确认时冻结，
  // 绝不出现「跳过结算直接到下节课」；UI 层已不再暴露任何一键跳按钮。
  advanceNode: () => set((state) => {
    if (state.stageGate || state.stageSettlement || state.interruptEvent) return {};
    const adv = advanceTimeOnce(state);
    const entry = makeNodeEntry(state, adv);
    const debuff = adv.recessDebuffLog ?? [];
    return {
      ...adv, paused: false, pausedReason: '', recessDebuffLog: [],
      actionLog: appendLogs(state.actionLog, [entry, ...debuff]),
    };
  }),

  // 手动行为：消耗时段剩余时间（duration），推入文字事件流 + 弹出浮层文字事件；
  // 时段耗尽则强制推进到下一节点。若推进后立刻触发阻塞事件，浮层让位给阻塞事件。
  // 严格顺序（全部在下面这【一次 set】里原子完成，绝不拆成多次更新）：
  // ① 判定能否行动 → ② 扣除时间 → ③ 结算属性 → ④ 推入一条日志 → ⑤ UI 层清理/锁定按钮。
  // 守卫同时挡住阻塞事件、浮层文字事件与 QTE：浮层未关闭前，重复点击不会再次执行同一行动。
  // 动作驱动：时间不会自然流逝，玩家必须执行行动才推进。外部只传 actionId + duration，
  // 行动定义统一从 NODE_ACTIONS 取（兜底行动 wait-out 单独放行），杜绝「一键跳到下节课」。
  advanceTime: (actionId, duration) => {
    const s = get();
    const base = NODE_ACTIONS[s.timeState.node]?.find((a) => a.id === actionId)
      ?? (actionId === WAIT_OUT_ACTION.id ? WAIT_OUT_ACTION : null);
    if (!base) return;
    const minutes = duration > 0 ? duration : (base.duration ?? 0);
    get().applyAction({ ...base, duration: minutes });
  },

  applyAction: (opt) => {
    set((state) => {
      // ① 判定玩家能否行动：阻塞事件 / 浮层 / QTE / 打断 Modal / 阶段结算锁 / 托管遮罩 期间一律不执行；
      //    同一时段同一行动只许执行一次（repeatable 的兜底行动除外）——这是"连洗两次脸"的 Store 层硬闸。
      if (state.pendingEvent || state.eventOverlay || state.qte || state.interruptEvent) return {};
      if (state.stageGate || state.stageSettlement || state.autoSkipMask) return {};
      if (!opt.repeatable && state.usedActionIds.includes(opt.id)) return {};
      if (state.graduated) return {};
      const left = state.timeState.timeLeft;
      const ts0 = state.timeState;
      const tags: string[] = [];

      // ② 生理 Debuff 修正：疲劳 >70 学习行动耗时 +30%；被打断过的任务下次要额外「找回手感」。
      const resume = state.interruptedTask?.actionId === opt.id ? state.interruptedTask.resumePenalty : 0;
      const eff0 = effectiveDuration(opt.duration ?? 0, state.stats, opt, resume);
      const dur = eff0.minutes;
      tags.push(...eff0.tags);
      // 饥饿 / 憋尿压缩正向收益，时间流速不变（收益减半不是耗时减半）。
      const gainMul = intellectMultiplier(state.physiology)
        * focusMultiplier(state.physiology, state.pendingToilet);
      if (gainMul < 1) tags.push('生理 Debuff · 智力 / 专注收益减半');

      // ③ 强制打断：长耗时行动后台持续掷骰。命中则时间停在半途、任务完成度停滞、
      //    并弹 Modal 强制玩家处理 —— 绝不能被快进吞掉。
      const hit = rollInterrupt({
        node: ts0.node, opt, minutes: dur, stats: state.stats,
        phys: state.physiology, pendingToilet: state.pendingToilet,
      });
      if (hit) {
        const elapsed = Math.max(1, Math.min(Math.max(1, left - 1), Math.floor(dur * hit.elapsedRatio)));
        const newLeft = Math.max(0, left - elapsed);
        const clock = clockAfter(ts0, newLeft);
        const remain = Math.max(1, dur - elapsed);
        const log: ActionLogDraft = {
          day: ts0.day, clock, timeLeft: newLeft, nodeLabel: ts0.label,
          kind: 'warn', text: `${hit.desc}（${hit.tag}）`,
        };
        return {
          timeState: { ...ts0, timeLeft: newLeft },
          stageLedger: accumulateLedger(state.stageLedger, {
            minutes: elapsed, before: state.stats, after: state.stats,
            incident: `${hit.title} · 完成度停滞`, isAction: false,
          }),
          interruptEvent: { id: hit.id, title: hit.title, desc: hit.desc, options: hit.options },
          interruptedTask: {
            actionId: opt.id, label: opt.label, remainingMinutes: remain,
            resumePenalty: hit.resumePenalty, reason: hit.title, day: ts0.day, node: ts0.node,
          },
          actionLog: appendLogs(state.actionLog, [log]),
          eventOverlay: null, fantasyText: null,
          timeFx: { token: state.timeFx.token + 1, fastForward: false, label: hit.tag },
        };
      }

      // ④ 时间不够：只能匆忙完成一个最小动作，时段强制结束（仍是一次真实行动、仍进台账）
      if (dur > left) {
        const ts = clockAfter(ts0, 0); // 时段结束时刻 = 起始 + 全部预算
        const warn: ActionLogDraft = {
          day: ts0.day, clock: ts, timeLeft: 0, nodeLabel: ts0.label,
          kind: 'warn', text: '时间不够了，你只能匆忙写个选择题。',
        };
        const ledger = accumulateLedger(state.stageLedger, {
          minutes: left, before: state.stats, after: state.stats,
          incident: tags.length ? tags.join('；') : undefined, isAction: false,
        });
        const adv = advanceTimeOnce({ ...state, stageLedger: ledger, timeState: { ...ts0, timeLeft: 0 } });
        const entry = makeNodeEntry(state, adv);
        const debuff = adv.recessDebuffLog ?? [];
        const shortOverlay: EventOverlay = {
          id: `ev-${ts0.day}-${logSeq}-short`,
          title: TIME_SHORT_EVENT.title, tag: TIME_SHORT_EVENT.tag,
          text: TIME_SHORT_EVENT.text, kind: 'action',
        };
        return {
          ...adv, stageLedger: ledger, paused: false, pausedReason: '', recessDebuffLog: [],
          actionLog: appendLogs(state.actionLog, [warn, entry, ...debuff]),
          fantasyText: null,
          eventOverlay: adv.stageGate || adv.pendingEvent ? null : shortOverlay,
        };
      }

      // 正常：先结算行为效果（属性 / 经济 / 冲动 / 作弊 / 生理演化），收益已按 Debuff 压缩。
      const eff = applyActionEffects(state, opt, gainMul);
      const newLeft = left - dur;
      const ts = clockAfter(ts0, newLeft); // 起始 + 累计已消耗（不是「本次耗时」）
      const fantasyLine = opt.fantasy
        ? FANTASY_LINES[Math.floor(Math.random() * FANTASY_LINES.length)]
        : null;
      const line = opt.flavor ?? `你${opt.label}。`;
      const text = fantasyLine ? `${line}（${fantasyLine}）` : line;
      const logEntry: ActionLogDraft = {
        day: ts0.day, clock: ts, timeLeft: newLeft, nodeLabel: ts0.label,
        kind: opt.fantasy ? 'fantasy' : 'action', text,
      };
      const evText = buildActionEvent(opt, ts0.label, fantasyLine);
      const overlay: EventOverlay = {
        id: `ev-${ts0.day}-${logSeq}-${opt.id}`,
        title: evText.title, tag: evText.tag, text: evText.text, kind: evText.kind,
      };
      // 阶段台账：本阶段耗时、属性净变化、完成事项与 Debuff 突发，全部供结算面板使用。
      const achievement = opt.classSubjects?.length
        ? `完成「${opt.label}」· ${opt.classSubjects.join(' / ')} 有效投入 +1`
        : `完成「${opt.label}」`;
      const ledger = accumulateLedger(state.stageLedger, {
        minutes: dur, before: state.stats, after: eff.stats ?? state.stats,
        achievement, incident: tags.length ? tags.join('；') : undefined,
      });
      // 被打断的任务做完了，找回手感的惩罚随之清空。
      const clearTask = state.interruptedTask?.actionId === opt.id ? null : state.interruptedTask;

      // 时段耗尽：强制推进到下一节点（若跨核心节点，闸门会先冻结并弹结算）
      if (newLeft <= 0) {
        const adv = advanceTimeOnce({ ...state, ...eff, stageLedger: ledger, timeState: { ...ts0, timeLeft: 0 } });
        const entry = makeNodeEntry(state, adv);
        const debuff = adv.recessDebuffLog ?? [];
        // 若这次行动正好跨天，advanceTimeOnce 已基于「本次课堂投入后的熟练度」做过衰减与托底，
        // 必须让 adv.subjects 优先于 eff.subjects，否则刚累计的成果会被旧快照覆盖。
        const finalSubjects = adv.subjects ?? eff.subjects ?? state.subjects;
        return {
          ...adv, ...eff, subjects: finalSubjects,
          stageLedger: ledger, interruptedTask: clearTask,
          paused: false, pausedReason: '', recessDebuffLog: [],
          actionLog: appendLogs(state.actionLog, [logEntry, entry, ...debuff]),
          fantasyText: eff.pendingEvent ? null : fantasyLine,
          eventOverlay: (adv.stageGate || adv.pendingEvent || eff.pendingEvent) ? null : overlay,
          timeFx: { token: state.timeFx.token + 1, fastForward: false, label: `−${dur} 分钟` },
        };
      }

      // ⑤ 清理当前可用行动按钮：把本次行动记入本时段已用列表，UI 随即过滤 / 刷新为下一阶段选项。
      // ②③④ 与这条登记全部在这【一次 set】中完成，扣时、结算、日志、按钮状态是原子更新。
      return {
        ...eff, timeState: { ...ts0, timeLeft: newLeft },
        stageLedger: ledger, interruptedTask: clearTask,
        usedActionIds: opt.repeatable ? state.usedActionIds : [...state.usedActionIds, opt.id],
        actionLog: appendLogs(state.actionLog, [logEntry]),
        fantasyText: eff.pendingEvent ? null : fantasyLine,
        eventOverlay: eff.pendingEvent ? null : overlay,
        timeFx: { token: state.timeFx.token + 1, fastForward: false, label: `−${dur} 分钟` },
      };
    });
  },

  // ===== 托管当前时段（Auto-Skip）=====
  // 只对无风险时段开放；按 80% 结算基础收益，时间快速流逝到阶段结束。
  // 重大事件（老师点名 / 后门查岗 / 班主任进来）会立刻把时间停在半途并强行弹 QTE，
  // 绝不让突发事件被快进吞掉。
  autoSkipPhase: () =>
    set((state) => {
      if (!canAutoSkip(state.timeState.node)) return {};
      if (state.stageGate || state.stageSettlement || state.autoSkipMask) return {};
      if (state.pendingEvent || state.eventOverlay || state.qte || state.interruptEvent) return {};
      if (state.graduated) return {};
      const ts0 = state.timeState;
      const total = Math.max(1, Math.round(ts0.timeLeft));
      const line = autoSkipLine();

      // ① 托管拦截：时间只跑一半，立刻暂停 + QTE
      const hit = rollAutoSkipInterrupt();
      if (hit) {
        const spent = Math.max(1, Math.floor(total / 2));
        const newLeft = Math.max(0, total - spent);
        const clock = clockAfter(ts0, newLeft);
        const text = `时间飞逝到一半忽然卡住了：${hit.prompt}`;
        const log: ActionLogDraft = {
          day: ts0.day, clock, timeLeft: newLeft, nodeLabel: ts0.label,
          kind: 'warn', text,
        };
        return {
          timeState: { ...ts0, timeLeft: newLeft },
          qte: { activityId: hit.id, prompt: hit.prompt, windowMs: hit.windowMs },
          autoSkipMask: null,
          stageLedger: accumulateLedger(state.stageLedger, {
            minutes: spent, before: state.stats, after: state.stats,
            incident: '托管被重大事件强行打断 · 时间暂停', isAction: false,
          }),
          actionLog: appendLogs(state.actionLog, [log]),
          timeFx: { token: state.timeFx.token + 1, fastForward: false, label: '托管被打断' },
          eventOverlay: null, fantasyText: null,
          paused: true, pausedReason: 'auto-skip-interrupt',
        };
      }

      // ② 正常托管：基础收益 ×0.8（精力恢复减慢、疲劳少降），知识点只涨一点点
      const gains = scaleStatGains(AUTO_SKIP.BASE_STATS as Partial<Stats>, AUTO_SKIP.GAIN);
      const stats = applyStatDelta(state.stats, gains ?? {});
      // 托管整段：知识点只涨一点点，但不再写死「数学」——随机落到一门已开科目，更贴近真实复习。
      const subjects = { ...state.subjects };
      const subjKeys = Object.keys(subjects);
      if (subjKeys.length > 0) {
        const k = subjKeys[Math.floor(Math.random() * subjKeys.length)];
        const subj = subjects[k];
        subjects[k] = { ...subj, knowledge: clamp(subj.knowledge + 1), effort: subj.effort + 1 };
      }
      const ledger = accumulateLedger(state.stageLedger, {
        minutes: total, before: state.stats, after: stats,
        achievement: `托管了整段「${ts0.label}」· 按 80% 结算，知识点只涨了一点点`,
      });
      const adv = advanceTimeOnce({
        ...state, stats, subjects, stageLedger: ledger,
        timeState: { ...ts0, timeLeft: 0 },
      });
      const entry = makeNodeEntry(state, adv);
      const debuff = adv.recessDebuffLog ?? [];
      const log: ActionLogDraft = {
        day: ts0.day, clock: clockAfter(ts0, 0), timeLeft: 0, nodeLabel: ts0.label,
        kind: 'system', text: line,
      };
      return {
        ...adv,
        stats: adv.stats ?? stats,
        subjects: adv.subjects ?? subjects,
        stageLedger: ledger,
        usedActionIds: [],
        autoSkipMask: {
          token: state.timeFx.token + 1, node: ts0.node, label: ts0.label, text: line,
        },
        timeFx: { token: state.timeFx.token + 1, fastForward: true, label: '⏩ 时间飞逝...' },
        actionLog: appendLogs(state.actionLog, [log, entry, ...debuff]),
        recessDebuffLog: [], paused: false, pausedReason: '',
        eventOverlay: null, fantasyText: null,
      };
    }),

  // 托管遮罩由 UI 定时器关闭：store 不持有计时器，避免 HMR / 重渲染时重复触发。
  clearAutoSkipMask: () =>
    set((state) => ({
      autoSkipMask: null,
      timeFx: { ...state.timeFx, fastForward: false, label: '' },
    })),

  // ===== 阶段结算确认：点过【确认】才把下一阶段的完整补丁应用，正式进入下一阶段 =====
  confirmStageSettlement: () =>
    set((state) => {
      if (!state.stageSettlement) return { stageGate: false, stageSettlement: null, pendingStagePatch: null };
      const patch = state.pendingStagePatch ?? {};
      const nextTs = patch.timeState ?? state.timeState;
      const entry = makeNodeEntry(state, patch);
      const debuff = patch.recessDebuffLog ?? [];
      return {
        ...patch,
        stageGate: false,
        stageSettlement: null,
        pendingStagePatch: null,
        stageLedger: freshLedger(nextTs),
        // 换了时段就再也做不回那张卷子了，找回手感的惩罚随之过期，避免永久挂一个死任务。
        interruptedTask: (() => {
          const t = state.interruptedTask;
          if (!t) return null;
          return t.day === nextTs.day && t.node === nextTs.node ? t : null;
        })(),
        recessDebuffLog: [],
        paused: false, pausedReason: '',
        actionLog: appendLogs(state.actionLog, [entry, ...debuff]),
      };
    }),

  // ===== 强制打断 Modal 结算：思路断了，未完成的任务保留「找回手感」惩罚 =====
  resolveInterrupt: (index) =>
    set((state) => {
      const ev = state.interruptEvent;
      if (!ev) return {};
      const opt = ev.options[index];
      if (!opt) return { interruptEvent: null };
      const stats: Stats = { ...state.stats };
      if (typeof opt.stress === 'number') stats.stress = clamp(stats.stress + opt.stress);
      if (typeof opt.focus === 'number') stats.focus = clamp(stats.focus + opt.focus);
      if (typeof opt.stamina === 'number') stats.stamina = clamp(stats.stamina + opt.stamina);
      if (typeof opt.fatigue === 'number') stats.fatigue = clamp(stats.fatigue + opt.fatigue);
      const task = state.interruptedTask;
      const text = task
        ? `思路被打断了。那项「${task.label}」还差 ${task.remainingMinutes} 分钟，下次再做要多花 ${task.resumePenalty} 分钟找回手感。`
        : '你处理完这桩突发，重新坐回座位，笔尖却凉了。';
      const log: ActionLogDraft = {
        day: state.timeState.day, clock: state.timeState.clock,
        timeLeft: state.timeState.timeLeft, nodeLabel: state.timeState.label,
        kind: 'warn', text,
      };
      return {
        stats,
        interruptEvent: null,
        stageLedger: accumulateLedger(state.stageLedger, {
          minutes: 0, before: state.stats, after: stats,
          incident: ev.title, isAction: false,
        }),
        actionLog: appendLogs(state.actionLog, [log]),
        paused: false, pausedReason: '',
        eventOverlay: null,
      };
    }),

  // 走神 / 发呆的幻想台词由 UI 计时后清除（避免一直盖在画面上）
  clearFantasy: () => set({ fantasyText: null }),

  // ===== 课间互动系统 =====
  // 在行动池中勾选组合并执行：结算时间扣减、属性变化与突发事件（拖堂已在进入时结算）
  runRecess: (ids) =>
    set((state) => {
      if (!state.recessActive || !isRecessPoolNode(state.timeState.node)) return {};
      if (state.pendingEvent || state.qte || state.eventOverlay) return {};
      if (state.stageGate || state.stageSettlement || state.interruptEvent || state.autoSkipMask) return {};
      if (!ids.length) return {};
      const actions = RECESS_ACTIONS.filter((a) => ids.includes(a.id));
      if (!actions.length) return {};
      const ts0 = state.timeState;
      const left = ts0.timeLeft;
      // 可变耗时按区间随机，单次锁定，避免结算与日志数值不一致
      const plan = actions.map((a) => ({ a, d: rollActionDuration(a) }));
      const total = plan.reduce((s, x) => s + x.d, 0);
      if (total > left) {
        return {
          recessLog: [...state.recessLog, rl('warn', `这组合要 ${total} 分钟，课间只剩 ${left} 分钟，调整一下再执行。`)].slice(-30),
        };
      }
      let stats = state.stats;
      let committee = state.committee;
      let timeLeft = left;
      let used = 0;
      const newActionLog: ActionLogDraft[] = [];
      const recessLog: RecessLogLine[] = [];
      let recessToileted = state.recessToileted;
      let lateNextClass = state.lateNextClass;
      plan.forEach(({ a, d }) => {
        used += d;
        timeLeft = left - used;
        stats = applyStatDelta(stats, a.effects);
        newActionLog.push({
          day: ts0.day, clock: addMinutes(ts0.clock, used), timeLeft: Math.max(0, timeLeft),
          nodeLabel: ts0.label, kind: 'action', text: `你${a.label}。`,
        });
        recessLog.push({ kind: 'action', text: `${a.label}（${d} 分钟）` });
      });
      // 上厕所：清除憋尿隐患
      if (actions.some((a) => a.toilet)) recessToileted = true;
      // 跨班找死党：零食 / 跨班情报（互斥区间判定）
      if (actions.some((a) => a.crossClass)) {
        const r = Math.random();
        if (r < CROSS_SNACK_CHANCE) {
          stats = applyStatDelta(stats, { stamina: 3 });
          recessLog.push({ kind: 'event', text: RUN_RECESS_EVENTS.crossSnack });
        } else if (r < CROSS_SNACK_CHANCE + CROSS_INTEL_CHANCE) {
          stats = applyStatDelta(stats, { stress: -3 });
          recessLog.push({ kind: 'event', text: RUN_RECESS_EVENTS.crossIntel });
        }
      }
      // 闲聊：假情报
      if (actions.some((a) => a.falseIntel) && Math.random() < FALSE_INTEL_CHANCE) {
        stats = applyStatDelta(stats, { stress: 2 });
        recessLog.push({ kind: 'event', text: RUN_RECESS_EVENTS.falseIntel });
      }
      // 办公室问问题：被老师留下
      if (actions.some((a) => a.overrunRisk) && Math.random() < OFFICE_DETAIN_CHANCE) {
        lateNextClass = true;
        recessLog.push({ kind: 'warn', text: RUN_RECESS_EVENTS.officeDetain });
      }
      // 突发事件：课代表发卷子（每次执行有概率白耗 2 分钟）
      if (Math.random() < PAPER_DIST_CHANCE) {
        timeLeft = Math.max(0, timeLeft - 2);
        recessLog.push({ kind: 'event', text: RUN_RECESS_EVENTS.paper });
      }
      // 突发事件：班主任后窗巡视（本次选了闲聊才可能被抓，吃掉整个课间）
      if (actions.some((a) => a.falseIntel) && Math.random() < PATROL_CATCH_CHANCE) {
        timeLeft = 0;
        stats = applyStatDelta(stats, { stress: 6 });
        committee = { ...committee, discipline: clamp(committee.discipline - 3) };
        recessLog.push({ kind: 'warn', text: RUN_RECESS_EVENTS.patrolCaught });
      }
      timeLeft = Math.max(0, timeLeft);
      // 课间喝水 / 上厕所直接改生理量：上课期间「又喝了水又没去厕所」会触发憋尿 Debuff。
      const drank = actions.some((a) => a.refillWater);
      const toileted = actions.some((a) => a.toilet);
      const physiology: Physiology = {
        ...state.physiology,
        bladder: clamp(
          state.physiology.bladder
          + (drank ? TIME_DEBUFF.BLADDER_PER_WATER : 0)
          - (toileted ? 100 : 0),
        ),
      };
      const ledger = accumulateLedger(state.stageLedger, {
        minutes: Math.max(0, left - timeLeft), before: state.stats, after: stats,
        achievement: `课间：${actions.map((a) => a.label).join(' / ')}`,
      });
      // 极限统筹：去厕所 + 接水 把课间用满 -> 预备铃响 -> 狂奔 QTE
      const qte = (actions.some((a) => a.toilet) && actions.some((a) => a.refillWater) && timeLeft <= 2)
        ? { activityId: 'recess-sprint', prompt: '预备铃响了！狂奔回座位！', windowMs: sprintWindowMs(stats.stamina) }
        : state.qte;
      if (qte && qte.activityId === 'recess-sprint') {
        recessLog.push({ kind: 'event', text: '你刚接完水，预备铃骤然响起——狂奔！' });
      }
      return {
        stats, physiology, timeState: { ...ts0, timeLeft },
        committee, recessToileted, lateNextClass, stageLedger: ledger,
        recessLog: [...state.recessLog, ...recessLog].slice(-30),
        actionLog: appendLogs(state.actionLog, newActionLog),
        ...(qte !== state.qte ? { qte } : {}),
      };
    }),

  // 结束课间（点击【上课了】）：结算憋尿 DeBuff 并推进到下一节点
  endRecess: () =>
    set((state) => {
      if (!state.recessActive) return {};
      // 本次课间没上厕所 -> 下节课憋尿 DeBuff
      const pendingToilet = !state.recessToileted;
      const adv = advanceTimeOnce({ ...state, pendingToilet });
      const entry = makeNodeEntry(state, adv);
      const debuff = adv.recessDebuffLog ?? [];
      return {
        ...adv, paused: false, pausedReason: '', recessDebuffLog: [],
        actionLog: appendLogs(state.actionLog, [entry, ...debuff]),
      };
    }),

  // 眼保健操三选一结算：B 走隐蔽 QTE，C 走掷骰被抓，A 直接结算；随后推进
  runEyeExercise: (optionId) =>
    set((state) => {
      if (!state.recessActive || !isEyeNode(state.timeState.node)) return {};
      if (state.pendingEvent || state.qte || state.eventOverlay) return {};
      const opt = EYE_EXERCISE_ACTIONS.find((o) => o.id === optionId);
      if (!opt) return {};
      // B：睁眼偷写 -> 隐蔽 QTE（成败在 resolveQte 中结算并推进）
      if (opt.qte) {
        return {
          qte: { activityId: 'eye-cheat', prompt: '睁眼偷写被巡课老师发现了！快隐蔽！', windowMs: sprintWindowMs(state.stats.stamina) },
        };
      }
      let stats = applyStatDelta(state.stats, opt.effects);
      let committee = state.committee;
      const recessLog: RecessLogLine[] = [{ kind: 'action', text: opt.label }];
      // C：巡课点名（掷骰被抓）
      if (opt.risk && Math.random() < opt.risk) {
        stats = applyStatDelta(stats, opt.caughtEffects);
        committee = { ...committee, discipline: clamp(committee.discipline - 3) };
        recessLog.push({ kind: 'warn', text: opt.caughtLabel ?? '被点名批评了。' });
      }
      const adv = advanceTimeOnce({ ...state, stats, committee });
      const entry = makeNodeEntry(state, adv);
      const debuff = adv.recessDebuffLog ?? [];
      return {
        ...adv, stats, committee, paused: false, pausedReason: '', recessDebuffLog: [],
        recessLog: [...state.recessLog, ...recessLog].slice(-30),
        actionLog: appendLogs(state.actionLog, [entry, ...debuff]),
      };
    }),

  // 活动中心：执行某项活动。无风险活动直接结算；有风险活动先掷骰判定是否被查，
  // 被查则进入隐蔽 QTE（由 UI 倒计时，玩家点"隐蔽"决定成败）。
  runActivity: (id) =>
    set((state) => {
      const act = ACTIVITIES.find((a) => a.id === id);
      if (!act) return {};
      // 时间轴联动：不在允许时段，即便绕过 UI 也不结算
      if (!isActivityAvailable(act, state.timeState.node)) return {};
      if (!act.risk || act.risk <= 0) {
        const { stats, classEco } = applyActivityEffects(state.stats, state.classEco, act.effects);
        const social = applySocial(state, act);
        return {
          stats, classEco,
          lastActivity: { name: act.name, caught: false, resultText: '顺利完成' },
          ...social,
        };
      }
      const detected = Math.random() < act.risk;
      if (!detected) {
        const { stats, classEco } = applyActivityEffects(state.stats, state.classEco, act.effects);
        const social = applySocial(state, act);
        return {
          stats, classEco,
          lastActivity: { name: act.name, caught: false, resultText: '没被发现，安全' },
          ...social,
        };
      }
      const windowMs = Math.round(1700 - act.risk * 1100); // 风险越高窗口越短（约 1150~1600ms）
      return {
        qte: { activityId: act.id, prompt: act.qtePrompt ?? '查寝预警！快隐蔽', windowMs },
        lastActivity: null,
      };
    }),

  // 隐蔽 QTE 结算：success=反应够快躲过，false=被抓（按 caughtEffects 惩罚）
  resolveQte: (success) =>
    set((state) => {
      const q = state.qte;
      if (!q) return {};
      // 托管拦截 QTE：时间已经停在半途，成败只结算「是否被抓」，不替玩家把剩下的时间快进掉。
      if (q.activityId.startsWith('auto-skip-')) {
        const stats2 = success
          ? applyStatDelta(state.stats, { focus: 2, stress: -2 })
          : applyStatDelta(state.stats, { stress: 8, focus: -6 });
        const text2 = success
          ? '你把摊开的东西合上、坐直了，那道目光从你身上滑过去。托管中断，剩下的时间还在。'
          : '你慢了半拍，被记了一笔。托管被迫中断，剩下的时间得自己熬。';
        const log2: ActionLogDraft = {
          day: state.timeState.day, clock: state.timeState.clock,
          timeLeft: state.timeState.timeLeft, nodeLabel: state.timeState.label,
          kind: success ? 'action' : 'warn', text: text2,
        };
        return {
          stats: stats2, qte: null, paused: false, pausedReason: '', autoSkipMask: null,
          stageLedger: accumulateLedger(state.stageLedger, {
            minutes: 0, before: state.stats, after: stats2,
            incident: success ? '托管中断 · 险险躲过查岗' : '托管中断 · 被抓了个正着',
            isAction: false,
          }),
          actionLog: appendLogs(state.actionLog, [log2]),
          timeFx: { token: state.timeFx.token + 1, fastForward: false, label: '托管中断' },
        };
      }
      // 传纸条隐蔽 QTE：上课长文本被拦截后，成败决定纸条能不能送到对方手里
      if (q.activityId === 'note-pass') {
        const note = state.pendingNote;
        if (!note) return { qte: null, pendingNote: null, paused: false, pausedReason: '' };
        const npc = state.npcNetwork.npcs.find((n) => n.id === note.npcId);
        if (!npc) return { qte: null, pendingNote: null, paused: false, pausedReason: '' };

        if (!success) {
          const bond = currentBond(state, note.npcId);
          const next: NpcBond = {
            ...bond,
            affection: clamp(bond.affection - 4, -100, 100),
            tension: clamp(bond.tension + 10),
          };
          const reply = '纸条被班主任从桌角抽走了。他扫了两行，没吭声，把它折好夹进教案里——你后颈一凉。';
          return {
            qte: null, pendingNote: null, paused: false, pausedReason: '',
            playerRelations: { ...state.playerRelations, [note.npcId]: next.affection },
            npcBonds: { ...state.npcBonds, [note.npcId]: next },
            committee: { ...state.committee, discipline: clamp(state.committee.discipline - 6) },
            stats: applyStatDelta(state.stats, { stress: 8 }),
            freeInputLog: pushFree(state.freeInputLog, {
              day: state.timeState.day, node: state.timeState.label, mode: 'social', channel: 'system',
              intent: note.intent, playerText: `（纸条）${note.text}`, reply, tone: 'cold',
              hint: '纸条被截获 · 班级纪律记了一笔',
            }),
            actionLog: appendLogs(state.actionLog, [{
              day: state.timeState.day, clock: state.timeState.clock,
              timeLeft: state.timeState.timeLeft, nodeLabel: state.timeState.label,
              kind: 'warn', text: reply,
            }]),
          };
        }

        // 成功：绕过环境拦截，用 note 通道重新跑一次意图判定，再走同一套原子结算
        const pre: GameState = {
          ...state,
          freeInputLog: pushFree(state.freeInputLog, {
            day: state.timeState.day, node: state.timeState.label, mode: 'social', channel: 'system',
            intent: note.intent, playerText: '（传纸条）',
            reply: '纸条顺着桌沿滑过去，对方捏住一角，趁老师转身低头看完。',
            tone: 'warm', hint: '这一下没被看见',
          }),
        };
        const outcome = runIntentEngine({
          npc, bond: currentBond(state, note.npcId), node: state.timeState.node,
          text: note.text, intent: note.intent, channel: 'note',
        });
        const settled = settleSocialReply(pre, note.npcId, outcome, note.text, note.intent, 'note', 'social');
        return { ...settled, qte: null, pendingNote: null, paused: false, pausedReason: '' };
      }

      // 课间狂奔 QTE：成败决定下一节课是否迟到
      if (q.activityId === 'recess-sprint') {
        if (success) {
          return {
            qte: null,
            recessLog: [...state.recessLog, rl('event', '你踩着铃声滑进座位，惊险，但没迟到。')].slice(-30),
          };
        }
        return {
          qte: null, lateNextClass: true,
          recessLog: [...state.recessLog, rl('warn', '你狂奔还是迟到了，老师记了你一笔。')].slice(-30),
        };
      }
      // 眼保健操睁眼偷写 QTE：成败决定能否推进作业 / 是否被记
      if (q.activityId === 'eye-cheat') {
        let stats = state.stats;
        let committee = state.committee;
        const recessLog: RecessLogLine[] = [];
        if (success) {
          stats = applyStatDelta(stats, { focus: 5 });
          recessLog.push(rl('action', '你赌赢了，两道题已经写完了，巡课没发现。'));
        } else {
          stats = applyStatDelta(stats, { stress: 5 });
          committee = { ...committee, discipline: clamp(committee.discipline - 5) };
          recessLog.push(rl('warn', '被巡课逮个正着，记了一笔。'));
        }
        const adv = advanceTimeOnce({ ...state, stats, committee });
        const entry = makeNodeEntry(state, adv);
        const debuff = adv.recessDebuffLog ?? [];
        return {
          ...adv, stats, committee, qte: null, paused: false, pausedReason: '', recessDebuffLog: [],
          recessLog: [...state.recessLog, ...recessLog].slice(-30),
          actionLog: appendLogs(state.actionLog, [entry, ...debuff]),
        };
      }
      const act = ACTIVITIES.find((a) => a.id === q.activityId);
      if (!act) return { qte: null };
      const eff = success ? act.effects : (act.caughtEffects ?? { stress: 10 });
      const { stats, classEco } = applyActivityEffects(state.stats, state.classEco, eff);
      const social = success ? applySocial(state, act) : {};
      const resultText = success ? '反应够快，险险躲过' : '被抓了！';
      return {
        stats, classEco, qte: null,
        lastActivity: { name: act.name, caught: !success, resultText },
        ...social,
      };
    }),

  // 阻塞事件结算：应用选项数值效果 + 处理特殊动作标签
  resolveEvent: (index) =>
    set((state) => {
      const ev = state.pendingEvent;
      if (!ev) return {};
      const opt = ev.options[index];
      if (!opt) return { pendingEvent: null };
      const stats: Stats = { ...state.stats };
      if (typeof opt.stress === 'number') stats.stress = clamp(stats.stress + opt.stress);
      if (typeof opt.focus === 'number') stats.focus = clamp(stats.focus + opt.focus);
      if (typeof opt.stamina === 'number') stats.stamina = clamp(stats.stamina + opt.stamina);
      if (typeof opt.fatigue === 'number') stats.fatigue = clamp(stats.fatigue + opt.fatigue);
      const physiology: Physiology = { ...state.physiology };
      if (typeof opt.impulse === 'number') physiology.impulse = clamp(physiology.impulse + opt.impulse);
      if (typeof opt.stomach === 'number') physiology.stomach = clamp(physiology.stomach + opt.stomach);
      const classEco: ClassEco = { ...state.classEco };
      if (typeof opt.cohesion === 'number') classEco.cohesion = clamp(classEco.cohesion + opt.cohesion);
      if (typeof opt.ecology === 'number') classEco.cohesion = clamp(classEco.cohesion + opt.ecology);
      const profile: PlayerProfile = { ...state.playerProfile };
      let npcNetwork: NpcNetwork = state.npcNetwork;
      let playerRelations: Record<string, number> = state.playerRelations;
      let romanceDone: string[] = state.romanceDone;
      let performance: Performance = state.performance;
      // 分班继承：熟练度只做增量继承，绝不回到新生初始值（修复「分班后还是一片空白」）
      let subjects: Record<string, SubjectData> = state.subjects;
      let subjectProgress: SubjectProgressMap = state.subjectProgress;
      let trackingDone = state.trackingDone;
      const trackingLogs: ActionLogDraft[] = [];

      // 班委系统：班级纪律 / 教师信任 / 群体好感
      const committee: CommitteeState = { ...state.committee };
      if (typeof opt.discipline === 'number') committee.discipline = clamp(committee.discipline + opt.discipline);
      if (typeof opt.teacherTrust === 'number') committee.teacherTrust = clamp(committee.teacherTrust + opt.teacherTrust);
      if (typeof opt.relationAll === 'number') {
        playerRelations = applyRelationAll(playerRelations, state.npcNetwork.npcs.map((n) => n.id), opt.relationAll);
      }
      // 暗面系统：学术诚信 / 请假天数 / 耗竭 / 总分（处分或落课）
      const conduct: ConductState = { ...state.conduct };
      if (typeof opt.integrity === 'number') conduct.integrity = clamp(conduct.integrity + opt.integrity);
      if (typeof opt.leaveDays === 'number') conduct.leaveDays = conduct.leaveDays + opt.leaveDays;
      if (typeof opt.burnout === 'number') physiology.burnout = clamp(physiology.burnout + opt.burnout);
      if (typeof opt.score === 'number') {
        performance = { ...performance, score: Math.max(0, performance.score + opt.score) };
      }
      // 班委任命：写入职务（映射见 POSITION_BY_ACTION，数据驱动）
      if (opt.action && opt.action in POSITION_BY_ACTION) {
        committee.positionId = POSITION_BY_ACTION[opt.action];
        committee.assignOffered = true;
      }
      if (ev.id.startsWith('incident-')) committee.incidentsHandled += 1;
      // 耗竭阶段推进：同一阶段只触发一次事件
      if (ev.id === BURNOUT_EVENT.id) physiology.burnoutStage = Math.max(physiology.burnoutStage, 1);
      if (ev.id === SUSPEND_EVENT.id) physiology.burnoutStage = 2;
      // 作弊处置：认错可挽回部分诚信；狡辩则被传到班里
      if (opt.action === 'cheat-admit') conduct.integrity = clamp(conduct.integrity + 4);
      if (opt.action === 'cheat-deny') {
        const g = '办公室那件事传开了，有人说他到最后一刻都不承认。';
        npcNetwork = { ...npcNetwork, gossips: [g, ...npcNetwork.gossips].slice(0, 6) };
      }
      // ===== 选科分班：继承高一学年成果 → 切换成长曲线 → 清空旧书换发进阶教材 =====
      // trackingDone 是幂等闸：同一局只结算一次，绝不会把熟练度重新套回 buildInitialSubjects 的新生起点。
      if (opt.action === 'choose-physics' || opt.action === 'choose-history') {
        profile.track = opt.action === 'choose-physics' ? '物理类' : '历史类';
        classEco.teacherPressure = clamp(classEco.teacherPressure + (profile.track === '物理类' ? 10 : 5));

        if (!state.trackingDone) {
          const inh = inheritSubjectsAtTracking(state.subjects, profile.track, state.timeState.day);
          subjects = inh.subjects;                 // 只增不减：保留高一所有上课 / 刷题成果
          subjectProgress = inh.progress;         // 语数英持续加码 / 选科加速 / 非选科维持
          trackingDone = true;

          // 书本池：收走高一必修教材与作业本，发全新的选择性必修 + 一轮复习资料（按 id 去重）
          const desk = useDeskStore.getState();
          desk.clearFreshmanBooks();
          desk.applyBookBatch(buildAdvancedBookBatch(profile.track, inh.reviewBySubject, state.timeState.day));

          const ts = state.timeState;
          const mk = (text: string): ActionLogDraft => ({
            day: ts.day, clock: ts.clock, timeLeft: ts.timeLeft,
            nodeLabel: ts.label, kind: 'system', text,
          });
          trackingLogs.push(mk(inh.summary));
          trackingLogs.push(mk('课代表推着空车收走了高一的必修教材、作业本和导学案，桌斗空了半截；转头抱来一摞《选择性必修》和《一轮复习资料》，一本比一本压手。'));
        }
      }
      if (opt.action === 'burst') {
        const gossip = '听说有人当众摔笔，被班主任叫去了办公室。';
        npcNetwork = { ...npcNetwork, gossips: [gossip, ...npcNetwork.gossips].slice(0, 6) };
      }
      // 地下恋情：表白则好感飙升 + 被传八卦；保持距离则好感回落；均标记已处理避免重复触发
      if (ev.id === 'romance') {
        const npcId = state.romanceNpcId;
        if (npcId) {
          romanceDone = [...state.romanceDone, npcId];
          if (opt.action === 'romance-confess') {
            playerRelations = { ...playerRelations, [npcId]: clamp((playerRelations[npcId] ?? 0) + 20) };
            const nm = state.npcNetwork.npcs.find((n) => n.id === npcId)?.name ?? '某人';
            const gossip = `听说有人和${nm}有点暧昧，被传开了。`;
            npcNetwork = { ...npcNetwork, gossips: [gossip, ...npcNetwork.gossips].slice(0, 6) };
          } else if (opt.action === 'romance-keep') {
            playerRelations = { ...playerRelations, [npcId]: clamp((playerRelations[npcId] ?? 0) - 15) };
          }
        }
      }
      return {
        // 修正既有 Bug：以前把本地副本以 `profile` 键返回，而状态字段叫 `playerProfile`，
        // 导致选科结果从未真正写入、分班事件反复弹出。这里显式写回正确字段。
        stats, physiology, classEco, playerProfile: profile, npcNetwork, playerRelations, romanceDone,
        committee, conduct, performance, pendingEvent: null,
        subjects, subjectProgress, trackingDone,
        ...(trackingLogs.length ? { actionLog: appendLogs(state.actionLog, trackingLogs) } : {}),
      };
    }),

  // 旧"搭话"直扣好感的入口已由【自由文本对话】取代。
  // 保留 action 签名以不破坏接口契约（§7），但 UI 不再调用它。
  befriend: (npcId) =>
    set((state) => ({
      playerRelations: { ...state.playerRelations, [npcId]: clamp((state.playerRelations[npcId] ?? 0) + 8) },
    })),

  // ===== 自由文字互动与意图解析系统（Zustand IntentEngine）=====
  openDialogue: (npcId) => set({ dialogueNpcId: npcId, freeInputTarget: npcId }),
  closeDialogue: () => set({ dialogueNpcId: null }),

  setFreeInputTarget: (npcId) => set({ freeInputTarget: npcId }),

  /**
   * 唯一派发口：一句自由文本进来，先按【书桌动作】解析；否则按【意图 + MBTI + 三维关系 + 环境】
   * 交叉判定。所有状态变更都在这里一次性结算，UI 只负责把文字送进来。
   */
  IntentEngine: (raw, chosen = null, npcId = null, mode = 'social') => {
    const text = raw.trim();
    if (!text) {
      return { kind: 'empty', reply: '（你什么都没写，光标在纸上闪了两下。）', tone: 'ignore', bondDelta: {}, stressDelta: 0 } as EngineOutcome;
    }
    const state = get();
    // 阶段结算 / QTE / 阻塞事件 / 打断期间不结算自由输入，避免时间锁被绕过
    if (state.graduated || state.stageGate || state.qte || state.pendingEvent || state.interruptEvent) {
      return { kind: 'empty', reply: '这会儿顾不上说话，先把手上的事处理完。', tone: 'neutral', bondDelta: {}, stressDelta: 0 } as EngineOutcome;
    }

    // 书桌动作完成后的统一反馈（反馈流 + 主日志 + 返回给 UI 的结果）
    const finishDesk = (reply: string, hint: string, ok: boolean): EngineOutcome => {
      set((s) => ({
        freeInputLog: pushFree(s.freeInputLog, {
          day: s.timeState.day, node: s.timeState.label, mode: 'desk', channel: 'desk',
          intent: 'neutral', playerText: text, reply, tone: ok ? 'warm' : 'cold', hint,
        }),
        actionLog: appendLogs(s.actionLog, [{
          day: s.timeState.day, clock: s.timeState.clock,
          timeLeft: s.timeState.timeLeft, nodeLabel: s.timeState.label,
          kind: ok ? 'action' : 'warn', text: reply,
        }]),
      }));
      return {
        kind: ok ? 'desk' : 'missing', reply, tone: ok ? 'warm' : 'cold',
        bondDelta: {}, stressDelta: 0, hint,
      } as EngineOutcome;
    };

    // ① 书桌自然语言动作：仅在「书桌模式」(mode==='desk') 下解析。
    // 社交模式直接走对话分支，避免「压 / 藏 / 掖」等动词把一句闲聊误当成书桌动作去匹配物品。
    if (mode === 'desk') {
      const desk0 = useDeskStore.getState();
      const cmd = parseDeskCommand(text, [...desk0.desktop, ...desk0.drawer.items]);
      if (cmd.kind === 'hide' && cmd.targetId && cmd.coverId) {
        const r = desk0.hideUnder(cmd.targetId, cmd.coverId);
        return finishDesk(r.text, r.ok ? '掩体已压在目标之上 · 老师视线被挡住' : '没能完成位置更替', r.ok);
      }
      if (cmd.kind === 'drawer' && cmd.targetId) {
        const onTop = useDeskStore.getState().desktop.some((it) => it.id === cmd.targetId);
        if (!onTop) return finishDesk(`「${cmd.targetName}」已经在桌斗里了，不用再收。`, '没有重复移动', false);
        useDeskStore.getState().moveToDrawer(cmd.targetId);
        return finishDesk(`你顺手把《${cmd.targetName}》塞进柜筒，桌面空出一小块。`, '物品已从桌面移入柜筒最外层', true);
      }
      if (cmd.kind === 'posture' && cmd.targetId && cmd.posture) {
        const d = useDeskStore.getState();
        if (!d.desktop.some((it) => it.id === cmd.targetId)) {
          const buried = d.drawer.items.find((it) => it.id === cmd.targetId);
          if (buried) d.extractFromDrawer(cmd.targetId, buried.thickness);
        }
        useDeskStore.getState().setPosture(cmd.targetId, cmd.posture);
        const label = cmd.posture === 'VERTICAL' ? '竖着立好，书脊朝外' : '平摊下来';
        return finishDesk(`你把《${cmd.targetName}》${label}，位置保持不变。`, '朝向已切换并保持', true);
      }
      if (cmd.kind === 'extract' && cmd.targetId) {
        const d = useDeskStore.getState();
        const buried = d.drawer.items.find((it) => it.id === cmd.targetId);
        if (!buried) return finishDesk(`「${cmd.targetName}」本来就在桌面上。`, '没有重复取出', false);
        const r = d.extractFromDrawer(cmd.targetId, buried.thickness);
        return finishDesk(
          r.torn ? `你猛地把《${cmd.targetName}》抽出来，书脊被扯裂了一道口子。` : `你把《${cmd.targetName}》从桌斗里抽出来，摊在桌面上。`,
          r.torn ? '薄物用力过猛，撕裂了' : '物品已回到桌面最上层',
          true,
        );
      }
      if (cmd.kind === 'missing' && cmd.reason) {
        return finishDesk(cmd.reason, '没匹配到桌面物品', false);
      }
    }

    // ② 社交意图：对象 = 显式指定 > 当前选中 > 名册第一个
    const targetId = npcId ?? state.freeInputTarget ?? state.npcNetwork.npcs[0]?.id ?? null;
    const npc = targetId ? state.npcNetwork.npcs.find((n) => n.id === targetId) : null;
    if (!targetId || !npc) {
      return { kind: 'empty', reply: '身边没人，这句话只能说给自己听。', tone: 'ignore', bondDelta: {}, stressDelta: 0 } as EngineOutcome;
    }
    const intent = intentOf(text, chosen);
    const bond = currentBond(state, targetId);
    const env = environmentOf(state.timeState.node);
    const outcome = runIntentEngine({
      npc, bond, node: state.timeState.node, text, intent, channel: 'voice',
    });

    // ③ 上课 / 晚修长篇大论：强制拦截，冻结并进入传纸条隐蔽 QTE
    if (outcome.kind === 'blocked' || outcome.qte) {
      set((s) => ({
        qte: {
          activityId: 'note-pass',
          prompt: '纸条刚推出去，班主任忽然停了板书——快把纸条按住！',
          windowMs: 2200,
          buttonLabel: '按住纸条',
        },
        pendingNote: { npcId: targetId, text, intent },
        paused: true, pausedReason: 'note-pass',
        freeInputLog: pushFree(s.freeInputLog, {
          day: s.timeState.day, node: s.timeState.label, mode: 'social', channel: 'system',
          intent, playerText: text, reply: outcome.reply, tone: outcome.tone, hint: outcome.hint,
        }),
        actionLog: appendLogs(s.actionLog, [{
          day: s.timeState.day, clock: s.timeState.clock,
          timeLeft: s.timeState.timeLeft, nodeLabel: s.timeState.label,
          kind: 'warn', text: `【${env.label}】${NOTE_BLOCK_LINE}你把话缩成一张纸条，得趁老师转身递过去。`,
        }]),
      }));
      return outcome;
    }

    // ④ 正常回复：一次原子更新结算 NPC 压力 / 对话记忆 / 三维关系 / 反馈流 / 主日志
    set((s) => settleSocialReply(s, targetId, outcome, text, intent, 'voice', mode));
    return outcome;
  },

  submitFreeInput: (raw, chosen = null, mode = 'social', npcId = null) =>
    get().IntentEngine(raw, chosen, npcId, mode),

  // 旧对话入口保留签名，内部委托 IntentEngine，避免两套判定分叉
  talkToNpc: (npcId, text, chosenIntent) => {
    get().IntentEngine(text, chosenIntent ?? null, npcId, 'social');
  },

  // 关闭浮层文字事件：非空间事件直接关闭；空间事件在"继续"时才结算数值
  dismissEventOverlay: () =>
    set((state) => {
      const ov = state.eventOverlay;
      if (!ov) return { eventOverlay: null };
      const p = ov.pending;
      if (!p) return { eventOverlay: null };

      const stats: Stats = { ...state.stats };
      const eco: Economy = { ...state.economy };
      const classEco: ClassEco = { ...state.classEco };
      const fx = p.effects;
      if (fx?.stats) {
        (Object.keys(fx.stats) as (keyof Stats)[]).forEach((k) => {
          const d = fx.stats![k];
          if (typeof d === 'number') stats[k] = clamp(stats[k] + d);
        });
      }
      if (typeof fx?.economy?.mealCard === 'number') eco.mealCard = Math.max(0, eco.mealCard + fx.economy.mealCard);
      if (typeof fx?.economy?.cash === 'number') eco.cash = Math.max(0, eco.cash + fx.economy.cash);
      if (typeof fx?.ecology === 'number') classEco.cohesion = clamp(classEco.cohesion + fx.ecology);

      const space: SpaceState = {
        ...state.space,
        desk: { ...state.space.desk, stability: clamp(state.space.desk.stability + p.stabilityDelta) },
        usedResourcesToday: [...state.space.usedResourcesToday, p.resId],
      };
      const logEntry: ActionLogDraft = {
        day: state.timeState.day, clock: state.timeState.clock,
        timeLeft: state.timeState.timeLeft, nodeLabel: state.timeState.label,
        kind: 'action', text: ov.text,
      };
      return {
        stats, economy: eco, classEco, space, eventOverlay: null,
        actionLog: appendLogs(state.actionLog, [logEntry]),
        ...(p.collapse ? { pendingEvent: { ...DESK_COLLAPSE_EVENT } } : {}),
      };
    }),

  // 班委权力微操：记名字 / 睁一只眼 / 包庇 / 严法（任职后可用；影响纪律、教师信任与全班好感）
  useDuty: (dutyId) =>
    set((state) => {
      const pos = findPosition(state.committee.positionId);
      if (!pos) return {};
      const duty = findDuty(dutyId);
      if (!duty || !pos.duties.includes(dutyId)) return {};
      if (state.qte || state.pendingEvent) return {}; // QTE / 事件进行中禁用

      const committee: CommitteeState = {
        ...state.committee,
        discipline: clamp(state.committee.discipline + duty.discipline),
        teacherTrust: clamp(state.committee.teacherTrust + duty.teacherTrust),
        incidentsHandled: state.committee.incidentsHandled + 1,
      };
      const stats: Stats = { ...state.stats };
      if (typeof duty.stress === 'number') stats.stress = clamp(stats.stress + duty.stress);
      if (typeof duty.focus === 'number') stats.focus = clamp(stats.focus + duty.focus);

      // 群体好感：管与不管，全班都看在眼里
      let playerRelations = applyRelationAll(
        state.playerRelations, state.npcNetwork.npcs.map((n) => n.id), duty.relationAll ?? 0,
      );
      // 定向动作：额外作用于当前关系最好的同侪（包庇他 / 严法对他）
      if (duty.targeted) {
        const ids = Object.keys(playerRelations);
        if (ids.length > 0) {
          let best = ids[0];
          for (const id of ids) if ((playerRelations[id] ?? 0) > (playerRelations[best] ?? 0)) best = id;
          playerRelations = {
            ...playerRelations,
            [best]: clamp((playerRelations[best] ?? 0) + (duty.relationAll ?? 0) * 2, -100, 100),
          };
        }
      }
      return { committee, stats, playerRelations };
    }),

  // 辞去职务：卸下负担，但也失去教师在班级管理上的信任
  resignPosition: () =>
    set((state) => {
      if (!state.committee.positionId) return {};
      return {
        committee: {
          ...state.committee,
          positionId: null,
          teacherTrust: clamp(state.committee.teacherTrust - 10),
          discipline: clamp(state.committee.discipline - 5),
        },
        playerRelations: applyRelationAll(
          state.playerRelations, state.npcNetwork.npcs.map((n) => n.id), 6,
        ),
      };
    }),

  // 空间导航：切换当前所在地点；跨越至新天时重置已用资源点
  navigateLocation: (locId, dayOver) =>
    set((state) => {
      const loc = LOCATIONS.find((l) => l.id === locId);
      if (!loc) return {};
      // 权限校验：当前场景不允许该地点 → 拒绝越权导航（禁止跨场景调用他场景功能）
      if (!allowedLocationsForNode(state.timeState.node).includes(locId)) return {};
      return {
        space: {
          ...state.space,
          currentLocationId: locId,
          usedResourcesToday: dayOver ? [] : state.space.usedResourcesToday,
        },
      };
    }),

  // 使用资源点：先掷出一段"浮层文字事件"（可能找到也可能找不到、可能撞见老师 / 书山雪崩），
  // 玩家点【继续】后由 dismissEventOverlay 才真正结算数值——避免"点击即加数值"的放置感。
  useResource: (resId) =>
    set((state) => {
      // 权限校验：当前地点必须属于当前场景允许集合，否则拒绝越权使用（防御纵深）
      if (!allowedLocationsForNode(state.timeState.node).includes(state.space.currentLocationId)) return {};
      const loc = LOCATIONS.find((l) => l.id === state.space.currentLocationId);
      if (!loc) return {};
      const res = loc.resources.find((r) => r.id === resId);
      if (!res) return {};
      if (state.space.usedResourcesToday.includes(resId)) return {}; // 今日已用
      if (state.qte || state.pendingEvent || state.eventOverlay) return {}; // QTE / 事件 / 浮层进行中禁用

      const draft = buildSpaceEvent(res, loc.name, state.space.desk.stability);
      const overlay: EventOverlay = {
        id: `space-${state.timeState.day}-${logSeq}-${resId}`,
        title: draft.title,
        tag: draft.tag,
        text: draft.text,
        kind: 'space',
        pending: {
          resId,
          effects: draft.effects,
          stabilityDelta: draft.stabilityDelta,
          collapse: draft.collapse,
        },
      };
      return { eventOverlay: overlay };
    }),

  // ===== 第一人称视角遮挡系统：柜筒视线博弈 =====
  // 低头看柜筒：弯腰低头，第一人称看进柜筒内部。动作幅度极大，安全度完全取决于老师站位。
  lookIntoDrawer: () =>
    set((state) => {
      if (state.pendingEvent || state.eventOverlay) return {};
      // 权限校验：柜筒属于教室课桌，仅当处于教室场景（地点=classroom）时可用
      if (state.space.currentLocationId !== 'classroom') return {};
      // 动作瞬间：课堂上老师可能"刚好巡视到你身后"（不破坏已显示的指示，只在此刻重掷）
      let pos = state.teacherPos;
      if (isClassNode(state.timeState.node) && pos !== 'BEHIND' && Math.random() < 0.30) pos = 'BEHIND';
      const desk = state.space.desk;
      const holdingItem = desk.holding ? desk.contents.find((c) => c.id === desk.holding) : null;
      const peekingContraband = desk.peekingItem
        ? (desk.contents.find((c) => c.id === desk.peekingItem)?.contraband ?? false)
        : false;
      const exposed = seenFromBehind(desk.coverBook, desk.outerItem);
      // 背后：最外层违禁品暴露 / 正看违禁品 / 手里有违禁品 -> 人赃并获
      if (pos === 'BEHIND' && (exposed || peekingContraband || (holdingItem?.contraband ?? false))) {
        return { teacherPos: 'BEHIND', pendingEvent: { ...DESK_CAUGHT_EVENT } };
      }
      // 讲台：低头幅度大，90% 被点名；若手里正拿着违禁品，直接人赃并获
      if (pos === 'PODIUM') {
        if (Math.random() < 0.90) {
          if (holdingItem?.contraband) {
            return { teacherPos: 'PODIUM', pendingEvent: { ...DESK_CAUGHT_EVENT } };
          }
          return {
            teacherPos: 'PODIUM',
            eventOverlay: {
              id: `headdown-${state.timeState.day}-${logSeq}`,
              title: '抬头！', tag: '教室 · 柜筒', text: HEAD_DOWN_WARN, kind: 'warn',
            },
          };
        }
      }
      // 安全：打开第一人称柜筒视角（精准定位，但此刻老师不在危险位）
      return { teacherPos: pos, space: { ...state.space, desk: { ...desk, drawerView: true } } };
    }),

  // 盲摸：坐姿正常，手伸进柜筒摸。前方老师看不出异常；后方暴露违禁品仍会被抓。
  blindReach: () =>
    set((state) => {
      if (state.pendingEvent || state.eventOverlay) return {};
      if (state.space.currentLocationId !== 'classroom') return {}; // 柜筒仅教室可用
      let pos = state.teacherPos;
      if (isClassNode(state.timeState.node) && pos !== 'BEHIND' && Math.random() < 0.30) pos = 'BEHIND';
      const desk = state.space.desk;
      if (pos === 'BEHIND' && seenFromBehind(desk.coverBook, desk.outerItem)) {
        return { teacherPos: 'BEHIND', pendingEvent: { ...DESK_CAUGHT_EVENT } };
      }
      // 盲摸低效：低概率摸到目标，且易发出声音（讲台可能被听见）
      const madeNoise = Math.random() < 0.18;
      if (pos === 'PODIUM' && madeNoise) {
        return {
          teacherPos: 'PODIUM',
          eventOverlay: {
            id: `reach-${state.timeState.day}-${logSeq}`,
            title: '窸窣声', tag: '教室 · 柜筒',
            text: '你手在桌斗里摸索，发出一阵窸窣声。前排的同学回头看了你一眼，老师也停下了板书。你赶紧把手抽出来，装作在找橡皮。',
            kind: 'warn',
          },
        };
      }
      const picked = desk.contents[Math.floor(Math.random() * desk.contents.length)];
      const got = Math.random() < 0.55 ? picked : null;
      const text = got
        ? `你保持坐姿，手在桌斗里盲摸了一阵，指尖碰到${got.name}，你把它攥在手里。`
        : '你保持坐姿，手在桌斗里盲摸了一阵，只摸到一手灰和几张废纸，要找的东西没碰到。';
      const space = got
        ? { ...state.space, desk: { ...desk, holding: got.id } }
        : state.space;
      return {
        teacherPos: pos, space,
        eventOverlay: {
          id: `reach-${state.timeState.day}-${logSeq}`,
          title: '盲摸', tag: '教室 · 柜筒', text, kind: 'space',
        },
      };
    }),

  // 低头视角下精准取出物品（仅第一人称视角打开时可用）
  takeDrawerItem: (itemId) =>
    set((state) => {
      const desk = state.space.desk;
      if (!desk.drawerView) return {};
      if (state.space.currentLocationId !== 'classroom') return {}; // 柜筒仅教室可用
      const item = desk.contents.find((c) => c.id === itemId);
      if (!item) return {};
      return {
        space: { ...state.space, desk: { ...desk, holding: itemId, peekingItem: itemId } },
        eventOverlay: {
          id: `take-${state.timeState.day}-${logSeq}`,
          title: '取出', tag: '教室 · 柜筒透视',
          text: `你低头精准地抽出${item.name}，攥在手心。${item.contraband ? '这东西要是被看见就完了。' : '总算拿到了。'}`,
          kind: 'space',
        },
      };
    }),

  closeDrawerView: () =>
    set((state) => ({
      space: { ...state.space, desk: { ...state.space.desk, drawerView: false, peekingItem: null } },
    })),

  setCoverBook: (on) =>
    set((state) => {
      // 越权防护：课桌遮挡设定仅教室可用
      if (state.space.currentLocationId !== 'classroom') return {};
      return {
        space: { ...state.space, desk: { ...state.space.desk, coverBook: on } },
      };
    }),

  setOuterItem: (item) =>
    set((state) => {
      // 越权防护：桌外放置仅教室可用
      if (state.space.currentLocationId !== 'classroom') return {};
      return {
        space: { ...state.space, desk: { ...state.space.desk, outerItem: item } },
      };
    }),

  discardHolding: () =>
    set((state) => {
      // 越权防护：丢弃手持物仅教室可用
      if (state.space.currentLocationId !== 'classroom') return {};
      return {
        space: { ...state.space, desk: { ...state.space.desk, holding: null } },
      };
    }),

  // ===== 作业处理与任务分配系统（晚修专属）：动作 =====

  // 自购教辅：《五三》《必刷题》这类学校绝不统一发放，只能玩家自己花现金去书店买。
  // 校验时间（军训期封闭在校出不了门）、现金与重复购买后扣款，
  // 把书塞进柜筒并登记 id；晚修自发作业池据此才会出现对应刷题任务。
  buyWorkbook: (id) => {
    const book = findPurchasableBook(id);
    if (!book) return false;
    if (get().timeState.day <= MILITARY_TRAINING_DAYS) return false; // 军训期出不了校门
    const deskApi = useDeskStore.getState();
    if (deskApi.purchasedBooks.includes(id)) return false; // 不重复扣钱
    let bought = false;
    set((state) => {
      if (state.economy.cash < book.price) return {};
      bought = true;
      const log: ActionLogDraft = {
        day: state.timeState.day, clock: state.timeState.clock,
        timeLeft: state.timeState.timeLeft, nodeLabel: state.timeState.label,
        kind: 'action', text: `你花 ${book.price} 块买了${book.name}。${book.desc}`,
      };
      return {
        economy: { ...state.economy, cash: state.economy.cash - book.price },
        actionLog: appendLogs(state.actionLog, [log]),
      };
    });
    if (bought) deskApi.addPurchasedBook(book);
    return bought;
  },

  enterEvening: () =>
    set((state) => {
      if (state.timeState.node !== TimeNode.EVENING_STUDY) return {};
      if (state.assignmentPool.active) return {};
      if (state.assignmentPool.generatedDay === state.timeState.day) return {};
      // 传入已自购的教辅：没买过的《五三》《必刷题》不会出现在晚修自发任务里
      const tasks = generateAssignments(
        state.timeState.day, state.economy.cash, state.subjects,
        useDeskStore.getState().purchasedBooks,
      );
      return {
        assignmentPool: {
          ...state.assignmentPool, active: true, generatedDay: state.timeState.day,
          tasks, clock: 0, block: 1, deathline: false, event: null, stuckTaskId: null,
        },
      };
    }),

  // 晚修内动作：写 / 糊弄 / 抄 / 复习 / 趴一会。工作量以分钟计，按节次效率折算进度。
  doAssignment: (actionId, taskId) => {
    let ended = false;
    let applied = false;
    set((state) => {
      const pool = state.assignmentPool;
      if (!pool.active || pool.event) return {};
      if (state.stageGate || state.stageSettlement || state.interruptEvent || state.autoSkipMask) return {};
      applied = true;
      const cost = ASSIGN_COST[actionId] ?? 10;
      const stats: Stats = { ...state.stats };
      const poolNext: AssignmentPool = { ...pool, tasks: pool.tasks.map((t) => ({ ...t })) };
      let newEvent: AssignmentEvent | null = null;
      let stuckTaskId: string | null = null;
      let studiedSubject: string | null = null;  // 本次动作实际触及的真实科目（用于回写掌握度）
      let studyMode: 'study' | 'review' | null = null;

      if (actionId === 'rest') {
        stats.fatigue = clamp(stats.fatigue - 12);
        stats.focus = clamp(stats.focus + 4);
        poolNext.clock += cost;
      } else if (actionId === 'review') {
        const t = poolNext.tasks.find((x) => x.id === taskId) ?? poolNext.tasks.find((x) => x.type === 'review');
        if (t && t.status === 'pending') { t.done = Math.min(t.total, t.done + cost * 0.8); if (t.done >= t.total) t.status = 'done'; }
        if (t && state.subjects[t.subject]) { studiedSubject = t.subject; studyMode = 'review'; }
        stats.focus = clamp(stats.focus - 1);
        poolNext.clock += cost;
      } else {
        const t = poolNext.tasks.find((x) => x.id === taskId);
        if (!t || t.status === 'done' || t.status === 'copied' || t.status === 'slacked') { applied = false; return {}; }
        const block = poolNext.block;
        const eff = BLOCK_EFF[block - 1];
        const fatMult = BLOCK_FATIGUE_MULT[block - 1];
        if (actionId === 'work') {
          t.done = Math.min(t.total, t.done + cost * eff);
          stats.focus = clamp(stats.focus - Math.round(4 * fatMult));
          stats.fatigue = clamp(stats.fatigue + Math.round(6 * fatMult));
          poolNext.mastery = clamp(poolNext.mastery + Math.round(2 * eff));
          if (t.done >= t.total) t.status = 'done';
          if (state.subjects[t.subject]) { studiedSubject = t.subject; studyMode = 'study'; }
          if (HARD_SUBJECTS.has(t.subject) && Math.random() < STUCK_CHANCE) {
            newEvent = STUCK_EVENT; stuckTaskId = t.id;
          }
          poolNext.clock += cost;
        } else if (actionId === 'slack') {
          t.done = Math.min(t.total, t.done + cost * eff);
          if (t.done >= t.total) t.status = 'slacked';
          stats.focus = clamp(stats.focus - 1);
          poolNext.clock += cost;
        } else if (actionId === 'copy') {
          if (Math.random() < COPY_DETECT) {
            newEvent = COPY_CAUGHT_EVENT; // 抄作业隐蔽判定：被发现则交还手动处置
          } else {
            t.status = 'copied'; t.done = t.total;
          }
          poolNext.clock += cost;
        } else {
          applied = false; return {};
        }
      }

      poolNext.clock = clamp(poolNext.clock, 0, EVENING_TOTAL);
      poolNext.block = blockOf(poolNext.clock);
      const remaining = EVENING_TOTAL - poolNext.clock;
      const incompleteForced = poolNext.tasks.some(
        (t) => t.type === 'forced' && t.status === 'pending' && t.done < t.total,
      );
      if (remaining <= 30 && incompleteForced) poolNext.deathline = true;
      const newSubjects = studiedSubject && studyMode
        ? markStudied(state.subjects, studiedSubject, studyMode, state.timeState.day, state.subjectProgress[studiedSubject])
        : null;
      if (newEvent) {
        poolNext.event = newEvent; poolNext.stuckTaskId = stuckTaskId;
        return { stats, assignmentPool: poolNext, ...(newSubjects ? { subjects: newSubjects } : {}) };
      }
      ended = poolNext.clock >= EVENING_TOTAL;
      return { stats, assignmentPool: { ...poolNext, active: !ended }, ...(newSubjects ? { subjects: newSubjects } : {}) };
    });
    if (!applied) return;
    if (ended) get().advanceNode(); // 22:20 自动结算：推进到熄灯
  },

  // 结算晚修内卡题 / 抄作业被发现事件
  resolveAssignmentEvent: (index) => {
    let ended = false;
    let applied = false;
    set((state) => {
      const ev = state.assignmentPool.event;
      if (!ev) return {};
      const opt = ev.options[index];
      if (!opt) return {};
      applied = true;
      const pool: AssignmentPool = { ...state.assignmentPool, tasks: state.assignmentPool.tasks.map((t) => ({ ...t })) };
      const stats: Stats = { ...state.stats };
      let npcNetwork = state.npcNetwork;
      let playerRelations = state.playerRelations;
      if (typeof opt.stress === 'number') stats.stress = clamp(stats.stress + opt.stress);
      if (typeof opt.focus === 'number') stats.focus = clamp(stats.focus + opt.focus);
      if (typeof opt.fatigue === 'number') stats.fatigue = clamp(stats.fatigue + opt.fatigue);
      if (typeof opt.clock === 'number') pool.clock = clamp(pool.clock + opt.clock, 0, EVENING_TOTAL);
      if (typeof opt.mastery === 'number') pool.mastery = clamp(pool.mastery + opt.mastery);

      if (opt.action === 'stuck-fight') {
        const success = Math.random() < STUCK_FIGHT_SUCCESS;
        const t = pool.tasks.find((x) => x.id === state.assignmentPool.stuckTaskId);
        if (success && t) { t.done = Math.min(t.total, t.done + STUCK_FIGHT_GAIN); if (t.done >= t.total) t.status = 'done'; }
        else { stats.stress = clamp(stats.stress + 15); stats.focus = clamp(stats.focus - 3); }
      } else if (opt.action === 'stuck-skip') {
        const t = pool.tasks.find((x) => x.id === state.assignmentPool.stuckTaskId);
        if (t) t.status = 'skipped';
      } else if (opt.action === 'copy-caught') {
        const ids = Object.keys(state.playerRelations);
        if (ids.length > 0) {
          let best = ids[0];
          for (const id of ids) if ((state.playerRelations[id] ?? 0) > (state.playerRelations[best] ?? 0)) best = id;
          playerRelations = { ...playerRelations, [best]: clamp((playerRelations[best] ?? 0) - 15, -100, 100) };
          const nm = state.npcNetwork.npcs.find((n) => n.id === best)?.name ?? '有人';
          npcNetwork = { ...npcNetwork, gossips: [`${nm}和别人抄作业，一起被老师叫去办公室。`, ...npcNetwork.gossips].slice(0, 6) };
        }
      }

      pool.event = null;
      pool.stuckTaskId = null;
      pool.block = blockOf(pool.clock);
      const remaining = EVENING_TOTAL - pool.clock;
      const incompleteForced = pool.tasks.some((t) => t.type === 'forced' && t.status === 'pending' && t.done < t.total);
      if (remaining <= 30 && incompleteForced) pool.deathline = true;
      ended = pool.clock >= EVENING_TOTAL;
      return { stats, playerRelations, npcNetwork, assignmentPool: { ...pool, active: !ended } };
    });
    if (!applied) return;
    if (ended) get().advanceNode();
  },

  // 交作业并结束晚修（手动提前交或确认进入熄灯）
  settleEvening: () => {
    set((state) => {
      if (!state.assignmentPool.active) return {};
      return { assignmentPool: { ...state.assignmentPool, active: false } };
    });
    get().advanceNode(); // 进入熄灯节点
  },

  // 遗忘曲线系统：学习 / 复习某科目。回写 lastStudiedDay 到当日，提升掌握度；消耗当前时段约 15 分钟。
  studySubject: (subjectId, mode) =>
    set((state) => {
      if (state.stageGate || state.stageSettlement || state.interruptEvent || state.autoSkipMask) return {};
      if (state.pendingEvent || state.qte || state.eventOverlay) return {};
      // 场景闸门：军训 / 跑操 / 就餐 / 熄灯等非学习时段禁止自主学习，避免绕过站军姿偷学。
      if (!canSelfStudy(state.timeState.node)) return {};
      const s = state.subjects[subjectId];
      if (!s) return {};
      // 疲劳 > 70：学习行动耗时强制 +30%（15 → 20 分钟），与其它学习行动一致。
      const dur = state.stats.fatigue > TIME_DEBUFF.FATIGUE_THRESHOLD
        ? Math.ceil(15 * TIME_DEBUFF.FATIGUE_DURATION_MULT) : 15;
      const left = state.timeState.timeLeft;
      const ts0 = state.timeState;
      const prog = state.subjectProgress[subjectId];
      const subjects = markStudied(state.subjects, subjectId, mode, ts0.day, prog);
      const stats: Stats = {
        ...state.stats,
        fatigue: clamp(state.stats.fatigue + (mode === 'study' ? 6 : 4)),
        focus: clamp(state.stats.focus - (mode === 'study' ? 3 : 2)),
      };
      const ledger = accumulateLedger(state.stageLedger, {
        minutes: Math.min(dur, left), before: state.stats, after: stats,
        achievement: `自学 ${s.subject} · ${mode === 'study' ? '死磕新知识' : '翻旧笔记复习'}`,
        incident: dur > 15 ? '疲劳惩罚 · 自学耗时 +30%' : undefined,
      });

      // 时间不够：只能匆匆翻两页，时段强制结束
      if (dur > left) {
        const ts = clockAfter(ts0, 0); // 时段结束时刻 = 起始 + 全部预算
        const warn: ActionLogDraft = {
          day: ts0.day, clock: ts, timeLeft: 0, nodeLabel: ts0.label,
          kind: 'warn', text: '时间不够了，你只能匆匆翻两页笔记。',
        };
        const adv = advanceTimeOnce({ ...state, subjects, stats, stageLedger: ledger, timeState: { ...ts0, timeLeft: 0 } });
        const entry = makeNodeEntry(state, adv);
        const finalSubjects = adv.subjects ?? subjects;
        return { ...adv, subjects: finalSubjects, stats, stageLedger: ledger, paused: false, pausedReason: '', actionLog: appendLogs(state.actionLog, [warn, entry]) };
      }

      const newLeft = left - dur;
      const ts = clockAfter(ts0, newLeft); // 起始 + 累计已消耗（不是「本次耗时」）
      const text = prog?.stage === 'maintained'
        ? `你翻开${s.subject}的合格考纲要草草翻了两页——反正高考不考这个，记住个大概就行。`
        : mode === 'study'
          ? `你对着${s.subject}死磕了十五分钟，知识点又啃下一块。`
          : `你翻回${s.subject}的旧笔记，模板慢慢回笼。`;
      const logEntry: ActionLogDraft = {
        day: ts0.day, clock: ts, timeLeft: newLeft, nodeLabel: ts0.label, kind: 'action', text,
      };
      if (newLeft <= 0) {
        const adv = advanceTimeOnce({ ...state, subjects, stats, stageLedger: ledger, timeState: { ...ts0, timeLeft: 0 } });
        const entry = makeNodeEntry(state, adv);
        const finalSubjects = adv.subjects ?? subjects;
        return { ...adv, subjects: finalSubjects, stats, stageLedger: ledger, paused: false, pausedReason: '', actionLog: appendLogs(state.actionLog, [logEntry, entry]) };
      }
      return { subjects, stats, stageLedger: ledger, timeState: { ...ts0, timeLeft: newLeft }, actionLog: appendLogs(state.actionLog, [logEntry]) };
    }),
  // 注：studySubject 消耗时段剩余时间并推入事件流；时段耗尽时由本函数内部强制推进节点。

  // ===== 时间托管与快进系统：动作 =====

  // 保存并启用作息模板（开启托管模式）
  setRoutinePlan: (plan) =>
    set({ currentRoutinePlan: plan, autoPilotMode: true, paused: false, pausedReason: '' }),

  // 清空模板，退出托管
  clearRoutinePlan: () =>
    set({ currentRoutinePlan: null, autoPilotMode: false, paused: false, pausedReason: '' }),

  // 自动托管：跑完当日白天，晚练 / 晚修交还手动。遇事件 / QTE 强制停止。
  startDay: () =>
    set((state) => {
      if (!state.currentRoutinePlan || state.pendingEvent || state.qte) return {};
      return finalizeAuto(state, runRoutine(state, state.currentRoutinePlan, 'day'));
    }),

  // 日快进：一键跳到当晚晚修结束（含晚修自动结算）；遇事件 / QTE 强制停止。
  skipToEvening: () =>
    set((state) => {
      if (!state.currentRoutinePlan || state.pendingEvent || state.qte) return {};
      return finalizeAuto(state, runRoutine(state, state.currentRoutinePlan, 'evening'));
    }),

  // 周快进：连续快进到周末（遇事件 / QTE / 毕业 强制停止）。
  skipToWeekend: () =>
    set((state) => {
      if (!state.currentRoutinePlan || state.pendingEvent || state.qte) return {};
      return finalizeAuto(state, runRoutine(state, state.currentRoutinePlan, 'week'));
    }),

  // 生成高中回忆录（毕业时调用）
  generateMemoir: () =>
    set((state) => {
      const relations = state.npcNetwork.npcs.map((n) => ({
        name: n.name,
        value: state.playerRelations[n.id] ?? 0,
      }));
      return {
        memoir: buildMemoir({
          day: state.timeState.day,
          track: state.playerProfile.track,
          score: state.performance.score,
          rank: state.performance.rank,
          integrity: state.conduct.integrity,
          cheatStrikes: state.conduct.cheatStrikes,
          leaveDays: state.conduct.leaveDays,
          romanceCount: state.romanceDone.length,
          relations,
        }),
      };
    }),

  // 开局问卷结算：写入生成的 MBTI / 隐藏特质，进入正式游戏
  beginGame: (profile) =>
    set((state) => ({
      playerProfile: { ...state.playerProfile, mbti: profile.mbti, hidden: profile.hidden },
      started: true,
    })),

  reset: () => {
    // 桌子系统是独立 store，重开一局需同步回到"发书前"（空柜筒 + 只有私人物品的桌面）
    useDeskStore.getState().resetDesk();
    set({
      playerProfile: INITIAL_PROFILE,
      timeState: INITIAL_TIME,
      stats: INITIAL_STATS,
      economy: INITIAL_ECONOMY,
      classEco: INITIAL_CLASSECO,
      npcNetwork: INITIAL_NPC_NETWORK,
      physiology: INITIAL_PHYSIOLOGY,
      performance: INITIAL_PERFORMANCE,
      subjects: INITIAL_SUBJECTS,
      subjectProgress: INITIAL_PROGRESS,
      trackingDone: false,
      playerRelations: {},
      npcBonds: { ...INITIAL_NPC_BONDS },
      freeInputTarget: null,
      freeInputLog: [],
      pendingNote: null,
      romanceDone: [],
      romanceNpcId: null,
      meditation: null,
      lastActivity: null,
      qte: null,
      pendingEvent: null,
      space: INITIAL_SPACE,
      teacherPos: INITIAL_TEACHER_POS,
      committee: INITIAL_COMMITTEE,
      conduct: INITIAL_CONDUCT,
      started: false,
      autoPilotMode: false,
      currentRoutinePlan: null,
      logStream: [],
      actionLog: [],
      usedActionIds: [],
      stageLedger: freshLedger(INITIAL_TIME),
      stageSettlement: null,
      stageGate: false,
      pendingStagePatch: null,
      autoSkipMask: null,
      timeFx: { token: 0, fastForward: false, label: '' },
      interruptEvent: null,
      interruptedTask: null,
      fantasyText: null,
      dialogueNpcId: null,
      eventOverlay: null,
      paused: false,
      pausedReason: '',
      graduated: false,
      memoir: null,
      assignmentPool: INITIAL_ASSIGNMENT,
      recessActive: false,
      recessLog: [],
      recessToileted: false,
      pendingToilet: false,
      lateNextClass: false,
      recessDebuffLog: [],
    });
  },
}));

// 展示辅助：周几下标 -> 中文标签（不写死在组件里）
export const weekdayLabel = (w: number): string => WEEKDAY_LABELS[w - 1] ?? '';
