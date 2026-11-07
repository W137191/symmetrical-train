import { useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { timeActions, useCanAutoSkip } from '../store/timeStore';
import {
  WAKE_OPTIONS, NOON_OPTIONS, EVENING_OPTIONS, termLabel, GAME_OVER_DAY,
  type WakePlan, type NoonPlan, type EveningPlan,
} from '../data/autopilot';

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
  const label = useGameStore((s) => s.timeState.label);
  const grade = useGameStore((s) => s.playerProfile.grade);
  const logStream = useGameStore((s) => s.logStream);
  const paused = useGameStore((s) => s.paused);
  const pausedReason = useGameStore((s) => s.pausedReason);
  const graduated = useGameStore((s) => s.graduated);
  const memoir = useGameStore((s) => s.memoir);
  const pendingEvent = useGameStore((s) => s.pendingEvent);
  const qte = useGameStore((s) => s.qte);

  const stageGate = useGameStore((s) => s.stageGate);
  const stageSettlement = useGameStore((s) => s.stageSettlement);
  const interruptEvent = useGameStore((s) => s.interruptEvent);
  const setRoutinePlan = useGameStore((s) => s.setRoutinePlan);
  const clearRoutinePlan = useGameStore((s) => s.clearRoutinePlan);
  const generateMemoir = useGameStore((s) => s.generateMemoir);
  const canAutoSkip = useCanAutoSkip();

  const [wake, setWake] = useState<WakePlan>('wake-0630');
  const [noon, setNoon] = useState<NoonPlan>('dorm');
  const [evening, setEvening] = useState<EveningPlan>('math');

  const blocked = !!pendingEvent || !!qte || graduated
    || stageGate || !!stageSettlement || !!interruptEvent;

  // ===== 未设模板：表单 =====
  if (!plan) {
    return (
      <section className="routine">
        <div className="routine__title">时间托管 · 作息模板</div>
        <p className="routine__hint">
          设定本周作息模板后，可在底部操作栏对【无风险的时段】点「托管当前时段」：按 80% 结算基础收益，
          时间快速流逝到阶段结束。时间不会自然流逝，也不会一键跳到下节课；遇到阶段边界会强制弹出结算面板，
          遇到点名 / 查岗等重大事件会立刻暂停并弹 QTE。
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
        学段进度 · {termLabel(grade)} · 第 {day} / {GAME_OVER_DAY} 天 · 周{WEEK_CN[weekday - 1]} · 当前：{label}
      </div>
      <div className="routine__plan">
        <span className="routine__chip">早 {wakeLabel}</span>
        <span className="routine__chip">午 {noonLabel}</span>
        <span className="routine__chip">晚 {eveningLabel}</span>
      </div>
      <div className="routine__buttons">
        <button
          className="btn btn--primary"
          onClick={() => timeActions.autoSkipPhase()}
          disabled={blocked || !canAutoSkip}
        >
          ⏩ 托管当前时段
        </button>
        <button className="btn btn--ghost" onClick={clearRoutinePlan}>改模板</button>
      </div>
      <div className="routine__action-note">
        已废除「开始今天 / 跳到晚修结束 / 快进到周末」等一键跳：时间只会因行动而流逝。
        托管只对无风险时段开放，按 80% 结算基础收益；遇到点名 / 查岗会立刻暂停并强制弹 QTE。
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
