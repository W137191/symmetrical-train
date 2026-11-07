// 桌子系统种子数据：桌面自由摆放的物品 + 柜筒（从底到顶的堆叠）+ 分批次发书队列。
// 数据驱动：新增/调整起始桌面布局与发放时间线只改这里，不碰逻辑。
// 开学时间线：发书前桌面只有私人物品、柜筒是空的；教科书/作业本/教辅/卷子按 BOOK_BATCHES
// 逐批砸下来，储物空间是被逐渐塞满的（第一次严峻考验发生在发书日）。

import type { DeskItem, DrawerStack, Desk } from '../store/deskStore';
import type { Track } from '../store/types';
import {
  BOOK_DISTRIBUTION_DAY, WORKBOOK_DAY, TESTPAPER_DAY, TRACK_ASSIGN_DAY,
} from './schedule';
import { CORE_SUBJECTS, TRACK_SUBJECTS, SUBJECT_NAMES, type BookReviewState } from './subjects';

// ===== 尺寸与战术判定（纯函数，数据驱动；UI 渲染与判定共用同一套尺寸表）=====
// 占位尺寸（CSS 实体图层 px）：竖向=书脊窄高，平放=封面宽扁。渲染与面积/重叠判定共用。
export const ITEM_SIZE: Record<string, { w: number; h: number }> = {
  'BOOK|VERTICAL': { w: 22, h: 74 },
  'BOOK|FLAT': { w: 86, h: 22 },
  'PAPER|FLAT': { w: 66, h: 10 },
  'SUPPLIES|FLAT': { w: 34, h: 30 },
  'FOOD|FLAT': { w: 30, h: 30 },
  'CONTRABAND|VERTICAL': { w: 18, h: 58 },
  'CONTRABAND|FLAT': { w: 50, h: 14 },
};
export function sizeOf(it: DeskItem): { w: number; h: number } {
  return ITEM_SIZE[`${it.type}|${it.posture}`] ?? { w: 32, h: 26 };
}

// 桌面名义参考尺寸（px）：把物品 px 尺寸换算成"占桌面百分比"，供面积/重叠判定使用
const REF_W = 560;
const REF_H = 340;
function footprintPct(it: DeskItem): { pw: number; ph: number } {
  const s = sizeOf(it);
  return { pw: (s.w / REF_W) * 100, ph: (s.h / REF_H) * 100 };
}
// 两件桌面物品是否重叠（中心距离小于半宽/半高之和）
function overlaps(a: DeskItem, b: DeskItem): boolean {
  const fa = footprintPct(a);
  const fb = footprintPct(b);
  return (
    Math.abs(a.coordinates.x - b.coordinates.x) < (fa.pw + fb.pw) / 2 &&
    Math.abs(a.coordinates.y - b.coordinates.y) < (fa.ph + fb.ph) / 2
  );
}

export type TeacherSide = 'PODIUM' | 'BEHIND' | 'AWAY';
export type WallSide = 'front' | 'back' | 'left' | 'right' | 'side';

export interface DeskTactics {
  wallSides: WallSide[];        // 当前立书成墙的边（front=顶边 / back=底边 / left / right）
  gazeSide: WallSide | null;    // 老师此刻视线来向
  wallActive: boolean;          // 视线来向正好有书墙遮挡 → 触发掩体 Buff
  coverBonus: number;           // 隐蔽加成（书墙 + 杂物压叠）
  concealment: number;          // 综合隐蔽度 0-100
  crowdingRatio: number;        // 桌面占用率 0-1
  isCrowded: boolean;           // 是否拥挤（写字空间被压缩）
  exposedContraband: string[];  // 顶层违禁品（讲台看得见 → 会被抓）
  hiddenContraband: string[];   // 被压住的违禁品（讲台看不见 → 安全）
  caughtNow: string[];          // 按当前老师站位，此刻会被抓的违禁品
  cupKnocked: boolean;          // 拥挤 + 桌面有杯 → 手肘碰倒风险
}

const CROWD_THRESHOLD = 0.5;   // 占用率判定阈值（已含可玩性放大系数）
const CROWD_SCALE = 8;         // 物理占位 × 可玩性系数（小物件也能堆出拥挤）
const COVER_WALL = 30;         // 书墙掩体加成
const COVER_CLUTTER = 18;      // 每件被压住的违禁品加成（最多算 2 件）
const WALL_MIN = 2;            // 成墙至少需要的立书数量
const BASE_CONCEAL = 40;       // 基础隐蔽度

