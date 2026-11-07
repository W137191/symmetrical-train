// 桌子系统 Store（第一阶段：硬核物理数据结构 + 基础动作）
// 设计要点：
// - DeskItem 不是简单数组元素，带物理属性：posture（平/竖）、thickness（厚度 1-10）、
//   coordinates（桌面自由坐标，百分比）、zIndex（渲染层级）、isTorn（撕裂）。
// - DrawerStack 是从底到顶的数组：index 0 最深处，最后一项最靠近开口（最外层）。
// - 抽取物理：所需最小力度 = thickness；薄物（≤3）用力超过 safeMax（thickness+3）会撕裂。
//   第二阶段会在此之上接「视线遮挡判定」与「撕裂 QTE」。

import { create } from 'zustand';
import { INITIAL_DESKTOP, INITIAL_DRAWER, DEFAULT_DESK } from '../data/desk';
import type { BookBatch, PurchasableBook } from '../data/desk';

export type DeskItemType = 'BOOK' | 'PAPER' | 'SUPPLIES' | 'FOOD' | 'CONTRABAND';
export type DeskPosture = 'FLAT' | 'VERTICAL';

export interface DeskItem {
  id: string;
  name: string; // 例如 "数学必修一"、"物理试卷"、"电子表"、"卷纸"
  type: DeskItemType;
  posture: DeskPosture; // 平放或竖放
  thickness: number; // 厚度 1-10，决定抽屜阻力与是否容易撕裂
  coordinates: { x: number; y: number }; // 桌面自由坐标（百分比 0-100）
  zIndex: number; // 渲染层级，决定谁压在谁上面
  isTorn?: boolean; // 是否被撕裂
  // 分班后新教材的书页状态（由高一熟练度继承）：dogeared=复习过的折角 / blank=几乎空白
  // 高一旧书与自购教辅不带此字段。
  review?: 'dogeared' | 'blank';
  // 自然语言动作解析用的别名：例如「小说」也常被叫成《无人生还》、「词典」也叫《牛津高阶》。
  aliases?: string[];
}

export interface DrawerStack {
  // 柜筒是一个从底到顶的数组。index 0 是最深处，最后一个是靠近开口的最外层。
  items: DeskItem[];
}

export interface ExtractResult {
  success: boolean;
  torn: boolean;
}

// 自然语言书桌动作的执行结果：ok + 给玩家看的沉浸叙述（由 IntentEngine 转进反馈流）
export interface DeskActionResult {
  ok: boolean;
  text: string;
}

// ===== 整桌（桌面 + 桌腿等部件）规格 =====
// 第二阶段之前的"桌子本身"模型：把桌面尺寸 / 材质 / 结构 / 与桌腿的衔接都结构化，
// 既能在 UI 呈现规格，也能驱动玩法（承载、稳定性、声响被老师听见等）。

export type DeskMaterial = 'WOOD' | 'STEEL_WOOD' | 'PLASTIC' | 'PARTICLE_BOARD';
export type LegMaterial = 'STEEL' | 'IRON' | 'WOOD' | 'ALUMINUM';
export type LegJoint = 'WELD' | 'SCREW' | 'CLIP' | 'GLUE'; // 桌腿与桌面的衔接方式
export type LegPosition = 'FL' | 'FR' | 'BL' | 'BR'; // 前左 / 前右 / 后左 / 后右

// 尺寸规格（cm）：length 桌面前后向、width 左右向、thickness 板厚、height 上表面离地高
export interface DeskDimensions {
  length: number;
  width: number;
  thickness: number;
  height: number;
}

// 材质属性：底色（CSS）/ 摩擦 / 硬度 / 声响 / 抗划痕
export interface DeskMaterialSpec {
  type: DeskMaterial;
  color: string;
  friction: number; // 0-1，表面摩擦，影响物品滑动、拖拽手感
  hardness: number; // 0-10，抗磕碰
  soundFactor: number; // 0-1，敲击 / 掉落声响，越高越易被老师听见
  scratchResistance: number; // 0-1，抗划痕
}

// 单条桌腿：位置 + 材质 + 与桌面的衔接方式 + 腿长
export interface DeskLeg {
  id: string;
  position: LegPosition;
  material: LegMaterial;
  joint: LegJoint;
  length: number; // cm
}

