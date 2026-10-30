import type { PendingEvent } from '../store/types';

// 触发玩家对该 NPC 心动/地下恋爱事件的"好感"阈值（克制视角，不渲染低俗）
export const ROMANCE_THRESHOLD = 65;

// 地下恋情事件：玩家与该 NPC 好感越过阈值后可能触发；表白有被传八卦 / 分心的代价，保持距离则退回
export function buildRomanceEvent(npcName: string): PendingEvent {
  return {
    id: 'romance',
    title: '心动 · 地下恋情',
    desc: `你发现自己总在人群里先找到${npcName}的身影。晚修后那次散步，气氛有点不一样。要不要跨过这条线？`,
    options: [
      { label: '鼓起勇气表白', action: 'romance-confess', stress: 8, focus: -5 },
      { label: '压下心思保持距离', action: 'romance-keep', stress: 3 },
    ],
  };
}
