import { TimeNode, Grade, ClassType } from '../store/types';

// 日程表条目（数据驱动：文案与时刻集中在此，逻辑只消费）
export interface ScheduleEntry {
  node: TimeNode;
  clock: string;
  label: string;
}

const e = (node: TimeNode, clock: string, label: string): ScheduleEntry => ({ node, clock, label });

// 平日基础日程：随年级"温水煮青蛙"式收紧
const SCHOOL: Record<Grade, ScheduleEntry[]> = {
  // 高一：07:20 早读，无暗规则；晚修 2 节，双休（国庆后转周六补课，详见校历时间线）
  '高一上': [
    e(TimeNode.MORNING_READ, '07:20', '早读'),
    e(TimeNode.CLASS_MORNING, '08:00', '上午·5节'),
    e(TimeNode.LUNCH, '12:00', '午餐'),
    e(TimeNode.NOON_BREAK, '12:50', '午休'),
    e(TimeNode.CLASS_AFTERNOON, '14:20', '下午·3节'),
    e(TimeNode.EVENING_STUDY, '19:00', '晚修·2节'),
    e(TimeNode.LIGHTS_OUT, '21:30', '熄灯'),
  ],
  '高一下': [
    e(TimeNode.MORNING_READ, '07:20', '早读'),
    e(TimeNode.CLASS_MORNING, '08:00', '上午·5节'),
    e(TimeNode.LUNCH, '12:00', '午餐'),
    e(TimeNode.NOON_BREAK, '12:50', '午休'),
    e(TimeNode.CLASS_AFTERNOON, '14:20', '下午·3节'),
    e(TimeNode.SUBJECT_STUDY, '16:45', '学科自习'),
    e(TimeNode.EVENING_STUDY, '19:00', '晚修·3节'),
    e(TimeNode.LIGHTS_OUT, '22:20', '熄灯'),
  ],
  // 高二：重点班早读私下提前至 07:00（暗规则）
  '高二': [
    e(TimeNode.MORNING_READ, '07:20', '早读'),
    e(TimeNode.CLASS_MORNING, '08:00', '上午·5节'),
    e(TimeNode.LUNCH, '12:00', '午餐'),
    e(TimeNode.NOON_BREAK, '12:50', '午休'),
    e(TimeNode.CLASS_AFTERNOON, '14:20', '下午·3节'),
    e(TimeNode.SUBJECT_STUDY, '16:45', '学科自习'),
    e(TimeNode.EVENING_STUDY, '19:00', '晚修·3节'),
    e(TimeNode.LIGHTS_OUT, '22:20', '熄灯'),
  ],
  // 高三：06:40 早读，18:30 晚练，晚修拖堂，22:50 熄灯（地狱完全体）
  '高三': [
    e(TimeNode.WAKE_UP, '06:20', '起床'),
    e(TimeNode.MORNING_READ, '06:40', '早读(要求到班)'),
    e(TimeNode.CLASS_MORNING, '07:50', '上午·5节'),
    e(TimeNode.LUNCH, '12:00', '午餐'),
    e(TimeNode.NOON_BREAK, '12:50', '午休'),
    e(TimeNode.CLASS_AFTERNOON, '14:20', '下午·3节'),
    e(TimeNode.SUBJECT_STUDY, '16:45', '学科自习'),
    e(TimeNode.EVENING_EXERCISE, '18:30', '晚练·小测'),
    e(TimeNode.EVENING_STUDY, '19:00', '晚修·3节'),
    e(TimeNode.LIGHTS_OUT, '22:50', '熄灯'),
  ],
};

// 周六补课日程（高一下起，平行班也跑，强度随班级类型略降）
const SATURDAY: ScheduleEntry[] = [
  e(TimeNode.MORNING_READ, '07:20', '早读(补课)'),
  e(TimeNode.CLASS_MORNING, '08:00', '上午·4节'),
  e(TimeNode.LUNCH, '12:00', '午餐'),
  e(TimeNode.NOON_BREAK, '12:50', '午休'),
  e(TimeNode.CLASS_AFTERNOON, '14:20', '下午·2节'),
  e(TimeNode.LIGHTS_OUT, '17:15', '放学'),
];

const WEEKEND_ENTRY: ScheduleEntry = e(TimeNode.WEEKEND, '--:--', '周末放风');

