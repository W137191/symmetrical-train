// 作业处理与任务分配系统数据层（数据驱动）：晚修三节精力切片、作业生成、卡题 / 抄作业事件、批改结算
import type { AssignmentTask, AssignmentEvent, SubjectData } from '../store/types';
import { mostDecayedSubject } from './subjects';

// ===== 晚修三节精力切片（19:10 - 22:20，共 170 分钟可用）=====
export const EVENING_TOTAL = 170;                 // 晚修可用总分钟
export const BLOCK_BOUNDARIES = [50, 110, 170];    // 节次边界（累计分钟）
export const BLOCK_EFF: [number, number, number] = [1.0, 0.8, 0.5]; // 各节学习效率
export const BLOCK_FATIGUE_MULT: [number, number, number] = [1.0, 1.2, 1.5]; // 各节疲劳倍率
export const BLOCK_LABELS = [
  '第一节 · 黄金期 (19:10-20:00)',
  '第二节 · 疲劳期 (20:10-21:10)',
  '第三节 · 濒死期 (21:20-22:20)',
];

// 当前节次（按已用分钟）
export function blockOf(clock: number): 1 | 2 | 3 {
  if (clock < BLOCK_BOUNDARIES[0]) return 1;
  if (clock < BLOCK_BOUNDARIES[1]) return 2;
  return 3;
}

// ===== 各晚修动作的基础耗时（分钟）=====
export const ASSIGN_COST: Record<string, number> = {
  work: 15,   // 认真写
  slack: 5,   // 糊弄学
  copy: 8,    // 借死党抄
  review: 12, // 复习旧课本
  rest: 10,   // 趴一会回神
};

// ===== 作业生成模板 =====
interface TaskTemplate { subject: string; name: string; total: number; }
const FORCED_POOL: TaskTemplate[] = [
  { subject: '数学', name: '数学《导学案》', total: 30 },
  { subject: '物理', name: '物理配套练习册', total: 25 },
  { subject: '英语', name: '英语阅读+完形', total: 20 },
  { subject: '语文', name: '语文练字/默写', total: 15 },
  { subject: '政治', name: '政治背诵提纲', total: 15 },
  { subject: '化学', name: '化学选择题专练', total: 20 },
];
const SELF_POOL: TaskTemplate[] = [
  { subject: '数学', name: '《五三》压轴', total: 35 },
  { subject: '英语', name: '《必刷题》阅读', total: 25 },
  { subject: '物理', name: '《必刷题》大题', total: 30 },
];

// 硬核科目：做这些极易触发"卡题"事件
export const HARD_SUBJECTS = new Set(['数学', '物理', '化学']);
export const STUCK_CHANCE = 0.35;          // 硬核科目认真写时触发卡题的概率
export const STUCK_FIGHT_SUCCESS = 0.6;    // 死磕成功概率
export const STUCK_FIGHT_GAIN = 30;        // 死磕成功额外进度（分钟当量）
export const COPY_DETECT = 0.3;            // 抄作业被老师发现的概率

function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 生成今日作业：3-4 条强制作业 +（现金够则）1 条自发任务 + 1 条复习任务
// subjects 传入时，复习任务会指向当前最生锈的真实科目，让"复习"切实对抗遗忘
export function generateAssignments(
  day: number, cash: number, subjects?: Record<string, SubjectData>,
): AssignmentTask[] {
  const forced = shuffle(FORCED_POOL).slice(0, 3 + (Math.random() < 0.5 ? 1 : 0));
  const tasks: AssignmentTask[] = forced.map((t, i) => ({
    id: `${day}_f${i}`, subject: t.subject, type: 'forced', name: t.name,
    total: t.total, done: 0, deadline: 'next-morning', status: 'pending',
  }));
  if (cash >= 25 && Math.random() < 0.7) {
    const s = pick(SELF_POOL);
    tasks.push({
      id: `${day}_s0`, subject: s.subject, type: 'self', name: s.name,
      total: s.total, done:0, deadline: 'none', status: 'pending',
    });
  }
  const reviewSubject = (subjects && mostDecayedSubject(subjects)) || '复习';
  tasks.push({
    id: `${day}_r0`, subject: reviewSubject, type: 'review',
    name: reviewSubject === '复习' ? '翻看旧课本（对抗遗忘）' : `翻看${reviewSubject}旧课本（对抗遗忘）`,
    total: 15, done: 0, deadline: 'none', status: 'pending',
  });
  return tasks;
}

