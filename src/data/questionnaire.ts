// 开局问卷（数据驱动）：8 题覆盖 MBTI 四组对立维度，每维各 2 题；
// 答案累加成维度倾向，并派生隐藏特质（社交欲 / 计划性 / 思辨）。
export type Dim = 'E' | 'I' | 'S' | 'N' | 'T' | 'F' | 'J' | 'P';

export interface QuizOption {
  label: string;
  dim?: Dim; // 该选项贡献的 MBTI 维度极点
}
export interface QuizQuestion {
  id: string;
  q: string;
  options: QuizOption[];
}

export const QUIZ: QuizQuestion[] = [
  { id: 'q1', q: '周末终于放假，你更想——', options: [
    { label: '约上死党出去浪', dim: 'E' },
    { label: '一个人窝宿舍充电', dim: 'I' },
  ] },
  { id: 'q2', q: '碰上一道不会的题，你第一反应是——', options: [
    { label: '套公式、一步步算', dim: 'S' },
    { label: '先想它到底考什么', dim: 'N' },
  ] },
  { id: 'q3', q: '和同桌吵起来，你更可能——', options: [
    { label: '讲道理、分对错', dim: 'T' },
    { label: '先哄哄对方情绪', dim: 'F' },
  ] },
  { id: 'q4', q: '暑假作业你一般——', options: [
    { label: '老早列计划写完', dim: 'J' },
    { label: '开学前一周突击', dim: 'P' },
  ] },
  { id: 'q5', q: '班会活动分组，你倾向——', options: [
    { label: '冲上去张罗大家', dim: 'E' },
    { label: '等别人来拉我', dim: 'I' },
  ] },
  { id: 'q6', q: '老师讲错题，你更在意——', options: [
    { label: '这一步具体哪算错', dim: 'S' },
    { label: '整类题有没有通法', dim: 'N' },
  ] },
  { id: 'q7', q: '小组讨论争论时，你更看重——', options: [
    { label: '结论对不对', dim: 'T' },
    { label: '气氛别僵', dim: 'F' },
  ] },
  { id: 'q8', q: 'deadline 临近，你通常——', options: [
    { label: '按节奏从容收尾', dim: 'J' },
    { label: '压哨前灵感爆发', dim: 'P' },
  ] },
];

// 16 型简短标签（中性、不贴刻板标签，贴合县中语境）
export const MBTI_TAG: Record<string, string> = {
  INTJ: '理性筹划者', INTP: '拆解爱好者', ENTJ: '带头型同学', ENTP: '爱抬杠的乐子人',
  INFJ: '闷骚理想家', INFP: '文艺小敏感', ENFJ: '班级粘合剂', ENFP: '社交小太阳',
  ISTJ: '靠谱守序派', ISFJ: '细致照顾型', ESTJ: '纪律委员风', ESFJ: '热心联络员',
  ISTP: '动手实践派', ISFP: '佛系艺术家', ESTP: '行动派', ESFP: '气氛组担当',
};

export interface GeneratedProfile {
  mbti: string;
  hidden: Record<string, number>;
}

// 依据答卷计算 MBTI 与隐藏特质（各维度每题 1 分，隐藏特质按比例归一到 0-100）
export function computeProfile(answers: Record<string, number>): GeneratedProfile {
  const dim: Record<Dim, number> = { E: 0, I: 0, S: 0, N: 0, T: 0, F: 0, J: 0, P: 0 };
  Object.entries(answers).forEach(([qid, idx]) => {
    const q = QUIZ.find((x) => x.id === qid);
    const opt = q?.options[idx];
    if (opt?.dim) dim[opt.dim] += 1;
  });
  const pick = (a: Dim, b: Dim): Dim => (dim[a] >= dim[b] ? a : b);
  const mbti = `${pick('E', 'I')}${pick('S', 'N')}${pick('T', 'F')}${pick('J', 'P')}`;
  const hidden: Record<string, number> = {
    社交欲: Math.round((dim.E / (dim.E + dim.I || 1)) * 100),
    计划性: Math.round((dim.J / (dim.J + dim.P || 1)) * 100),
    思辨: Math.round((dim.T / (dim.T + dim.F || 1)) * 100),
  };
  return { mbti, hidden };
}
