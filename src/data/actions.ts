import { TimeNode, type Stats, type Economy } from '../store/types';

// 单个行为选项（数据驱动，不写死在组件里）
export interface ActionOption {
  id: string;
  label: string;
  effects: {
    stats?: Partial<Stats>;
    economy?: Partial<Economy>;
  };
  // 暗面标记：标记为作弊的行为会先掷骰判定是否被发现（判定参数见 src/data/darkside.ts）
  cheat?: boolean;
}

// 各时间节点对应的行为选项：底部按钮按当前 timeState 动态渲染
export const NODE_ACTIONS: Record<TimeNode, ActionOption[]> = {
  [TimeNode.WAKE_UP]: [
    { id: 'wash', label: '洗漱', effects: { stats: { fatigue: -5 } } },
    { id: 'lie', label: '再躺会儿', effects: { stats: { fatigue: 5, focus: -3 } } },
  ],
  [TimeNode.MORNING_READ]: [
    { id: 'aloud', label: '大声朗读', effects: { stats: { focus: 5, fatigue: 3 } } },
    { id: 'silent', label: '默读', effects: { stats: { focus: 3, fatigue: 1 } } },
  ],
  [TimeNode.CLASS_MORNING]: [
    { id: 'listen', label: '认真听讲', effects: { stats: { focus: -5, fatigue: 8, stamina: -5 } } },
    { id: 'zone', label: '神游', effects: { stats: { focus: 2, fatigue: -3 } } },
  ],
  [TimeNode.LUNCH]: [
    { id: 'canteen', label: '食堂吃饭', effects: { stats: { stamina: 12 }, economy: { mealCard: -8 } } },
    { id: 'store', label: '小卖部', effects: { stats: { stamina: 6 }, economy: { mealCard: -5, cash: -3 } } },
  ],
  [TimeNode.NOON_BREAK]: [
    { id: 'sleep', label: '趴桌午睡', effects: { stats: { fatigue: -15, stress: -5 } } },
    { id: 'chat', label: '和同桌闲扯', effects: { stats: { stress: -8, focus: -3 } } },
  ],
  [TimeNode.CLASS_AFTERNOON]: [
    { id: 'listen2', label: '认真听讲', effects: { stats: { focus: -5, fatigue: 8, stamina: -5 } } },
    { id: 'doodle', label: '在草稿纸上乱画', effects: { stats: { focus: 2, stress: -3, fatigue: -2 } } },
  ],
  [TimeNode.SUBJECT_STUDY]: [
    { id: 'self', label: '自主刷题', effects: { stats: { focus: -4, fatigue: 6 } } },
    { id: 'peek', label: '偷瞄别人答案', effects: { stats: { focus: 1 } }, cheat: true },
  ],
  [TimeNode.EVENING_EXERCISE]: [
    { id: 'test', label: '做卷子', effects: { stats: { fatigue: 8, stamina: -6 } } },
    { id: 'copy', label: '抄答案', effects: { stats: { stress: -4 } }, cheat: true },
  ],
  [TimeNode.EVENING_STUDY]: [
    { id: 'grind', label: '刷题', effects: { stats: { focus: -6, fatigue: 10 } } },
    { id: 'novel', label: '偷看小说', effects: { stats: { stress: -6, focus: -2 } } },
  ],
  [TimeNode.FLAG_CEREMONY]: [
    { id: 'zone', label: '走神脑内推演', effects: { stats: { focus: 3, stress: -2 } } },
    { id: 'word', label: '偷偷背单词', effects: { stats: { focus: 5 } } },
    { id: 'stand', label: '老实罚站', effects: { stats: { stress: 2 } } },
  ],
  [TimeNode.MORNING_RUN]: [
    { id: 'run', label: '认真跑', effects: { stats: { stamina: -8 } } },
    { id: 'slack', label: '摸鱼走', effects: { stats: { stress: 2 } } },
  ],
  [TimeNode.LIGHTS_OUT]: [
    { id: 'meditate', label: '睡前冥想', effects: { stats: { stress: -4 } } },
    { id: 'scroll', label: '躲被窝刷手机', effects: { stats: { fatigue: 8, stress: 3 } } },
  ],
  [TimeNode.WEEKEND]: [
    { id: 'rest', label: '在家躺平', effects: { stats: { fatigue: -20, stress: -15 } } },
    { id: 'study', label: '自发补课', effects: { stats: { fatigue: 10, focus: -5 } } },
    { id: 'social', label: '出门社交', effects: { stats: { stress: -10 } } },
  ],
};
