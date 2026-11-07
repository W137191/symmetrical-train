// 班委权力系统数据（数据驱动）：职务定义 / 权力微操 / 班级突发事件 / 任职邀请
// 所有文案与数值集中在此，逻辑只消费
import type { PendingEvent } from '../store/types';
import { BOOK_DISTRIBUTION_DAY } from './schedule';

// ===== 职务定义 =====
export interface PositionDef {
  id: string;
  name: string;
  desc: string;
  duties: string[]; // 可使用的权力微操 id（对应 DUTIES）
}

export const POSITIONS: PositionDef[] = [
  {
    id: 'monitor',
    name: '班长',
    desc: '班主任的延伸。自习课谁说话、谁没交作业，最后都落在你那张纸上。权力最全，代价也最全。',
    duties: ['record', 'overlook', 'cover', 'strict'],
  },
  {
    id: 'discipline',
    name: '纪律委员',
    desc: '专管自习课纪律。记名字是你的权力，也是你的负担；记与不记，都被人记着。',
    duties: ['record', 'overlook', 'strict'],
  },
  {
    id: 'av',
    name: '电教委员',
    desc: '管多媒体和课件。电脑是你的，鼠标也在你手里——老师没到的那三分钟，放什么由你决定。',
    duties: ['overlook', 'cover'],
  },
  {
    id: 'study',
    name: '学习委员',
    desc: '收作业、催作业、登记缺交。你夹在老师和同学中间，两头都不能得罪。',
    duties: ['record', 'overlook', 'cover'],
  },
];

// ===== 权力微操（任职后可主动使用的一次性动作）=====
export interface DutyDef {
  id: string;
  name: string;
  desc: string;
  discipline: number;   // 班级纪律变化
  teacherTrust: number; // 教师信任变化
  relationAll: number;  // 全体同侪好感变化
  stress?: number;      // 自身压力变化
  focus?: number;       // 自身精力变化
  targeted?: boolean;   // 定向：额外作用于当前关系最好的同侪（死党）
}

export const DUTIES: DutyDef[] = [
  {
    id: 'record',
    name: '记名字',
    desc: '把说话的人名字写在黑板角落。教室里立刻安静了，但一整天都没人再回头看你。',
    discipline: 8, teacherTrust: 6, relationAll: -6, stress: 4,
  },
  {
    id: 'overlook',
    name: '睁一只眼',
    desc: '假装没听见，低头继续写自己的。后排的人察觉了，冲你笑了笑。',
    discipline: -6, teacherTrust: -3, relationAll: 5, stress: -2,
  },
  {
    id: 'cover',
    name: '包庇',
    desc: '把那个名字悄悄擦掉。他知道，你也知道。定向作用于你关系最好的那个人。',
    discipline: -5, teacherTrust: -5, relationAll: 2, stress: -3, targeted: true,
  },
  {
    id: 'strict',
    name: '严法',
    desc: '照实登记，一个名字都不划掉，哪怕那个名字是你的朋友。定向作用于你关系最好的那个人。',
    discipline: 10, teacherTrust: 8, relationAll: -4, stress: 5, targeted: true,
  },
];

// ===== 系统参数 =====
export const COMMITTEE = {
  INCIDENT_CHANCE: 0.12, // 任职期间，每推进一个节点触发班级突发事件的概率
  // 军训期（前 5 天）还没正式编班、没有班主任提名，任职邀请必须等发书日正式开课之后才出现。
  // 引用共享时间线常量，避免开学阶段调整后再次漂移。
  ASSIGN_DAY: BOOK_DISTRIBUTION_DAY,
  TRUST_MIN: 0,
  TRUST_MAX: 100,
};

// ===== 班级突发事件（任职后随机触发；阻塞式，玩家必须表态）=====
export const COMMITTEE_INCIDENTS: PendingEvent[] = [
  {
    id: 'incident-talk',
    title: '自习课 · 后排有人说话',
    desc: '后排传来压低的说话声，两三个人头凑在一起。你听见了，教室里也有几个人在看你——看你怎么处理。',
    options: [
      { label: '记名字', action: 'duty-strict', discipline: 8, teacherTrust: 5, relationAll: -5, stress: 4 },
      { label: '敲桌子提醒一下', discipline: 3, teacherTrust: 1, relationAll: -1, stress: 1 },
      { label: '装没听见', action: 'duty-ignore', discipline: -5, teacherTrust: -3, relationAll: 4, stress: -2 },
    ],
  },
  {
    id: 'incident-copy',
    title: '收作业 · 有人抄了',
    desc: '最上面那本的步骤和同桌的一模一样，连错的地方都一样。他抬起头看了你一眼，没说话。',
    options: [
      { label: '如实登记上报', action: 'duty-strict', discipline: 6, teacherTrust: 7, relationAll: -6, stress: 5 },
      { label: '通融一下，让他补', discipline: -3, teacherTrust: -2, relationAll: 5, stress: -2 },
      { label: '装没看见', action: 'duty-ignore', discipline: -6, teacherTrust: -4, relationAll: 6, stress: -3 },
    ],
  },
  {
    id: 'incident-media',
    title: '电教 · 老师还没来',
    desc: '上课铃响了三分钟，老师还没到。电脑是你的，鼠标也在你手里。前排有人已经开始起哄。',
    options: [
      { label: '偷偷放点别的', stress: -8, cohesion: 3, teacherTrust: -4 },
      { label: '老实等着', focus: 3, stress: 2, teacherTrust: 1 },
    ],
  },
  {
    id: 'incident-homework',
    title: '收作业 · 有人没写完',
    desc: '小组里有人一个字都没动。他把空本子推过来，小声说"帮我拖一节课，下节一定补"。',
    options: [
      { label: '如实登记缺交', action: 'duty-strict', discipline: 7, teacherTrust: 6, relationAll: -5, stress: 4 },
      { label: '帮他拖一节课', action: 'duty-ignore', discipline: -4, teacherTrust: -3, relationAll: 6, stress: -2 },
    ],
  },
];

// ===== 任职邀请（开局后不久触发一次）=====
export const ASSIGN_EVENT: PendingEvent = {
  id: 'committee-assign',
  title: '班委任命',
  desc: '班会课上，班主任扫了一圈教室，说这学期的班委要换一换。他念了几个名字，其中有你。',
  options: [
    { label: '当班长', action: 'pos-monitor', stress: 6 },
    { label: '当纪律委员', action: 'pos-discipline', stress: 4 },
    { label: '当电教委员', action: 'pos-av', stress: 2 },
    { label: '当学习委员', action: 'pos-study', stress: 4 },
    { label: '推掉，专心读书', action: 'pos-none', stress: -3, focus: 5 },
  ],
};

// 按 id 查职务
export function findPosition(id: string | null): PositionDef | null {
  if (!id) return null;
  return POSITIONS.find((p) => p.id === id) ?? null;
}

// 按 id 查权力微操
export function findDuty(id: string): DutyDef | null {
  return DUTIES.find((d) => d.id === id) ?? null;
}

// 取某职务可用的权力微操列表
export function dutiesOf(positionId: string | null): DutyDef[] {
  const pos = findPosition(positionId);
  if (!pos) return [];
  return pos.duties.map((d) => findDuty(d)).filter((d): d is DutyDef => !!d);
}
