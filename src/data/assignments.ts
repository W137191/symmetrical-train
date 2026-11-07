// 作业处理与任务分配系统数据层（数据驱动）：晚修三节精力切片、作业生成、卡题 / 抄作业事件、批改结算
import type { AssignmentTask, AssignmentEvent, SubjectData } from '../store/types';
import { mostDecayedSubject } from './subjects';
import { WORKBOOK_DAY, TESTPAPER_DAY, MILITARY_TRAINING_DAYS } from './schedule';
import { SELF_BOUGHT_BOOKS } from './desk';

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

// ===== 作业生成模板（按发放时间线解锁，绝不让《五三》在教辅下发前出现）=====
interface TaskTemplate { subject: string; name: string; total: number; }
// 发书日 ~ 教辅下发前：只有课本例题与基础作业本
const FORCED_POOL_EARLY: TaskTemplate[] = [
  { subject: '数学', name: '数学课本例题（写在作业本上）', total: 30 },
  { subject: '物理', name: '物理课本课后习题', total: 25 },
  { subject: '英语', name: '英语单词抄写', total: 20 },
  { subject: '语文', name: '语文练字/默写', total: 15 },
  { subject: '政治', name: '政治课本划重点', total: 15 },
  { subject: '化学', name: '化学方程式抄记', total: 20 },
];
// 教辅下发后（第 3-4 周起）：出现《导学案》/ 配套练习册
const FORCED_POOL: TaskTemplate[] = [
  { subject: '数学', name: '数学《导学案》', total: 30 },
  { subject: '物理', name: '物理配套练习册', total: 25 },
  { subject: '英语', name: '英语阅读+完形', total: 20 },
  { subject: '语文', name: '语文练字/默写', total: 15 },
  { subject: '政治', name: '政治背诵提纲', total: 15 },
  { subject: '化学', name: '化学选择题专练', total: 20 },
];
// 自发任务：没买过教辅时只能整理笔记 / 抄单词。
// 《五三》《必刷题》等品牌教辅是【学生自购】的，学校不发——因此对应任务由
// SELF_BOUGHT_BOOKS 中"已购买"的条目动态生成，没买就绝不会冒出来（见 generateAssignments）。
const SELF_POOL_EARLY: TaskTemplate[] = [
  { subject: '数学', name: '整理课堂笔记', total: 35 },
  { subject: '英语', name: '抄背单词表', total: 25 },
  { subject: '物理', name: '重抄一遍课堂例题', total: 30 },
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

// 生成今日作业：3-4 条强制作业 + 1 条自发任务 + 1 条复习任务
// subjects：复习任务指向当前最生锈的真实科目；
// ownedWorkbooks：已【自购】的教辅 id —— 只有买过的《五三》《必刷题》才会产生自发刷题任务。
export function generateAssignments(
  day: number, cash: number, subjects?: Record<string, SubjectData>,
  ownedWorkbooks: string[] = [],
): AssignmentTask[] {
  const workbooksIssued = day >= WORKBOOK_DAY;   // 第 3-4 周起学校才发统一征订资料
  const testpapersIssued = day >= TESTPAPER_DAY; // 第 5-6 周起才有单元卷
  const forced = shuffle(workbooksIssued ? FORCED_POOL : FORCED_POOL_EARLY)
    .slice(0, 3 + (Math.random() < 0.5 ? 1 : 0));
  const tasks: AssignmentTask[] = forced.map((t, i) => ({
    id: `${day}_f${i}`, subject: t.subject, type: 'forced', name: t.name,
    total: t.total, done: 0, deadline: 'next-morning', status: 'pending',
  }));
  // 自购教辅对应的刷题任务（数据驱动，不会凭空冒出没买过的书）。
  // 注意：自购不受"学校统一征订日"(WORKBOOK_DAY)限制 —— 自己买的书，买回来当晚就能刷；
  // 但军训期封闭在校、还没发书，任何品牌教辅都不该出现在作业池里。
  const ownedTasks: TaskTemplate[] = day > MILITARY_TRAINING_DAYS
    ? SELF_BOUGHT_BOOKS
        .filter((b) => ownedWorkbooks.includes(b.id))
        .map((b) => ({ subject: b.subject, name: b.taskName, total: b.workMinutes }))
    : [];
  // 买过教辅就一定要刷（书都买了）；否则只有零花钱宽裕时才随手整理笔记
  if (ownedTasks.length > 0 || (cash >= 25 && Math.random() < 0.7)) {
    const s = pick(ownedTasks.length > 0 ? ownedTasks : SELF_POOL_EARLY);
    tasks.push({
      id: `${day}_s0`, subject: s.subject, type: 'self', name: s.name,
      total: s.total, done: 0, deadline: 'none', status: 'pending',
    });
  }
  const reviewSubject = (subjects && mostDecayedSubject(subjects)) || '复习';
  const reviewName = testpapersIssued
    ? `重做${reviewSubject}单元测试卷（对抗遗忘）`
    : reviewSubject === '复习' ? '翻看旧课本（对抗遗忘）' : `翻看${reviewSubject}旧课本（对抗遗忘）`;
  tasks.push({
    id: `${day}_r0`, subject: reviewSubject, type: 'review',
    name: reviewName,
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
