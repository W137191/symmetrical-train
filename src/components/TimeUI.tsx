// 时间压迫系统：拟物化挂钟 + 黑板死亡宣告 + 手撕周历 + 剩余时间进度条 + 时间流逝遮罩。
// 所有文案 / 数值来自 data/timeline.ts 与 data/schedule.ts，组件只负责渲染与动画。
import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { TimeNode } from '../store/types';
import { WEEKDAY_LABELS } from '../data/schedule';
import { EVENING_TOTAL } from '../data/assignments';
import {
  examCountdown, weekTitle, buildWeekCells, periodName, endName,
  clockToMinutes, minutesToClock, displayClock, nodeTotalMinutes,
} from '../data/timeline';

// ===== 时间流逝检测：监听 timeLeft 减少，覆盖所有扣时入口（行为 / 作业 / 课间 / 空间 / 学习）=====
// 不改 store、不拦点击：任何把时段预算扣掉的动作都会让挂钟快转并弹出沙漏遮罩。
export interface TimeFlow {
  active: boolean;
  id: number;
  from: string;
  to: string;
  minutes: number;
}
const FLOW_MS = 950;

export function useTimeFlow(): TimeFlow {
  const day = useGameStore((s) => s.timeState.day);
  const node = useGameStore((s) => s.timeState.node);
  const baseClock = useGameStore((s) => s.timeState.clock);
  const timeLeft = useGameStore((s) => s.timeState.timeLeft);
  const prev = useRef<{ day: number; node: TimeNode; base: string; left: number } | null>(null);
  const seq = useRef(0);
  const [flow, setFlow] = useState<TimeFlow>({ active: false, id: 0, from: '', to: '', minutes: 0 });

  useEffect(() => {
    const cur = { day, node, base: baseClock, left: timeLeft };
    const p = prev.current;
    prev.current = cur;
    // 只在「同一天、同一时段、同一时段起始时刻」且预算减少时判定为一次耗时行动；
    // 跨节点 / 跨天属于时段切换，不算流逝，避免误触发。
    if (!p || p.day !== day || p.node !== node || p.base !== baseClock) return;
    const spent = p.left - timeLeft;
    if (spent <= 0 || spent > 240) return;
    seq.current += 1;
    setFlow({
      active: true,
      id: seq.current,
      from: displayClock(baseClock, node, p.left),
      to: displayClock(baseClock, node, timeLeft),
      minutes: spent,
    });
    const t = setTimeout(() => setFlow((f) => ({ ...f, active: false })), FLOW_MS);
    return () => clearTimeout(t);
  }, [day, node, baseClock, timeLeft]);

  return flow;
}

// ===== 一、微观时钟：教室挂钟（CSS 表盘 + 三根指针 + 走动的秒针）=====
function ClockFace({ clock, spinning, fast = false }: { clock: string; spinning: boolean; fast?: boolean }) {
  const mins = clockToMinutes(clock);
  const hour = (mins % 720) / 60;
  const minute = mins % 60;
  const hourDeg = hour * 30 + minute * 0.5;
  const minDeg = minute * 6;
  return (
    <div
      className={`clock-face${spinning ? ' clock-face--spin' : ''}${fast ? ' clock-face--fast' : ''}`}
      aria-label={`挂钟 ${clock}`}
    >
      <div className="clock-face__glass" aria-hidden />
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className={`clock-face__tick${i % 3 === 0 ? ' clock-face__tick--major' : ''}`}
          style={{ transform: `rotate(${i * 30}deg)` }}
          aria-hidden
        />
      ))}
      <span className="clock-face__num clock-face__num--12">12</span>
      <span className="clock-face__num clock-face__num--3">3</span>
      <span className="clock-face__num clock-face__num--6">6</span>
      <span className="clock-face__num clock-face__num--9">9</span>
      <span className="clock-face__hand clock-face__hand--hour" style={{ transform: `rotate(${hourDeg}deg)` }} aria-hidden />
      <span className="clock-face__hand clock-face__hand--minute" style={{ transform: `rotate(${minDeg}deg)` }} aria-hidden />
      <span className="clock-face__hand clock-face__hand--second" aria-hidden />
      <span className="clock-face__pin" aria-hidden />
      <span className="clock-face__brand">校时钟</span>
    </div>
  );
}

export function ClassroomClock({ flow }: { flow: TimeFlow }) {
  const time = useGameStore((s) => s.timeState);
  const timeFx = useGameStore((s) => s.timeFx);
  const fast = timeFx.fastForward; // 托管期间指针持续快转，不只是行动瞬间的一次跳字
  const realClock = displayClock(time.clock, time.node, time.timeLeft);
  // 行动流逝期间用插值时钟逐帧跳字，让指针快转而不是瞬间跳到新时刻
  const [tick, setTick] = useState<string | null>(null);

  useEffect(() => {
    if (!flow.active) { setTick(null); return; }
    const fromM = clockToMinutes(flow.from);
    let toM = clockToMinutes(flow.to);
    if (toM < fromM) toM += 1440; // 跨午夜
    const frames = 20;
    let i = 0;
    const timer = setInterval(() => {
      i += 1;
      setTick(minutesToClock(fromM + (toM - fromM) * Math.min(1, i / frames)));
      if (i >= frames) { clearInterval(timer); setTick(null); }
    }, FLOW_MS / frames);
    return () => clearInterval(timer);
  }, [flow.id, flow.active, flow.from, flow.to]);

  const shown = tick ?? realClock;
  const [hh, mm] = shown.split(':');

  return (
    <div className="clock-unit">
      <ClockFace clock={shown} spinning={flow.active || fast} fast={fast} />
      <div className="clock-unit__right">
        <div className={`clock-digital${fast ? ' clock-digital--fast' : ''}`} aria-label={`电子表 ${shown}`}>
          <span className="clock-digital__hh">{hh}</span>
          <span className="clock-digital__colon">:</span>
          <span className="clock-digital__mm">{mm}</span>
          <span className="clock-digital__mark">{fast ? '⏩ 时间飞逝' : 'PM · 走时中'}</span>
        </div>
        <div className="clock-note">
          <span className="clock-note__current">当前：{periodName(time.node, time.label)}</span>
          <span className="clock-note__left">
            距离{endName(time.node)}还有 <b>{time.timeLeft}</b> 分钟
          </span>
        </div>
      </div>
    </div>
  );
}

