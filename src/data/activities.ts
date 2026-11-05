// 活动系统数据（数据驱动）：官方强制 / 地下自发 / 大型赛事
// 效果为占位数值，接入时间消耗与结算逻辑后生效
import { TimeNode } from '../store/types';

export type ActivityCategory = 'official' | 'underground' | 'event';

export interface ActivityDef {
  id: string;
  name: string;
  category: ActivityCategory;
  desc: string;
  // 时间轴联动：仅在这些时间节点开放，其余时段按钮置灰并显示 lockedHint
  allowedNodes: TimeNode[];
  lockedHint: string;
  // 效果占位：stamina 体力、stress 压力、ecology 班级生态（凝聚力）
  effects: { stamina?: number; stress?: number; ecology?: number };
  // 隐蔽 QTE / 防抓包：risk 为被查概率（0~1）；>0 时执行会先掷骰，命中则进入反应时限小游戏
  risk?: number;
  // 被抓后的惩罚效果（替代正常效果结算），不填则给默认压力惩罚
  caughtEffects?: { stamina?: number; stress?: number; ecology?: number };
  // QTE 触发时的提示文案（贴合场景）
  qtePrompt?: string;
}

export const ACTIVITIES: ActivityDef[] = [
  // ===== 官方强制活动（无聊但必须参加）=====
  {
    id: 'flag', name: '周一升旗仪式', category: 'official',
    desc: '全校罚站听校长训话，可走神推演或偷背单词，被抓通报。',
    allowedNodes: [TimeNode.FLAG_CEREMONY],
    lockedHint: '升旗仪式只在周一早上的集合时间，现在操场上连队伍都没有。',
    effects: { stress: 5 },
  },
  {
    id: 'run', name: '大课间跑操', category: 'official',
    desc: '体委带队，体育老师盯场；认真跑耗体力，摸鱼走扣班级分。',
    allowedNodes: [TimeNode.MORNING_RUN],
    lockedHint: '大课间还没到，操场上空荡荡的，现在去跑只会显得很可疑。',
    effects: { stamina: -8 },
  },
  {
    id: 'oath', name: '百日誓师/感恩讲座', category: 'official',
    desc: '高三专属，煽情痛哭；可冷眼旁观/配合演出/偷看小说。',
    allowedNodes: [TimeNode.WEEKEND, TimeNode.NOON_BREAK, TimeNode.EVENING_EXERCISE],
    lockedHint: '誓师大会是学校统一排的日程，今天没有这一场。',
    effects: { stress: -5 },
  },

  // ===== 地下自发活动（快乐源泉，带查寝风险）=====
  {
    id: 'papergame', name: '草稿纸游戏', category: 'underground',
    desc: '五子棋/海龟汤/火柴人，需隐蔽QTE防老师抓包。',
    allowedNodes: [TimeNode.NOON_BREAK, TimeNode.SUBJECT_STUDY, TimeNode.EVENING_STUDY, TimeNode.LIGHTS_OUT, TimeNode.WEEKEND],
    lockedHint: '现在是正课，摊开草稿纸下棋会被讲台上一眼看见。',
    effects: { stress: -10 },
    risk: 0.4, caughtEffects: { stress: 15, stamina: -5 }, qtePrompt: '老师巡堂！快把草稿纸收起来',
  },
  {
    id: 'snack', name: '小卖部冲锋', category: 'underground',
    desc: '下课百米冲刺抢烤肠零食，与死党同行。',
    allowedNodes: [TimeNode.LUNCH, TimeNode.NOON_BREAK, TimeNode.MORNING_RUN, TimeNode.EVENING_EXERCISE, TimeNode.WEEKEND],
    lockedHint: '现在在上课，去小卖部会被抓。',
    effects: { stamina: 5, stress: -8 },
    risk: 0.08, caughtEffects: { stress: 8 }, qtePrompt: '小卖部阿姨盯着你',
  },
  {
    id: 'nightwalk', name: '操场偷溜散步', category: 'underground',
    desc: '晚修后偷溜去操场散步、聊八卦，或触发地下恋爱；有被查寝风险。',
    allowedNodes: [TimeNode.LIGHTS_OUT, TimeNode.WEEKEND],
    lockedHint: '天还没黑透，晚修没结束，操场上全是人，偷溜不成立。',
    effects: { stress: -12 },
    risk: 0.45, caughtEffects: { stress: 18, stamina: -10, ecology: -5 }, qtePrompt: '宿管查寝巡逻！快躲回宿舍',
  },
  {
    id: 'club', name: '社团转地下', category: 'underground',
    desc: '社费白交，活动室变自习室；可转地下读书会/游戏群。',
    allowedNodes: [TimeNode.NOON_BREAK, TimeNode.EVENING_EXERCISE, TimeNode.WEEKEND],
    lockedHint: '社团活动室这会儿锁着，转地下也凑不齐人。',
    effects: {},
    risk: 0.25, caughtEffects: { stress: 10, ecology: -5 }, qtePrompt: '学生会突袭检查！快散',
  },

  // ===== 大型校园赛事 =====
  {
    id: 'sports', name: '校运会/艺术节', category: 'event',
    desc: '报名需赛前训练耗体力，按数值判定名次，增班级凝聚力。',
    allowedNodes: [TimeNode.WEEKEND, TimeNode.MORNING_RUN, TimeNode.LUNCH],
    lockedHint: '校运会是学期固定日程，今天没有赛事。',
    effects: { stamina: -15, ecology: 10 },
  },
];

export const ACTIVITY_CATEGORY_LABEL: Record<ActivityCategory, string> = {
  official: '官方强制活动',
  underground: '地下自发活动',
  event: '大型校园赛事',
};

// 时间轴联动判定（store 与 UI 共用，避免逻辑重复）
export function isActivityAvailable(a: ActivityDef, node: TimeNode): boolean {
  return a.allowedNodes.includes(node);
}
