// 全局状态类型定义（集中管理，逻辑代码不写死具体数值）

// 时间节点枚举：一天内的时间轴切片（数据驱动，详见 src/data/schedule.ts）
export enum TimeNode {
  WAKE_UP = 'WAKE_UP',               // 起床
  MORNING_READ = 'MORNING_READ',     // 早读
  CLASS_MORNING = 'CLASS_MORNING',   // 上午课程（多节）
  FLAG_CEREMONY = 'FLAG_CEREMONY',   // 升旗仪式（周一 07:30）
  MORNING_RUN = 'MORNING_RUN',       // 大课间（15 分钟行动点；原跑操，现为课间博弈）
  RECESS = 'RECESS',                 // 常规课间（10 分钟行动点博弈）
  EYE_EXERCISE = 'EYE_EXERCISE',     // 眼保健操（5 分钟；闭眼/偷写/趴下三选一）
  LUNCH = 'LUNCH',                   // 午餐
  NOON_BREAK = 'NOON_BREAK',         // 午休
  CLASS_AFTERNOON = 'CLASS_AFTERNOON', // 下午课程
  SUBJECT_STUDY = 'SUBJECT_STUDY',   // 学科自习
  EVENING_EXERCISE = 'EVENING_EXERCISE', // 晚练（单科小测）
  EVENING_STUDY = 'EVENING_STUDY',   // 晚修
  LIGHTS_OUT = 'LIGHTS_OUT',         // 熄灯
  MILITARY_TRAINING = 'MILITARY_TRAINING', // 军训（站军姿 / 走正步，无正课 / 作业 / 晚练）
  DORM_CHAT = 'DORM_CHAT',           // 宿舍夜聊（军训社交爆发期，解锁情报 / 缔结死党）
  WEEKEND = 'WEEKEND',               // 周末放风
}

export type Grade = '高一上' | '高一下' | '高二' | '高三';
export type ClassType = '重点班' | '次尖班' | '平行班';
export type Track = '未分科' | '物理类' | '历史类';           // 文理分科方向

// 玩家画像：由开局问卷生成，不锁定单一默认人格
export interface PlayerProfile {
  grade: Grade;
  classType: ClassType;
  mbti: string;                  // 由问卷生成
  hidden: Record<string, number>; // 隐藏属性（问卷生成）
  track: Track;                  // 文理分科方向（选科系统）
}

// 时间状态：当前节点 + 天 / 周几 / 时刻
export interface TimeState {
  day: number;
  weekday: number;     // 1=周一 ... 7=周日
  node: TimeNode;      // 当前时间节点（枚举）
  nodeIndex: number;   // 在当日日程中的序号
  clock: string;       // 显示时刻（时段起始）
  label: string;       // 当前节点显示名
  isWeekend: boolean;
  timeLeft: number;    // 当前时段剩余可支配分钟（时间预算；归零强制推进）
}

// 生理 / 心理属性（0-100，fatigue/stress 越高越差）
export interface Stats {
  stamina: number;   // 体力
  fatigue: number;   // 疲劳
  focus: number;     // 精力 / 专注度
  stress: number;    // 压力
}

// 经济：货币分离
export interface Economy {
  mealCard: number;  // 饭卡余额（元，流水家长可见）
  cash: number;     // 现金零花钱（元）
}

// 班级生态：阶级分化的环境指标
export interface ClassEco {
  classType: ClassType;
  avgScore: number;        // 班级均分
  teacherPressure: number; // 班主任压榨度 0-100
  rank: number;            // 个人班级排名（0=未定）
  cohesion: number;        // 班级凝聚力 0-100（活动系统影响）
}

// 睡前冥想碎片
export interface MeditationFragment {
  day: number;
  type: '复盘' | '人际' | '焦虑' | '放空';
  text: string;
}

