import type { PendingEvent } from '../store/types';

// 生理限制器参数（集中配置，便于平衡）
export const PHYSIO = {
  IMPULSE_DECAY_PER_DAY: 15,        // 睡眠时冲动自然回落
  STOMACH_RECOVER_PER_DAY: 12,      // 睡眠时胃健康恢复
  STOMACH_DAMAGE_WHEN_STRESS_HIGH: 10, // 压力 > STRESS_HIGH 时每日扣胃健康
  STRESS_HIGH: 60,
  IMPULSE_EVENT_STRESS: 70,         // 触发"物理暴击"事件的压力阈值
  IMPULSE_EVENT_IMPULSE: 60,        // 触发"物理暴击"事件的冲动阈值
  STOMACH_EVENT_THRESHOLD: 25,      // 胃健康低于此值触发胃病事件
};

// 情绪临界 · 物理暴击：高压力 + 高冲动时的抉择事件（克制、医学客观视角）
export const IMPULSE_EVENT: PendingEvent = {
  id: 'impulse-burst',
  title: '情绪临界 · 物理暴击',
  desc: '你盯着后墙的排名表，手指在发抖。再忍一节课，还是现在摔笔走出去？',
  options: [
    { label: '强行忍住', impulse: -30, stress: 5 },
    { label: '摔笔离场（物理暴击）', action: 'burst', impulse: -50, stress: -15, cohesion: -8, stomach: -5 },
  ],
};

// 胃病发作：长期高压导致躯体化（医学客观，非渲染痛苦）
export const STOMACH_EVENT: PendingEvent = {
  id: 'stomach-attack',
  title: '胃病发作',
  desc: '一阵钝痛从胃部往上涌，冷汗冒出来了。最近压力太大，身体先撑不住了。',
  options: [
    { label: '硬扛过去', stomach: 5, stress: 5 },
    { label: '举手去医务室', stomach: 30, stress: -5, focus: -5 },
  ],
};
