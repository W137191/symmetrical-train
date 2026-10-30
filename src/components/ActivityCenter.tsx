import { useEffect, useRef } from 'react';
import { useGameStore } from '../store/gameStore';
import { ACTIVITIES, ACTIVITY_CATEGORY_LABEL, ActivityCategory } from '../data/activities';

const CATEGORY_ORDER: ActivityCategory[] = ['official', 'underground', 'event'];

// 隐蔽 QTE 面板：在 windowMs 内点击"隐蔽！"则躲过，否则超时即被抓
function QtePanel({
  qte,
  onResolve,
}: {
  qte: { activityId: string; prompt: string; windowMs: number };
  onResolve: (success: boolean) => void;
}) {
  const timer = useRef<number | null>(null);

  useEffect(() => {
    timer.current = window.setTimeout(() => onResolve(false), qte.windowMs);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [qte, onResolve]);

  const handleHide = () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    onResolve(true);
  };

  return (
    <div className="qte">
      <div className="qte__prompt">{qte.prompt}</div>
      <div className="qte__bar">
        <span className="qte__bar-fill" style={{ animationDuration: `${qte.windowMs}ms` }} />
      </div>
      <button className="qte__btn" onClick={handleHide}>隐蔽！</button>
      <div className="qte__hint">在进度条耗尽前点击</div>
    </div>
  );
}

// 活动中心：官方强制 / 地下自发 / 大型赛事；点击即结算（消耗体力、降压力、影响班级凝聚力）
export function ActivityCenter() {
  const runActivity = useGameStore((s) => s.runActivity);
  const resolveQte = useGameStore((s) => s.resolveQte);
  const cohesion = useGameStore((s) => s.classEco.cohesion);
  const lastActivity = useGameStore((s) => s.lastActivity);
  const qte = useGameStore((s) => s.qte);
  const pendingEvent = useGameStore((s) => s.pendingEvent);

  const locked = !!qte || !!pendingEvent; // QTE 或阻塞事件进行中，禁用其他活动按钮

  return (
    <section className="activity">
      <div className="activity__title">
        活动中心
        <span className="activity__cohesion">班级凝聚力 {cohesion}</span>
      </div>
      {CATEGORY_ORDER.map((cat) => (
        <div className="activity__group" key={cat}>
          <div className="activity__cat">{ACTIVITY_CATEGORY_LABEL[cat]}</div>
          <ul className="activity__list">
            {ACTIVITIES.filter((a) => a.category === cat).map((a) => (
              <li className="activity__item" key={a.id}>
                <button
                  className="activity__btn"
                  onClick={() => runActivity(a.id)}
                  disabled={locked}
                >
                  {a.name}
                  {a.risk ? <span className="activity__risk"> ⚠风险</span> : null}
                </button>
                <span className="activity__desc">{a.desc}</span>
              </li>
            ))}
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
