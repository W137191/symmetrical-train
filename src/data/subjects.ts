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

// ===== 掌握层级（废除百分比，改为 5 级主观标签；文案贴合草稿纸批改语气）=====
export interface MasteryTier {
  key: 'blank' | 'half' | 'rising' | 'master' | 'peak';
  label: string;   // 【一片空白】/【一知半解】/【渐入佳境】/【融会贯通】/【登峰造极】
  desc: string;    // 层级说明（玩家感知，不显数值）
}

// 数值 -> 主观层级映射（知识点 / 答题模板 共用同一套标签体系）
export const MASTERY_TIERS: MasteryTier[] = [
  { key: 'blank',  label: '一片空白', desc: '上课像听天书，题目全错。' },
  { key: 'half',   label: '一知半解', desc: '能听懂老师讲课，但一做题就抓瞎。' },
  { key: 'rising', label: '渐入佳境', desc: '能独立做出中档题，偶尔能搞出压轴题第一步。' },
  { key: 'master', label: '融会贯通', desc: '看到题目就知道考点，能顺畅写出完整步骤。' },
  { key: 'peak',   label: '登峰造极', desc: '闭着眼睛都能做对，甚至可以给同桌讲题。' },
];

// 把 0-100 的掌握度映射到主观层级（不向玩家展示任何数字）
export function tierOf(v: number): MasteryTier {
  if (v >= 90) return MASTERY_TIERS[4];
  if (v >= 68) return MASTERY_TIERS[3];
  if (v >= 46) return MASTERY_TIERS[2];
  if (v >= 24) return MASTERY_TIERS[1];
  return MASTERY_TIERS[0];
}

// ===== 书本磨损度（物理反馈：刷题越多，对应《五三》/教材图标越破）=====
export type WearLevel = 'new' | 'dogeared' | 'noted' | 'tattered';

export const WEAR_TIERS: { level: WearLevel; label: string }[] = [
  { level: 'new',      label: '全新' },
  { level: 'dogeared', label: '书页卷边' },
  { level: 'noted',    label: '布满笔记与红笔批注' },
  { level: 'tattered', label: '快被翻烂了' },
];

// 磨损等级 -> 中文标签（供 UI 直接取用）
export const WEAR_LABEL: Record<WearLevel, string> = {
  new: '全新', dogeared: '书页卷边', noted: '布满笔记与红笔批注', tattered: '快被翻烂了',
};

// 由（知识点+模板）平均掌握度推算书本磨损等级
export function bookWearOf(knowledge: number, template: number): WearLevel {
  const m = (knowledge + template) / 2;
  if (m >= 70) return 'tattered';
  if (m >= 45) return 'noted';
  if (m >= 22) return 'dogeared';
  return 'new';
}

// 灰尘：一个月（30 天）没碰，书本蒙尘（物理磨损之外的"遗忘正在起作用"信号）
export function dustOf(lastStudiedDay: number, day: number): boolean {
  return day - lastStudiedDay >= 30;
}

// ===== 生锈提示：长时间不复习，文字弹出（绝不显示数字）=====
// idleDays = 距上次学习/复习的天数
export function rustText(subjectName: string, idleDays: number): string | null {
  if (idleDays >= 30) {
    return `你翻开${subjectName}必修一，那些公式有些眼熟，但怎么也想不起具体的变形规则。（提示：知识点正在生锈）`;
  }
  if (idleDays >= 14) {
    return `你看着${subjectName}的长难句，大脑一片空白，连蒙带猜只对了 2 个。（提示：模板正在生锈）`;
  }
  if (idleDays >= 7) {
    return `${subjectName}的套路有些眼熟，但细节变得模糊了，做题时手在抖。（提示：刚开始生锈）`;
  }
  return null;
}

// ===== 月考"照妖镜"：把每科真实掌握度在考场压力下重新折算，挑最差的几科让老师狠批 =====
export interface ExamSubjectComment {
  subject: string;
  examMastery: number; // 考场折算后的掌握度（仅内部计算，不展示）
  label: string;       // 折算后对应的主观层级标签
  comment: string;     // 老师发卷点评（用标签，不显数字）
}

// 计算单科考场折算掌握度：基础掌握 - 生锈惩罚（背诵科雪崩更狠）+ 考场状态抖动
export function examSubjectMastery(
  s: SubjectData,
  day: number,
): number {
  const base = s.knowledge * 0.4 + s.template * 0.6;
  const idle = day - s.lastStudiedDay;
  let penalty = 0;
  if (idle >= 7) {
    const rustWeight = s.category === 'rote' ? 1.4 : s.category === 'logic' ? 0.7 : 1.0;
    penalty = Math.min(40, (idle - 7) * rustWeight);
  }
  const jitter = Math.round(Math.random() * 22 - 11); // 考场状态 ±11
  return Math.max(0, Math.min(100, Math.round(base - penalty + jitter)));
}

// 生成月考老师点评（挑折算后最差、且低于"渐入佳境"的科目）
export function examSubjectComments(
  subjects: Record<string, SubjectData>,
  day: number,
): ExamSubjectComment[] {
  const all = Object.values(subjects).map((s) => {
    const examMastery = examSubjectMastery(s, day);
    const tier = tierOf(examMastery);
    let comment: string;
    if (s.category === 'rote') {
      comment = `你这${s.subject}背得不行啊，主观题全是口水话，模板熟练度连【${tier.label}】都没到！`;
    } else if (s.category === 'logic') {
      comment = `你这${s.subject}一上手就卡壳，公式变形全乱套，知识点只到【${tier.label}】！`;
    } else {
      comment = `你这${s.subject}答得磕磕绊绊，模板只到【${tier.label}】。`;
    }
    return { subject: s.subject, examMastery, label: tier.label, comment };
  });
  return all
    .filter((c) => c.examMastery < 46)
    .sort((a, b) => a.examMastery - b.examMastery)
    .slice(0, 3);
}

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