// 老师视线来向：讲台=正面（桌面顶边）、后门=背面（底边）、巡视中=两侧（左右都可能）
export function teacherGazeSide(pos: TeacherSide): WallSide | null {
  if (pos === 'PODIUM') return 'front';
  if (pos === 'BEHIND') return 'back';
  if (pos === 'AWAY') return 'side';
  return null;
}

// 检测立书（竖向 BOOK）在四条边成墙的情况
function detectWalls(items: DeskItem[]): WallSide[] {
  const v = items.filter((it) => it.type === 'BOOK' && it.posture === 'VERTICAL');
  const sides: WallSide[] = [];
  if (v.filter((it) => it.coordinates.y < 25).length >= WALL_MIN) sides.push('front');
  if (v.filter((it) => it.coordinates.y > 75).length >= WALL_MIN) sides.push('back');
  if (v.filter((it) => it.coordinates.x < 22).length >= WALL_MIN) sides.push('left');
  if (v.filter((it) => it.coordinates.x > 78).length >= WALL_MIN) sides.push('right');
  return sides;
}

// 综合战术判定：隐蔽度、拥挤度、违禁品暴露、书墙掩体、碰倒水杯。纯函数，无副作用。
export function computeTactics(items: DeskItem[], teacherPos: TeacherSide): DeskTactics {
  const wallSides = detectWalls(items);
  const gazeSide = teacherGazeSide(teacherPos);
  // 视线来向正好有书墙：正面/背面墙对应讲台/后门；巡视中（side）则左或右墙任一即可
  const wallActive =
    gazeSide === 'side'
      ? wallSides.includes('left') || wallSides.includes('right')
      : gazeSide != null && wallSides.includes(gazeSide);

  // 违禁品遮挡：被更高层物品压住 → 隐藏（安全）；否则暴露（顶层，会被讲台看见）
  const contraband = items.filter((it) => it.type === 'CONTRABAND');
  const hidden: string[] = [];
  const exposed: string[] = [];
  for (const c of contraband) {
    const covered = items.some((o) => o.id !== c.id && o.zIndex > c.zIndex && overlaps(c, o));
    (covered ? hidden : exposed).push(c.name);
  }

  // 拥挤度：所有物品 footprint 面积之和 / 桌面参考面积，再乘可玩性系数
  const area = items.reduce((sum, it) => {
    const f = footprintPct(it);
    return sum + (f.pw * f.ph) / 100; // pw*ph 已是相对 100×100 的百分比平方
  }, 0);
  const crowdingRatio = Math.min(1, (area / 100) * CROWD_SCALE);
  const isCrowded = crowdingRatio > CROWD_THRESHOLD;
  const cupKnocked = isCrowded && items.some((it) => it.name.includes('杯'));

  // 隐蔽度合成
  let concealment = BASE_CONCEAL;
  concealment += wallActive ? COVER_WALL : 0;
  concealment += Math.min(hidden.length, 2) * COVER_CLUTTER;
  concealment -= exposed.length * 22;
  if (isCrowded) concealment -= 12;
  if (teacherPos === 'BEHIND') concealment -= 30;
  concealment = Math.max(0, Math.min(100, concealment));

  // 当前站位下会被抓的违禁品：背后贴脸全抓；讲台/巡视只看顶层暴露件
  const caughtNow = teacherPos === 'BEHIND' ? contraband.map((c) => c.name) : exposed;

  return {
    wallSides,
    gazeSide,
    wallActive,
    coverBonus: (wallActive ? COVER_WALL : 0) + Math.min(hidden.length, 2) * COVER_CLUTTER,
    concealment,
    crowdingRatio,
    isCrowded,
    exposedContraband: exposed,
    hiddenContraband: hidden,
    caughtNow,
    cupKnocked,
  };
}