// 对话意图：7 个快捷标签 + 自动识别兜底（数据驱动，UI 以快捷标签呈现）
// invite / apologize 为「自由文字互动系统」新增：邀约、道歉。
export type DialogueIntent =
  | 'care' | 'tease' | 'ask' | 'invite' | 'apologize' | 'probe' | 'provoke' | 'neutral';

export type DialogueTone = 'warm' | 'neutral' | 'cold' | 'mock' | 'ignore';

// 动态对话记忆：NPC 对每一次交流的印象（玩家可见的"聊天记录"，绝不暴露 NPC 数值）
export interface DialogueEntry {
  day: number;
  node: string;                     // 发生时段名（仅作回忆锚点）
  intent: DialogueIntent;           // 玩家当时的意图
  playerText: string;               // 玩家说了什么
  npcText: string;                  // NPC 回的什么
  tone: DialogueTone;               // NPC 当时的态度
  channel?: 'voice' | 'note';       // 说话 / 传纸条（上课拦截后走纸条）
}

// ===== 自由文字互动与意图解析（IntentEngine）=====
// NPC 的三维隐藏关系：好感 / 信任 / 张力。数值绝不直接暴露给玩家，UI 只给主观氛围。
// affection 的真相以 playerRelations 为准（兼容旧的好感系统），本结构额外承载 trust / tension。
export interface NpcBond {
  affection: number; // -100~100
  trust: number;     // 0~100：肯不肯把作业、心事交给你
  tension: number;   // 0~100：积怨 / 抵触，越高越容易呛声
}

export type FreeInputMode = 'social' | 'desk';
export type FreeInputChannel = 'voice' | 'note' | 'desk' | 'system';

// 常驻输入框的反馈流：一条输入 = 一条反馈，带独立 id，绝不重复渲染
export interface FreeInputEntry {
  id: string;
  day: number;
  node: string;
  mode: FreeInputMode;
  channel: FreeInputChannel;
  intent: DialogueIntent;
  playerText: string;
  reply: string;
  tone: DialogueTone;
  hint?: string;      // 主观氛围 / 关系变化叙述（不露数值）
}

// 上课拦截后待传的纸条：QTE 成功后才真正送到 NPC 手上
export interface PendingNote {
  npcId: string;
  text: string;
  intent: DialogueIntent;
}

// ===== NPC 与信息网络（沙盒核心）=====
// NPC 拥有独立活跃的社交网络与丰富的官方 / 地下活动
export interface Npc {
  id: string;
  name: string;
  mbti: string;
  classNo: string;                  // 班级番号，如 "高二9班"
  stress: number;                   // 当前压力
  clique: string;                   // 所属小团体
  relations: Record<string, number>; // 对其他 NPC 的关系值（-100~100）
  remedial?: string;               // 正在补救的科目（遗忘曲线下的同辈压力；观察可得）
  slacked?: boolean;               // 是否曾假期摆烂导致遗忘
  dialogue: DialogueEntry[];        // 动态对话记忆（最近若干次交流；绝不暴露数值）
  // ===== 隐藏学业状态（玩家不可见数值，只能经"观察课桌 / 打听"推断）=====
  hiddenMastery: Record<string, number>; // 各科目真实熟练度 0-100（绝不向玩家展示）
  lastStudied: Record<string, number>;   // 各科目最近学习到的天数（驱动灰尘/生锈推断）
  deskNote?: string;                    // 课桌自由观察描述（草稿纸/错题本等氛围线索）
}

export interface NpcNetwork {
  npcs: Npc[];
  gossips: string[]; // 最近八卦 / 谣言（克制、非低俗；自动社交系统生成）
}

// 生理限制器：冲动值（越高越易"物理暴击"）+ 胃健康（越低越易胃病发作）
// burnout 为情绪耗竭值（越高越糟；克制、躯体化视角呈现），burnoutStage 记录已触发阶段避免重复弹事件
export interface Physiology {
  impulse: number;      // 冲动值 0-100
  stomach: number;      // 胃健康 0-100
  burnout: number;      // 情绪耗竭 0-100（长期高压 / 睡眠不足累积）
  burnoutStage: number; // 已触发过的耗竭阶段：0=无 1=已预警 2=已请长假
  hunger: number;       // 饱腹度 0-100（越低越饿；<20 时智力行动收益减半）
  bladder: number;      // 尿意 0-100（越高越急；课间没去厕所又喝了水则上课专注减半）
}