// 结构组成：桌腿集合 + 围板/桌斗骨架 + 是否带柜筒（衔接抽屉系统）+ 柜筒开孔位置 + 承重上限
export interface DeskStructure {
  legs: DeskLeg[];
  apron: boolean; // 是否有围板 / 桌斗骨架
  hasDrawer: boolean; // 是否带柜筒（与现有 DrawerStack 衔接）
  drawerBay?: { x: number; y: number; w: number; h: number }; // 柜筒开孔占桌面比例（%）
  maxLoadKg: number; // 承重上限
}

// 整桌实体
export interface Desk {
  id: string;
  name: string;
  dimensions: DeskDimensions;
  material: DeskMaterialSpec;
  structure: DeskStructure;
}

interface DeskState {
  desk: Desk; // 整桌规格（桌面 / 材质 / 结构 / 桌腿）
  desktop: DeskItem[];
  drawer: DrawerStack;
  distributedBatches: string[]; // 已发放批次 id（防同一批次重复塞满抽屉）
  purchasedBooks: string[];      // 已【自购】的品牌教辅 id（学校不发的《五三》《必刷题》等）
  // 动作
  // 发书日 / 后续批次：把一批教科书 / 作业本 / 统一征订资料 / 卷子砸到桌面并塞进柜筒（按 id 去重）
  applyBookBatch: (batch: BookBatch) => void;
  // 自购教辅：花现金买回来的《五三》《必刷题》等，塞进柜筒最外层并登记 id（按 id 去重）
  addPurchasedBook: (book: PurchasableBook) => void;
  // 选科分班：收走高一的必修教科书 / 作业本 / 导学案 / 单元测试卷，保留私人物品与自购教辅
  clearFreshmanBooks: () => void;
  // 重开一局：桌面与柜筒回到"发书前"状态
  resetDesk: () => void;
  moveDesktopItem: (id: string, x: number, y: number, bump?: boolean) => void;
  // 抓取一件物品时，把它与其上堆叠的物品整组抬起（保持组内上下顺序，整体压到最上层）
  liftDesktopGroup: (baseId: string, followerIds: string[]) => void;
  moveToDrawer: (id: string) => void;
  extractFromDrawer: (id: string, force: number) => ExtractResult;
  // 朝向：书本横向平放（FLAT）/ 竖向立放（VERTICAL），可在桌面自由切换并持久保持
  setPosture: (id: string, posture: DeskPosture) => void;
  togglePosture: (id: string) => void;
  // 自由文字动作「把小说藏在词典下面」：自动把目标移到掩体坐标、重排层级，让掩体压在目标之上。
  // 目标 / 掩体若还在柜筒里，会先按厚度安全抽出到桌面，再完成位置更替。
  hideUnder: (targetId: string, coverId: string) => DeskActionResult;
}

// 坐标限制在桌面范围内（百分比 0-100）
const clamp = (v: number): number => Math.max(0, Math.min(100, v));
// 薄物用力过猛的撕裂阈值：超过 thickness+3 即可能扯裂（仅对 ≤3 的薄物生效）
const safeMaxForce = (thickness: number): number => thickness + 3;
// 柜筒内取一件放回桌面的落点（随机散开，避免叠在同一格）
const dropSpot = () => ({ x: 20 + Math.random() * 50, y: 20 + Math.random() * 40 });

