// 遗忘曲线系统数据层（数据驱动）：科目定义、双维度衰减、层级与滞后惩罚文案、学习/复习增益
// 设计原点：任何科目连续 7 天未【学习/复习】，熟练度开始下降；
// 知识点掌握度（逻辑底层）遗忘极慢，答题模板熟练度（死记硬背）遗忘极快（尤以政史英为甚）。

import type { SubjectData } from '../store/types';

export type SubjectCategory = 'logic' | 'rote' | 'mixed';

export interface SubjectDef {
  id: string;            // 科目名（语文 / 数学 / 英语 …）
  category: SubjectCategory;
  knowledgeDecay: number; // 知识点维度慢速衰减系数（每日，超宽限期后乘性）
  templateDecay: number;  // 答题模板维度快速衰减系数（每日，超宽限期后乘性）
  initKnowledge: number;  // 初始知识点掌握度 0-100
  initTemplate: number;   // 初始答题模板熟练度 0-100
}

// 9 门高考科目；rote=背诵主导（遗忘快），logic=逻辑主导（遗忘慢），mixed=兼具
export const SUBJECT_DEFS: SubjectDef[] = [
  { id: '语文', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.050, initKnowledge: 72, initTemplate: 60 },
  { id: '数学', category: 'logic', knowledgeDecay: 0.008, templateDecay: 0.025, initKnowledge: 70, initTemplate: 62 },
  { id: '英语', category: 'rote',  knowledgeDecay: 0.012, templateDecay: 0.090, initKnowledge: 68, initTemplate: 64 },
  { id: '物理', category: 'logic', knowledgeDecay: 0.008, templateDecay: 0.030, initKnowledge: 66, initTemplate: 58 },
  { id: '化学', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.060, initKnowledge: 64, initTemplate: 56 },
  { id: '生物', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.050, initKnowledge: 66, initTemplate: 58 },
  { id: '政治', category: 'rote',  knowledgeDecay: 0.012, templateDecay: 0.090, initKnowledge: 62, initTemplate: 60 },
  { id: '历史', category: 'rote',  knowledgeDecay: 0.012, templateDecay: 0.090, initKnowledge: 64, initTemplate: 62 },
  { id: '地理', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.050, initKnowledge: 63, initTemplate: 57 },
];

export const SUBJECT_NAMES: string[] = SUBJECT_DEFS.map((d) => d.id);

export const SUBJECT_CATEGORY_LABEL: Record<SubjectCategory, string> = {
  logic: '理科逻辑',
  rote: '文科背诵',
  mixed: '文理兼具',
};

// 遗忘宽限期：连续未学满 7 天前，熟练度不衰减（逻辑底层仍在，"捡起来很快"）
export const DECAY_GRACE = 7;

const clampLocal = (v: number, min = 0, max = 100): number => Math.max(min, Math.min(max, v));

// ===== 单科目跨天衰减（每次进入新的一天，对每科调用一次）=====
// 仅当 idle > DECAY_GRACE 时，对知识点（慢）与模板（快，按 decayRate）做乘性衰减一档，
// 逐日累积即形成加速下滑的"雪崩"曲线。
export function decaySubject(s: SubjectData, day: number): SubjectData {
  const idle = day - s.lastStudiedDay;
  if (idle <= DECAY_GRACE) return s;
  return {
    ...s,
    knowledge: clampLocal(s.knowledge * (1 - s.knowledgeDecay)),
    template: clampLocal(s.template * (1 - s.decayRate)),
  };
}

export function scanSubjects(
  subjects: Record<string, SubjectData>,
  day: number,
): Record<string, SubjectData> {
  const out: Record<string, SubjectData> = {};
  for (const k of Object.keys(subjects)) out[k] = decaySubject(subjects[k], day);
  return out;
}

// ===== 掌握层级（UI 压迫感来源；标签贴合草稿纸批改语气）=====
export function subjectTier(s: SubjectData): { label: string; dust: boolean } {
  const t = s.template; // 模板维度主导"手感"观感（背诵科雪崩即体现于此）
  if (t >= 80) return { label: '融会贯通', dust: false };
  if (t >= 55) return { label: '运用自如', dust: false };
  if (t >= 35) return { label: '一知半解', dust: false };
  if (t >= 18) return { label: '生疏', dust: true };
  return { label: '形同虚设', dust: true };
}

// ===== 滞后惩罚：玩家看不到数值，只收到物理/文字反馈（按未学天数阈值触发）=====
export function decayFeedback(idleDays: number): string | null {
  if (idleDays >= 30) return '你感觉这门课像没学过一样。';
  if (idleDays >= 14) return '你看着长难句，大脑一片空白，连蒙带猜只对了 2 个。';
  if (idleDays >= 7) return '单词有些眼熟，但拼写变得模糊了。';
  return null;
}

// 复习补偿提示：生锈科目被复习时，进度条迅速回升（比首次学快约 50%）
export const REVIEW_RECOVER_TEXT = '虽然有些生疏，但曾经的基础还在，你花了 20 分钟就找回了手感，进度条迅速回升。';

// ===== 学习 / 复习增益（数据驱动，不写死在逻辑里）=====
export const STUDY_GAIN = { knowledge: 6, template: 5 };   // 首次学：双维度均衡小幅提升
export const REVIEW_GAIN = { knowledge: 3, template: 8 };   // 复习：模板回升更快（≈首学 1.6 倍），体现"找回手感"

// 学习 / 复习：回写 lastStudiedDay 到当日，并提升对应维度
export function applyStudy(s: SubjectData, mode: 'study' | 'review', day: number): SubjectData {
  const g = mode === 'review' ? REVIEW_GAIN : STUDY_GAIN;
  return {
    ...s,
    knowledge: clampLocal(s.knowledge + g.knowledge),
    template: clampLocal(s.template + g.template),
    lastStudiedDay: day,
  };
}

// 不可变地标记某科目被学习 / 复习（供作业系统写/复习动作复用）
export function markStudied(
  subjects: Record<string, SubjectData>,
  subjectId: string,
  mode: 'study' | 'review',
  day: number,
): Record<string, SubjectData> {
  const s = subjects[subjectId];
  if (!s) return subjects;
  return { ...subjects, [subjectId]: applyStudy(s, mode, day) };
}

// 取模板维度最生锈的真实科目（复习任务优先针对它，让"复习"语义落到实处）
export function mostDecayedSubject(subjects: Record<string, SubjectData>): string | null {
  let best: string | null = null;
  let bestT = Infinity;
  for (const k of Object.keys(subjects)) {
    if (subjects[k].template < bestT) { bestT = subjects[k].template; best = k; }
  }
  return best;
}

// 学科平均有效掌握度（知识 0.4 + 模板 0.6），用于月考折分，使遗忘真正拖累成绩
export function subjectMasteryAvg(subjects: Record<string, SubjectData>): number {
  const vals = Object.values(subjects);
  if (vals.length === 0) return 60;
  const sum = vals.reduce((a, s) => a + (s.knowledge * 0.4 + s.template * 0.6), 0);
  return Math.round(sum / vals.length);
}

// 依据科目定义构造初始掌握度表（lastStudiedDay=0 表示开局前尚未触碰）
export function buildInitialSubjects(): Record<string, SubjectData> {
  const out: Record<string, SubjectData> = {};
  for (const d of SUBJECT_DEFS) {
    out[d.id] = {
      subject: d.id,
      category: d.category,
      knowledge: d.initKnowledge,
      template: d.initTemplate,
      lastStudiedDay: 0,
      decayRate: d.templateDecay,
      knowledgeDecay: d.knowledgeDecay,
    };
  }
  return out;
}
