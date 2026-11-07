import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useGameStore } from '../store/gameStore';
import { timeActions, useCanAutoSkip, useTimeDebuffs } from '../store/timeStore';
import { NODE_ACTIONS, WAIT_OUT_ACTION, type ActionOption } from '../data/actions';
import { TimeNode } from '../store/types';
import { isRecessPoolNode, isEyeNode } from '../data/recess';

// 点击后按钮置灰锁定的时长（毫秒）：挡住双击 / 连点，也挡住 React 重渲染期间的二次派发。
const ACTION_LOCK_MS = 2000;

// 底部操作栏：若有阻塞事件（选科 / 胃病 / 物理暴击 / 班主任约谈），显示其选项并占据操作栏；
// 晚修节点由"作业面板"接管；其余按当前 timeState 节点动态渲染行为按钮（点击即消耗时间）。
//
// 事件分发约定（修复「连洗两次脸」）：
// ① 每次点击只调用一次 store action；useRef 同步锁 + disabled + 2 秒锁定三重防连点。
// ② 阻塞事件 / 浮层 / QTE / 毕业期间按钮一律禁用。
// ③ 已执行过的行动从列表移除；起床这类分阶段时段会刷新成下一阶段选项。
// ④ 「撑到铃响」兜底把剩余时间一次坐完并推进时段，避免行动唯一性把玩家卡死。
export function ActionBar() {
  const node = useGameStore((s) => s.timeState.node);
  const timeLeft = useGameStore((s) => s.timeState.timeLeft);
  const usedActionIds = useGameStore((s) => s.usedActionIds);
  const resolveEvent = useGameStore((s) => s.resolveEvent);
  const reset = useGameStore((s) => s.reset);
  const pendingEvent = useGameStore((s) => s.pendingEvent);
  const eventOverlay = useGameStore((s) => s.eventOverlay);
  const qte = useGameStore((s) => s.qte);
  const graduated = useGameStore((s) => s.graduated);
  // 动作驱动时间引擎：阶段结算锁 / 强制打断 / 托管遮罩期间，常规行动一律冻结。
  const stageGate = useGameStore((s) => s.stageGate);
  const stageSettlement = useGameStore((s) => s.stageSettlement);
  const interruptEvent = useGameStore((s) => s.interruptEvent);
  const autoSkipMask = useGameStore((s) => s.autoSkipMask);
  const canAutoSkip = useCanAutoSkip();
  const debuffs = useTimeDebuffs();

  // 同步锁：不等 React 下一次渲染，同一帧里的第二次点击当场被丢弃。
  // 这个 ref 也是「页面加载时自动执行」的防线 —— 组件里没有任何 useEffect 调用行动，
  // 唯一的定时器只在用户真实点击后创建，且卸载时清理。
  const lockRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const [locked, setLocked] = useState(false);

  // 依赖数组为空：只在卸载时清理定时器，重渲染绝不重复执行，更不会触发任何行动。
  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    lockRef.current = false;
  }, []);

  const blocked = locked || !!pendingEvent || !!eventOverlay || !!qte || graduated
    || stageGate || !!stageSettlement || !!interruptEvent || !!autoSkipMask;

  // 唯一派发口：一次点击 -> 一次 run() -> 一次 Zustand set。
  // duringEvent=true 用于【阻塞事件自身的选项按钮】：此时 pendingEvent / eventOverlay 本来就存在，
  // 不能拿 blocked 去拦它，否则玩家永远无法选科 / 处理事件（只允许锁定态与毕业态拦截）。
  const fire = (run: () => void, duringEvent = false) => {
    const gate = duringEvent ? (locked || graduated) : blocked;
    if (lockRef.current || gate) return;
    lockRef.current = true;
    setLocked(true);
    run();
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      lockRef.current = false;
      setLocked(false);
      timerRef.current = null;
    }, ACTION_LOCK_MS);
  };

  const onClickButton = (e: MouseEvent<HTMLButtonElement>, run: () => void, duringEvent = false) => {
    // 阻止冒泡：按钮不嵌套，但显式 stopPropagation 可避免未来外层容器挂 onClick 时重复派发。
    e.preventDefault();
    e.stopPropagation();
    fire(run, duringEvent);
  };

  // 阻塞事件：占据整个操作栏，玩家必须做选择（同样受唯一派发口保护）
  if (pendingEvent) {
    return (
      <footer className="action-bar">
        <div className="event">
          <div className="event__title">{pendingEvent.title}</div>
          <div className="event__desc">{pendingEvent.desc}</div>
          <div className="action-bar__options">
            {pendingEvent.options.map((opt, i) => (
              <button
                key={opt.label}
                className="btn btn--event"
                disabled={locked}
                onClick={(e) => onClickButton(e, () => resolveEvent(i), true)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </footer>
    );
  }

  const options = NODE_ACTIONS[node] ?? [];

  // 课间 / 眼保健操节点：由【课间倒计时面板】接管，操作栏只给提示
  if (isRecessPoolNode(node) || isEyeNode(node)) {
    return (
      <footer className="action-bar">
        <div className="action-bar__hint">课间行动中 —— 请在弹出的「课间倒计时面板」里勾选组合、安排这十分钟。</div>
      </footer>
    );
  }

  // 晚修节点：作业冲刺由作业面板接管，操作栏只给提示
  if (node === TimeNode.EVENING_STUDY) {
    return (
      <footer className="action-bar">
        <div className="action-bar__hint">晚修作业冲刺进行中 —— 请在上方「作业面板」安排任务、死磕或抄作业。</div>
      </footer>
    );
  }

  // 阶段化按钮：只有配了 stage > 0 的时段（起床）会随已用行动刷新到下一阶段。
  // 其余时段维持「每个行动本时段各用一次」，不做阶段跳转。
  const hasStages = options.some((o) => (o.stage ?? 0) > 0);
  const stage = hasStages && usedActionIds.length > 0 ? 1 : 0;
  const visible = options.filter(
    (o) => (hasStages ? (o.stage ?? 0) === stage : true) && !usedActionIds.includes(o.id),
  );
  // 兜底行动同样受「动作驱动」约束：一次最多熬 10 分钟，绝不一键坐完整个时段跳到下节课。
  const waitMinutes = Math.max(1, Math.min(10, Math.round(timeLeft)));
  const waitOut: ActionOption = {
    ...WAIT_OUT_ACTION,
    duration: waitMinutes,
    label: `熬过 ${waitMinutes} 分钟`,
  };
  const note = stageGate
    ? '（阶段结算未确认，时间已锁死）'
    : interruptEvent
      ? '（突发打断未处理，时间已暂停）'
      : locked
        ? '（按钮锁定中，2 秒后刷新）'
        : hasStages && stage > 0
          ? '（这一阶段已经过去，按钮换成下一阶段）'
          : '';

  return (
    <footer className="action-bar">
      <div className="action-bar__options">
        {visible.map((opt) => (
          <button
            key={opt.id}
            className="btn"
            disabled={blocked}
            onClick={(e) => onClickButton(e, () => timeActions.advanceTime(opt.id, opt.duration ?? 0))}
          >
            {opt.label}
          </button>
        ))}
        {node !== TimeNode.MILITARY_TRAINING && (
          <button
            className="btn btn--wait"
            disabled={blocked}
            onClick={(e) => onClickButton(e, () => timeActions.advanceTime(waitOut.id, waitMinutes))}
          >
            {waitOut.label}
          </button>
        )}
        {canAutoSkip && (
          <button
            className="btn btn--autoskip"
            disabled={blocked}
            onClick={(e) => onClickButton(e, () => timeActions.autoSkipPhase())}
          >
            ⏩ 托管当前时段
          </button>
        )}
      </div>
      {debuffs.length > 0 && (
        <div className="action-bar__debuff">⚠ 生理惩罚：{debuffs.join('　/　')}</div>
      )}
      {note && <span className="action-bar__note">{note}</span>}
      <button className="btn btn--ghost" onClick={() => reset()}>
        重置
      </button>
    </footer>
  );
}
