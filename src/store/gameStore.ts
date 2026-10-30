import { create } from 'zustand';
import {
  TimeNode, type PlayerProfile, type TimeState, type Stats, type Economy,
  type ClassEco, type MeditationFragment, type Grade, type ClassType, type NpcNetwork,
  type Physiology, type PendingEvent, type Performance, type SpaceState,
} from './types';
import { getDaySchedule, WEEKDAY_LABELS, gradeFromDay } from '../data/schedule';
import type { ActionOption } from '../data/actions';
import { INITIAL_NPC_NETWORK, makeGossip } from '../data/npcs';
import { ACTIVITIES, type ActivityDef } from '../data/activities';
import { PHYSIO, IMPULSE_EVENT, STOMACH_EVENT } from '../data/physiology';
import { TRACK_CHOICE_EVENT } from '../data/track';
import { runExam } from '../data/exam';
import { buildRomanceEvent, ROMANCE_THRESHOLD } from '../data/romance';
import { LOCATIONS, calcCollapseRisk, DESK_STABILITY_DECAY, DESK_STABILITY_RECOVER, DESK_COLLAPSE_EVENT } from '../data/space';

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
const INITIAL_PHYSIOLOGY: Physiology = { impulse: 20, stomach: 100 };
const INITIAL_PERFORMANCE: Performance = { score: 460, rank: 25 };
const INITIAL_SPACE: SpaceState = {
  currentLocationId: 'classroom',
  desk: { stability: 80, books: 12 },
  usedResourcesToday: [],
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
    impulse: clamp(state.physiology.impulse - PHYSIO.IMPULSE_DECAY_PER_DAY),
    stomach: clamp(state.physiology.stomach + delta),
  };
}