export const useDeskStore = create<DeskState>((set, get) => ({
  desk: DEFAULT_DESK,
  desktop: INITIAL_DESKTOP,
  drawer: INITIAL_DRAWER,
  distributedBatches: [],
  purchasedBooks: [],

  // 分批次发书：桌面追加"砸下来的"物品（自动接到最高层级之上），柜筒追加"塞进去的"物品。
  // 两处都按 id 去重，且批次 id 记入 distributedBatches —— 存读档 / 重复推进都不会把抽屉塞两遍。
  applyBookBatch: (batch) =>
    set((s) => {
      if (s.distributedBatches.includes(batch.id)) return {};
      let z = s.desktop.reduce((m, it) => Math.max(m, it.zIndex), 0);
      const newDesktop = batch.desktop
        .filter((it) => !s.desktop.some((d) => d.id === it.id))
        .map((it) => ({ ...it, zIndex: ++z }));
      const drawerIds = new Set(s.drawer.items.map((it) => it.id));
      const newDrawer = batch.drawer.filter((it) => !drawerIds.has(it.id));
      return {
        desktop: [...s.desktop, ...newDesktop],
        // 新发的书追加到数组末尾 = 压在柜筒最外层（开口处），玩家一低头先看见它们
        drawer: { items: [...s.drawer.items, ...newDrawer] },
        distributedBatches: [...s.distributedBatches, batch.id],
      };
    }),

  // 自购教辅：这类书不来自课代表发放，只能自己买；买回来直接压在柜筒最外层（开口处）
  addPurchasedBook: (book) =>
    set((s) => {
      if (s.purchasedBooks.includes(book.id)) return {};
      const already = s.drawer.items.some((it) => it.id === book.id);
      const item: DeskItem = {
        id: book.id, name: book.name, type: 'BOOK', posture: 'FLAT',
        thickness: book.thickness, coordinates: { x: 50, y: 50 }, zIndex: 0,
      };
      return {
        drawer: { items: already ? s.drawer.items : [...s.drawer.items, item] },
        purchasedBooks: [...s.purchasedBooks, book.id],
      };
    }),

  // 选科分班：课桌清空高一旧书（必修教材 / 作业本 / 导学案 / 同步练习 / 单元卷）。
  // 家里带来的私人物品与花现金自购的品牌教辅（高考还能用）必须留下；按 id 精确判定，不误删新教材。
  clearFreshmanBooks: () =>
    set((s) => {
      const isFreshman = (it: DeskItem) =>
        (it.id.startsWith('tb-') || it.id.startsWith('nb-') || it.id.startsWith('da-') || it.id.startsWith('tp-'))
        && !s.purchasedBooks.includes(it.id);
      return {
        desktop: s.desktop.filter((it) => !isFreshman(it)),
        drawer: { items: s.drawer.items.filter((it) => !isFreshman(it)) },
      };
    }),

  // 重开一局：回到发书前的空柜筒 + 只有私人物品的桌面（清空发放与自购记录）
  resetDesk: () =>
    set({ desk: DEFAULT_DESK, desktop: INITIAL_DESKTOP, drawer: INITIAL_DRAWER, distributedBatches: [], purchasedBooks: [] }),

  // 拖拽/移动桌面物品：更新坐标；bump=true（默认）时把 zIndex 置为当前最高层级 + 1，
  // bump=false 仅移动坐标、不改层级（用于"整组搬运"时保持堆叠顺序）。
  moveDesktopItem: (id, x, y, bump = true) =>
    set((s) => {
      const top = s.desktop.reduce((m, it) => Math.max(m, it.zIndex), 0);
      return {
        desktop: s.desktop.map((it) =>
          it.id === id
            ? { ...it, coordinates: { x: clamp(x), y: clamp(y) }, zIndex: bump ? top + 1 : it.zIndex }
            : it,
        ),
      };
    }),

  // 抬起整组：base 在下、其上的物品（followers）按原顺序叠在 base 上方，整组压到最上层。
  liftDesktopGroup: (baseId, followerIds) =>
    set((s) => {
      const maxZ = s.desktop.reduce((m, it) => Math.max(m, it.zIndex), 0);
      const fSet = new Set(followerIds);
      const sorted = s.desktop
        .filter((it) => fSet.has(it.id))
        .sort((a, b) => a.zIndex - b.zIndex); // 原层级低者新层级也低，保持组内顺序
      let z = maxZ + 1;
      const updates: Record<string, number> = { [baseId]: z++ };
      sorted.forEach((f) => { updates[f.id] = z++; });
      return {
        desktop: s.desktop.map((it) => (updates[it.id] != null ? { ...it, zIndex: updates[it.id] } : it)),
      };
    }),

  // 把桌面物品放入柜筒：保留原有朝向（柜内平铺堆叠，朝向仅影响取出后的桌面姿态），
  // 清除桌面坐标，压到最外层（开口处），便于下次抽取
  moveToDrawer: (id) =>
    set((s) => {
      const item = s.desktop.find((it) => it.id === id);
      if (!item) return {};
      // 保留 posture，使"摆放状态可正确保持"：取出后回到原朝向
      const inDrawer: DeskItem = { ...item, coordinates: { x: 50, y: 50 } };
      return {
        desktop: s.desktop.filter((it) => it.id !== id),
        drawer: { items: [...s.drawer.items, inDrawer] },
      };
    }),

  // 从柜筒抽取：force 与厚度博弈。成功则放回桌面（置顶）；薄物过猛则撕裂。
  extractFromDrawer: (id, force) => {
    const s = get();
    const idx = s.drawer.items.findIndex((it) => it.id === id);
    if (idx < 0) return { success: false, torn: false };

    const item = s.drawer.items[idx];
    const required = item.thickness;
    if (force < required) return { success: false, torn: false }; // 力度不够，没抽动

    const torn = item.thickness <= 3 && force > safeMaxForce(item.thickness);
    const top = s.desktop.reduce((m, it) => Math.max(m, it.zIndex), 0);

    set((st) => ({
      drawer: { items: st.drawer.items.filter((_, i) => i !== idx) },
      // 取出后恢复物品原朝向（保持摆放状态），撕裂标记保留
      desktop: [
        ...st.desktop,
        { ...item, isTorn: torn ? true : item.isTorn, coordinates: dropSpot(), zIndex: top + 1 },
      ],
    }));

    return { success: true, torn };
  },

  // 设定某桌面物品的朝向（横向平放 / 竖向立放）
  setPosture: (id, posture) =>
    set((s) => ({
      desktop: s.desktop.map((it) => (it.id === id ? { ...it, posture } : it)),
    })),

  // 在横向平放 / 竖向立放之间切换（书本专属；其它类型无需朝向）
  togglePosture: (id) =>
    set((s) => ({
      desktop: s.desktop.map((it) =>
        it.id === id ? { ...it, posture: it.posture === 'FLAT' ? 'VERTICAL' : 'FLAT' } : it,
      ),
    })),

  // ===== 自由文字动作：把某物藏到另一物下面 =====
  // 这是「拖拽函数」的程序化入口：坐标更替 + 整桌层级重排，掩体必定压在目标之上，
  // 于是 computeTactics 的 overlaps / zIndex 判定会把它算进 hiddenContraband。
  hideUnder: (targetId, coverId) => {
    if (targetId === coverId) return { ok: false, text: '不能把自己藏在自己底下。' };

    // 目标或掩体还在柜筒里：先按自身厚度安全抽出（不撕裂），统一到桌面再摆
    const pullToDesktop = (id: string): void => {
      const st = get();
      const inDrawer = st.drawer.items.find((it) => it.id === id);
      if (inDrawer) get().extractFromDrawer(id, inDrawer.thickness);
    };
    pullToDesktop(targetId);
    pullToDesktop(coverId);

    const s = get();
    const target = s.desktop.find((it) => it.id === targetId);
    const cover = s.desktop.find((it) => it.id === coverId);
    if (!target || !cover) return { ok: false, text: '东西不在桌面上，没法藏。' };

    // 其它物品按原顺序排在下层；目标倒数第二；掩体最上层
    const others = s.desktop
      .filter((it) => it.id !== targetId && it.id !== coverId)
      .sort((a, b) => a.zIndex - b.zIndex);
    let z = 1;
    const zOf: Record<string, number> = {};
    others.forEach((it) => { zOf[it.id] = z++; });
    zOf[targetId] = z++;
    zOf[coverId] = z++;

    set({
      desktop: s.desktop.map((it) => ({
        ...it,
        zIndex: zOf[it.id],
        ...(it.id === targetId
          ? {
              coordinates: { x: clamp(cover.coordinates.x + 1), y: clamp(cover.coordinates.y + 1) },
              posture: 'FLAT' as DeskPosture,
            }
          : {}),
      })),
    });

    // 叙述优先用别名里的书名（《无人生还》），让反馈不是干巴巴的物品名
    const alias = (target.aliases ?? []).find((a) => a.length >= 4) ?? target.name;
    const label = `《${alias}》`;
    const text = target.type === 'CONTRABAND'
      ? `你悄悄把${label}塞到${cover.name}背后，完美挡住了老师的视线。`
      : `你把${label}压到${cover.name}底下，桌面顿时清爽了些。`;
    return { ok: true, text };
  },
}));
