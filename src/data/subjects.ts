// 遗忘曲线系统数据层（数据驱动）：科目定义、双维度衰减、层级与滞后惩罚文案、学习/复习增益
// 设计原点：任何科目连续 7 天未【学习/复习】，熟练度开始下降；
// 知识点掌握度（逻辑底层）遗忘极慢，答题模板熟练度（死记硬背）遗忘极快（尤以政史英为甚）。

import type { SubjectData, SubjectProgress, ProgressStage, Track } from '../store/types';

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
// 【仅适用于高一新生开局】的初始值：基于初中基础生成，上限锁在【略有耳闻】/【一知半解】——
// 生物/政治（高中才开）=一片空白；语数英历（初中基础但高中不同）=略有耳闻；物化地=一知半解。
// 注意：这个"低起点"只在开局生效一次；分班后必须走 inheritSubjectsAtTracking 继承高一成果，绝不重新套用本表。
export const SUBJECT_DEFS: SubjectDef[] = [
  { id: '语文', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.050, initKnowledge: 26, initTemplate: 20 },
  { id: '数学', category: 'logic', knowledgeDecay: 0.008, templateDecay: 0.025, initKnowledge: 26, initTemplate: 20 },
  { id: '英语', category: 'rote',  knowledgeDecay: 0.012, templateDecay: 0.090, initKnowledge: 26, initTemplate: 20 },
  { id: '物理', category: 'logic', knowledgeDecay: 0.008, templateDecay: 0.030, initKnowledge: 44, initTemplate: 36 },
  { id: '化学', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.060, initKnowledge: 44, initTemplate: 36 },
  { id: '生物', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.050, initKnowledge: 8,  initTemplate: 4 },
  { id: '政治', category: 'rote',  knowledgeDecay: 0.012, templateDecay: 0.090, initKnowledge: 8,  initTemplate: 4 },
  { id: '历史', category: 'rote',  knowledgeDecay: 0.012, templateDecay: 0.090, initKnowledge: 26, initTemplate: 20 },
  { id: '地理', category: 'mixed', knowledgeDecay: 0.010, templateDecay: 0.050, initKnowledge: 44, initTemplate: 36 },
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
// 阶段成长曲线会改写衰减速率：选科主攻维持手感、非选科（合格考维持）遗忘明显放缓。
export function decaySubject(s: SubjectData, day: number, progress?: SubjectProgress): SubjectData {
  const idle = day - s.lastStudiedDay;
  if (idle <= DECAY_GRACE) return s;
  const dm = progress?.decayMultiplier ?? 1;
  return {
    ...s,
    knowledge: clampLocal(s.knowledge * (1 - s.knowledgeDecay * dm)),
    template: clampLocal(s.template * (1 - s.decayRate * dm)),
  };
}

export function scanSubjects(
  subjects: Record<string, SubjectData>,
  day: number,
  progress?: Record<string, SubjectProgress>,
): Record<string, SubjectData> {
  const out: Record<string, SubjectData> = {};
  for (const k of Object.keys(subjects)) out[k] = decaySubject(subjects[k], day, progress?.[k]);
  return out;
}

// ===== 掌握层级（废除百分比，改为 6 级主观标签；文案贴合草稿纸批改语气）=====
export interface MasteryTier {
  key: 'blank' | 'heard' | 'half' | 'rising' | 'master' | 'peak';
  label: string;   // 【一片空白】/【略有耳闻】/【一知半解】/【渐入佳境】/【融会贯通】/【登峰造极】
  desc: string;    // 层级说明（玩家感知，不显数值）
}

// 数值 -> 主观层级映射（知识点 / 答题模板 共用同一套标签体系）
export const MASTERY_TIERS: MasteryTier[] = [
  { key: 'blank',  label: '一片空白', desc: '完全没学过，上课像听天书，题目全错。' },
  { key: 'heard',  label: '略有耳闻', desc: '初中沾过一点边，但高中内容完全是另一回事。' },
  { key: 'half',   label: '一知半解', desc: '勉强能看懂第一章，一做题就抓瞎。' },
  { key: 'rising', label: '渐入佳境', desc: '能独立做出中档题，偶尔能搞出压轴题第一步。' },
  { key: 'master', label: '融会贯通', desc: '看到题目就知道考点，能顺畅写出完整步骤。' },
  { key: 'peak',   label: '登峰造极', desc: '闭着眼睛都能做对，甚至可以给同桌讲题。' },
];

// 把 0-100 的掌握度映射到主观层级（不向玩家展示任何数字）
export function tierOf(v: number): MasteryTier {
  if (v >= 90) return MASTERY_TIERS[5];
  if (v >= 68) return MASTERY_TIERS[4];
  if (v >= 46) return MASTERY_TIERS[3];
  if (v >= 28) return MASTERY_TIERS[2];
  if (v >= 12) return MASTERY_TIERS[1];
  return MASTERY_TIERS[0];
}

// ===== 学科熟练度的阶段演进（SubjectProgress）=====
// 核心约定：「一律锁最低级」只适用于【高一新生开局】这一次。
// 分班（高一下 / 高二）后必须由 inheritSubjectsAtTracking 继承高一成果，按选科方向切换成长曲线。
// 语数英 = 核心主科，三年不断线；选科科目 = 课表侧重、成长加速；非选科 = 停涨冻结，只应付合格考。
export const CORE_SUBJECTS: string[] = ['语文', '数学', '英语'];
export const TRACK_SUBJECTS: Record<'物理类' | '历史类', string[]> = {
  '物理类': ['物理', '化学', '生物'],
  '历史类': ['历史', '政治', '地理'],
};

export interface ProgressRule {
  label: string;            // 阶段中文标签
  gainMultiplier: number;   // 学习 / 复习增益倍率（维持科目为 0 = 停止增长）
  decayMultiplier: number;  // 遗忘衰减倍率（维持科目放缓）
  note: string;             // 草稿纸语气说明，不显数值
}

export const PROGRESS_RULES: Record<ProgressStage, ProgressRule> = {
  freshman: {
    label: '高一打基础', gainMultiplier: 1, decayMultiplier: 1,
    note: '九门课一起铺开，底子薄，进度慢。',
  },
  core: {
    label: '核心主科 · 持续加码', gainMultiplier: 1.15, decayMultiplier: 0.85,
    note: '语数英三年不断线，高一啃下来的东西还在，继续往上垒。',
  },
  selected: {
    label: '选科主攻 · 成长加速', gainMultiplier: 1.6, decayMultiplier: 0.9,
    note: '课表往这边倾斜，同样的十五分钟能啃下更多。',
  },
  maintained: {
    label: '合格考维持 · 不再增长', gainMultiplier: 0, decayMultiplier: 0.35,
    note: '不参加高考了，只留着应付学业水平合格考，翻两页就合上。',
  },
};

export function stageOf(subject: string, track: Track): ProgressStage {
  if (track === '未分科') return 'freshman';
  if (CORE_SUBJECTS.includes(subject)) return 'core';
  if (TRACK_SUBJECTS[track]?.includes(subject)) return 'selected';
  return 'maintained';
}

export function progressFor(subject: string, track: Track): SubjectProgress {
  const stage = stageOf(subject, track);
  const r = PROGRESS_RULES[stage];
  return { subject, stage, ...r };
}

export type SubjectProgressMap = Record<string, SubjectProgress>;

export function buildProgressMap(track: Track): SubjectProgressMap {
  const out: SubjectProgressMap = {};
  for (const d of SUBJECT_DEFS) out[d.id] = progressFor(d.id, track);
  return out;
}

// 开局：全部处于「高一打基础」，随分班事件一次性切换
export function buildInitialProgress(): SubjectProgressMap {
  return buildProgressMap('未分科');
}

// 单科有效掌握度（知识 0.4 + 模板 0.6），供继承折算 / 书页状态 / 老师点评共用
export function masteryAvgOf(s: SubjectData): number {
  return s.knowledge * 0.4 + s.template * 0.6;
}

// ===== 分班时的熟练度继承（关键修复：绝不一刀切清零）=====
export const FRESHMAN_CEILING = 46;  // 高一新生开局上限：46 是【渐入佳境】起点，开局不得达到
export const FRESHMAN_TERM_FLOOR = 14; // 高一下开学托底：上完一学期，至少【略有耳闻】，不再有【一片空白】
export const TRACKING_FLOOR = 28;    // 分班托底：一整年下来最低也到【一知半解】
export const FULL_EFFORT = 40;       // 高一整学年（24 天）「上课、刷题足够」的累计投入基准
export const REVIEW_THRESHOLD = 46;  // 高一有效掌握度达到【渐入佳境】→ 新书页带复习过的折角
// 学年成果的目标有效掌握度（渐近逼近，不会因起点高就冲到【登峰造极】）：
// 语数英投入足够 → 【融会贯通】；选科科目 → 【渐入佳境】偏上。
export const CORE_TARGET = 82;
export const SELECTED_TARGET = 68;
export const STRONG_SUBJECT_BONUS = 6; // 语数英里投入最高的强项额外加一点

// 托底：把低于 floor 的维度抬上来（只增不减、幂等）。用于「高一下 / 分班后不可能还是一片空白」。
export function applyMasteryFloor(
  subjects: Record<string, SubjectData>,
  floor: number,
): Record<string, SubjectData> {
  if (floor <= 0) return subjects;
  const out: Record<string, SubjectData> = {};
  for (const [k, s] of Object.entries(subjects)) {
    out[k] = s.knowledge >= floor && s.template >= floor
      ? s
      : { ...s, knowledge: Math.max(s.knowledge, floor), template: Math.max(s.template, floor) };
  }
  return out;
}

// 由当前熟练度推导新书页状态：高一学得好 → 复习过的折角；没学好 → 空白。
// 分班换书与后续试卷批次共用，保证书页反馈始终跟着真实掌握度走。
export function reviewStateOf(subjects: Record<string, SubjectData>): Record<string, BookReviewState> {
  const out: Record<string, BookReviewState> = {};
  for (const [k, s] of Object.entries(subjects)) {
    out[k] = masteryAvgOf(s) >= REVIEW_THRESHOLD ? 'dogeared' : 'blank';
  }
  return out;
}

export type BookReviewState = 'dogeared' | 'blank';

export interface TrackingInheritance {
  subjects: Record<string, SubjectData>;     // 继承后的熟练度（只增不减）
  progress: SubjectProgressMap;             // 分班后的成长曲线
  reviewBySubject: Record<string, BookReviewState>; // 新书页状态：学得好=折角 / 没学好=空白
  summary: string;                          // 分班现场叙述（推入日志）
  details: string[];                        // 分科要点，供 UI / 冒烟核对
}

/**
 * 分班（选科确定）时结算高一学年成果。
 * ① 一律从当前熟练度出发做增量，绝不调用 buildInitialSubjects、绝不回到初始值；
 * ② 托底到【一知半解】，修复「分班时还是一片空白」的逻辑 Bug；
 * ③ 语数英按高一投入沉淀学年成果，投入足够可达【渐入佳境】，最强项可到【融会贯通】；
 * ④ 选科科目继承基础并给一次性衔接增益（后续由 gainMultiplier 持续加速）；
 * ⑤ 非选科科目只托底、不加成，此后停止增长，进入合格考维持态。
 */
export function inheritSubjectsAtTracking(
  subjects: Record<string, SubjectData>,
  track: Track,
  day: number,
): TrackingInheritance {
  const progress = buildProgressMap(track);
  const out: Record<string, SubjectData> = {};
  // 书页状态取【高一结束当下】的熟练度（分班加成之前）：学得好才有折角，没学好就是空白
  const reviewBySubject: Record<string, BookReviewState> = reviewStateOf(subjects);
  const details: string[] = [];

  // 未分科（异常调用）：原样返回，不改动任何熟练度
  if (track === '未分科') {
    return { subjects: { ...subjects }, progress: buildInitialProgress(), reviewBySubject, summary: '', details };
  }

  // 语数英里投入最高的一科视为「强项」：投入足够时可冲到【融会贯通】
  let topCore: string | null = null;
  let topEffort = -1;
  for (const c of CORE_SUBJECTS) {
    const e = subjects[c]?.effort ?? 0;
    if (e > topEffort) { topEffort = e; topCore = c; }
  }

  for (const [name, s] of Object.entries(subjects)) {
    const p = progress[name] ?? progressFor(name, track);
    const effort = s.effort ?? 0;
    const diligence = Math.min(1, effort / FULL_EFFORT);

    // ① 继承 + ② 托底（只增不减）
    let k = Math.max(s.knowledge, TRACKING_FLOOR);
    let t = Math.max(s.template, TRACKING_FLOOR);

    // ③ / ④ 学年成果折算：按「距目标的差距 × 投入系数」渐近增长，只增不减，
    // 保证高投入的语数英落在【渐入佳境】~【融会贯通】，不会因起点高就全员【登峰造极】。
    if (p.stage === 'core' || p.stage === 'selected') {
      const target = p.stage === 'core' ? CORE_TARGET : SELECTED_TARGET;
      const gap = Math.max(0, target - masteryAvgOf(s));
      const factor = 0.15 + 0.85 * diligence;
      const gain = gap * factor;
      const strong = p.stage === 'core' && name === topCore && diligence >= 0.6 ? STRONG_SUBJECT_BONUS : 0;
      k = clampLocal(k + gain + strong);
      t = clampLocal(t + gain + strong);
    }
    // maintained：仅托底，不加成（此后 gainMultiplier=0 冻结）

    out[name] = { ...s, knowledge: k, template: t, effort };
  }

  const chosen = TRACK_SUBJECTS[track].join('');
  const dropped = track === '历史类' ? '物化生' : '历政地';
  const coreLine = CORE_SUBJECTS
    .map((c) => `${c}【${tierOf(masteryAvgOf(out[c])).label}】`)
    .join(' · ');
  const summary = `分班名单贴出来了。语数英高一啃下来的底子还在：${coreLine}。${chosen}转成主攻、课表明显加码；${dropped}只留一套合格考纲要，翻两页就合上。`;
  details.push(`第 ${day} 天完成选科分班：${track}`);
  details.push(`核心主科继承：${coreLine}`);
  details.push(`选科主攻：${TRACK_SUBJECTS[track].join(' / ')}（成长 ×${PROGRESS_RULES.selected.gainMultiplier}）`);
  details.push(`合格考维持：${dropped}（成长 ×${PROGRESS_RULES.maintained.gainMultiplier}，不再增长）`);

  return { subjects: out, progress, reviewBySubject, summary, details };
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

// 由（知识点+模板）平均掌握度推算书本磨损等级。
// 关键修正：刚发下来的书、从未触碰的科目（lastStudiedDay<=0）恒为"全新"，绝不提前显示卷边/红笔批注。
export function bookWearOf(knowledge: number, template: number, lastStudiedDay = 1): WearLevel {
  if (lastStudiedDay <= 0) return 'new'; // 从未学习/复习：崭新，油墨未干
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

// 学习 / 复习：回写 lastStudiedDay 到当日，按阶段成长倍率提升对应维度，并累计高一投入。
// 维持科目 gainMultiplier=0：仍能"翻两页"刷新防锈日期，但高考熟练度不再增长。
export function applyStudy(
  s: SubjectData,
  mode: 'study' | 'review',
  day: number,
  progress?: SubjectProgress,
): SubjectData {
  const g = mode === 'review' ? REVIEW_GAIN : STUDY_GAIN;
  const mul = progress?.gainMultiplier ?? 1;
  return {
    ...s,
    knowledge: clampLocal(s.knowledge + g.knowledge * mul),
    template: clampLocal(s.template + g.template * mul),
    lastStudiedDay: day,
    effort: s.effort + (mode === 'study' ? 2 : 1),
  };
}

// 不可变地标记某科目被学习 / 复习（供作业系统写/复习动作复用）
export function markStudied(
  subjects: Record<string, SubjectData>,
  subjectId: string,
  mode: 'study' | 'review',
  day: number,
  progress?: SubjectProgress,
): Record<string, SubjectData> {
  const s = subjects[subjectId];
  if (!s) return subjects;
  return { ...subjects, [subjectId]: applyStudy(s, mode, day, progress) };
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

// 【仅开局调用一次】依据初中基础构造高一新生的掌握度表。
// 上限 = FRESHMAN_CEILING（最高【一知半解】）；lastStudiedDay=0 表示开局前尚未触碰。
// 分班时禁止再调用本函数，必须走 inheritSubjectsAtTracking 做继承。
export function buildInitialSubjects(): Record<string, SubjectData> {
  const out: Record<string, SubjectData> = {};
  for (const d of SUBJECT_DEFS) {
    out[d.id] = {
      subject: d.id,
      category: d.category,
      knowledge: Math.min(d.initKnowledge, FRESHMAN_CEILING - 1),
      template: Math.min(d.initTemplate, FRESHMAN_CEILING - 1),
      lastStudiedDay: 0,
      decayRate: d.templateDecay,
      knowledgeDecay: d.knowledgeDecay,
      effort: 0,
    };
  }
  return out;
}
