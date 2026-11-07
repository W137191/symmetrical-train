import type { PendingEvent } from '../store/types';

// 文理分科选择事件：进入高二后触发，决定后半程课表与朋友圈
export const TRACK_CHOICE_EVENT: PendingEvent = {
  id: 'track-select',
  title: '文理分科',
  desc: '高一下填的选科志愿落地了，今天正式分班。物理类（理）卷得更狠但出路宽；历史类（文）相对舒缓。高一啃下来的底子会跟着你走：语数英接着往上垒，选的那三科课表加码、长得更快，没选的只留一套合格考纲要。旧书会被收走，发下来的是选择性必修和一轮复习资料。',
  options: [
    { label: '物理类（理）', action: 'choose-physics' },
    { label: '历史类（文）', action: 'choose-history' },
  ],
};
