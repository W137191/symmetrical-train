import { useState } from 'react';
import { useGameStore } from '../store/gameStore';
import {
  WAKE_OPTIONS, NOON_OPTIONS, EVENING_OPTIONS, termLabel, GAME_OVER_DAY,
  type WakePlan, type NoonPlan, type EveningPlan,
} from '../data/autopilot';
import { TimeNode } from '../store/types';

// 自动运行被强制中断时的提示文案（其余原因走通用提示）
const PAUSE_TEXT: Record<string, string> = {
  'evening-sprint': '已到达晚练 / 晚修 —— 这是你的高光时刻，请手动操作；完成后可再"开始今天"跑次日。',
  'qte': '突发查寝预警！需要你手动隐蔽，处理完再继续托管。',
};

const WEEK_CN = ['一', '二', '三', '四', '五', '六', '日'];

export function RoutinePanel() {
  const plan = useGameStore((s) => s.currentRoutinePlan);
  const day = useGameStore((s) => s.timeState.day);
  const weekday = useGameStore((s) => s.timeState.weekday);
  const node = useGameStore((s) => s.timeState.node);
  const grade = useGameStore((s) => s.playerProfile.grade);
  const logStream = useGameStore((s) => s.logStream);
  const paused = useGameStore((s) => s.paused);
  const pausedReason = useGameStore((s) => s.pausedReason);
  const graduated = useGameStore((s) => s.graduated);
  const memoir = useGameStore((s) => s.memoir);
  const pendingEvent = useGameStore((s) => s.pendingEvent);
  const qte = useGameStore((s) => s.qte);

  const setRoutinePlan = useGameStore((s) => s.setRoutinePlan);
  const clearRoutinePlan = useGameStore((s) => s.clearRoutinePlan);
  const startDay = useGameStore((s) => s.startDay);
  const skipToEvening = useGameStore((s) => s.skipToEvening);
  const skipToWeekend = useGameStore((s) => s.skipToWeekend);
  const generateMemoir = useGameStore((s) => s.generateMemoir);

  const [wake, setWake] = useState<WakePlan>('wake-0630');
  const [noon, setNoon] = useState<NoonPlan>('dorm');
  const [evening, setEvening] = useState<EveningPlan>('math');

  const blocked = !!pendingEvent || !!qte || graduated;
  const inEveningZone = node === TimeNode.EVENING_EXERCISE || node === TimeNode.EVENING_STUDY;

  // ===== 未设模板：表单 =====
  if (!plan) {
    return (
      <section className="routine">
        <div className="routine__title">时间托管 · 作息模板</div>
        <p className="routine__hint">
          设定本周日常作息，之后普通上课日只需一键托管——系统自动按模板推进、结算体力精力，并生成日志流；
          只有遇到突发 QTE 或晚练 / 晚修冲刺，才会交还给你手动操作。
        </p>
        <div className="routine__form">
          <label className="routine__field">
            <span>早晨</span>
            <select value={wake} onChange={(e) => setWake(e.target.value as WakePlan)}>
              {WAKE_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label} · {o.hint}</option>
              ))}
            </select>
          </label>
          <label className="routine__field">
            <span>午休</span>
            <select value={noon} onChange={(e) => setNoon(e.target.value as NoonPlan)}>
              {NOON_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label} · {o.hint}</option>
              ))}
            </select>
          </label>
          <label className="routine__field">
            <span>晚修</span>
            <select value={evening} onChange={(e) => setEvening(e.target.value as EveningPlan)}>
              {EVENING_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label} · {o.hint}</option>
              ))}
            </select>
          </label>
        </div>
        <button className="btn btn--primary" onClick={() => setRoutinePlan({ wake, noon, evening })}>
          保存并开始托管
        </button>
      </section>
    );
  }

  // ===== 已设模板：运行面板 =====
  const wakeLabel = WAKE_OPTIONS.find((o) => o.id === plan.wake)?.label ?? '';
  const noonLabel = NOON_OPTIONS.find((o) => o.id === plan.noon)?.label ?? '';
  const eveningLabel = EVENING_OPTIONS.find((o) => o.id === plan.evening)?.label ?? '';

  return (
    <section className="routine">
      <div className="routine__title">时间托管 · 运行中</div>
      <div className="routine__progress">
        学段进度 · {termLabel(grade)} · 第 {day} / {GAME_OVER_DAY} 天 · {WEEK_CN[weekday - 1]}
      </div>
      <div className="routine__plan">
        <span className="routine__chip">早 {wakeLabel}</span>
        <span className="routine__chip">午 {noonLabel}</span>
        <span className="routine__chip">晚 {eveningLabel}</span>
      </div>
      <div className="routine__buttons">
        <button className="btn btn--primary" onClick={startDay} disabled={blocked || inEveningZone}>
          开始今天
        </button>
        <button className="btn" onClick={skipToEvening} disabled={blocked}>
          跳到晚修结束
        </button>
        <button className="btn" onClick={skipToWeekend} disabled={blocked}>
          快进到周末
        </button>
        <button className="btn btn--ghost" onClick={clearRoutinePlan}>改模板</button>
      </div>

      {paused && (
        <div className="routine__pause">⏸ {PAUSE_TEXT[pausedReason] ?? `自动运行已暂停（${pausedReason}），请处理后再继续。`}</div>
      )}
      {graduated && !memoir && (
        <button className="btn btn--primary" onClick={generateMemoir}>生成高中回忆录</button>
      )}
      {memoir && (
        <div className="routine__memoir">
          <div className="routine__memoir-title">《高中回忆录》</div>
          {memoir.paragraphs.map((p, i) => (
            <p key={i} className="routine__memoir-p">{p}</p>
          ))}
        </div>
      )}

      <div className="routine__log">
        <div className="routine__log-title">日志流</div>
        <ul className="routine__log-list">
          {logStream.slice(0, 14).map((l, i) => (
            <li key={i} className="routine__log-item">
              <span className="routine__log-day">D{l.day}·{WEEK_CN[l.weekday - 1]}</span>
              <span className="routine__log-text">{l.text}</span>
            </li>
          ))}
          {logStream.length === 0 && (
            <li className="routine__log-item routine__log-empty">尚无记录，点"开始今天"试试。</li>
          )}
        </ul>
      </div>
    </section>
  );
}