// 阻塞事件优先级：分科（高二触发）> 胃病（胃健康过低）> 物理暴击（高压力 + 高冲动）
function maybeTriggerEvent(state: GameState, grade: Grade, track: PlayerProfile['track']): PendingEvent | null {
  if (state.pendingEvent) return state.pendingEvent; // 已有事件则不覆盖
  if (grade === '高二' && track === '未分科') return TRACK_CHOICE_EVENT;
  if (state.physiology.stomach < PHYSIO.STOMACH_EVENT_THRESHOLD) return STOMACH_EVENT;
  if (state.stats.stress > PHYSIO.IMPULSE_EVENT_STRESS && state.physiology.impulse > PHYSIO.IMPULSE_EVENT_IMPULSE) {
    return IMPULSE_EVENT;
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
  const sched = getDaySchedule(grade, classType, weekday);
  const entry = sched[0];
  return {
    day, weekday, node: entry.node, nodeIndex: 0,
    clock: entry.clock, label: entry.label, isWeekend: entry.node === TimeNode.WEEKEND,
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
  playerRelations: Record<string, number>; // 玩家对各 NPC 的好感（-100~100，0 起）
  romanceDone: string[];           // 已处理过恋爱事件的 NPC id（避免重复触发）
  romanceNpcId: string | null;     // 当前恋爱事件对应的 NPC id（结算时定向处理）
  meditation: MeditationFragment | null;
  lastActivity: { name: string; caught: boolean; resultText: string } | null;
  // 隐蔽 QTE：有风险活动被查时激活，UI 倒计时，玩家点"隐蔽"决定成败
  qte: { activityId: string; prompt: string; windowMs: number } | null;
  // 阻塞事件：选科 / 胃病 / 物理暴击；出现时操作栏被其选项占据
  pendingEvent: PendingEvent | null;
  space: SpaceState;               // 空间与进度系统（地图、资源点、课桌）
  started: boolean;                // 是否已完成开局问卷（人物卡生成）

  advanceNode: () => void;
  applyAction: (opt: ActionOption) => void;
  runActivity: (id: string) => void;
  resolveQte: (success: boolean) => void;
  resolveEvent: (index: number) => void;
  befriend: (npcId: string) => void;
  navigateLocation: (locId: string, dayOver?: boolean) => void;
  useResource: (resId: string) => void;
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
  playerRelations: {},
  romanceDone: [],
  romanceNpcId: null,
  meditation: null,
  lastActivity: null,
  qte: null,
  pendingEvent: null,
  space: INITIAL_SPACE,
  started: false,

  advanceNode: () =>
    set((state) => {
      const { classType } = state.playerProfile;
      const grade = state.playerProfile.grade;
      const sched = getDaySchedule(grade, classType, state.timeState.weekday);
      const nextIdx = state.timeState.nodeIndex + 1;

      // 当天还有节点：推进到下一个（不结算睡眠）
      if (nextIdx < sched.length) {
        const entry = sched[nextIdx];
        const timeState: TimeState = {
          ...state.timeState,
          node: entry.node,
          nodeIndex: nextIdx,
          clock: entry.clock,
          label: entry.label,
          isWeekend: entry.node === TimeNode.WEEKEND,
        };
        // 进入熄灯触发睡前冥想
        const meditation = entry.node === TimeNode.LIGHTS_OUT
          ? pickFragment(state.timeState.day, state.stats)
          : null;
        const ev = maybeTriggerEvent(state, grade, state.playerProfile.track);
        return {
          timeState,
          ...(meditation ? { meditation } : {}),
          ...(ev ? { pendingEvent: ev } : {}),
        };
      }

      // 当天结束 -> 进入次日（周循环 + 睡眠结算 + 沙盒系统推进）
      const day = state.timeState.day + 1;
      const weekday = (state.timeState.weekday % 7) + 1;
      const newGrade = gradeFromDay(day);
      const nextSched = getDaySchedule(newGrade, classType, weekday);
      const entry = nextSched[0];

      const economy: Economy = { ...state.economy };
      const parentStress = economy.mealCard < 15 ? 6 : 0; // 饭卡见底，家长发现异常流水施压
      const stats: Stats = {
        ...state.stats,
        fatigue: clamp(state.stats.fatigue - 30),
        stress: clamp(state.stats.stress - 15 + parentStress),
      };
      const physiology = recoverPhysiology(state, stats);
      const npcNetwork = tickNpcNetwork(state.npcNetwork);
      const profile: PlayerProfile = { ...state.playerProfile, grade: newGrade };
      const timeState: TimeState = {
        day, weekday,
        node: entry.node, nodeIndex: 0,
        clock: entry.clock, label: entry.label,
        isWeekend: entry.node === TimeNode.WEEKEND,
      };
      // 逢 10 天一次月考：依据本月状态结算成绩与排名（选科方向加权）
      let performance: Performance = state.performance;
      let examEvent: PendingEvent | null = null;
      if (day % 10 === 0) {
        const r = runExam(state.stats, profile.track, state.classEco.avgScore, day);
        performance = r.performance;
        examEvent = r.event;
      }
      // 地下恋爱：好感越过阈值且未处理过的 NPC，触发心动事件
      let romanceEvent: PendingEvent | null = null;
      const romanceNpc = state.npcNetwork.npcs.find(
        (n) => (state.playerRelations[n.id] ?? 0) >= ROMANCE_THRESHOLD && !state.romanceDone.includes(n.id),
      );
      const ev = maybeTriggerEvent({ ...state, playerProfile: profile, stats, physiology }, newGrade, profile.track);
      let evMutable: PendingEvent | null = ev;
      let romanceNpcId: string | null = null;
      if (!evMutable && romanceNpc) {
        romanceEvent = buildRomanceEvent(romanceNpc.name);
        evMutable = romanceEvent;
        romanceNpcId = romanceNpc.id;
      }
      if (!evMutable && examEvent) evMutable = examEvent;
      // 空间系统：过夜恢复课桌稳定性、清空当日已用资源
      const space: SpaceState = {
        ...state.space,
        desk: { ...state.space.desk, stability: clamp(state.space.desk.stability + DESK_STABILITY_RECOVER) },
        usedResourcesToday: [],
      };
      return {
        timeState, stats, economy, physiology, npcNetwork, playerProfile: profile,
        performance, pendingEvent: evMutable, romanceNpcId, space,
      };
    }),

  applyAction: (opt) => {
    // 1) 应用行为效果（属性 / 经济，带钳制）；行为消耗累积冲动值
    set((state) => {
      const stats: Stats = { ...state.stats };
      if (opt.effects.stats) {
        (Object.keys(opt.effects.stats) as (keyof Stats)[]).forEach((k) => {
          const d = opt.effects.stats![k];
          if (typeof d === 'number') stats[k] = clamp(stats[k] + d);
        });
      }
      const economy: Economy = { ...state.economy };
      const me = opt.effects.economy?.mealCard;
      const ca = opt.effects.economy?.cash;
      if (typeof me === 'number') economy.mealCard = Math.max(0, economy.mealCard + me);
      if (typeof ca === 'number') economy.cash = Math.max(0, economy.cash + ca);
      const physiology: Physiology = {
        ...state.physiology,
        impulse: clamp(state.physiology.impulse + Math.round((stats.fatigue + stats.stress) / 20)),
      };
      return { stats, economy, physiology };
    });
    // 2) 推进时间节点（消耗时间；可能触发阻塞事件）
    get().advanceNode();
  },

  // 活动中心：执行某项活动。无风险活动直接结算；有风险活动先掷骰判定是否被查，
  // 被查则进入隐蔽 QTE（由 UI 倒计时，玩家点"隐蔽"决定成败）。
  runActivity: (id) =>
    set((state) => {
      const act = ACTIVITIES.find((a) => a.id === id);
      if (!act) return {};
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
      if (opt.action === 'choose-physics') {
        profile.track = '物理类';
        classEco.teacherPressure = clamp(classEco.teacherPressure + 10);
      }
      if (opt.action === 'choose-history') {
        profile.track = '历史类';
        classEco.teacherPressure = clamp(classEco.teacherPressure + 5);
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
      return { stats, physiology, classEco, profile, npcNetwork, playerRelations, romanceDone, pendingEvent: null };
    }),

  // 主动社交：提升玩家与某 NPC 的好感（信息网络面板的"搭话"按钮）
  befriend: (npcId) =>
    set((state) => ({
      playerRelations: { ...state.playerRelations, [npcId]: clamp((state.playerRelations[npcId] ?? 0) + 8) },
    })),

  // 空间导航：切换当前所在地点；跨越至新天时重置已用资源点
  navigateLocation: (locId, dayOver) =>
    set((state) => {
      const loc = LOCATIONS.find((l) => l.id === locId);
      if (!loc) return {};
      return {
        space: {
          ...state.space,
          currentLocationId: locId,
          usedResourcesToday: dayOver ? [] : state.space.usedResourcesToday,
        },
      };
    }),

  // 使用资源点：按类型结算效果；书山翻找带雪崩风险
  useResource: (resId) =>
    set((state) => {
      const loc = LOCATIONS.find((l) => l.id === state.space.currentLocationId);
      if (!loc) return {};
      const res = loc.resources.find((r) => r.id === resId);
      if (!res) return {};
      if (state.space.usedResourcesToday.includes(resId)) return {}; // 今日已用
      if (state.qte || state.pendingEvent) return {}; // QTE/事件中禁用

      const stats: Stats = { ...state.stats };
      const eco: Economy = { ...state.economy };
      const classEco: ClassEco = { ...state.classEco };

      // 应用资源效果
      const fx = res.effects;
      if (fx?.stats) {
        (Object.keys(fx.stats) as (keyof Stats)[]).forEach((k) => {
          const d = fx.stats![k];
          if (typeof d === 'number') stats[k] = clamp(stats[k] + d);
        });
      }
      if (typeof fx?.economy?.mealCard === 'number') eco.mealCard = Math.max(0, eco.mealCard + fx.economy.mealCard);
      if (typeof fx?.economy?.cash === 'number') eco.cash = Math.max(0, eco.cash + fx.economy.cash);
      if (typeof fx?.ecology === 'number') classEco.cohesion = clamp(classEco.cohesion + fx.ecology);

      // 书山翻找：判断雪崩
      if (res.type === 'scavenge' && typeof res.deskRisk === 'number') {
        const risk = calcCollapseRisk(res.deskRisk, state.space.desk.stability);
        if (Math.random() < risk) {
          // 雪崩：稳定性回满，不扣翻找收益但弹出事件
          return {
            stats, economy: eco, classEco,
            space: {
              ...state.space,
              desk: { stability: 100, books: state.space.desk.books },
              usedResourcesToday: [...state.space.usedResourcesToday, resId],
            },
            pendingEvent: { ...DESK_COLLAPSE_EVENT },
          };
        }
      }

      // 翻找后稳定性自然下降
      const deskStability = res.type === 'scavenge'
        ? clamp(state.space.desk.stability - DESK_STABILITY_DECAY)
        : state.space.desk.stability;

      return {
        stats, economy: eco, classEco,
        space: {
          ...state.space,
          desk: { ...state.space.desk, stability: deskStability },
          usedResourcesToday: [...state.space.usedResourcesToday, resId],
        },
      };
    }),

  // 开局问卷结算：写入生成的 MBTI / 隐藏特质，进入正式游戏
  beginGame: (profile) =>
    set((state) => ({
      playerProfile: { ...state.playerProfile, mbti: profile.mbti, hidden: profile.hidden },
      started: true,
    })),

  reset: () =>
    set({
      playerProfile: INITIAL_PROFILE,
      timeState: INITIAL_TIME,
      stats: INITIAL_STATS,
      economy: INITIAL_ECONOMY,
      classEco: INITIAL_CLASSECO,
      npcNetwork: INITIAL_NPC_NETWORK,
      physiology: INITIAL_PHYSIOLOGY,
      performance: INITIAL_PERFORMANCE,
      playerRelations: {},
      romanceDone: [],
      romanceNpcId: null,
      meditation: null,
      lastActivity: null,
      qte: null,
      pendingEvent: null,
      space: INITIAL_SPACE,
      started: false,
    }),
}));

// 展示辅助：周几下标 -> 中文标签（不写死在组件里）
export const weekdayLabel = (w: number): string => WEEKDAY_LABELS[w - 1] ?? '';