// ===== 桌面 / 柜筒初始状态：开学发书之前 =====
// 关键：发书前桌上没有教科书、柜筒是空的。教科书与作业本由 BOOK_BATCHES 按天砸下来，
// 储物空间（桌面 + 柜筒）是被"逐渐塞满"的，而不是开局即满载。
// 桌面只留从家里带来的私人物品；电子表压在小说之上 → 保留"杂物压叠 = 藏好"的战术演示。
export const INITIAL_DESKTOP: DeskItem[] = [
  { id: 'pen-pouch', name: '笔袋', type: 'SUPPLIES', posture: 'FLAT', thickness: 1, coordinates: { x: 20, y: 22 }, zIndex: 1 },
  { id: 'cup', name: '水杯', type: 'FOOD', posture: 'FLAT', thickness: 2, coordinates: { x: 72, y: 20 }, zIndex: 2 },
  { id: 'novel', name: '小说', aliases: ['无人生还', '小说书'], type: 'CONTRABAND', posture: 'FLAT', thickness: 2, coordinates: { x: 44, y: 34 }, zIndex: 3 },
  { id: 'eb-watch', name: '电子表', type: 'CONTRABAND', posture: 'FLAT', thickness: 1, coordinates: { x: 47, y: 35 }, zIndex: 4 },
  // 厚词典：自然语言「把小说藏在词典下面」的掩体，也是桌面唯一能压住违禁品的重型书。
  { id: 'dictionary', name: '词典', aliases: ['牛津高阶', '大词典', '厚书'], type: 'BOOK', posture: 'FLAT', thickness: 8, coordinates: { x: 70, y: 40 }, zIndex: 5 },
];

// 柜筒初始堆叠：index 0 = 最深处（底），最后一项 = 靠近开口的最外层（顶）
// 发书前空空如也，等待第一批教科书与作业本把它塞满。
export const INITIAL_DRAWER: DrawerStack = { items: [] };

// ===== 发书队列：真实开学时间线，分批次下发（数据驱动）=====
// day 为绝对游戏天：第 6 天发书日（军训结束）→ 第 3-4 周教辅 → 第 5-6 周单元卷合集。
export interface BookBatch {
  id: string;          // 批次唯一 id，store 用它去重，防止同一天/存读档重复发放
  day: number;         // 发放日
  title: string;       // 发书事件标题
  desc: string;        // 现场叙述（课代表推车 / 收钱 / 发卷子）
  desktop: DeskItem[]; // 直接砸在桌面上的（等玩家自己整理进柜筒）
  drawer: DeskItem[];  // 当场塞进柜筒的（把抽屉塞满）
}

// 9 门高考科目的必修教科书（语数英政史地物化生），厚度 3-6，崭新且沉重
const TEXTBOOK_DEFS: { key: string; name: string; thickness: number }[] = [
  { key: 'yw', name: '语文·必修一', thickness: 4 },
  { key: 'sx', name: '数学·必修一', thickness: 5 },
  { key: 'yy', name: '英语·必修一', thickness: 4 },
  { key: 'wl', name: '物理·必修一', thickness: 4 },
  { key: 'hx', name: '化学·必修一', thickness: 4 },
  { key: 'sw', name: '生物·必修一', thickness: 3 },
  { key: 'zz', name: '政治·必修一', thickness: 3 },
  { key: 'ls', name: '历史·必修一', thickness: 4 },
  { key: 'dl', name: '地理·必修一', thickness: 3 },
];

const drawerItem = (id: string, name: string, type: DeskItem['type'], thickness: number): DeskItem => ({
  id, name, type, posture: 'FLAT', thickness, coordinates: { x: 50, y: 50 }, zIndex: 0,
});

// 批次一（发书日）：9 本必修教科书 + 9 本基础作业本（非常薄、数量庞大）。此时没有任何教辅。
const BATCH_1: BookBatch = {
  id: 'batch-textbooks',
  day: BOOK_DISTRIBUTION_DAY,
  title: '发书日 · 课代表推车进来了',
  desc: '课代表推着小车进来，一摞摞沉重的教科书"咚"地砸在你桌面上，油墨味混着纸浆味扑上来。新旧书堆在一起，桌斗第一次被塞得合不上——你连放胳膊的地方都快没了。',
  desktop: TEXTBOOK_DEFS.slice(0, 3).map((b, i) => ({
    id: `tb-${b.key}`, name: b.name, type: 'BOOK', posture: 'FLAT', thickness: b.thickness,
    coordinates: { x: 16 + i * 26, y: 42 }, zIndex: 0,
  })),
  drawer: [
    ...TEXTBOOK_DEFS.slice(3).map((b) => drawerItem(`tb-${b.key}`, b.name, 'BOOK', b.thickness)),
    ...TEXTBOOK_DEFS.map((b) => drawerItem(`nb-${b.key}`, `${b.name.split('·')[0]}作业本`, 'PAPER', 1)),
  ],
};

