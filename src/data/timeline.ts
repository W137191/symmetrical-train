// 时间压迫系统数据层：大考 / 月考倒计时、周历标记、时段课堂称谓、时钟换算。
// 所有文案与数值集中在此，TimeUI 组件只消费数据，不生产文案（数据驱动原则）。

import { TimeNode, type Grade } from '../store/types';
import {
  addMinutes, NODE_DURATION, WEEKDAY_LABELS,
  MILITARY_TRAINING_DAYS, BOOK_DISTRIBUTION_DAY, WORKBOOK_DAY, TESTPAPER_DAY,
  HIGH_ONE_SECOND_START_DAY, TRACK_ASSIGN_DAY,
} from './schedule';
import { GAME_OVER_DAY } from './autopilot';

// ===== 宏观倒计时：黑板上的死亡宣告 =====
// 真实存在的考试只有两种：① 每 10 天的「月考」（gameStore 跨天结算 day % 10 === 0）；
// ② 高三的「高考」（毕业日）。学期末升年级节点不再许诺一场并不存在的「期末考」，
// 故黑板倒计时改为对齐下一次月考 / 高考，避免第 1 天就显示「11 天期末考」这类空头许诺。
export const MONTHLY_EXAM_CYCLE = 10;   // 与 gameStore 跨天月考判定（day % 10 === 0）保持一致
export const EXAM_NEAR_DAYS = 2;        // 距月考 ≤2 天，黑板周围画红圈

export interface CountdownInfo {
  headline: string;      // 「距离下次月考还有」/「距离高考还有」
  days: number;          // 距大考天数（非高三=距下次月考；高三=距高考）
  urgent: boolean;       // 高三高考：字体加粗变红
  monthlyLeft: number;   // 距下次月考天数
  monthlyNear: boolean;  // 是否临近月考（红圈注）
  isMonthlyDay: boolean; // 今天就是月考日
  monthlyNote: string;   // 红圈旁边的手写批注
}

export function examCountdown(day: number, grade: Grade): CountdownInfo {
  const isSenior = grade === '高三';
  const rem = day % MONTHLY_EXAM_CYCLE;
  const monthlyLeft = rem === 0 ? 0 : MONTHLY_EXAM_CYCLE - rem;
  const monthlyNear = monthlyLeft <= EXAM_NEAR_DAYS;
  const monthlyNote =
    monthlyLeft === 0 ? '今天月考'
    : monthlyNear ? `月考只剩 ${monthlyLeft} 天`
    : `每月 ${MONTHLY_EXAM_CYCLE} 号月考`;
  if (isSenior) {
    // 高三：黑板上 looming 的是高考（毕业日），月考仅作为日常红圈提示。
    return {
      headline: '距离高考还有',
      days: Math.max(0, GAME_OVER_DAY - day),
      urgent: true,
      monthlyLeft,
      monthlyNear,
      isMonthlyDay: monthlyLeft === 0,
      monthlyNote,
    };
  }
  // 其他年级：真实存在的考试只有每 10 天的月考；学期末升年级节点不再许诺不存在的「期末考」。
  return {
    headline: '距离下次月考还有',
    days: monthlyLeft,
    urgent: false,
    monthlyLeft,
    monthlyNear,
    isMonthlyDay: monthlyLeft === 0,
    monthlyNote,
  };
}

// ===== 周历 / 手撕日历 =====
export function weekNumber(day: number): number {
  return Math.max(1, Math.ceil(day / 7));
}
export function weekTitle(day: number): string {
  const w = weekNumber(day);
  return w === 1 ? '开学第一周' : `第 ${w} 周`;
}

export type DayMarker = 'before' | 'after' | 'training' | 'distribution' | 'exam' | 'weekend' | 'tracking' | 'normal';

export interface WeekCell {
  day: number;
  weekday: number;
  weekdayLabel: string;
  marker: DayMarker;
  note: string;
  today: boolean;
  past: boolean;
}

function markerOf(d: number, wd: number): { marker: DayMarker; note: string } {
  if (d < 1) return { marker: 'before', note: '未开学' };
  if (d > GAME_OVER_DAY) return { marker: 'after', note: '毕业' };
  if (d <= MILITARY_TRAINING_DAYS) return { marker: 'training', note: '军训' };
  if (d === BOOK_DISTRIBUTION_DAY) return { marker: 'distribution', note: '发书日' };
  if (d === HIGH_ONE_SECOND_START_DAY) return { marker: 'tracking', note: '高一下' };
  if (d === TRACK_ASSIGN_DAY) return { marker: 'tracking', note: '选科分班' };
  if (d === WORKBOOK_DAY) return { marker: 'distribution', note: '发教辅' };
  if (d === TESTPAPER_DAY) return { marker: 'distribution', note: '发卷子' };
  if (d % MONTHLY_EXAM_CYCLE === 0) return { marker: 'exam', note: '月考' };
  if (wd >= 6) return { marker: 'weekend', note: '周末' };
  return { marker: 'normal', note: '' };
}