// ===== 晚修内事件 =====
// 卡题：死磕 vs 跳过
export const STUCK_EVENT: AssignmentEvent = {
  id: 'assign-stuck',
  title: '卡题了',
  desc: '一道解析几何卡住了。草稿纸画满，步骤却走不通。离下课还有时间，但每多耗一分钟，后面的作业就少一分钟。',
  options: [
    { label: '死磕到底（耗时+20分钟）', action: 'stuck-fight', clock: 20, stress: -8, mastery: 5 },
    { label: '标记空着，明天问同学', action: 'stuck-skip' },
  ],
};

// 抄作业被发现（两人一起被罚）
export const COPY_CAUGHT_EVENT: AssignmentEvent = {
  id: 'assign-copy',
  title: '抄作业被抓',
  desc: '老师的手突然按在你和死党的作业本上——错题顺序、涂改痕迹一模一样。办公室的灯还亮着。',
  options: [
    { label: '一起挨训，下次分开放', action: 'copy-caught', stress: 12, focus: -3, mastery: -2 },
  ],
};

// 次日晨收：班主任约谈 / 罚站（全局阻塞事件，交给日常事件机制呈现）
export const MEETING_EVENT = {
  id: 'assign-meeting',
  title: '班主任约谈',
  desc: '课代表收作业时，你的几样没写完。班主任把你叫到走廊："昨晚晚修干嘛去了？站这儿补，放学前交。"',
  options: [
    { label: '老实补写，挨批', stress: 6, focus: -2 },
    { label: '辩解说忘了带', stress: 10, focus: -4 },
  ],
};

// ===== 批改结算（次日晨收后由 store 调用）=====
// 返回数值增量与是否需要"约谈"事件，逻辑只产出数据，不写死文案。
export interface GradeResult {
  stressDelta: number;
  focusDelta: number;
  teacherTrustDelta: number;
  needsMeeting: boolean;
  praised: boolean;
  incomplete: string[]; // 未完成强制作业名称
  gossip: string | null;
}

export function gradeAssignmentSummary(tasks: AssignmentTask[]): GradeResult {
  const forced = tasks.filter((t) => t.type === 'forced');
  let stress = 0;
  let focus = 0;
  let trust = 0;
  let praised = true;
  const incomplete: string[] = [];
  for (const t of forced) {
    const finished = t.status === 'done' || (t.done >= t.total);
    if (t.status === 'slacked') { stress += 2; praised = false; }
    else if (t.status === 'copied') { praised = false; }
    else if (!finished) { stress += 8; praised = false; incomplete.push(t.name); }
  }
  const anySelfDone = tasks.some((t) => t.type === 'self' && (t.status === 'done' || t.done >= t.total));
  let gossip: string | null = null;
  if (incomplete.length > 0) {
    stress += 8;
    gossip = '听说有人昨晚作业没写完，今早被叫去走廊补。';
  } else if (praised && forced.length > 0) {
    stress -= 5; focus += 3; trust += 2;
    gossip = anySelfDone ? '作业全对还额外刷题的那位，被老师点名表扬。' : '作业工整全对的同学，老师课上提了一嘴。';
  }
  return {
    stressDelta: stress, focusDelta: focus, teacherTrustDelta: trust,
    needsMeeting: incomplete.length > 0, praised, incomplete, gossip,
  };
}