// 阶级分化 / 暗规则：仅高二重点班早读私下提前至 07:00；高三已在基础表定为 06:40；高一无暗规则
function applyClassPressure(base: ScheduleEntry[], classType: ClassType, grade: Grade): ScheduleEntry[] {
  if (grade === '高二' && classType === '重点班') {
    return base.map((entry) =>
      entry.node === TimeNode.MORNING_READ ? { ...entry, clock: '07:00' } : entry,
    );
  }
  return base;
}

// 注入活动节点：升旗（仅周一）、大课间（每日）、常规课间（早读后 / 午休后）、眼保健操（大课间后）
function injectActivities(base: ScheduleEntry[], weekday: number): ScheduleEntry[] {
  const out: ScheduleEntry[] = [];
  for (const entry of base) {
    out.push(entry);
    if (entry.node === TimeNode.MORNING_READ) {
      // 常规课间（10 分钟）：早读结束即进入
      out.push(e(TimeNode.RECESS, addMinutes(entry.clock, NODE_DURATION[TimeNode.MORNING_READ]), '课间'));
      if (weekday === 1) {
        out.push(e(TimeNode.FLAG_CEREMONY, '07:30', '升旗仪式'));
      }
    }
    if (entry.node === TimeNode.CLASS_MORNING) {
      out.push(e(TimeNode.MORNING_RUN, '09:20', '大课间'));
    }
    if (entry.node === TimeNode.MORNING_RUN) {
      // 眼保健操（5 分钟）：大课间结束后广播响起
      out.push(e(TimeNode.EYE_EXERCISE, addMinutes(entry.clock, NODE_DURATION[TimeNode.MORNING_RUN]), '眼保健操'));
    }
    if (entry.node === TimeNode.NOON_BREAK) {
      // 常规课间（10 分钟）：午休结束、下午课前
      out.push(e(TimeNode.RECESS, addMinutes(entry.clock, NODE_DURATION[TimeNode.NOON_BREAK]), '课间'));
    }
  }
  return out;
}

// 取得某天（年级 + 班级类型 + 周几）的完整日程——动态膨胀的核心
export function getDaySchedule(grade: Grade, classType: ClassType, weekday: number): ScheduleEntry[] {
  if (weekday === 7) return [WEEKEND_ENTRY];                 // 周日放风（不注入活动）
  let base: ScheduleEntry[];
  if (weekday === 6) {
    if (grade === '高一上') return [WEEKEND_ENTRY];           // 高一上双休（国庆前单休 / 国庆后周六补课为后续校历阶段细化）
    base = applyClassPressure(SATURDAY, classType, grade);    // 高一下起周六补课
  } else {
    base = applyClassPressure(SCHOOL[grade] ?? SCHOOL['高一上'], classType, grade);
  }
  return injectActivities(base, weekday);
}

export const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

// ===== 时间预算：每个时段的总可分配分钟数（硬核时间管理的核心数值，集中在此）=====
// 一节课约 40 分钟；早读 20 分钟；晚修三节合计 170 分钟（与作业池 EVENING_TOTAL 对齐）。
export const NODE_DURATION: Record<TimeNode, number> = {
  [TimeNode.WAKE_UP]: 20,
  [TimeNode.MORNING_READ]: 20,
  [TimeNode.CLASS_MORNING]: 40,
  [TimeNode.FLAG_CEREMONY]: 10,
  [TimeNode.MORNING_RUN]: 15,        // 大课间（15 分钟行动点博弈）
  [TimeNode.RECESS]: 10,             // 常规课间（10 分钟行动点博弈）
  [TimeNode.EYE_EXERCISE]: 5,        // 眼保健操（5 分钟三选一）
  [TimeNode.LUNCH]: 30,
  [TimeNode.NOON_BREAK]: 40,
  [TimeNode.CLASS_AFTERNOON]: 40,
  [TimeNode.SUBJECT_STUDY]: 45,
  [TimeNode.EVENING_EXERCISE]: 40,
  [TimeNode.EVENING_STUDY]: 170, // 三节晚修合计，与作业池 EVENING_TOTAL 对齐
  [TimeNode.LIGHTS_OUT]: 20,
  [TimeNode.WEEKEND]: 120,
};

// 在 "HH:MM" 时刻上累加分钟，返回新的 "HH:MM"（用于文字事件流的时间戳推算）
export function addMinutes(hhmm: string, mins: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  let total = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + mins;
  if (total < 0) total = 0;
  const h = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// 年级随天数推进（简化校历：每 10 天升一级，驱动日程膨胀与分科触发）
export function gradeFromDay(day: number): Grade {
  if (day <= 10) return '高一上';
  if (day <= 20) return '高一下';
  if (day <= 30) return '高二';
  return '高三';
}