export function buildWeekCells(day: number, weekday: number): WeekCell[] {
  const start = day - (weekday - 1);
  return Array.from({ length: 7 }, (_, i) => {
    const d = start + i;
    const wd = i + 1;
    const { marker, note } = markerOf(d, wd);
    return {
      day: d,
      weekday: wd,
      weekdayLabel: WEEKDAY_LABELS[i],
      marker,
      note,
      today: d === day,
      past: d < day,
    };
  });
}

// ===== 微观时钟：当前时段称谓 + 下课倒计时 =====
// 用「第几节课」的说法替代「CLASS_AFTERNOON」这类后台味标签，写死在数据里便于随时调整。
export const NODE_PERIOD_NAME: Partial<Record<TimeNode, string>> = {
  [TimeNode.WAKE_UP]: '起床',
  [TimeNode.MORNING_READ]: '早读',
  [TimeNode.FLAG_CEREMONY]: '升旗仪式',
  [TimeNode.MORNING_RUN]: '大课间跑操',
  [TimeNode.RECESS]: '课间十分钟',
  [TimeNode.EYE_EXERCISE]: '眼保健操',
  [TimeNode.CLASS_MORNING]: '上午第二节课',
  [TimeNode.LUNCH]: '午饭时间',
  [TimeNode.NOON_BREAK]: '午休',
  [TimeNode.CLASS_AFTERNOON]: '下午第七节课',
  [TimeNode.SUBJECT_STUDY]: '学科自习',
  [TimeNode.EVENING_EXERCISE]: '晚练小测',
  [TimeNode.EVENING_STUDY]: '晚自习',
  [TimeNode.LIGHTS_OUT]: '熄灯',
  [TimeNode.MILITARY_TRAINING]: '军训操练',
  [TimeNode.DORM_CHAT]: '宿舍夜聊',
  [TimeNode.WEEKEND]: '周末放风',
};

// 时段结束的说法：同一句「距离下课」在熄灯/军训/夜聊时不符合现场
export const NODE_END_NAME: Partial<Record<TimeNode, string>> = {
  [TimeNode.MORNING_READ]: '早读结束',
  [TimeNode.CLASS_MORNING]: '下课',
  [TimeNode.CLASS_AFTERNOON]: '下课',
  [TimeNode.SUBJECT_STUDY]: '下课',
  [TimeNode.EVENING_EXERCISE]: '晚练结束',
  [TimeNode.EVENING_STUDY]: '下晚修',
  [TimeNode.RECESS]: '上课',
  [TimeNode.EYE_EXERCISE]: '上课',
  [TimeNode.MORNING_RUN]: '集合',
  [TimeNode.LUNCH]: '食堂关窗',
  [TimeNode.NOON_BREAK]: '午休结束',
  [TimeNode.MILITARY_TRAINING]: '收操',
  [TimeNode.DORM_CHAT]: '查寝',
  [TimeNode.LIGHTS_OUT]: '熄灯',
  [TimeNode.FLAG_CEREMONY]: '散场',
  [TimeNode.WAKE_UP]: '离开宿舍',
  [TimeNode.WEEKEND]: '收假',
};

export function periodName(node: TimeNode, fallback: string): string {
  return NODE_PERIOD_NAME[node] ?? fallback;
}
export function endName(node: TimeNode): string {
  return NODE_END_NAME[node] ?? '下课';
}

// ===== 时钟换算：把「时段起始时刻 + 已消耗分钟」换算成挂钟当前读数 =====
// gameStore 的 applyAction / doAssignment 只扣 timeLeft、不回写 clock，
// 因此挂钟不能直接用 timeState.clock，必须由剩余时间反推（覆盖所有扣时入口，无需改 store）。
export function clockToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return 0;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}
export function minutesToClock(total: number): string {
  const t = ((Math.round(total) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
export function nodeTotalMinutes(node: TimeNode): number {
  return NODE_DURATION[node] ?? 0;
}
export function displayClock(baseClock: string, node: TimeNode, timeLeft: number): string {
  return addMinutes(baseClock, Math.max(0, nodeTotalMinutes(node) - timeLeft));
}
