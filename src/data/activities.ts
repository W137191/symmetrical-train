// 活动系统数据（数据驱动）：官方强制 / 地下自发 / 大型赛事
// 效果为占位数值，接入时间消耗与结算逻辑后生效
export type ActivityCategory = 'official' | 'underground' | 'event';

export interface ActivityDef {
  id: string;
  name: string;
  category: ActivityCategory;
  desc: string;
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
  { id: 'flag', name: '周一升旗仪式', category: 'official', desc: '全校罚站听校长训话，可走神推演或偷背单词，被抓通报。', effects: { stress: 5 } },
  { id: 'run', name: '大课间跑操', category: 'official', desc: '体委带队，体育老师盯场；认真跑耗体力，摸鱼走扣班级分。', effects: { stamina: -8 } },
  { id: 'oath', name: '百日誓师/感恩讲座', category: 'official', desc: '高三专属，煽情痛哭；可冷眼旁观/配合演出/偷看小说。', effects: { stress: -5 } },

  // ===== 地下自发活动（快乐源泉，带查寝风险）=====
  {
    id: 'papergame', name: '草稿纸游戏', category: 'underground',
    desc: '五子棋/海龟汤/火柴人，需隐蔽QTE防老师抓包。', effects: { stress: -10 },
    risk: 0.4, caughtEffects: { stress: 15, stamina: -5 }, qtePrompt: '老师巡堂！快把草稿纸收起来',
  },
  {
    id: 'snack', name: '小卖部冲锋', category: 'underground',
    desc: '下课百米冲刺抢烤肠零食，与死党同行。', effects: { stamina: 5, stress: -8 },
    risk: 0.08, caughtEffects: { stress: 8 }, qtePrompt: '小卖部阿姨盯着你',
  },
  {
    id: 'nightwalk', name: '操场偷溜散步', category: 'underground',
    desc: '晚修后偷溜去操场散步、聊八卦，或触发地下恋爱；有被查寝风险。', effects: { stress: -12 },
    risk: 0.45, caughtEffects: { stress: 18, stamina: -10, ecology: -5 }, qtePrompt: '宿管查寝巡逻！快躲回宿舍',
  },
  {
    id: 'club', name: '社团转地下', category: 'underground',
    desc: '社费白交，活动室变自习室；可转地下读书会/游戏群。', effects: {},
    risk: 0.25, caughtEffects: { stress: 10, ecology: -5 }, qtePrompt: '学生会突袭检查！快散',
  },

  // ===== 大型校园赛事 =====
  { id: 'sports', name: '校运会/艺术节', category: 'event', desc: '报名需赛前训练耗体力，按数值判定名次，增班级凝聚力。', effects: { stamina: -15, ecology: 10 } },
];

export const ACTIVITY_CATEGORY_LABEL: Record<ActivityCategory, string> = {
  official: '官方强制活动',
  underground: '地下自发活动',
  event: '大型校园赛事',
};
