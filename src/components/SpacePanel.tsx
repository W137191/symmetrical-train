import { useGameStore } from '../store/gameStore';
import { LOCATIONS, TEACHER_POS_LABEL, TEACHER_POS_HINT, OUTER_ITEM_LABEL, seenFromBehind, allowedLocationsForNode } from '../data/space';
import type { ResourcePoint, OuterItem, TeacherPosition } from '../store/types';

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

// 柜筒隐蔽度描述（后方视野）
function coverStatus(coverBook: boolean, outerItem: OuterItem): string {
  if (coverBook) return '厚书遮挡 · 后方隐蔽度 +80%';
  if (seenFromBehind(false, outerItem)) return '最外层暴露 · 背后一瞥即见';
  return '无遮挡 · 普通';
}

// 空间面板：地点导航 + 资源点交互 + 课桌状态 + 柜筒视线博弈
export function SpacePanel() {
  const space = useGameStore((s) => s.space);
  const teacherPos = useGameStore((s) => s.teacherPos);
  const navigateLocation = useGameStore((s) => s.navigateLocation);
  const useResource = useGameStore((s) => s.useResource);
  const lookIntoDrawer = useGameStore((s) => s.lookIntoDrawer);
  const blindReach = useGameStore((s) => s.blindReach);
  const takeDrawerItem = useGameStore((s) => s.takeDrawerItem);
  const closeDrawerView = useGameStore((s) => s.closeDrawerView);
  const setCoverBook = useGameStore((s) => s.setCoverBook);
  const setOuterItem = useGameStore((s) => s.setOuterItem);
  const discardHolding = useGameStore((s) => s.discardHolding);
  const locked = useGameStore((s) => !!s.qte || !!s.pendingEvent || !!s.eventOverlay || !!s.space.desk.drawerView);
  const node = useGameStore((s) => s.timeState.node);

  // 越权防护（UI 层）：当前时段允许所在的地点集合
  const allowedLocIds = allowedLocationsForNode(node);
  const inClassroom = space.currentLocationId === 'classroom';

  const currentLoc = LOCATIONS.find((l) => l.id === space.currentLocationId);
  const desk = space.desk;
  const holdingName = desk.holding ? desk.contents.find((c) => c.id === desk.holding)?.name : null;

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

      {/* ===== 你的课桌 · 柜筒：第一人称视角遮挡系统 ===== */}
      <div className={`drawer${inClassroom ? '' : ' drawer--locked'}`}>
        <div className="drawer__title">你的课桌 · 柜筒</div>
        {!inClassroom && (
          <div className="drawer__scene-hint">🔒 课桌与柜筒仅在教室可用，当前不在教室。</div>
        )}

        {/* 教师站位：决定安全度，玩家据此判断要不要低头 */}
        <div className={`drawer__teacher drawer__teacher--${teacherPos}`}>
          <span className="drawer__teacher-pos">{TEACHER_POS_LABEL[teacherPos as TeacherPosition]}</span>
          <span className="drawer__teacher-hint">{TEACHER_POS_HINT[teacherPos as TeacherPosition]}</span>
        </div>

        {!desk.drawerView && (
          <div className="drawer__actions">
            <button className="drawer__btn drawer__btn--primary" disabled={locked || !inClassroom} onClick={lookIntoDrawer}>
              低头看柜筒
            </button>
            <button className="drawer__btn" disabled={locked || !inClassroom} onClick={blindReach}>
              盲摸
            </button>
          </div>
        )}

        {/* 掩体策略：厚书堵最外层 / 把违禁品塞最外面 */}
        <div className="drawer__cover">
          <button className="drawer__btn drawer__btn--sm" disabled={locked || !inClassroom} onClick={() => setCoverBook(!desk.coverBook)}>
            {desk.coverBook ? '撤掉厚书遮挡' : '用《牛津》堵最外层'}
          </button>
          <span className="drawer__cover-status">{coverStatus(desk.coverBook, desk.outerItem)}</span>
        </div>
        <div className="drawer__outer">
          <span className="drawer__outer-label">最外层：{OUTER_ITEM_LABEL[desk.outerItem]}</span>
          <div className="drawer__outer-btns">
            <button className="drawer__btn drawer__btn--sm" disabled={locked || !inClassroom || desk.outerItem === 'novel'} onClick={() => setOuterItem('novel' as OuterItem)}>
              把小说塞最外面
            </button>
            <button className="drawer__btn drawer__btn--sm" disabled={locked || !inClassroom || desk.outerItem === 'none'} onClick={() => setOuterItem('none' as OuterItem)}>
              收起来
            </button>
          </div>
        </div>

        {/* 手持物 */}
        {holdingName && (
          <div className="drawer__holding">
            手里攥着：<span className="drawer__holding-name">{holdingName}</span>
            <button className="drawer__btn drawer__btn--sm" disabled={locked || !inClassroom} onClick={discardHolding}>
              放回柜筒
            </button>
          </div>
        )}

        {/* 第一人称低头视角：展示柜筒内部平铺叠放的书本 */}
        {desk.drawerView && (
          <div className="drawer__view">
            <div className="drawer__view-title">柜筒内部 · 第一人称低头视角</div>
            <p className="drawer__view-desc">
              你弯下腰，视线顺着桌沿探进柜筒。里面的书本平铺叠放着，封面朝你——现在你能精准定位每一件东西。
            </p>
            <ul className="drawer__items">
              {desk.contents.map((it) => (
                <li key={it.id} className={`drawer__item${it.contraband ? ' drawer__item--contraband' : ''}`}>
                  <span className="drawer__item-name">
                    {it.name}{it.contraband ? ' ⚠ 违禁' : ''}
                  </span>
                  <button
                    className="drawer__btn drawer__btn--sm"
                    onClick={() => takeDrawerItem(it.id)}
                  >
                    取出
                  </button>
                </li>
              ))}
            </ul>
            <button className="drawer__btn drawer__btn--close" onClick={closeDrawerView}>
              抬起头，关上柜筒
            </button>
          </div>
        )}
      </div>

      {/* 地点导航栏 */}
      <div className="space__nav">
        {LOCATIONS.map((loc) => {
          const active = space.currentLocationId === loc.id;
          const navLocked = locked || !allowedLocIds.includes(loc.id);
          const whyLocked = !allowedLocIds.includes(loc.id) ? ' 此时段不可前往' : '';
          return (
            <button
              key={loc.id}
              className={`space__nav-btn${active ? ' space__nav-btn--active' : ''}${!allowedLocIds.includes(loc.id) ? ' space__nav-btn--blocked' : ''}`}
              onClick={() => navigateLocation(loc.id)}
              disabled={navLocked}
              title={navLocked ? `🔒${loc.name}${whyLocked}` : loc.name}
            >
              {loc.name}{!allowedLocIds.includes(loc.id) ? ' 🔒' : ''}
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
          {!allowedLocIds.includes(currentLoc.id) && (
            <div className="space__loc-blocked">🔒 当前时段不在该场景，相关功能已锁定。</div>
          )}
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
                    disabled={locked || used || !allowedLocIds.includes(currentLoc.id)}
                    onClick={() => useResource(res.id)}
                  >
                    {used ? '已使用' : !allowedLocIds.includes(currentLoc.id) ? '🔒 锁定' : res.type === 'scavenge' ? '查找' : res.type === 'shop' ? '消费' : '使用'}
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
