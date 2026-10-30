// 全局状态类型定义（集中管理，逻辑代码不写死具体数值）

// 时间节点枚举：一天内的时间轴切片（数据驱动，详见 src/data/schedule.ts）
export enum TimeNode {
  WAKE_UP = 'WAKE_UP',               // 起床
  MORNING_READ = 'MORNING_READ',     // 早读
  CLASS_MORNING = 'CLASS_MORNING',   // 上午课程（多节）
  FLAG_CEREMONY = 'FLAG_CEREMONY',   // 升旗仪式（周一 07:30）
  MORNING_RUN = 'MORNING_RUN',       // 大课间跑操（09:20）
  LUNCH = 'LUNCH',                   // 午餐
  NOON_BREAK = 'NOON_BREAK',         // 午休
  CLASS_AFTERNOON = 'CLASS_AFTERNOON', // 下午课程
  SUBJECT_STUDY = 'SUBJECT_STUDY',   // 学科自习
  EVENING_EXERCISE = 'EVENING_EXERCISE', // 晚练（单科小测）
  EVENING_STUDY = 'EVENING_STUDY',   // 晚修
  LIGHTS_OUT = 'LIGHTS_OUT',         // 熄灯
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
  clock: string;       // 显示时刻
  label: string;       // 当前节点显示名
  isWeekend: boolean;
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
}

export interface NpcNetwork {
  npcs: Npc[];
  gossips: string[]; // 最近八卦 / 谣言（克制、非低俗；自动社交系统生成）
}

// 生理限制器：冲动值（越高越易"物理暴击"）+ 胃健康（越低越易胃病发作）
export interface Physiology {
  impulse: number;   // 冲动值 0-100
  stomach: number;   // 胃健康 0-100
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

// 课桌状态：稳定性越低越容易书山雪崩；books 为当前堆书数量
export interface DeskState {
  stability: number;  // 0-100
  books: number;
}

// 空间全局状态：当前位置 / 课桌 / 今日已用资源点（防 spam）
export interface SpaceState {
  currentLocationId: string;
  desk: DeskState;
  usedResourcesToday: string[];
}
