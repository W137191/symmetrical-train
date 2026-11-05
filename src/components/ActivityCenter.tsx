import { useGameStore } from '../store/gameStore';
import { ACTIVITIES, ACTIVITY_CATEGORY_LABEL, isActivityAvailable, ActivityCategory } from '../data/activities';
import { QtePanel } from './QtePanel';

const CATEGORY_ORDER: ActivityCategory[] = ['official', 'underground', 'event'];

// 活动中心：官方强制 / 地下自发 / 大型赛事。
// 时间轴联动：只有落在 allowedNodes 的时段才可点；其余置灰并显示"为什么不能去"的提示。
export function ActivityCenter() {
  const runActivity = useGameStore((s) => s.runActivity);
  const resolveQte = useGameStore((s) => s.resolveQte);
  const cohesion = useGameStore((s) => s.classEco.cohesion);
  const lastActivity = useGameStore((s) => s.lastActivity);
  const qte = useGameStore((s) => s.qte);
  const pendingEvent = useGameStore((s) => s.pendingEvent);
  const eventOverlay = useGameStore((s) => s.eventOverlay);
  const node = useGameStore((s) => s.timeState.node);
  const nodeLabel = useGameStore((s) => s.timeState.label);

  const locked = !!qte || !!pendingEvent || !!eventOverlay; // QTE / 阻塞事件 / 浮层进行中禁用

  return (
    <section className="activity">
      <div className="activity__title">
        活动中心
        <span className="activity__cohesion">班级凝聚力 {cohesion}</span>
      </div>
      <div className="activity__window">
        当前 {nodeLabel} · 只有这个时段能做的事才是亮的，其余会告诉你为什么去不了。
      </div>
      {CATEGORY_ORDER.map((cat) => (
        <div className="activity__group" key={cat}>
          <div className="activity__cat">{ACTIVITY_CATEGORY_LABEL[cat]}</div>
          <ul className="activity__list">
            {ACTIVITIES.filter((a) => a.category === cat).map((a) => {
              const available = isActivityAvailable(a, node);
              return (
                <li className={`activity__item${available ? '' : ' activity__item--locked'}`} key={a.id}>
                  <button
                    className={`activity__btn${available ? '' : ' activity__btn--locked'}`}
                    onClick={() => runActivity(a.id)}
                    disabled={locked || !available}
                    title={available ? a.desc : a.lockedHint}
                  >
                    {a.name}
                    {a.risk ? <span className="activity__risk"> ⚠风险</span> : null}
                  </button>
                  <span className="activity__desc">{a.desc}</span>
                  {!available && <div className="activity__locked-hint">{a.lockedHint}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {lastActivity && (
        <div className={`activity__last${lastActivity.caught ? ' activity__last--caught' : ''}`}>
          刚刚：{lastActivity.name} — {lastActivity.resultText}
        </div>
      )}
      {qte && <QtePanel qte={qte} onResolve={resolveQte} />}
    </section>
  );
}
