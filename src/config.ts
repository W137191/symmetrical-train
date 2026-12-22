// 全部玩法数值集中于此。表现 token 见 render/palette.ts。

export const COLS = 10;
export const ROWS = 20;
export const CELL_PX = 32;

export const LOCK_DELAY_MS = 500;
export const SOFT_DROP_INTERVAL_MS = 40;
export const MAX_LOCK_RESETS = 15;

// 固定步长：60Hz。accumulator 上限，防止长时间挂起后的螺旋式补帧。
export const FIXED_STEP_MS = 1000 / 60;
export const MAX_ACCUMULATOR_MS = 250;

// DAS / ARR 在 P1 接入输入时使用，数值先行集中。
export const DAS_MS = 170;
export const ARR_MS = 50;

export const NEXT_COUNT = 3;

export const LEVELS = [
  { quota: 10, dropMs: 800, docLen: 80 },
  { quota: 18, dropMs: 600, docLen: 40 },
  { quota: 30, dropMs: 400, docLen: 15 },
] as const;

export const PIECE_TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'] as const;

// AI 自主训练参数。
export const AI_POPULATION = 12;      // 种群规模
export const AI_GENERATIONS = 30;     // 训练代数
export const AI_MAX_PIECES = 60;      // 每局最多放置方块数
export const AI_ELITE_COUNT = 2;      // 精英保留数
export const AI_MUTATION_RATE = 0.25; // 每维变异概率
export const AI_MUTATION_SCALE = 0.35; // 变异标准差
export const AI_TRAIN_INTERVAL_MS = 16; // 两代之间的调度间隔
export const AI_WATCH_STEP_MS = 55;   // 观赏模式每步间隔
