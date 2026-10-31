import { useGameStore } from '../store/gameStore';
import { WEEKDAY_LABELS, NODE_DURATION } from '../data/schedule';
import { EVENING_TOTAL } from '../data/assignments';
import { TimeNode } from '../store/types';
import { burnoutLabel } from '../data/darkside';
import { termLabel } from '../data/autopilot';
import { subjectMasteryAvg, tierOf } from '../data/subjects';
import type { Stats, Physiology } from '../store/types';

// 属性条展示顺序与中文标签（文案集中在此，不在逻辑里散落）
const STAT_META: { key: keyof Stats; label: string }[] = [
  { key: 'stamina', label: '体力' },
  { key: 'fatigue', label: '疲劳' },
  { key: 'focus', label: '精力' },
  { key: 'stress', label: '压力' },
];

// 身体限制器：冲动值（越高越危险）/ 胃健康（越低越糟）
const PHYSIO_META: { key: keyof Physiology; label: string }[] = [
  { key: 'impulse', label: '冲动' },
  { key: 'stomach', label: '胃健康' },
  { key: 'burnout', label: '耗竭' },
];

// 顶部状态栏：显示时间、年级/班级/分科、日期与基础属性（红色批改笔状态条）
export function StatusBar() {
  const time = useGameStore((s) => s.timeState);
  const stats = useGameStore((s) => s.stats);
  const profile = useGameStore((s) => s.playerProfile);
  const physiology = useGameStore((s) => s.physiology);
  const performance = useGameStore((s) => s.performance);
  const conduct = useGameStore((s) => s.conduct);
  const subjects = useGameStore((s) => s.subjects);
  const pool = useGameStore((s) => s.assignmentPool);
  const day = useGameStore((s) => s.timeState.day);
  const graduated = useGameStore((s) => s.graduated);

  const subjAvg = subjectMasteryAvg(subjects);
  const subjRusty = Object.values(subjects).filter((s) => day - s.lastStudiedDay >= 7).length;

  // 时间预算条：晚修节点以作业池剩余为权威，其余以时段 timeLeft 为权威
  const inEvening = time.node === TimeNode.EVENING_STUDY;
  const timeLeft = inEvening && pool.active ? Math.max(0, EVENING_TOTAL - pool.clock) : time.timeLeft;
  const timeTotal = inEvening ? EVENING_TOTAL : NODE_DURATION[time.node] ?? 1;
  const timePct = timeTotal > 0 ? Math.max(0, Math.round((timeLeft / timeTotal) * 100)) : 0;

  return (
    <header className="status-bar">
      <div className="status-bar__time">
        <span className="status-bar__day">第 {time.day} 天</span>
        <span className="status-bar__weekday">{WEEKDAY_LABELS[time.weekday - 1]}</span>
        <span className="status-bar__grade">
          {termLabel(profile.grade)} · {profile.classType}{graduated ? ' · 已毕业' : ''}
        </span>
        <span className="status-bar__period">{time.label}</span>
        <span className="status-bar__clock">{time.clock}</span>
      </div>
      <div className="timebar">
        <span className="timebar__label">时段剩余</span>
        <span className="timebar__track">
          <span className={`timebar__fill${timePct <= 25 ? ' timebar__fill--low' : ''}`} style={{ width: `${timePct}%` }} />
        </span>
        <span className="timebar__text">{timeLeft} / {timeTotal} 分钟</span>
      </div>
      <div className="status-bar__stats">
        {STAT_META.map((m) => (
          <div className="stat" key={m.key}>
            <span className="stat__label">{m.label}</span>
            <span className="stat__bar">
              <span className="stat__fill" style={{ width: `${stats[m.key]}%` }} />
            </span>
            <span className="stat__value">{stats[m.key]}</span>
          </div>
        ))}
      </div>
      <div className="status-bar__stats">
        {PHYSIO_META.map((m) => (
          <div className="stat" key={m.key}>
            <span className="stat__label">{m.label}</span>
            <span className="stat__bar">
              <span className="stat__fill" style={{ width: `${physiology[m.key]}%` }} />
            </span>
            <span className="stat__value">{physiology[m.key]}</span>
          </div>
        ))}
      </div>
      <div className="status-bar__academic">
        学业 · 总分 {performance.score} / 750 · 班排 第 {performance.rank} 名
        {' · '}学科均势【{tierOf(subjAvg).label}】
        {subjRusty > 0 ? ` · ⚠ ${subjRusty} 科生锈` : ' · 全科在线'}
      </div>
      <div className="status-bar__conduct">
        操行 · 诚信 {conduct.integrity} · 作弊记录 {conduct.cheatStrikes} 次 · 请假 {conduct.leaveDays} 天
        {' · '}{burnoutLabel(physiology.burnout)}
      </div>
      <div className="status-bar__profile">
        人物卡 · {profile.mbti}
        {profile.hidden && Object.keys(profile.hidden).length > 0 && (
          <span className="status-bar__hidden">
            {Object.entries(profile.hidden).map(([k, v]) => ` · ${k} ${v}`).join('')}
          </span>
        )}
      </div>
    </header>
  );
}
