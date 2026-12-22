export type PieceType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';
export type CellValue = PieceType | null;

export interface Board {
  cols: number;
  rows: number;
  grid: CellValue[][]; // grid[y][x]，y=0 为顶部
}

export interface ActivePiece {
  type: PieceType;
  rotation: 0 | 1 | 2 | 3;
  x: number;
  y: number;
}

export interface GameState {
  board: Board;
  active: ActivePiece | null;
  hold: PieceType | null;
  holdUsed: boolean;
  queue: PieceType[];
  bag: PieceType[];
  cleared: number; // 本班已完成行数
  level: number; // 1..3
  quota: number; // 本班指标
  status: 'playing' | 'clearing' | 'result' | 'dead';
  clearingRows: number[]; // 正在划线消除的行索引，从上到下
  clearTimer: number; // 消除动画已进行时间（ms）
  combo: number; // 连续消行次数，连击规则开启时用于指标加成
}

// 运行时计时器不属于 GameState，单独封装，保持状态结构可序列化。
export interface Game {
  state: GameState;
  rng: () => number;
  dropTimer: number;
  lockTimer: number;
  lockResets: number;
  grounded: boolean;
  softDropping: boolean;
  paused: boolean;
}
