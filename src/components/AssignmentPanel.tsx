import { useGameStore } from '../store/gameStore';
import { TimeNode } from '../store/types';
import { EVENING_TOTAL, BLOCK_LABELS, BLOCK_EFF } from '../data/assignments';

const TYPE_LABEL: Record<string, string> = { forced: '强制', self: '自发', review: '复习' };
const STATUS_LABEL: Record<string, string> = {
  pending: '待写', done: '完成', copied: '已抄', slacked: '糊弄', skipped: '空着',
};

export function AssignmentPanel() {
  const node = useGameStore((s) => s.timeState.node);
  const day = useGameStore((s) => s.timeState.day);
  const pool = useGameStore((s) => s.assignmentPool);
  const enterEvening = useGameStore((s) => s.enterEvening);
  const doAssignment = useGameStore((s) => s.doAssignment);
  const resolveAssignmentEvent = useGameStore((s) => s.resolveAssignmentEvent);
  const settleEvening = useGameStore((s) => s.settleEvening);

  // 仅晚修节点显示
  if (node !== TimeNode.EVENING_STUDY) return null;

  // 已结束（交作业 / 时间耗尽）：展示继续按钮
  if (!pool.active && pool.generatedDay === day) {
    return (
      <section className="assign">
        <div className="assign__title">晚修 · 作业冲刺</div>
        <p className="assign__hint">当晚作业已结算。次日早读 / 第一节课，课代表收作业，老师会批改。</p>
        <button className="btn btn--primary" onClick={settleEvening}>
          继续（进入熄灯）
        </button>
      </section>
    );
  }

  // 尚未进入：提供入口
  if (!pool.active) {
    return (
      <section className="assign">
        <div className="assign__title">晚修 · 作业冲刺</div>
        <p className="assign__hint">
          晚练结束，进入晚修（19:10-22:20）。系统会按今日课表生成【今日作业】——强制作业明早收，
          外加你自购的练习册与复习任务。把有限的三节晚修分配给不同科目的"死磕 / 妥协 / 抄 / 糊弄"。
        </p>
        <button className="btn btn--primary" onClick={enterEvening}>进入晚修作业冲刺</button>
      </section>
    );
  }

  // 进行中
  const remaining = Math.max(0, EVENING_TOTAL - pool.clock);
  const eff = BLOCK_EFF[pool.block - 1];
  const eventActive = !!pool.event;

  return (
    <section className="assign">
      <div className="assign__title">晚修 · 作业冲刺（进行中）</div>
      <div className="assign__block">
        <span className={`assign__chip assign__chip--b${pool.block}`}>{BLOCK_LABELS[pool.block - 1]}</span>
        <span className="assign__chip">效率 {Math.round(eff * 100)}%</span>
        <span className="assign__chip">剩余 {remaining} 分钟</span>
        <span className="assign__chip">熟练度 {pool.mastery}</span>
      </div>

      {pool.deathline && (
        <div className="assign__deathline">⏰ 死线狂暴！只剩 {remaining} 分钟，还有强制作业没写完 —— 考虑抄死党或糊弄交差。</div>
      )}

      <ul className="assign__list">
        {pool.tasks.map((t) => {
          const pct = Math.min(100, Math.round((t.done / t.total) * 100));
          const noTime = remaining <= 2;
          const done = t.status === 'done' || t.status === 'copied' || t.status === 'slacked';
          const disabled = eventActive || noTime || done;
          return (
            <li key={t.id} className="assign__item">
              <div className="assign__item-head">
                <span className="assign__subject">{t.subject}</span>
                <span className="assign__name">{t.name}</span>
                <span className={`assign__tag assign__tag--${t.type}`}>{TYPE_LABEL[t.type]}</span>
                {t.deadline === 'next-morning' && <span className="assign__tag assign__tag--dl">明早收</span>}
                <span className="assign__status">{STATUS_LABEL[t.status] ?? t.status}</span>
              </div>
              <div className="assign__bar">
                <span className="assign__bar-fill" style={{ width: `${pct}%` }} />
                <span className="assign__bar-text">{Math.round(t.done)}/{t.total} 分钟</span>
              </div>
              <div className="assign__actions">
                <button className="btn btn--xs" disabled={disabled} onClick={() => doAssignment('work', t.id)}>写</button>
                <button className="btn btn--xs btn--ghost" disabled={disabled} onClick={() => doAssignment('slack', t.id)}>糊弄</button>
                <button className="btn btn--xs btn--ghost" disabled={disabled} onClick={() => doAssignment('copy', t.id)}>抄</button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="assign__global">
        <button className="btn btn--xs" disabled={eventActive || remaining <= 2} onClick={() => doAssignment('rest')}>趴一会回神</button>
        <button className="btn btn--xs btn--primary" disabled={eventActive} onClick={settleEvening}>交作业结算</button>
      </div>

      {eventActive && (
        <div className="assign__event">
          <div className="assign__event-title">{pool.event!.title}</div>
          <div className="assign__event-desc">{pool.event!.desc}</div>
          <div className="assign__event-options">
            {pool.event!.options.map((opt, i) => (
              <button key={opt.label} className="btn btn--event" onClick={() => resolveAssignmentEvent(i)}>
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