// ===== 二、宏观倒计时：黑板上的粉笔字死亡宣告 =====
export function BlackboardCountdown() {
  const day = useGameStore((s) => s.timeState.day);
  const weekday = useGameStore((s) => s.timeState.weekday);
  const grade = useGameStore((s) => s.playerProfile.grade);
  const c = examCountdown(day, grade);
  return (
    <section className={`blackboard${c.urgent ? ' blackboard--urgent' : ''}${c.monthlyNear ? ' blackboard--near' : ''}`}>
      <div className="blackboard__line">
        <span className="blackboard__headline">{c.headline}</span>
        <span className="blackboard__days">{c.days}</span>
        <span className="blackboard__unit">天</span>
      </div>
      {c.monthlyNote && <div className="blackboard__scribble">{c.monthlyNote}</div>}
      {c.monthlyNear && <div className="blackboard__circle" aria-hidden />}
      <div className="blackboard__corner">第 {day} 天 · {WEEKDAY_LABELS[weekday - 1]}</div>
      <div className="blackboard__tray" aria-hidden />
    </section>
  );
}

// ===== 四、周历：可展开的手撕日历 / 周计划表 =====
export function WeekCalendar() {
  const day = useGameStore((s) => s.timeState.day);
  const weekday = useGameStore((s) => s.timeState.weekday);
  const [open, setOpen] = useState(false);
  const cells = buildWeekCells(day, weekday);
  return (
    <div className={`calendar${open ? ' calendar--open' : ''}`}>
      <button className="calendar__toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="calendar__week">{weekTitle(day)}</span>
        <span className="calendar__today">第 {day} 天 · {WEEKDAY_LABELS[weekday - 1]}</span>
        <span className="calendar__tear">{open ? '收起 ▲' : '撕开周历 ▼'}</span>
      </button>
      {open && (
        <div className="calendar__pages">
          {cells.map((c) => (
            <div
              key={c.day}
              className={`calendar__page calendar__page--${c.marker}${c.today ? ' is-today' : ''}${c.past ? ' is-past' : ''}`}
              title={c.note}
            >
              <span className="calendar__page-wd">{c.weekdayLabel}</span>
              <span className="calendar__page-day">
                {c.marker === 'before' || c.marker === 'after' ? '—' : c.day}
              </span>
              <span className="calendar__page-note">{c.note}</span>
              {c.today && <span className="calendar__page-pin" aria-hidden />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ===== 三、剩余时间进度条（底部操作栏上方）=====
export function TimeProgressBar() {
  const time = useGameStore((s) => s.timeState);
  const pool = useGameStore((s) => s.assignmentPool);
  const inEvening = time.node === TimeNode.EVENING_STUDY;
  const total = inEvening ? EVENING_TOTAL : nodeTotalMinutes(time.node);
  const left = inEvening && pool.active ? Math.max(0, EVENING_TOTAL - pool.clock) : time.timeLeft;
  const pct = total > 0 ? Math.max(0, Math.min(100, (left / total) * 100)) : 0;
  const danger = pct <= 20;
  return (
    <div className={`time-progress${danger ? ' time-progress--danger' : ''}`}>
      <div className="time-progress__head">
        <span className="time-progress__label">{periodName(time.node, time.label)} · 本节剩余</span>
        <span className="time-progress__num">{left} / {total} 分钟</span>
        {danger && <span className="time-progress__warn">⚠ 即将{endName(time.node)}</span>}
      </div>
      <div className="time-progress__track">
        <div className="time-progress__fill" style={{ width: `${pct}%` }} />
        <div className="time-progress__limit" aria-hidden />
      </div>
    </div>
  );
}

// ===== 三、行动流逝遮罩：屏幕中央沙漏 + 「时间正在流逝……」=====
export function TimeFlowOverlay({ flow }: { flow: TimeFlow }) {
  if (!flow.active) return null;
  return (
    <div className="time-flow" role="status" aria-live="polite">
      <div className="time-flow__card">
        <svg className="time-flow__glass" viewBox="0 0 48 64" aria-hidden>
          <path d="M8 5 H40 M8 59 H40" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <path d="M11 6 L24 30 L11 58 M37 6 L24 30 L37 58" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M14 9 H34 L24 28 Z" fill="currentColor" opacity="0.55" />
          <path d="M24 56 L16 40 H32 Z" fill="currentColor" opacity="0.35" />
          <path d="M24 30 V47" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 3" />
        </svg>
        <div className="time-flow__text">时间正在流逝……</div>
        <div className="time-flow__cost">−{flow.minutes} 分钟</div>
        <div className="time-flow__clock">{flow.from} → {flow.to}</div>
      </div>
    </div>
  );
}
