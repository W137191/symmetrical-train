import { useGameStore, weekdayLabel } from '../store/gameStore';
import {
  MILITARY_TRAINING_DAYS, BOOK_DISTRIBUTION_DAY, WORKBOOK_DAY,
  HIGH_ONE_SECOND_START_DAY, TRACK_ASSIGN_DAY,
} from '../data/schedule';
import { saveGame, clearSave, readSaveMeta } from '../store/saveLoad';
import type { SaveMeta } from '../store/saveLoad';
import { useState } from 'react';
import { burnoutLabel } from '../data/darkside';
import { termLabel } from '../data/autopilot';
import { subjectMasteryAvg, tierOf } from '../data/subjects';
import type { Stats, Physiology } from '../store/types';
import type { TimeFlow } from './TimeUI';
import { ClassroomClock, WeekCalendar } from './TimeUI';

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

// 7 条状态合成一行网格，避免两行堆叠
const ALL_STATS = [...STAT_META, ...PHYSIO_META];

// 顶部状态栏：左拟物化挂钟 + 右周历，下方是基础属性与信息行。
// 旧的纯文字「第 N 天 / 周几 / 时段 / 时钟」与 timebar 已废除，改由 TimeUI 承载。
export function StatusBar({ flow }: { flow: TimeFlow }) {
  const stats = useGameStore((s) => s.stats);
  const profile = useGameStore((s) => s.playerProfile);
  const physiology = useGameStore((s) => s.physiology);
  const performance = useGameStore((s) => s.performance);
  const conduct = useGameStore((s) => s.conduct);
  const subjects = useGameStore((s) => s.subjects);
  const day = useGameStore((s) => s.timeState.day);
  const graduated = useGameStore((s) => s.graduated);

  // 存档控件：手动保存 / 新游戏 / 展示上次存档（自动存档持续在后台进行）
  const [saveFlash, setSaveFlash] = useState<string | null>(null);
  const [saveMeta, setSaveMeta] = useState<SaveMeta | null>(() => readSaveMeta());

  const handleSave = (): void => {
    const ok = saveGame();
    if (ok) {
      const m = readSaveMeta();
      setSaveMeta(m);
      setSaveFlash(`已保存 · 第 ${m?.day ?? '-'} 天`);
    } else {
      setSaveFlash('尚未开局，无需保存');
    }
    window.setTimeout(() => setSaveFlash(null), 2000);
  };

  const handleNewGame = (): void => {
    if (!window.confirm('确定要开始新游戏吗？当前进度存档将被清除，且无法恢复。')) return;
    clearSave();
    setSaveMeta(null);
    setSaveFlash(null);
    useGameStore.getState().reset();
  };

  const subjAvg = subjectMasteryAvg(subjects);
  const subjRusty = Object.values(subjects).filter((s) => day - s.lastStudiedDay >= 7).length;

  // 开学阶段标签：军训期 / 发书日 / 前两周 / 发教辅 / 发单元卷，替代"开学即上课"的旧观感
  let phase = '';
  if (day <= MILITARY_TRAINING_DAYS) phase = `军训期 · 第 ${day} 天`;
  else if (day === BOOK_DISTRIBUTION_DAY) phase = '发书日';
  else if (day < WORKBOOK_DAY) phase = day >= HIGH_ONE_SECOND_START_DAY ? '高一下 · 底子已铺开' : '开学前两周';
  else if (day < TRACK_ASSIGN_DAY) phase = '发教辅 · 第 3-4 周';
  else if (day === TRACK_ASSIGN_DAY) phase = `选科分班 · ${profile.track === '未分科' ? '待定' : profile.track}`;
  else phase = `${profile.track === '未分科' ? '待分班' : profile.track} · 一轮复习`;

  return (
    <header className="status-bar">
      <div className="status-bar__top">
        <div className="status-bar__clockbox">
          <ClassroomClock flow={flow} />
        </div>
        <div className="status-bar__side">
          <div className="status-bar__meta">
            <span className="status-bar__meta-grade">
              {termLabel(profile.grade)} · {profile.classType}{graduated ? ' · 已毕业' : ''}
            </span>
            {phase && <span className="status-bar__phase">{phase}</span>}
          </div>
          <WeekCalendar />
          <div className="status-bar__save">
            <button className="status-bar__btn" onClick={handleSave} type="button">保存进度</button>
            <button className="status-bar__btn status-bar__btn--danger" onClick={handleNewGame} type="button">新游戏</button>
            <span className="status-bar__saveinfo">
              {saveMeta
                ? `上次存档 · 第 ${saveMeta.day} 天 · 周${weekdayLabel(saveMeta.weekday)} · 自动存档开启`
                : '自动存档已开启（开局后持续保存）'}
            </span>
            {saveFlash && <span className="status-bar__flash">{saveFlash}</span>}
          </div>
        </div>
      </div>
      <div className="status-bar__stats">
        {ALL_STATS.map((m) => {
          const value = m.key in stats ? stats[m.key as keyof Stats] : physiology[m.key as keyof Physiology];
          return (
            <div className="stat" key={m.key}>
              <span className="stat__label">{m.label}</span>
              <span className="stat__bar">
                <span className="stat__fill" style={{ width: `${value}%` }} />
              </span>
              <span className="stat__value">{value}</span>
            </div>
          );
        })}
      </div>
      <div className="status-bar__info">
        <span>学业 · 总分 {performance.score} / 750 · 班排 第 {performance.rank} 名 · 学科均势【{tierOf(subjAvg).label}】{subjRusty > 0 ? ` · ⚠ ${subjRusty} 科生锈` : ' · 全科在线'}</span>
        <span>操行 · 诚信 {conduct.integrity} · 作弊 {conduct.cheatStrikes} 次 · 请假 {conduct.leaveDays} 天 · {burnoutLabel(physiology.burnout)}</span>
        <span>人物卡 · {profile.mbti}{profile.hidden && Object.keys(profile.hidden).length > 0 && (<span className="status-bar__hidden">{Object.entries(profile.hidden).map(([k, v]) => ` · ${k} ${v}`).join('')}</span>)}</span>
      </div>
    </header>
  );
}
