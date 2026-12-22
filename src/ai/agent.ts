import { COLS } from '../config';
import type { ActivePiece, Board, PieceType } from '../core/types';
import { collides, lockPiece } from '../core/board';
import { SHAPES } from '../core/piece';
import { resolveLines } from '../core/lines';
import { extractFeatures, scoreFeatures, type BoardFeatures, type Weights } from './features';

export interface Placement {
  type: PieceType;
  rotation: 0 | 1 | 2 | 3;
  x: number;
  y: number;
  score: number;
  features: BoardFeatures;
}

// 执行层动作：旋转、移动到绝对列、硬降。
export type AiAction =
  | { kind: 'rotate'; dir: 1 | -1 }
  | { kind: 'moveTo'; x: number }
  | { kind: 'drop' };

// 克隆棋盘，评分时不能污染真实棋盘。
function cloneBoard(board: Board): Board {
  return { cols: board.cols, rows: board.rows, grid: board.grid.map((row) => [...row]) };
}

// 指定形状在指定列能落到的最低 y；顶部被占则返回 null。
function landingY(board: Board, matrix: number[][], x: number): number | null {
  if (collides(board, matrix, x, 0)) return null;
  let y = 0;
  while (!collides(board, matrix, x, y + 1)) y++;
  return y;
}

// 枚举所有旋转态与横坐标，模拟落底消行并评分，返回最优落点。
export function findBestPlacement(board: Board, type: PieceType, weights: Weights): Placement | null {
  const states = SHAPES[type];
  let best: Placement | null = null;
  for (let r = 0; r < states.length; r++) {
    const matrix = states[r];
    for (let x = -2; x <= COLS; x++) {
      const y = landingY(board, matrix, x);
      if (y === null) continue;
      const trial = cloneBoard(board);
      lockPiece(trial, { type, rotation: r as 0 | 1 | 2 | 3, x, y });
      const lines = resolveLines(trial);
      const features = extractFeatures(trial, lines);
      const score = scoreFeatures(features, weights);
      if (!best || score > best.score) {
        best = { type, rotation: r as 0 | 1 | 2 | 3, x, y, score, features };
      }
    }
  }
  return best;
}

// 由当前方块到目标落点生成最短动作序列。
// 旋转取最短方向；水平移动用 moveTo，执行时逐格逼近以吸收 wall kick 的位移。
export function planActions(piece: ActivePiece, target: Placement): AiAction[] {
  const actions: AiAction[] = [];
  const diff = (target.rotation - piece.rotation + 4) % 4;
  const cw = diff;
  const ccw = (4 - diff) % 4;
  if (cw <= ccw) {
    for (let i = 0; i < cw; i++) actions.push({ kind: 'rotate', dir: 1 });
  } else {
    for (let i = 0; i < ccw; i++) actions.push({ kind: 'rotate', dir: -1 });
  }
  actions.push({ kind: 'moveTo', x: target.x });
  actions.push({ kind: 'drop' });
  return actions;
}
