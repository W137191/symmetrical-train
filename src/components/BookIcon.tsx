import type { WearLevel } from '../data/subjects';

// 书本磨损图标（内联 SVG，无图标库）：外观随磨损度与灰尘变化，体现"物理磨损反馈"。
// wear: new 全新 / dogeared 书页卷边 / noted 布满笔记与红笔批注 / tattered 快被翻烂了
export function BookIcon({ wear, dusty, size = 40 }: { wear: WearLevel; dusty: boolean; size?: number }) {
  // 书脊与封面基色随磨损加深（越破越旧）
  const cover = wear === 'tattered' ? '#8a6d3b' : wear === 'noted' ? '#a9894f' : wear === 'dogeared' ? '#c0a878' : '#d9d4c5';
  const page = '#f4f1e8';
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className={`book book--${wear}${dusty ? ' book--dust' : ''}`} aria-hidden>
      {/* 书脊 */}
      <rect x="6" y="8" width="6" height="34" fill="#6b6b6b" />
      {/* 封面 */}
      <rect x="12" y="8" width="30" height="34" fill={cover} stroke="var(--ink-soft)" strokeWidth="1" />
      {/* 书页侧边 */}
      <rect x="13" y="10" width="28" height="30" fill={page} stroke="var(--ink-soft)" strokeWidth="0.6" />
      {wear !== 'new' && (
        // 书页卷边：右下角折角
        <polygon points="43,42 43,34 35,42" fill="#c9c3b4" stroke="var(--ink-soft)" strokeWidth="0.5" />
      )}
      {wear === 'noted' || wear === 'tattered' ? (
        // 布满笔记与红笔批注：若干横线 + 红色批注
        <g>
          <line x1="17" y1="16" x2="38" y2="16" stroke="#6b6b6b" strokeWidth="0.8" />
          <line x1="17" y1="21" x2="38" y2="21" stroke="#6b6b6b" strokeWidth="0.8" />
          <line x1="17" y1="26" x2="34" y2="26" stroke="#6b6b6b" strokeWidth="0.8" />
          <line x1="17" y1="31" x2="38" y2="31" stroke="#6b6b6b" strokeWidth="0.8" />
          <circle cx="40" cy="28" r="2.2" fill="none" stroke="var(--pen-red)" strokeWidth="1" />
          <line x1="18" y1="36" x2="30" y2="36" stroke="var(--pen-red)" strokeWidth="1.4" />
        </g>
      ) : (
        // 全新 / 卷边：仅一条书名线
        <line x1="17" y1="20" x2="36" y2="20" stroke="#6b6b6b" strokeWidth="0.8" />
      )}
      {wear === 'tattered' && (
        // 快被翻烂了：封面裂口
        <path d="M12 22 L20 26 L16 30 L26 32 L20 36" fill="none" stroke="var(--ink)" strokeWidth="1" />
      )}
      {dusty && (
        // 灰尘：斜向灰点叠层 + 蒙尘滤镜
        <g className="book__dust">
          <rect x="12" y="8" width="30" height="34" fill="rgba(150,142,120,0.40)" />
          <circle cx="20" cy="14" r="1.1" fill="rgba(110,107,90,0.55)" />
          <circle cx="33" cy="18" r="1.1" fill="rgba(110,107,90,0.55)" />
          <circle cx="24" cy="30" r="1.1" fill="rgba(110,107,90,0.55)" />
          <circle cx="36" cy="36" r="1.1" fill="rgba(110,107,90,0.55)" />
          <circle cx="18" cy="38" r="1.1" fill="rgba(110,107,90,0.55)" />
        </g>
      )}
    </svg>
  );
}
