// ===== TimeStore：动作驱动时间引擎的门面 =====
// 说明：本项目的时间状态（timeState / stats / physiology）与所有沙盒系统共享同一个
// Zustand 实例 gameStore。这里刻意【不新建第二个 store】：Vite HMR 会给模块加 ?t= 查询，
// 两个独立 store 实例之间 setState 不会驱动对方订阅（历史上真实踩过该坑，见 CHANGELOG）。
// 因此 TimeStore 是同一实例上的「时间域门面」：把动作驱动、阶段结算、托管、打断这四类
// 能力收敛到一个入口，UI 组件只需 import 本文件即可拿到状态与动作。
//
// 对外契约（玩家/组件唯一应使用的时间 API）：
//   advanceTime(actionId, duration) —— 动作驱动：执行一个行动才扣对应分钟，绝不空跳。
//   autoSkipPhase()                 —— 托管当前无风险时段，按 80% 结算，可被 QTE 拦截。
//   confirmStageSettlement()        —— 确认阶段结算面板，之后才「正式进入下一阶段」。
//   resolveInterrupt(index)         —— 处理强制打断的 Modal 选项。
import { useGameStore } from './gameStore';
import type {
  TimeState, Stats, Physiology, PendingEvent, InterruptedTask, AutoSkipMask, TimeFxState,
} from './types';
import type { PhaseLedger, StageSettlement } from '../data/timeEngine';
import { canAutoSkip, debuffNotes } from '../data/timeEngine';

// 同一个 Zustand 实例：时间域的读写入口。
export const useTimeStore = useGameStore;

// 便捷选择器（组件里用这些，避免在多个面板重复写 selector）
export const useTimeState = (): TimeState => useTimeStore((s) => s.timeState);
export const useStageSettlement = (): StageSettlement | null => useTimeStore((s) => s.stageSettlement);
export const usePhaseLedger = (): PhaseLedger => useTimeStore((s) => s.stageLedger);
export const useStageGate = (): boolean => useTimeStore((s) => s.stageGate);
export const useAutoSkipMask = (): AutoSkipMask | null => useTimeStore((s) => s.autoSkipMask);
export const useTimeFx = (): TimeFxState => useTimeStore((s) => s.timeFx);
export const useInterruptEvent = (): PendingEvent | null => useTimeStore((s) => s.interruptEvent);
export const useInterruptedTask = (): InterruptedTask | null => useTimeStore((s) => s.interruptedTask);

// 当前生效的生理 Debuff（供状态栏 / 操作栏提示）
export const useTimeDebuffs = (): string[] => {
  const stats = useTimeStore((s) => s.stats);
  const phys = useTimeStore((s) => s.physiology);
  const pendingToilet = useTimeStore((s) => s.pendingToilet);
  return debuffNotes(stats, phys, pendingToilet);
};

// 当前时段能否托管：只有无风险时段开放，且必须不在阶段结算 / 打断 / 事件 / 毕业中。
export const useCanAutoSkip = (): boolean => {
  const node = useTimeStore((s) => s.timeState.node);
  const gate = useTimeStore((s) => s.stageGate);
  const pendingEvent = useTimeStore((s) => s.pendingEvent);
  const interruptEvent = useTimeStore((s) => s.interruptEvent);
  const qte = useTimeStore((s) => s.qte);
  const eventOverlay = useTimeStore((s) => s.eventOverlay);
  const graduated = useTimeStore((s) => s.graduated);
  return canAutoSkip(node) && !gate && !pendingEvent && !interruptEvent && !qte && !eventOverlay && !graduated;
};

// 动作集合：组件与调试脚本都走这里，保证「一次点击 -> 一次时间推进」。
// 用 getState() 而非 hook，避免闭包捕获旧 action 造成重复派发。
export const timeActions = {
  /** 动作驱动：按 actionId 找到当前时段的行动，扣掉 duration 分钟并结算。 */
  advanceTime: (actionId: string, duration: number): void =>
    useGameStore.getState().advanceTime(actionId, duration),
  /** 托管当前时段：80% 收益，时间快速流逝到阶段结束；重大事件会暂停并弹 QTE。 */
  autoSkipPhase: (): void => useGameStore.getState().autoSkipPhase(),
  /** 确认阶段结算：点过【确认】才真正推进到下一阶段。 */
  confirmStageSettlement: (): void => useGameStore.getState().confirmStageSettlement(),
  /** 处理强制打断 Modal 的选项。 */
  resolveInterrupt: (index: number): void => useGameStore.getState().resolveInterrupt(index),
  /** 关闭托管遮罩（由 UI 定时调用，不让 store 持有计时器）。 */
  clearAutoSkipMask: (): void => useGameStore.getState().clearAutoSkipMask(),
};

// 具名导出，方便脚本 / 其它模块直接调用
export const advanceTime = timeActions.advanceTime;
export const autoSkipPhase = timeActions.autoSkipPhase;
export const confirmStageSettlement = timeActions.confirmStageSettlement;

// 只读快照：调试 / 冒烟脚本用，避免直接依赖 gameStore 内部字段路径
export const timeSnapshot = () => {
  const s = useGameStore.getState();
  return {
    timeState: s.timeState,
    stats: s.stats as Stats,
    physiology: s.physiology as Physiology,
    stageGate: s.stageGate,
    stageSettlement: s.stageSettlement,
    stageLedger: s.stageLedger,
    autoSkipMask: s.autoSkipMask,
    interruptEvent: s.interruptEvent,
    interruptedTask: s.interruptedTask,
    qte: s.qte,
  };
};