// 批次二（第 3-4 周）：第一单元讲完，课代表收资料费，下发【学校统一征订】的配套导学案与同步练习。
// 重要设定：《五三》《必刷题》这类品牌教辅是【学生自己去书店买的】，学校/课代表绝不统一发放，
// 因此它们不进 BOOK_BATCHES，只能经 SELF_BOUGHT_BOOKS 花现金购买后进入柜筒（见 deskStore/gameStore）。
const BATCH_2: BookBatch = {
  id: 'batch-workbooks',
  day: WORKBOOK_DAY,
  title: '第一单元讲完了 · 发统一征订资料',
  desc: '课代表收了资料费，抱着一摞《配套导学案》和同步练习挨桌发——封面印着学校名，纸薄、装订粗糙。班里有人已经自己买了《五三》摆在桌上，那不在这一摞里。你把发下来的册子摞进已经很挤的桌斗，抽屉又一次被顶开一条缝。',
  desktop: [
    { id: 'da-sx', name: '数学配套导学案', type: 'PAPER', posture: 'FLAT', thickness: 2, coordinates: { x: 30, y: 30 }, zIndex: 0 },
  ],
  drawer: [
    drawerItem('tb-lx-sx', '数学同步练习（学校征订）', 'PAPER', 3),
    drawerItem('tb-lx-wl', '物理同步练习（学校征订）', 'PAPER', 3),
    drawerItem('tb-lx-yy', '英语同步练习（学校征订）', 'PAPER', 3),
    ...TEXTBOOK_DEFS.filter((b) => b.key !== 'sx').map((b) =>
      drawerItem(`da-${b.key}`, `${b.name.split('·')[0]}配套导学案`, 'PAPER', 2)),
  ],
};

// 批次三（第 5-6 周）：下发各科单元测试卷合集
const BATCH_3: BookBatch = {
  id: 'batch-testpapers',
  day: TESTPAPER_DAY,
  title: '单元测临近 · 发卷子合集',
  desc: '临近单元测，各科的单元测试卷合集一沓沓发下来，纸薄得能透光。你已经找不到地方塞了，只能把它们压在桌斗最外面——每次低头都先看见它们。',
  desktop: [],
  drawer: TEXTBOOK_DEFS.map((b) => drawerItem(`tp-${b.key}`, `${b.name.split('·')[0]}单元测试卷合集`, 'PAPER', 1)),
};

export const BOOK_BATCHES: BookBatch[] = [BATCH_1, BATCH_2, BATCH_3];

// ===== 分班后：清空高一旧书，改发难度进阶的选择性必修 + 一轮复习资料 =====
// 高一下末填完选科志愿，高二开学正式分班。课代表收走必修教材/作业本/导学案/单元卷，
// 换上【选择性必修】与《一轮复习资料》：书更厚、卷子更多，柜筒从"几本薄薄的必修"变成"几本厚重的专攻资料"。
// 新书页状态由高一熟练度继承：学得好的科目带「复习过的折角」，没学好的几乎空白。
const SUBJECT_KEY: Record<string, string> = {
  语文: 'yw', 数学: 'sx', 英语: 'yy',
  物理: 'wl', 化学: 'hx', 生物: 'sw',
  政治: 'zz', 历史: 'ls', 地理: 'dl',
};

const ADVANCED_TEXTBOOK_THICKNESS = 9;  // 选择性必修：明显厚于必修（3-5）
const REVIEW_BOOK_THICKNESS = 10;       // 一轮复习资料：最厚的一摞
const QUAL_EXAM_THICKNESS = 2;          // 合格考纲要：非选科只留薄薄一本

type ChosenTrack = '物理类' | '历史类';

function withReview(it: DeskItem, subject: string, reviewBySubject: Record<string, BookReviewState>): DeskItem {
  return { ...it, review: reviewBySubject[subject] ?? 'blank' };
}