// ===== 动作驱动时间引擎的编排态（数据层常量与纯函数见 src/data/timeEngine.ts）=====

// 被强制打断的长行动：完成度停滞，下次再做要额外花时间「找回手感」。
export interface InterruptedTask {
  actionId: string;
  label: string;
  remainingMinutes: number;
  resumePenalty: number;
  reason: string;
  day: number;
  node: TimeNode;
}

// 托管遮罩：灰色蒙层 + 「⏩ 时间飞逝...」。
export interface AutoSkipMask {
  token: number;
  node: TimeNode;
  label: string;
  text: string;
}

// 时间特效信号：挂钟快转 / 跳字 / 快进标记。
export interface TimeFxState {
  token: number;
  fastForward: boolean;
  label: string;
}

// 通用阻塞事件（选科 / 情绪暴击 / 胃病发作等）：出现时操作栏被其选项占据，玩家必须选择
export interface PendingEventOption {
  label: string;
  impulse?: number;
  stress?: number;
  stomach?: number;
  focus?: number;
  stamina?: number;
  fatigue?: number;
  cohesion?: number;
  ecology?: number;
  // 以下为班委权力 / 暗面系统复用同一套事件机制而扩展的字段（全部可选）
  discipline?: number;    // 班级纪律变化
  teacherTrust?: number;  // 教师信任变化
  relationAll?: number;   // 全体同侪好感变化
  integrity?: number;     // 学术诚信变化（暗面 · 作弊）
  burnout?: number;       // 情绪耗竭变化（暗面 · 耗竭）
  leaveDays?: number;     // 请假天数（暗面 · 休整）
  score?: number;         // 总分变化（处分 / 落课）
  action?: string; // 特殊动作标签，store 定向处理（如 choose-physics / burst）
}
export interface PendingEvent {
  id: string;
  title: string;
  desc: string;
  options: PendingEventOption[];
}

// 学业表现：当前总分 / 班级排名 / 最近一次考试记录（学习与分班系统）
export interface Performance {
  score: number;   // 当前总分（满分 750）
  rank: number;    // 班级排名（1=最前），0=未排
  lastExam?: { day: number; score: number; delta: number; rank: number };
}

// ===== 遗忘曲线系统（Memory Decay）：每科双维度掌握度 + 衰减追踪 =====
// knowledge = 知识点掌握度（逻辑底层，遗忘极慢）；template = 答题模板熟练度（死记硬背，遗忘极快）
export interface SubjectData {
  subject: string;          // 科目名
  category: 'logic' | 'rote' | 'mixed'; // 科目类型（理科逻辑 / 文科背诵 / 文理兼具）
  knowledge: number;        // 知识点掌握度 0-100
  template: number;         // 答题模板熟练度 0-100
  lastStudiedDay: number;   // 上次进行【学习】或【复习】的天数（0=开局前）
  decayRate: number;        // 答题模板维度衰减速率系数（知识维度另有 knowledgeDecay 慢速常量）
  knowledgeDecay: number;   // 知识点维度衰减速率系数
  effort: number;           // 累计有效投入（上课 / 刷题 / 复习次数）：分班继承时折算高一学年成果，绝不清零
}

// ===== 学科熟练度的阶段演进（SubjectProgress）=====
// 只在【高一新生开局】锁最低级；分班后按选科方向切换成长曲线，绝不把高一成果清零。
export type ProgressStage = 'freshman' | 'core' | 'selected' | 'maintained';

