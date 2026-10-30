import type { PendingEvent } from '../store/types';

// 文理分科选择事件：进入高二后触发，决定后半程课表与朋友圈
export const TRACK_CHOICE_EVENT: PendingEvent = {
  id: 'track-select',
  title: '文理分科',
  desc: '高二了，学校要求填报选科方向。物理类（理）卷得更狠但出路宽；历史类（文）相对舒缓。这一选，决定你后半程的课表和朋友圈。',
  options: [
    { label: '物理类（理）', action: 'choose-physics' },
    { label: '历史类（文）', action: 'choose-history' },
  ],
};
