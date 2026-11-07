// ===== 强制打断 Modal（Interrupt System）=====
// 长耗时行动被班主任 / 后门查岗 / 点名 / 走神截断时，强制盖住整屏要玩家处理。
// 不许点外部关闭、不许被快进吞掉：处理完之后未完成的任务留在 interruptedTask 里，
// 下次再做要额外花「找回手感」的分钟数。
import { useTimeStore, timeActions } from '../store/timeStore';
import { INTERRUPT_EVENTS } from '../data/timeEngine';

export function InterruptModal() {
  const ev = useTimeStore((s) => s.interruptEvent);
  const task = useTimeStore((s) => s.interruptedTask);
  if (!ev) return null;
  const def = INTERRUPT_EVENTS.find((d) => d.id === ev.id);

  return (
    <div className="interrupt" role="dialog" aria-modal="true" aria-label="强制打断">
      <div className="interrupt__card">
        <div className="interrupt__tag">{def?.tag ?? '强制打断'}</div>
        <div className="interrupt__title">{ev.title}</div>
        <p className="interrupt__desc">{ev.desc}</p>

        {def?.qte && (
          <div className="interrupt__timer">
            <span className="interrupt__timer-dot" aria-hidden />
            限时反应 · {def.qte.prompt}
            <span className="interrupt__timer-bar" style={{ animationDuration: `${def.qte.windowMs}ms` }} aria-hidden />
          </div>
        )}

        {task && (
          <div className="interrupt__task">
            <div className="interrupt__task-label">进度被冻结</div>
            「{task.label}」还差 <b>{task.remainingMinutes}</b> 分钟；下次再做要多花
            <b> {task.resumePenalty} 分钟</b> 找回手感。
          </div>
        )}

        <div className="interrupt__options">
          {ev.options.map((opt, i) => (
            <button key={opt.label} className="btn interrupt__opt" onClick={() => timeActions.resolveInterrupt(i)}>
              {opt.label}
            </button>
          ))}
        </div>
        <div className="interrupt__hint">这件事必须处理完，时间才会继续走。</div>
      </div>
    </div>
  );
}