export interface SubjectProgress {
  subject: string;
  stage: ProgressStage;
  label: string;            // 阶段中文标签（供 UI 直接取用）
  gainMultiplier: number;   // 学习 / 复习增益倍率（选科加速、维持科目为 0）
  decayMultiplier: number;  // 遗忘衰减倍率（维持科目放缓，只用于合格考）
  note: string;             // 阶段说明（草稿纸语气，不显数值）
}

// ===== 空间与进度系统（教室/宿舍/小卖部地图与资源点）=====
// 资源点类型：翻找(scavenge)有书山雪崩风险 / 休息(rest) / 社交(social) / 购物(shop) / 查看(info)
export interface ResourcePoint {
  id: string;
  name: string;
  desc: string;
  type: 'scavenge' | 'rest' | 'social' | 'shop' | 'info';
  effects?: {
    stats?: Partial<Stats>;
    economy?: Partial<Economy>;
    ecology?: number; // 凝聚力变化
  };
  deskRisk?: number; // 仅 type='scavenge' 时有效：书山雪崩基础概率
}

// 校园地点：课桌 / 宿舍 / 小卖部 / 食堂 / 操场 / 走廊
export interface Location {
  id: string;
  name: string;
  desc: string;
  resources: ResourcePoint[];
}

// ===== 第一人称视角遮挡与空间几何系统（柜筒视线博弈）=====
// 教师站位：决定玩家拿东西的安全度，与【低头看 / 盲摸】动作联动判定
export type TeacherPosition = 'PODIUM' | 'BEHIND' | 'AWAY';
// PODIUM：老师在讲台上（前方，看不到柜筒内部；但低头动作幅度大，90% 概率被点名）
// BEHIND：老师在后门 / 你背后（顺着肩膀往下看，最外层藏违禁品或你正低头看小说 = 人赃并获）
// AWAY：   老师在走廊外 / 办公室（随便看、随便摸）

// 柜筒最外层暴露的违禁品类型（玩家可主动把东西塞到最外面）
export type OuterItem = 'none' | 'phone' | 'novel' | 'snack';

// 柜筒内部平铺叠放的物品（第一人称低头视角展示；盲摸 / 取出时从中取）
export interface DrawerItem {
  id: string;
  name: string;
  contraband: boolean; // 是否属于"手机 / 小说"这类被老师视为违禁、人赃并获会出事的东西
}

// 课桌状态：稳定性越低越容易书山雪崩；其余字段服务于柜筒视线博弈
export interface DeskState {
  stability: number;        // 0-100（书山雪崩）
  books: number;            // 堆书数量（仅用于图标 / 雪崩）
  coverBook: boolean;       // 是否用厚书（《牛津高阶词典》）堵住最外层 -> 后方视野隐蔽度 +80%
  outerItem: OuterItem;     // 最外层暴露的违禁品（强行塞在最外面时，老师从背后一瞥就看到）
  contents: DrawerItem[];   // 柜筒内部平铺叠放的物品（低头视角展示；盲摸 / 取出时从中取）
  peekingItem: string | null; // 玩家低头正看着的物品 id（老师从背后一瞥可据此判定）
  holding: string | null;   // 玩家手里的物品 id（取出 / 盲摸到后持有；被抓时据此判定）
  drawerView: boolean;      // 第一人称低头视角是否打开
}

// 空间全局状态：当前位置 / 课桌 / 今日已用资源点（防 spam）
export interface SpaceState {
  currentLocationId: string;
  desk: DeskState;
  usedResourcesToday: string[];
}

// ===== 班委权力系统（职务 / 教师信任 / 班级纪律 / 权力微操）=====
export interface CommitteeState {
  positionId: string | null; // 现任职务 id（null = 群众）；职务定义见 src/data/committee.ts
  teacherTrust: number;      // 教师信任 0-100（严法上升、包庇下降）
  discipline: number;        // 班级纪律 0-100（记名字上升、放任下降）
  incidentsHandled: number;  // 已处理的班级事件计数（进度指标）
  assignOffered: boolean;    // 是否已发出过任职邀请（避免重复弹窗）
}

