import type { Stats, Track, Performance, PendingEvent, SubjectData } from '../store/types';
import { subjectMasteryAvg, examSubjectComments } from './subjects';

const FULL_SCORE = 750;
const CLASS_SIZE = 50;

// 月考结算：依据当日状态（专注 - 压力/疲劳拖累）+ 选科方向加权 + 学科平均掌握度，算出总分与班排
// 纯函数、数据驱动，逻辑只消费结果（克制、医学客观视角呈现竞争压力）
export function runExam(
  stats: Stats,
  track: Track,
  avgScore: number,
  day: number,
  subjects: Record<string, SubjectData>,
): { performance: Performance; event: PendingEvent } {
  const avgMastery = subjectMasteryAvg(subjects); // 学科平均掌握度（内部折算，不向玩家展示）
  const study = stats.focus - stats.stress * 0.6 - stats.fatigue * 0.8;
  const trackBonus = track === '物理类' ? 18 : track === '历史类' ? 12 : 0; // 双轨差异：选科方向给对应加权
  const masteryAdj = (avgMastery - 60) * 0.9; // 遗忘曲线：学科平均掌握度偏离基准 60，直接折入总分（核心压力源）
  const variance = Math.round(Math.random() * 40 - 20);
  const score = Math.max(200, Math.min(720, Math.round(360 + study * 1.6 + trackBonus + masteryAdj + variance)));
  const delta = score - (avgScore || 460);
  const rank = Math.max(1, Math.min(CLASS_SIZE, Math.round(CLASS_SIZE / 2 - (score - avgScore) / 8)));

  const performance: Performance = {
    score,
    rank,
    lastExam: { day, score, delta, rank },
  };

  const trend = delta >= 0 ? `比班级均分高了 ${delta} 分` : `比班级均分低了 ${-delta} 分`;
  // 月考"照妖镜"：老师发卷点评挑最差的几科，用标签（不显数字）直指真实水平
  const comments = examSubjectComments(subjects, day);
  const teacherLine = comments.length
    ? ` 老师把卷子拍在桌上：${comments.map((c) => c.comment).join(' ')}`
    : '';
  const event: PendingEvent = {
    id: 'exam-result',
    title: '月考成绩',
    desc: `总分 ${score} / ${FULL_SCORE}，班级排名第 ${rank} 名。${trend}。成绩单发下来的那一刻，空气都凝住了。${teacherLine}`,
    options: [
      { label: '复盘错题', stress: -6, focus: 3 },
      { label: '假装没看见', stress: 4 },
    ],
  };

  return { performance, event };
}
