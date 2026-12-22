import type { Board } from '../core/types';

// 棋盘特征向量。顺序固定，与权重向量下标一一对应。
export interface BoardFeatures {
  lines: number;           // 本次落子消除的行数
  holes: number;           // 空洞：已有方块下方的空格
  aggregateHeight: number; // 各列高度之和
  bumpiness: number;       // 相邻列高度差的绝对值之和
  maxHeight: number;       // 最高列高度
  wells: number;           // 井深：两侧更高的凹槽深度之和
}

// 六维权重，依次对应上面六个特征。
export type Weights = readonly [number, number, number, number, number, number];

// 训练前的占位权重，观赏模式在首次训练完成前使用。
export const DEFAULT_WEIGHTS: Weights = [1, -2, -0.5, -0.5, -1, -0.5];

// 计算每列高度：从顶往下数到第一个非空格。
function columnHeights(board: Board): number[] {
  const heights: number[] = [];
  for (let x = 0; x < board.cols; x++) {
    let y = 0;
    while (y < board.rows && board.grid[y][x] === null) y++;
    heights.push(board.rows - y);
  }
  return heights;
}

// 从落子后的棋盘提取特征。linesCleared 由调用方传入，避免重复扫描。
export function extractFeatures(board: Board, linesCleared: number): BoardFeatures {
  const heights = columnHeights(board);
  let holes = 0;
  let wells = 0;
  for (let x = 0; x < board.cols; x++) {
    let covered = false;
    for (let y = 0; y < board.rows; y++) {
      if (board.grid[y][x] !== null) covered = true;
      else if (covered) holes++;
    }
    const left = x > 0 ? heights[x - 1] : heights[x];
    const right = x < board.cols - 1 ? heights[x + 1] : heights[x];
    const depth = Math.min(left, right) - heights[x];
    if (depth > 0) wells += depth;
  }
  let aggregateHeight = 0;
  let bumpiness = 0;
  let maxHeight = 0;
  for (let x = 0; x < board.cols; x++) {
    aggregateHeight += heights[x];
    if (heights[x] > maxHeight) maxHeight = heights[x];
    if (x > 0) bumpiness += Math.abs(heights[x] - heights[x - 1]);
  }
  return { lines: linesCleared, holes, aggregateHeight, bumpiness, maxHeight, wells };
}

// 特征向量与权重的点积，即落点评分。
export function scoreFeatures(f: BoardFeatures, w: Weights): number {
  return w[0] * f.lines + w[1] * f.holes + w[2] * f.aggregateHeight
    + w[3] * f.bumpiness + w[4] * f.maxHeight + w[5] * f.wells;
}