// 分班换书批次：由选科结果与高一书页状态动态生成（不写死在 store 里）
export function buildAdvancedBookBatch(
  track: ChosenTrack,
  reviewBySubject: Record<string, BookReviewState>,
  day: number = TRACK_ASSIGN_DAY,
): BookBatch {
  const selected = TRACK_SUBJECTS[track];
  const dropped = SUBJECT_NAMES.filter((s) => !CORE_SUBJECTS.includes(s) && !selected.includes(s));
  const focused = [...CORE_SUBJECTS, ...selected];
  const rv = (subject: string) => reviewBySubject[subject] ?? 'blank';

  // 桌面：三本核心主科的选择性必修直接砸下来（厚度 9，比必修一厚一倍）
  const desktop: DeskItem[] = CORE_SUBJECTS.map((subject, i) => withReview({
    id: `sel-${SUBJECT_KEY[subject]}`,
    name: `${subject}·选择性必修`,
    type: 'BOOK', posture: 'FLAT', thickness: ADVANCED_TEXTBOOK_THICKNESS,
    coordinates: { x: 16 + i * 26, y: 42 }, zIndex: 0,
  }, subject, reviewBySubject));

  const drawer: DeskItem[] = [
    // 选科三科的选择性必修：课表侧重，书最厚
    ...selected.map((subject) => withReview(
      drawerItem(`sel-${SUBJECT_KEY[subject]}`, `${subject}·选择性必修`, 'BOOK', ADVANCED_TEXTBOOK_THICKNESS + 1),
      subject, reviewBySubject,
    )),
    // 六科（语数英 + 选科）的一轮复习资料：一摞压手的厚砖头
    ...focused.map((subject) => withReview(
      drawerItem(`rev-${SUBJECT_KEY[subject]}`, `《一轮复习资料》${subject}`, 'BOOK', REVIEW_BOOK_THICKNESS),
      subject, reviewBySubject,
    )),
    // 一轮复习配套真题卷：分班后试卷明显变多
    ...focused.map((subject) => withReview(
      drawerItem(`rvp-${SUBJECT_KEY[subject]}`, `${subject}一轮复习真题卷`, 'PAPER', 2),
      subject, reviewBySubject,
    )),
    // 非选科：只留薄薄的合格考纲要，高考不再考
    ...dropped.map((subject) => withReview(
      drawerItem(`qual-${SUBJECT_KEY[subject]}`, `${subject}学业水平合格考纲要`, 'PAPER', QUAL_EXAM_THICKNESS),
      subject, reviewBySubject,
    )),
  ];

  const folded = focused.filter((s) => rv(s) === 'dogeared');
  const foldNote = folded.length
    ? `有几本你高一啃得扎实，边角已经被你折出了复习时留下的痕迹：${folded.join('、')}。`
    : '六本新书都白得晃眼，一页折角都没有——高一那点东西，看来是没留下什么。';

  return {
    id: `batch-advanced-${track}`,
    day,
    title: '分班了 · 高一的旧书被收走',
    desc: `课代表推着空车来收必修教材、作业本和那摞导学案，桌斗一下子空了半截。转头又抱来一摞新的：《选择性必修》和《一轮复习资料》，一本比一本压手，卷子塞得抽屉合不上。${foldNote}${track === '历史类' ? '历政地的专攻资料摞在最外面，物化生只剩三本薄薄的合格考纲要。' : '物化生的专攻资料摞在最外面，历政地只剩三本薄薄的合格考纲要。'}`,
    desktop,
    drawer,
  };
}

// 分班之后的第 36 天：不再发高一单元测试卷，改发一轮复习专攻卷（书页状态同样继承高一熟练度）
function buildAdvancedPaperBatch(
  track: ChosenTrack,
  reviewBySubject: Record<string, BookReviewState>,
  day: number,
): BookBatch {
  const focused = [...CORE_SUBJECTS, ...TRACK_SUBJECTS[track]];
  return {
    id: `batch-advanced-papers-${track}`,
    day,
    title: '一轮复习 · 发专攻卷',
    desc: '一轮复习进入深水区，各科专攻卷一沓沓发下来。纸比高一的单元卷厚，题也狠得多，你只能把它们压在桌斗最外面。',
    desktop: [],
    drawer: focused.map((subject) => withReview(
      drawerItem(`sp-${SUBJECT_KEY[subject]}`, `${subject}一轮复习专攻卷`, 'PAPER', 3),
      subject, reviewBySubject,
    )),
  };
}

// 取某天应发放的批次（无则 null）——store 在跨日推进时调用。
// 分班后（track 已确定）第 36 天改发进阶专攻卷，避免高一的单元卷又混回新桌斗。
export function getBookBatch(
  day: number,
  track: Track = '未分科',
  reviewBySubject: Record<string, BookReviewState> = {},
): BookBatch | null {
  if (day === BOOK_DISTRIBUTION_DAY) return BATCH_1;
  if (day === WORKBOOK_DAY) return BATCH_2;
  if (day === TESTPAPER_DAY) {
    return track === '未分科' ? BATCH_3 : buildAdvancedPaperBatch(track, reviewBySubject, day);
  }
  return null;
}

