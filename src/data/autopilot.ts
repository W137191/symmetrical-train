// 时间托管与快进系统数据层（数据驱动）：作息模板选项、节点->动作映射、毕业回忆录
import { TimeNode } from '../store/types';

// 三年终局日：引擎以压缩校历走完 高一上->高三 的学段弧线（详见 README 时间模型说明）。
// 延至 45 天，给"开学军训 5 天 + 发书日 + 第 3-4 周教辅 + 第 5-6 周单元卷"留出完整窗口，
// 否则第三批发放（第 36 天）会在毕业之后，永远触发不到。
export const GAME_OVER_DAY = 45;

export type WakePlan = 'wake-0610' | 'wake-0630' | 'wake-0650';
export type NoonPlan = 'dorm' | 'classroom' | 'mixed';
export type EveningPlan = 'math' | 'liberal' | 'slack';

export interface RoutinePlan {
  wake: WakePlan;
  noon: NoonPlan;
  evening: EveningPlan;
}

// 作息模板表单选项（文案集中，逻辑只消费标签 id）
export const WAKE_OPTIONS: { id: WakePlan; label: string; hint: string }[] = [
  { id: 'wake-0610', label: '06:10 起', hint: '提前到班，精神饱满但更易累' },
  { id: 'wake-0630', label: '06:30 起', hint: '常规节奏，最稳' },
  { id: 'wake-0650', label: '极限 06:50', hint: '踩点，有迟到风险' },
];
export const NOON_OPTIONS: { id: NoonPlan; label: string; hint: string }[] = [
  { id: 'dorm', label: '回宿舍睡', hint: '恢复更多体力' },
  { id: 'classroom', label: '教室卷', hint: '多刷一会儿，但更疲劳' },
  { id: 'mixed', label: '混合', hint: '趴一会、聊一会' },
];
export const EVENING_OPTIONS: { id: EveningPlan; label: string; hint: string }[] = [
  { id: 'math', label: '优先数学', hint: '硬核刷题，提分快' },
  { id: 'liberal', label: '优先背文科', hint: '记忆向，稳分' },
  { id: 'slack', label: '摸鱼', hint: '偷看小说放松一下' },
];

// 按作息模板，为某个时间节点挑一个"自动采取"的行为 id（只取无风险、不引 QTE 的常规动作）
export function pickRoutineAction(node: TimeNode, plan: RoutinePlan): string {
  switch (node) {
    case TimeNode.WAKE_UP:
      return plan.wake === 'wake-0650' ? 'lie' : 'wash';
    case TimeNode.MORNING_READ:
    case TimeNode.FLAG_CEREMONY:
      return 'aloud';                 // 早读 / 升旗：默认大声朗读（升旗用同一动作，低风险）
    case TimeNode.MORNING_RUN:
      return 'run';                   // 大课间跑操：认真跑，保体力
    case TimeNode.CLASS_MORNING:
    case TimeNode.CLASS_AFTERNOON:
      return 'listen';                // 上课：认真听讲
    case TimeNode.LUNCH:
      return 'canteen';               // 午餐：食堂吃饭
    case TimeNode.NOON_BREAK:
      return plan.noon === 'dorm' ? 'sleep' : 'chat'; // 午休：宿舍睡 vs 教室留
    case TimeNode.SUBJECT_STUDY:
      return 'self';                  // 学科自习：自主刷题（不走作弊路线）
    case TimeNode.EVENING_EXERCISE:
      return 'test';                  // 晚练：做卷子（不走抄答案路线）
    case TimeNode.EVENING_STUDY:
      return plan.evening === 'slack' ? 'novel' : 'grind'; // 晚修：依模板重心
    case TimeNode.MILITARY_TRAINING:
      return 'drill-stand';           // 军训：站军姿（托管时也可能中暑，遇阻塞事件会停下交还手动）
    case TimeNode.DORM_CHAT:
      return 'dorm-gossip';           // 宿舍夜聊：听卧谈会八卦（社交爆发期）
    case TimeNode.LIGHTS_OUT:
      return 'meditate';              // 熄灯：睡前冥想
    case TimeNode.WEEKEND:
      return plan.evening === 'slack' ? 'rest' : 'study';  // 周末：摸鱼则躺平，否则自发补课
    default:
      return '';
  }
}

// 学段标签：把内部 4 段年级映射为 学年/学期 的宏观阅读（三年制大循环的展示层）
export function termLabel(grade: string): string {
  switch (grade) {
    case '高一上': return '高一 · 上学期';
    case '高一下': return '高一 · 下学期';
    case '高二': return '高二 · 全年（分科年）';
    case '高三': return '高三 · 冲刺年';
    default: return grade;
  }
}

// 毕业回忆录：从终局快照生成《高中回忆录》（不写死文案，按数据拼装）
export interface MemoirInput {
  day: number;
  track: string;
  score: number;
  rank: number;
  integrity: number;
  cheatStrikes: number;
  leaveDays: number;
  romanceCount: number;
  relations: { name: string; value: number }[];
}
export interface MemoirData {
  days: number;
  track: string;
  finalScore: number;
  finalRank: number;
  integrity: number;
  cheatStrikes: number;
  leaveDays: number;
  romanceCount: number;
  topRelations: { name: string; value: number }[];
  paragraphs: string[];
}

export function buildMemoir(i: MemoirInput): MemoirData {
  const paragraphs: string[] = [];
  paragraphs.push(
    `三年（${i.day} 个上学日）像被橡皮擦抹过一样，忽地就到了尽头。你最终站在「${i.track}」的队伍里，` +
    `高考估分 ${i.score} / 750，班排第 ${i.rank} 名。`,
  );
  if (i.romanceCount > 0) {
    paragraphs.push(`你曾和 ${i.romanceCount} 个人心动过，课桌肚里塞过传过又揉掉的纸条。`);
  } else {
    paragraphs.push(`你始终一个人走完走廊，没让谁进来，也没被谁真正打扰。`);
  }
  if (i.leaveDays > 0) {
    paragraphs.push(`有 ${i.leaveDays} 天你请了假，医务室和家里的床，比教室温柔一点。`);
  } else {
    paragraphs.push(`你一天假都没请过，把自己钉在了座位上。`);
  }
  if (i.cheatStrikes > 0) {
    paragraphs.push(`作弊被记了 ${i.cheatStrikes} 次，诚信栏停在 ${i.integrity}。有些捷径，事后要还。`);
  } else {
    paragraphs.push(`你没在考场上抄过一次，诚信栏干干净净（${i.integrity}）。`);
  }
  const top = i.relations.filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 3);
  if (top.length > 0) {
    paragraphs.push(`留在你记忆里的人：${top.map((r) => `${r.name}（好感 ${r.value}）`).join('、')}。`);
  } else {
    paragraphs.push(`翻开同学录，名字很多，能记住的很少。`);
  }
  paragraphs.push(`熄灯后那点自由，是你自己偷来的。这，就是你的高中。`);
  return {
    days: i.day, track: i.track, finalScore: i.score, finalRank: i.rank,
    integrity: i.integrity, cheatStrikes: i.cheatStrikes, leaveDays: i.leaveDays,
    romanceCount: i.romanceCount, topRelations: top, paragraphs,
  };
}
