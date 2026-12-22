import type { ActivePiece, PieceType } from '../core/types';
import { createBoard, collides, lockPiece } from '../core/board';
import { getMatrix, spawnPiece } from '../core/piece';
import { resolveLines } from '../core/lines';
import { drawPiece, mulberry32 } from '../core/rng';
import { extractFeatures, type Weights } from './features';
import { findBestPlacement } from './agent';

export interface SimResult {
  lines: number;   // 消除行数
  pieces: number;  // 成功放置方块数
  fitness: number; // 适应度
  topOut: boolean; // 是否顶出
}

// 用固定种子复现一局，供不同权重在同一方块序列上公平比较。
// 消行占主导，空洞/高度作为次级梯度，避免早期全是 0 时无法区分优劣。
export function simulateGame(weights: Weights, seed: number, maxPieces: number): SimResult {
  const board = createBoard();
  const rng = mulberry32(seed);
  const bag: PieceType[] = [];
  let lines = 0;
  let pieces = 0;
  let topOut = false;

  for (let i = 0; i < maxPieces; i++) {
    const type = drawPiece(bag, rng);
    const spawn = spawnPiece(type);
    if (collides(board, getMatrix(spawn), spawn.x, spawn.y)) {
      topOut = true;
      break;
    }
    const placement = findBestPlacement(board, type, weights);
    if (!placement) {
      topOut = true;
      break;
    }
    const piece: ActivePiece = { type, rotation: placement.rotation, x: placement.x, y: placement.y };
    if (lockPiece(board, piece)) {
      topOut = true;
      break;
    }
    lines += resolveLines(board);
    pieces++;
  }

  const f = extractFeatures(board, lines);
  const fitness = lines * 100 + pieces * 0.1
    - f.holes * 2 - f.aggregateHeight * 0.05 - f.maxHeight * 0.5;
  return { lines, pieces, fitness, topOut };
}