// ===== 自购教辅：这类书学校不发，得自己花现金去书店买 =====
// 《五三》《必刷题》等品牌教辅属于学生自愿购买，不属于课代表统一征订的发放队列。
// 买回来后：① 作为物品塞进柜筒；② 晚修「自发任务」池里才会出现对应刷题任务（数据驱动，不写死在作业逻辑里）。
export interface PurchasableBook {
  id: string;
  name: string;
  price: number;        // 现金（元），初始零花钱 50
  thickness: number;    // 柜筒侧剖视里的厚度
  subject: string;
  taskName: string;     // 买回来后晚修自发作业的名称
  workMinutes: number;  // 该自发任务的工作量（分钟）
  desc: string;         // 书店场景叙述
}

export const SELF_BOUGHT_BOOKS: PurchasableBook[] = [
  { id: 'buy-ws-sx', name: '《五年高考三年模拟》数学', price: 28, thickness: 7, subject: '数学',
    taskName: '《五三》压轴', workMinutes: 35, desc: '书店最里排那本厚砖头，封面红得扎眼。你犹豫了一下还是抱去了柜台。' },
  { id: 'buy-ws-wl', name: '《五年高考三年模拟》物理', price: 28, thickness: 7, subject: '物理',
    taskName: '《五三》物理大题', workMinutes: 30, desc: '跟数学那本并排摆着，掂了掂，一样压手。' },
  { id: 'buy-bst-yy', name: '《必刷题》英语', price: 22, thickness: 6, subject: '英语',
    taskName: '《必刷题》阅读', workMinutes: 25, desc: '封底印着"每天一篇"，你翻了翻，纸挺薄。' },
  { id: 'buy-bst-hx', name: '《必刷题》化学', price: 22, thickness: 6, subject: '化学',
    taskName: '《必刷题》方程式', workMinutes: 25, desc: '货架上只剩最后一本，角有点磕碰，老板给抹了两毛。' },
  { id: 'buy-word-yy', name: '《高中英语词汇手册》', price: 12, thickness: 3, subject: '英语',
    taskName: '抄背词汇手册', workMinutes: 20, desc: '巴掌大的小册子，塞得进校服口袋，最便宜的一本。' },
];

export function findPurchasableBook(id: string): PurchasableBook | undefined {
  return SELF_BOUGHT_BOOKS.find((b) => b.id === id);
}

// 整桌默认规格：典型中国式钢木课桌（长×宽×厚 40×60×1.8cm，离地 76cm）。
// 四根钢腿螺丝衔接；带围板与柜筒（与 DrawerStack 衔接）；承重 15kg。
export const DEFAULT_DESK: Desk = {
  id: 'desk-1',
  name: '标准钢木课桌',
  dimensions: { length: 40, width: 60, thickness: 1.8, height: 76 },
  material: {
    type: 'STEEL_WOOD',
    color: '#e7e0cf',
    friction: 0.7,
    hardness: 6,
    soundFactor: 0.5,
    scratchResistance: 0.6,
  },
  structure: {
    apron: true,
    hasDrawer: true,
    drawerBay: { x: 12, y: 52, w: 76, h: 38 }, // 柜筒开口占桌面比例（%）：左侧偏下
    maxLoadKg: 15,
    legs: [
      { id: 'leg-fl', position: 'FL', material: 'STEEL', joint: 'SCREW', length: 74.2 },
      { id: 'leg-fr', position: 'FR', material: 'STEEL', joint: 'SCREW', length: 74.2 },
      { id: 'leg-bl', position: 'BL', material: 'STEEL', joint: 'SCREW', length: 74.2 },
      { id: 'leg-br', position: 'BR', material: 'STEEL', joint: 'SCREW', length: 74.2 },
    ],
  },
};

// 柜筒盲摸：盒子变黑时随机弹出的触觉文字描述（不露数字，纯感官）
export const BLIND_REACH_TEXTS: string[] = [
  '指尖先碰到一个冰凉的金属边——是电子表，屏幕还微微发烫。',
  '摸到一摞软塌塌的纸，边角卷着，像是上周的物理卷子。',
  '掌心压到一本厚实的书脊，刚发的教科书棱角硌得手心生疼。',
  '指腹蹭到塑料封皮，滑溜溜的——是那本从家里带来的小说，藏在最底下。',
  '摸到一团毛茸茸的东西，是围巾？还是谁的橡皮？分不清。',
  '指甲刮到桌斗底部的灰，还有半块被遗忘的薯片渣。',
  '碰到一支没盖的笔，墨水洇出一小片，手指瞬间蓝了。',
  '摸到硬壳笔记本的线圈，硌了一下，是英语笔记本。',
];