// ===== 操行 / 暗面系统（学术诚信；克制、医学客观）=====
export interface ConductState {
  integrity: number;   // 学术诚信 0-100（作弊被抓下降）
  cheatStrikes: number; // 作弊被记次数（累计，用于后续判定）
  leaveDays: number;    // 累计请假天数（高压耗竭的休整记录）
}

// ===== 时间托管与快进系统（Auto-Pilot & Time Skip）=====
export type WakePlan = 'wake-0610' | 'wake-0630' | 'wake-0650'; // 起床节奏
export type NoonPlan = 'dorm' | 'classroom' | 'mixed';           // 午休方式
export type EveningPlan = 'math' | 'liberal' | 'slack';          // 晚修重心

// 本周日常作息模板：决定托管 / 快进时每个时间节点自动采取的行为（数据驱动）
export interface RoutinePlan {
  wake: WakePlan;
  noon: NoonPlan;
  evening: EveningPlan;
}

// 日志流条目：托管 / 快进时自动生成的"跑团式"文字记录
export interface LogEntry {
  day: number;
  weekday: number;
  clock: string;
  node: TimeNode;
  label: string;
  text: string;
}

// 文字事件流条目：手动游玩时每个"消耗时间"的行为推一条带时间戳的沉浸叙述
export interface ActionLogEntry {
  id: string;          // 全局唯一 ID，供列表渲染做 key（由 store 的 addLog 分发器统一发号）
  day: number;
  clock: string;       // 行为发生时刻 HH:MM（由时段起始时刻 + 累计已消耗分钟推算）
  timeLeft: number;    // 行为后该时段剩余分钟
  nodeLabel: string;   // 当前时段名（如 早读）
  kind: 'action' | 'fantasy' | 'warn' | 'system';
  text: string;        // 沉浸叙述文本
}

// 日志草稿：业务代码只提供内容，id 由分发器生成，避免各处手工拼 ID 或重复推入
export type ActionLogDraft = Omit<ActionLogEntry, 'id'>;

// ===== 浮层文字事件（交互与沉浸感）=====
// 点击底部行为 / 空间资源点时弹出的叙述层。空间事件额外携带"延迟结算"数据：
// 玩家读完文字、点【继续】后才真正应用数值，制造"事件感"而非"点击即加数值"。
export interface SpaceEventSettlement {
  resId: string;
  effects: { stats?: Partial<Stats>; economy?: Partial<Economy>; ecology?: number };
  stabilityDelta: number; // 课桌稳定度变化（翻找会变乱）
  collapse: boolean;      // 是否触发书山雪崩（继续后弹出阻塞事件）
}

export interface EventOverlay {
  id: string;
  title: string;
  tag: string;                        // 场景锚点，如「早读 · 默读」「教室 · 课桌顶层」
  text: string;                       // 沉浸叙述文本
  kind: 'action' | 'fantasy' | 'space' | 'warn';
  pending?: SpaceEventSettlement;     // 仅 kind='space'：继续时结算
}

// 高中回忆录（终局）：汇总三年作息模板、关键抉择与人际矩阵
export interface MemoirData {
  days: number;
  track: string;
  finalScore: number;
  finalRank: number;
  integrity: number;
  cheatStrikes: number;
  leaveDays: number;
  romanceCount: number;
  topRelations: { name: string; value: number }[];
  paragraphs: string[];
}

// ===== 作业处理与任务分配系统（晚修专属手动子玩法）=====
export type AssignmentType = 'forced' | 'self' | 'review'; // 强制 / 自发 / 复习
export type AssignmentStatus = 'pending' | 'done' | 'copied' | 'slacked' | 'skipped';

// 单条作业任务（以"需要投入的分钟数"度量工作量，Deadline 决定是否次日晨收）
export interface AssignmentTask {
  id: string;
  subject: string;        // 数学 / 物理 / 英语 …
  type: AssignmentType;
  name: string;           // 导学案 / 五三 / 复习课本
  total: number;          // 需要投入的分钟数
  done: number;           // 已完成分钟数
  deadline: 'next-morning' | 'none';
  status: AssignmentStatus;
}

