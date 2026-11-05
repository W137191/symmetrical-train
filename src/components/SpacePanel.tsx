import { useGameStore } from '../store/gameStore';
import { LOCATIONS } from '../data/space';
import type { ResourcePoint } from '../store/types';

const TYPE_LABEL: Record<ResourcePoint['type'], string> = {
  scavenge: '翻找',
  rest: '休息',
  social: '社交',
  shop: '消费',
  info: '查看',
};

// 课桌状态图标：书山稳定度（SVG 内联，无图标库）
function DeskIcon({ stability, books }: { stability: number; books: number }) {
  const h = Math.max(6, Math.min(36, books * 3));
  const color = stability < 30 ? 'var(--pen-red)' : stability < 60 ? 'var(--accent)' : 'var(--ink-soft)';
  return (
    <svg viewBox="0 0 48 48" className="space__desk-icon" aria-hidden>
      {/* 课桌面 */}
      <rect x="4" y={48 - h} width="40" height={h} fill="none" stroke={color} strokeWidth="1.5" />
      {/* 书堆叠 */}
      <rect x="10" y={36 - h} width="10" height={h - 10} fill="none" stroke={color} strokeWidth="1" />
      <rect x="26" y={32 - h} width="12" height={h - 6} fill="none" stroke={color} strokeWidth="1" />
    </svg>
  );
}

// 空间面板：地点导航 + 资源点交互 + 课桌状态
export function SpacePanel() {
  const space = useGameStore((s) => s.space);
  const navigateLocation = useGameStore((s) => s.navigateLocation);
  const useResource = useGameStore((s) => s.useResource);
  const locked = useGameStore((s) => !!s.qte || !!s.pendingEvent || !!s.eventOverlay);

  const currentLoc = LOCATIONS.find((l) => l.id === space.currentLocationId);

  return (
    <section className="space">
      <div className="space__title">
        空间 · 进度
        <span className="space__desk-state">
          书山稳定度 {space.desk.stability} · 堆书 {space.desk.books} 本
        </span>
      </div>

      {/* 课桌状态可视化 */}
      <div className="space__desk">
        <DeskIcon stability={space.desk.stability} books={space.desk.books} />
        <div className="space__desk-info">
          <div className="space__desk-bar">
            <span className="space__desk-label">稳定度</span>
            <span className="space__desk-bar-track">
              <span
                className="space__desk-bar-fill"
                style={{ width: `${space.desk.stability}%` }}
              />
            </span>
            <span className="space__desk-val">{space.desk.stability}</span>
          </div>
          <div className="space__desk-tip">
            {space.desk.stability < 30
              ? '⚠ 书堆摇摇欲坠，再翻找极易雪崩'
              : space.desk.stability < 60
              ? '书堆不太稳了，翻找时要小心'
              : '书堆还算整齐，过夜会自动恢复'}
          </div>
        </div>
      </div>

      {/* 地点导航栏 */}
      <div className="space__nav">
        {LOCATIONS.map((loc) => {
          const active = space.currentLocationId === loc.id;
          return (
            <button
              key={loc.id}
              className={`space__nav-btn${active ? ' space__nav-btn--active' : ''}`}
              onClick={() => navigateLocation(loc.id)}
              disabled={locked}
            >
              {loc.name}
            </button>
          );
        })}
      </div>

      {/* 当前地点详情与资源点 */}
      {currentLoc && (
        <div className="space__location">
          <div className="space__loc-name">{currentLoc.name}</div>
          <div className="space__loc-desc">{currentLoc.desc}</div>
          <div className="space__loc-hint">每次行动都会先弹出一段现场叙述；找到什么、撞见谁，都要看完才知道。</div>
          <ul className="space__resources">
            {currentLoc.resources.map((res) => {
              const used = space.usedResourcesToday.includes(res.id);
              return (
                <li className={`space__resource${used ? ' space__resource--used' : ''}`} key={res.id}>
                  <div className="space__res-head">
                    <span className="space__res-name">{res.name}</span>
                    <span className="space__res-type">{TYPE_LABEL[res.type]}</span>
                    {res.type === 'scavenge' && (
                      <span className="space__res-risk">雪崩风险</span>
                    )}
                  </div>
                  <div className="space__res-desc">{res.desc}</div>
                  <button
                    className="space__res-btn"
                    disabled={locked || used}
                    onClick={() => useResource(res.id)}
                  >
                    {used ? '已使用' : res.type === 'scavenge' ? '查找' : res.type === 'shop' ? '消费' : '使用'}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}