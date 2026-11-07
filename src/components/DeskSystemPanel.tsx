import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useDeskStore } from '../store/deskStore';
import { useGameStore } from '../store/gameStore';
import type { DeskItem, ExtractResult } from '../store/deskStore';
import { BLIND_REACH_TEXTS, sizeOf, computeTactics, SELF_BOUGHT_BOOKS } from '../data/desk';
import { MILITARY_TRAINING_DAYS } from '../data/schedule';
import { FreeInput } from './FreeInput';

// 柜筒侧剖视：每层厚度对应的像素高度
const SLAB_UNIT = 7;

// 老师视角雷达：把主游戏 store 的 teacherPos 翻译成"方位 + 是否危险"
const RADAR: Record<string, { label: string; zone: 'front' | 'back' | 'out'; danger: boolean }> = {
  PODIUM: { label: '讲台', zone: 'front', danger: false },
  BEHIND: { label: '后门', zone: 'back', danger: true },
  AWAY: { label: '巡视中', zone: 'out', danger: false },
};

// ===== 书桌系统：2.5D 物理堆叠 + 柜筒侧剖视 + 老师视角雷达 =====
export function DeskSystemPanel() {
  const desk = useDeskStore((s) => s.desk);
  const desktop = useDeskStore((s) => s.desktop);
  const drawer = useDeskStore((s) => s.drawer);
  const moveDesktopItem = useDeskStore((s) => s.moveDesktopItem);
  const liftDesktopGroup = useDeskStore((s) => s.liftDesktopGroup);
  const moveToDrawer = useDeskStore((s) => s.moveToDrawer);
  const extractFromDrawer = useDeskStore((s) => s.extractFromDrawer);
  const togglePosture = useDeskStore((s) => s.togglePosture);
  const purchasedBooks = useDeskStore((s) => s.purchasedBooks);
  // 老师站位 / 日期 / 零花钱 / 自购动作来自主游戏 store
  const teacherPos = useGameStore((s) => s.teacherPos);
  const day = useGameStore((s) => s.timeState.day);
  const cash = useGameStore((s) => s.economy.cash);
  const buyWorkbook = useGameStore((s) => s.buyWorkbook);

  const boardRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  // 拖拽组：base 被抓起时，压在它上面的物品（followers）跟随一起移动
  const drag = useRef<{ id: string; dx: number; dy: number; followers: string[]; lastX: number; lastY: number } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const [drawerFlash, setDrawerFlash] = useState(false);
  const [blind, setBlind] = useState(false);
  const [blindText, setBlindText] = useState('');
  const [blockMsg, setBlockMsg] = useState<string | null>(null);
  const [cupToast, setCupToast] = useState<string | null>(null);
  const [buyMsg, setBuyMsg] = useState<string | null>(null);
  const prevCup = useRef(false);

  // 桌面战术判定（隐蔽度 / 拥挤度 / 违禁品暴露 / 书墙掩体 / 碰倒水杯）——纯函数实时计算
  const tactics = computeTactics(desktop, teacherPos);

  // 拥挤导致"手肘碰倒水杯"：仅在状态由安全转为拥挤的那一刻弹一次提示
  useEffect(() => {
    if (tactics.cupKnocked && !prevCup.current) {
      setCupToast('哐当！手肘碰倒了水杯，水洒了一桌——快擦干，不然会被发现。');
      const t = setTimeout(() => setCupToast(null), 5000);
      prevCup.current = true;
      return () => clearTimeout(t);
    }
    if (!tactics.cupKnocked) prevCup.current = false;
    return undefined;
  }, [tactics.cupKnocked]);

  const radar = RADAR[teacherPos] ?? RADAR.PODIUM;
  const danger = radar.danger;

  const flashDrawer = () => {
    setDrawerFlash(false);
    setTimeout(() => setDrawerFlash(true), 10);
    drawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  // 指针捕获式拖拽：抓起的物品（及其上堆叠物）整组移动，松手归位到最上层
  const onItemPointerDown = (e: ReactPointerEvent, it: DeskItem) => {
    const board = boardRef.current;
    if (!board) return;
    const rect = board.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const sz = sizeOf(it);
    const hw = (sz.w / 2) / rect.width * 100;
    const hh = (sz.h / 2) / rect.height * 100;
    // 找到"压在它上面"的物品（层级更高，且中心落在其 footprint 内）
    const followers = desktop
      .filter(
        (a) =>
          a.id !== it.id &&
          a.zIndex > it.zIndex &&
          Math.abs(a.coordinates.x - it.coordinates.x) < hw &&
          Math.abs(a.coordinates.y - it.coordinates.y) < hh,
      )
      .map((a) => a.id);
    if (followers.length) liftDesktopGroup(it.id, followers);
    else moveDesktopItem(it.id, it.coordinates.x, it.coordinates.y); // 单件：置顶
    drag.current = {
      id: it.id,
      dx: px - it.coordinates.x,
      dy: py - it.coordinates.y,
      followers,
      lastX: it.coordinates.x,
      lastY: it.coordinates.y,
    };
    setDraggingId(it.id);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onItemPointerMove = (e: ReactPointerEvent, it: DeskItem) => {
    if (drag.current?.id !== it.id) return;
    const board = boardRef.current;
    if (!board) return;
    const rect = board.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const nx = px - drag.current.dx;
    const ny = py - drag.current.dy;
    const ddx = nx - drag.current.lastX;
    const ddy = ny - drag.current.lastY;
    // base 与 followers 同步平移（bump=false 保持堆叠顺序）
    moveDesktopItem(it.id, nx, ny, false);
    if (drag.current.followers.length) {
      const st = useDeskStore.getState().desktop;
      drag.current.followers.forEach((fid) => {
        const f = st.find((x) => x.id === fid);
        if (f) moveDesktopItem(fid, f.coordinates.x + ddx, f.coordinates.y + ddy, false);
      });
    }
    drag.current.lastX = nx;
    drag.current.lastY = ny;
  };
  const onItemPointerUp = (e: ReactPointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const base = drag.current?.id;
    drag.current = null;
    setDraggingId(null);
    // 松手时若落在桌面"柜筒口"（凹陷区）内，则收入柜筒
    if (base) {
      const item = useDeskStore.getState().desktop.find((x) => x.id === base);
      const bay = desk.structure.drawerBay;
      if (item && bay && item.coordinates.x >= bay.x && item.coordinates.x <= bay.x + bay.w && item.coordinates.y >= bay.y && item.coordinates.y <= bay.y + bay.h) {
        moveToDrawer(base);
      }
    }
  };

  // 柜筒侧剖视：点击最上层直接抽出；点击被压住的下层 → 提示先搬开
  const onSlabClick = (id: string, isTop: boolean, above: { name: string }[]) => {
    if (isTop) {
      const it = drawer.items.find((x) => x.id === id);
      const r: ExtractResult = extractFromDrawer(id, it?.thickness ?? 5);
      setBlockMsg(r.torn ? '抽出来了——书脊被扯裂了！' : null);
    } else {
      const top = above[0];
      setBlockMsg(`上面压着《${top.name}》，你需要先搬开。`);
    }
  };
  const startBlind = () => {
    setBlind(true);
    setBlindText(BLIND_REACH_TEXTS[Math.floor(Math.random() * BLIND_REACH_TEXTS.length)]);
  };

  // 军训期封闭在校，出不了校门；发书日之后才能绕去校门口书店
  const canBuy = day > MILITARY_TRAINING_DAYS;
  // 自购教辅：学校不发的《五三》《必刷题》，得自己花零花钱买，买回来直接压进桌斗最外层
  const onBuy = (id: string, name: string, price: number) => {
    if (!canBuy) {
      setBuyMsg('军训期封闭在校，出不了校门——等发书之后再绕去书店。');
      return;
    }
    if (purchasedBooks.includes(id)) {
      setBuyMsg(`${name}你已经买过了，别重复花钱。`);
      return;
    }
    if (cash < price) {
      setBuyMsg(`零花钱不够：${name} 要 ${price} 块，你还差 ${price - cash} 块。`);
      return;
    }
    const ok = buyWorkbook(id);
    setBuyMsg(ok ? `买下了${name}，抱回座位塞进桌斗最外层。` : '没买成。');
    if (ok) flashDrawer(); // 让柜筒闪一下：书确实被塞进去了
  };

  const bay = desk.structure.drawerBay;

  return (
    <section className="desk">
      {/* 老师视角雷达：右上角，实时反映站位；后门（背后）时边缘泛红 */}
      <div className={`radar radar--${radar.zone}${danger ? ' radar--danger' : ''}`}>
        <div className="radar__title">老师视角</div>
        <div className="radar__scope">
          <span className={`radar__pip${radar.zone === 'front' ? ' radar__pip--on' : ''}`} data-zone="front">讲台</span>
          <span className={`radar__pip${radar.zone === 'back' ? ' radar__pip--on' : ''}`} data-zone="back">后门</span>
          <span className={`radar__pip${radar.zone === 'out' ? ' radar__pip--on' : ''}`} data-zone="out">巡视中</span>
        </div>
        <div className="radar__state">{radar.label}</div>
      </div>

      <div className="desk__title">我的书桌<span className="desk__hint">拖动归位 · 双击书本翻面（平放⇄立放） · 拖到右下角"柜筒口"收进桌斗。</span></div>

      {/* 战术 HUD：隐蔽度 / 拥挤度 / 违禁品暴露 / 书墙掩体 */}
      <div className={`desk-hud${tactics.cupKnocked ? ' desk-hud--crowded' : ''}`}>
        <div className="desk-hud__row">
          <span className="desk-hud__label">隐蔽度</span>
          <span className="desk-hud__bar">
            <span
              className="desk-hud__fill"
              style={{ width: `${tactics.concealment}%`, background: tactics.concealment > 55 ? '#3f8f5a' : tactics.concealment > 30 ? '#c79a2e' : '#b23428' }}
            />
          </span>
          <span className="desk-hud__num">{tactics.concealment}</span>
        </div>
        <div className="desk-hud__row">
          <span className="desk-hud__label">拥挤度</span>
          <span className="desk-hud__bar">
            <span
              className="desk-hud__fill desk-hud__fill--crowd"
              style={{ width: `${Math.round(tactics.crowdingRatio * 100)}%` }}
            />
          </span>
          <span className="desk-hud__num">{Math.round(tactics.crowdingRatio * 100)}%</span>
        </div>
        <div className="desk-hud__tags">
          {tactics.wallActive && (
            <span className="desk-hud__tag desk-hud__tag--good">书墙掩体 +30%</span>
          )}
          {tactics.hiddenContraband.length > 0 && (
            <span className="desk-hud__tag desk-hud__tag--good">已藏好：{tactics.hiddenContraband.join('、')}</span>
          )}
          {tactics.caughtNow.length > 0 && (
            <span className="desk-hud__tag desk-hud__tag--bad">
              {teacherPos === 'BEHIND' ? '背后贴脸！' : '顶层暴露：'}
              {tactics.caughtNow.join('、')} 会被抓
            </span>
          )}
          {tactics.isCrowded && !tactics.cupKnocked && (
            <span className="desk-hud__tag desk-hud__tag--warn">太挤 · 写字空间压缩 · 作业 +20%</span>
          )}
          {tactics.cupKnocked && (
            <span className="desk-hud__tag desk-hud__tag--bad">手肘碰倒水杯！</span>
          )}
        </div>
      </div>

      {/* 桌面：拟物木纹 + 划痕 + 涂鸦 + 边缘高光/阴影 */}
      <div className="desk-surface" ref={boardRef}>
        {/* 涂鸦（纯装饰，不挡交互） */}
        <svg className="desk-doodle desk-doodle--heart" viewBox="0 0 40 40" aria-hidden>
          <path d="M20 32 L6 18 A8 8 0 1 1 20 12 A8 8 0 1 1 34 18 Z" fill="none" stroke="rgba(120,40,40,0.5)" strokeWidth="1.5" />
        </svg>
        <svg className="desk-doodle desk-doodle--scrawl" viewBox="0 0 80 24" aria-hidden>
          <path d="M4 18 Q20 4 36 16 T76 10" fill="none" stroke="rgba(40,40,40,0.35)" strokeWidth="1.4" />
        </svg>
        <svg className="desk-doodle desk-doodle--figure" viewBox="0 0 24 40" aria-hidden>
          <circle cx="12" cy="7" r="5" fill="none" stroke="rgba(40,40,40,0.35)" strokeWidth="1.4" />
          <path d="M12 12 L12 28 M12 16 L4 22 M12 16 L20 22 M12 28 L6 38 M12 28 L18 38" fill="none" stroke="rgba(40,40,40,0.35)" strokeWidth="1.4" />
        </svg>

        {desktop.map((it) => {
          const sz = sizeOf(it);
          const style = {
            left: `${it.coordinates.x}%`,
            top: `${it.coordinates.y}%`,
            width: sz.w,
            height: sz.h,
            zIndex: it.zIndex,
            ['--depth' as string]: it.thickness,
          } as CSSProperties;
          const isBook = it.type === 'BOOK';
          const isVertical = it.posture === 'VERTICAL';
          // 分班后新教材的书页状态：高一学得好 → 复习过的折角；没学好 → 空白
          const reviewNote = it.review === 'dogeared'
            ? ' · 高一啃得扎实，书页留着复习时折的角'
            : it.review === 'blank' ? ' · 高一没学扎实，几乎空白' : '';
          return (
            <div
              key={it.id}
              className={[
                'desk-item',
                `desk-item--${it.type.toLowerCase()}`,
                `desk-item--${it.posture.toLowerCase()}`,
                draggingId === it.id ? 'is-dragging' : '',
                it.isTorn ? 'is-torn' : '',
                it.review ? `desk-item--${it.review}` : '',
              ].join(' ')}
              style={style}
              onPointerDown={(e) => onItemPointerDown(e, it)}
              onPointerMove={(e) => onItemPointerMove(e, it)}
              onPointerUp={onItemPointerUp}
              onDoubleClick={() => isBook && togglePosture(it.id)}
              title={`${isBook ? '双击翻面（平放 / 立放）' : it.name}${reviewNote}`}
            >
              {it.review === 'dogeared' && <span className="desk-item__dogear" aria-hidden />}
              {/* 立放的书：靠在右侧书立上，书脊朝外 */}
              {isBook && isVertical && <span className="desk-bookend" aria-hidden />}
              <span className="desk-item__name">{it.name}</span>
              {isBook && (
                <button
                  className="desk-item__flip"
                  title="翻面"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); togglePosture(it.id); }}
                >
                  ⇄
                </button>
              )}
              <button
                className="desk-item__tobay"
                title="收入柜筒"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); moveToDrawer(it.id); }}
              >
                ↓
              </button>
              {it.isTorn && <span className="desk-item__torn">裂</span>}
            </div>
          );
        })}

        {/* 桌面上的"柜筒口"：凹陷黑洞，拖入或点击即收进桌斗 */}
        {desk.structure.hasDrawer && bay && (
          <button
            className="desk-hole"
            style={{ left: `${bay.x}%`, top: `${bay.y}%`, width: `${bay.w}%`, height: `${bay.h}%` }}
            onClick={flashDrawer}
            title="柜筒口 · 把东西拖进来，或点击展开桌斗"
          >
            <span className="desk-hole__label">柜筒口</span>
          </button>
        )}
      </div>

      {/* 柜筒：侧剖视（长条形扁平空心盒子），按厚度叠放 */}
      <div className={`pod${drawerFlash ? ' pod--flash' : ''}`} ref={drawerRef}>
        <div className="pod__label">
          桌斗 · 侧剖视<span className="pod__sub">——只有前面开口，从侧面看里面</span>
          {drawer.items.some((it) => it.review) && (
            <span className="pod__review-legend">分班新教材：折角 = 高一学得扎实 / 空白 = 高一没留下什么</span>
          )}
        </div>
        <div className={`pod__box${blind ? ' pod__box--blind' : ''}`}>
          {/* column-reverse：数组 0 号（最深处）沉底，最后一项（最外层）在最上 */}
          {drawer.items.map((it, i) => {
            const isTop = i === drawer.items.length - 1;
            const above = drawer.items.slice(i + 1);
            return (
              <button
                key={it.id}
                className={[
                  'pod__slab',
                  `pod__slab--${it.type.toLowerCase()}`,
                  isTop ? 'pod__slab--top' : '',
                  it.review ? `pod__slab--${it.review}` : '',
                ].join(' ')}
                style={{ height: `${Math.max(8, it.thickness * SLAB_UNIT)}px` }}
                onClick={() => onSlabClick(it.id, isTop, above)}
                title={`${it.name}${it.review === 'dogeared' ? ' · 复习过的折角' : it.review === 'blank' ? ' · 几乎空白' : ''} · ${isTop ? '最上层，点击抽出' : '被压住了，先搬开上面的'}`}
              >
                <span className="pod__slab-name">{it.name}</span>
                {it.review && (
                  <span className={`pod__slab-review pod__slab-review--${it.review}`}>
                    {it.review === 'dogeared' ? '折角' : '空白'}
                  </span>
                )}
                {isTop && <span className="pod__slab-hint">抽</span>}
              </button>
            );
          })}
          {drawer.items.length === 0 && <div className="pod__empty">空空如也</div>}
          {blind && (
            <div className="pod__blind">
              <p>眼前一片漆黑，你只能靠手摸……</p>
              <p className="pod__blind-text">{blindText}</p>
              <button className="pod__blind-stop" onClick={() => setBlind(false)}>停手</button>
            </div>
          )}
        </div>
        {blockMsg && <div className="pod__block">⚠ {blockMsg}</div>}
        <div className="pod__actions">
          {!blind && (
            <button className="pod__blind-btn" onClick={startBlind} title="老师不在时盲摸，随机弹出触觉描述">
              盲摸
            </button>
          )}
        </div>
      </div>

      {/* 书店 · 自购教辅：学校统一征订 ≠ 自己花钱买的品牌教辅 */}
      <div className="bookshop">
        <div className="bookshop__head">
          <span className="bookshop__title">校门口书店 · 自购教辅</span>
          <span className="bookshop__cash">零花钱 ¥{cash}</span>
        </div>
        <p className="bookshop__note">
          课代表发的是学校统一征订的《配套导学案》和同步练习；《五三》《必刷题》这类品牌教辅只能自己掏钱买。
          买回来会压进桌斗最外层，晚修才会多出对应的刷题任务。
        </p>
        {!canBuy && <p className="bookshop__lock">军训期封闭在校，出不了校门。发书日之后才逛得了书店。</p>}
        <div className="bookshop__list">
          {SELF_BOUGHT_BOOKS.map((b) => {
            const owned = purchasedBooks.includes(b.id);
            const tooPoor = cash < b.price;
            return (
              <div key={b.id} className={`bookshop__row${owned ? ' bookshop__row--owned' : ''}`}>
                <div className="bookshop__info">
                  <span className="bookshop__name">{b.name}</span>
                  <span className="bookshop__desc" title={b.desc}>{b.desc}</span>
                </div>
                <span className={`bookshop__price${tooPoor ? ' bookshop__price--short' : ''}`}>¥{b.price}</span>
                <button
                  className={`bookshop__buy${owned ? ' bookshop__buy--owned' : ''}`}
                  onClick={() => onBuy(b.id, b.name, b.price)}
                  title={owned ? '已经买过了' : tooPoor ? '零花钱不够' : !canBuy ? '军训期出不了校门' : '买下并塞进桌斗'}
                >
                  {owned ? '已买' : '买一本'}
                </button>
              </div>
            );
          })}
        </div>
        {buyMsg && (
          <div className="bookshop__msg" role="status">
            <span>{buyMsg}</span>
            <button className="bookshop__msg-close" onClick={() => setBuyMsg(null)}>×</button>
          </div>
        )}
      </div>

      {/* 书桌页底部常驻自由文字输入框：可直接写「把小说藏在词典下面」，由 IntentEngine 调用拖拽函数 */}
      <FreeInput mode="desk" />

      {/* 危险：老师在背后/后门，贴近座位 —— 视口边缘泛红警告 */}
      {danger && (
        <div className="teacher-danger" aria-hidden>
          <span className="teacher-danger__text">⚠ 老师在靠近，请注意你的动作幅度。</span>
        </div>
      )}

      {/* 拥挤导致的"碰倒水杯"事件提示（状态由安全转拥挤时弹一次） */}
      {cupToast && (
        <div className="desk-cup-toast" role="alert">
          <span>💧 {cupToast}</span>
          <button className="desk-cup-toast__close" onClick={() => setCupToast(null)}>×</button>
        </div>
      )}
    </section>
  );
}