// 晚修内事件选项（卡题 / 抄作业被发现）；数值直接作用于属性 / 作业进度 / 熟练度
export interface AssignmentEventOption {
  label: string;
  stress?: number;
  focus?: number;
  fatigue?: number;
  mastery?: number;
  clock?: number;         // 额外消耗分钟
  action?: string;        // 'stuck-fight' | 'stuck-skip' | 'copy-caught'
}

// 晚修内阻塞事件（不占用全局 pendingEvent，避免与日常事件机制打架）
export interface AssignmentEvent {
  id: string;
  title: string;
  desc: string;
  options: AssignmentEventOption[];
}

// 作业池：晚修债务池 + 三节精力切片 + 死线 / 卡题 / 抄作业状态
export interface AssignmentPool {
  active: boolean;            // 晚修作业冲刺是否进行中
  generatedDay: number;       // 作业生成于第几天（同日不重复生成）
  settledDay: number;         // 已批改到第几天（防重复结算）
  clock: number;              // 晚修已用分钟（0..EVENING_TOTAL）
  block: 1 | 2 | 3;           // 当前节次
  deathline: boolean;         // 死线狂暴是否已触发
  tasks: AssignmentTask[];
  event: AssignmentEvent | null; // 晚修内事件（卡题 / 抄作业被发现）
  stuckTaskId: string | null; // 当前卡题对应的任务 id（死磕结算用）
  mastery: number;            // 答题模板熟练度（跨晚修累积）
  lastSettlement: {
    day: number; forcedDone: number; forcedTotal: number;
    praised: boolean; incomplete: string[];
  } | null;
}

// ===== 课间 10 分钟互动系统（限时行动点博弈）=====
// 行动分类：生理急救 / 社交情报 / 学习卷王（数据驱动，UI 以分组呈现）
export type RecessCategory = '急救' | '社交' | '卷王';

// 单次课间行动（行动池中的可勾选项；可组合执行，总耗时不得超过课间剩余）
export interface RecessAction {
  id: string;
  label: string;
  category: RecessCategory;
  duration: number;          // 基准耗时（分钟）
  durRand?: [number, number]; // 可变耗时区间（如 冲刺去厕所 3-5、跨班找死党 8-10）
  desc: string;              // 行动说明与收益
  effects: Partial<Stats>;    // 属性变化（直接结算）
  // 特殊行为标记（store 定向处理；逻辑只消费，不写死具体文案数值）
  toilet?: boolean;           // 生理急救：上厕所（未做则下节课憋尿 DeBuff）
  refillWater?: boolean;      // 去水房接水（恢复专注、灌满水壶）
  crossClass?: boolean;       // 跨班找死党（高体力消耗，触发跨班情报 / 零食）
  falseIntel?: boolean;       // 和前后桌闲聊（触发假情报概率）
  overrunRisk?: boolean;      // 去办公室问问题（被老师留下 → 可能迟到）
  advanceHomework?: boolean;  // 疯狂补作业（推进作业进度）
}

// 眼保健操三选一（非组合，单选结算；B 走隐蔽 QTE，C 走掷骰被抓）
export interface EyeExerciseOption {
  id: string;
  label: string;
  desc: string;
  effects: Partial<Stats>;     // 安全结算的属性变化
  risk?: number;               // 被抓概率（C：巡课点名）
  caughtEffects?: Partial<Stats>; // 被抓惩罚（C）
  caughtLabel?: string;        // 被抓叙述锚点
  qte?: boolean;               // B：睁眼偷写，走隐蔽 QTE 决定成败
  advanceHomework?: boolean;   // 成功偷写推进作业
}

// 课间倒计时面板内的事件流（每次进入课间重置，仅作面板内反馈）
export interface RecessLogLine {
  kind: 'action' | 'warn' | 'event' | 'system';
  text: string;
}
