import { LEVELS } from '../config';
import type { ActivePiece, Board } from './types';
import { collides } from './board';
import { getMatrix } from './piece';

// 关卡索引 1..3 → 下落间隔。越界时钳制到最后一关。
export function dropInterval(level: number): number {
  const idx = Math.min(Math.max(level, 1), LEVELS.length) - 1;
  return LEVELS[idx].dropMs;
}

export function canMoveDown(board: Board, piece: ActivePiece): boolean {
  return !collides(board, getMatrix(piece), piece.x, piece.y + 1);
}

export function ghostY(board: Board, piece: ActivePiece): number {
  let y = piece.y;
  while (!collides(board, getMatrix(piece), piece.x, y + 1)) y++;
  return y;
}
