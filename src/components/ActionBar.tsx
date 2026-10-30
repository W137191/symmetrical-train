import { useGameStore } from '../store/gameStore';
import { NODE_ACTIONS } from '../data/actions';

// 底部操作栏：若有阻塞事件（选科 / 胃病 / 物理暴击），显示其选项并占据操作栏；
// 否则按当前 timeState 节点动态渲染行为按钮（点击即消耗时间）。
export function ActionBar() {
  const node = useGameStore((s) => s.timeState.node);
  const applyAction = useGameStore((s) => s.applyAction);
  const resolveEvent = useGameStore((s) => s.resolveEvent);
  const reset = useGameStore((s) => s.reset);
  const pendingEvent = useGameStore((s) => s.pendingEvent);

  // 阻塞事件：占据整个操作栏，玩家必须做选择
  if (pendingEvent) {
    return (
      <footer className="action-bar">
        <div className="event">
          <div className="event__title">{pendingEvent.title}</div>
          <div className="event__desc">{pendingEvent.desc}</div>
          <div className="action-bar__options">
            {pendingEvent.options.map((opt, i) => (
              <button key={opt.label} className="btn btn--event" onClick={() => resolveEvent(i)}>
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </footer>
    );
  }

  const options = NODE_ACTIONS[node] ?? [];
  return (
    <footer className="action-bar">
      <div className="action-bar__options">
        {options.map((opt) => (
          <button key={opt.id} className="btn" onClick={() => applyAction(opt)}>
            {opt.label}
          </button>
        ))}
      </div>
      <button className="btn btn--ghost" onClick={() => reset()}>
        重置
      </button>
    </footer>
  );
}
