// ===== 存档 / 读档：把一局游玩进度持久化到 localStorage =====
// 设计要点：
// - 游戏只有两个真实 Zustand 实例：useGameStore（主状态）与 useDeskStore（桌子系统）。
//   timeStore 只是 useGameStore 的同实例门面，不另存。
// - 仅序列化【纯数据字段】，所有动作函数一律剔除（用白名单登记，新增数据字段须在此追加）。
// - 自动存档：订阅两 store，started 为真时防抖落盘；下次打开自动续档。
// - 防软锁：存档时把纯运行时蒙层（autoSkipMask）与走神台词（fantasyText）清空，
//   它们依赖 UI 计时器，重载后没有计时器会卡死 / 显旧。

import { useGameStore } from './gameStore';
import { useDeskStore } from './deskStore';

const SAVE_KEY = 'hss-save-v1';
const SAVE_VERSION = 1;

// 主 store 中需要持久化的纯数据字段（与 GameState 接口中的数据切片一一对应）。
// 注意：新增数据字段时必须在此追加，否则该字段不会被存档 / 读档。
const GAME_DATA_KEYS = [
  'playerProfile', 'timeState', 'stats', 'economy', 'classEco', 'npcNetwork',
  'physiology', 'performance', 'subjects', 'subjectProgress', 'trackingDone',
  'playerRelations', 'npcBonds', 'freeInputTarget', 'freeInputLog', 'pendingNote',
  'romanceDone', 'romanceNpcId', 'meditation', 'lastActivity', 'qte', 'pendingEvent',
  'space', 'teacherPos', 'committee', 'conduct', 'started', 'autoPilotMode',
  'currentRoutinePlan', 'logStream', 'actionLog', 'usedActionIds', 'stageLedger',
  'stageSettlement', 'stageGate', 'pendingStagePatch', 'autoSkipMask', 'timeFx',
  'interruptEvent', 'interruptedTask', 'fantasyText', 'paused', 'pausedReason',
  'graduated', 'memoir', 'assignmentPool', 'recessActive', 'recessLog',
  'recessToileted', 'pendingToilet', 'lateNextClass', 'recessDebuffLog',
  'dialogueNpcId', 'eventOverlay',
] as const;

// 桌子系统 store 的纯数据字段
const DESK_DATA_KEYS = ['desk', 'desktop', 'drawer', 'distributedBatches', 'purchasedBooks'] as const;

type GameSnapshot = Partial<ReturnType<typeof useGameStore.getState>>;
type DeskSnapshot = Partial<ReturnType<typeof useDeskStore.getState>>;

export interface SaveMeta {
  version: number;
  savedAt: number;   // 真实时间戳（Date.now()）
  day: number;       // 存档时游戏天数
  weekday: number;   // 1=周一 ... 7=周日
  grade: string;     // 年级，如「高一 / 高二 / 高三」
}

interface SavePayload {
  meta: SaveMeta;
  game: Record<string, unknown>;
  desk: Record<string, unknown>;
}

// 主 store 纯数据快照（剔除动作函数）
function snapshotGame(): Record<string, unknown> {
  const s = useGameStore.getState();
  const out: Record<string, unknown> = {};
  for (const k of GAME_DATA_KEYS) {
    out[k] = (s as unknown as Record<string, unknown>)[k];
  }
  // 防软锁：运行时蒙层与走神台词不持久化（依赖 UI 计时器，重载无计时器会卡死 / 显旧）
  out.autoSkipMask = null;
  out.fantasyText = null;
  return out;
}

// 桌子 store 纯数据快照
function snapshotDesk(): Record<string, unknown> {
  const s = useDeskStore.getState();
  const out: Record<string, unknown> = {};
  for (const k of DESK_DATA_KEYS) {
    out[k] = (s as unknown as Record<string, unknown>)[k];
  }
  return out;
}

/** 手动保存当前进度。未开局（started=false）不写档，返回是否写入成功。 */
export function saveGame(): boolean {
  try {
    const s = useGameStore.getState();
    if (!s.started) return false; // 未开局不落盘，避免把"未开始"状态存下，导致续档跳过问卷
    const payload: SavePayload = {
      meta: {
        version: SAVE_VERSION,
        savedAt: Date.now(),
        day: s.timeState.day,
        weekday: s.timeState.weekday,
        grade: s.playerProfile.grade,
      },
      game: snapshotGame(),
      desk: snapshotDesk(),
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    return true;
  } catch (e) {
    console.error('[saveGame] 写入失败', e);
    return false;
  }
}

/** 是否存在存档。 */
export function hasSave(): boolean {
  try {
    return localStorage.getItem(SAVE_KEY) != null;
  } catch {
    return false;
  }
}

/** 读取存档元信息（天数 / 周几 / 年级 / 时间戳），用于在状态栏展示"上次存档"。 */
export function readSaveMeta(): SaveMeta | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as SavePayload;
    return p?.meta ?? null;
  } catch {
    return null;
  }
}

/** 清除存档（用于"新游戏"）。 */
export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (e) {
    console.error('[clearSave] 清除失败', e);
  }
}

/**
 * 读取存档并写入两个 store（仅数据字段，动作函数保持 store 初始实现）。
 * 返回是否成功恢复。版本不符或解析失败返回 false。
 */
export function loadGame(): boolean {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const p = JSON.parse(raw) as SavePayload;
    if (!p || p.meta?.version !== SAVE_VERSION) return false; // 版本不符不强行恢复，避免结构错乱
    useGameStore.setState(p.game as unknown as GameSnapshot);
    useDeskStore.setState(p.desk as unknown as DeskSnapshot);
    return true;
  } catch (e) {
    console.error('[loadGame] 读取失败', e);
    return false;
  }
}

// ===== 自动存档：started 为真时防抖落盘，保证"下次打开能继续" =====
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutoSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveGame();
  }, 700);
}

let autoSaveInstalled = false;
/** 安装自动存档订阅（幂等）。仅在开局后（started=true）才会真正落盘。 */
export function installAutoSave(): void {
  if (autoSaveInstalled) return;
  autoSaveInstalled = true;
  useGameStore.subscribe(() => {
    if (useGameStore.getState().started) scheduleAutoSave();
  });
  useDeskStore.subscribe(() => {
    if (useGameStore.getState().started) scheduleAutoSave();
  });
}
