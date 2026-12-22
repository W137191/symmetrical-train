import { COLS, ROWS } from '../config';
import type { ActivePiece, Board, CellValue, PieceType } from './types';
import { getMatrix } from './piece';

export function createBoard(): Board {
  const grid: CellValue[][] = Array.from({ length: ROWS }, () => Array<CellValue>(COLS).fill(null));
  return { cols: COLS, rows: ROWS, grid };
}

export function collides(board: Board, matrix: number[][], x: number, y: number): boolean {
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      if (!matrix[r][c]) continue;
      const gx = x + c;
      const gy = y + r;
      if (gx < 0 || gx >= board.cols || gy >= board.rows) return true;
      if (gy >= 0 && board.grid[gy][gx] !== null) return true;
    }
  }
  return false;
}

// 返回是否有方块被写入顶部可见区之外（顶出事故）。
export function lockPiece(board: Board, piece: ActivePiece): boolean {
  const matrix = getMatrix(piece);
  let topOut = false;
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      if (!matrix[r][c]) continue;
      const gx = piece.x + c;
      const gy = piece.y + r;
      if (gy < 0) { topOut = true; continue; }
      board.grid[gy][gx] = piece.type as CellValue;
    }
  }
  return topOut;
}

export function clearBoard(board: Board): void {
  for (const row of board.grid) row.fill(null);
}

// 从底部注入 count 行垃圾行，整体上移；每行留一个空洞，列由种子决定。
export function addGarbageRows(board: Board, count: number, holeColumn = 0): void {
  for (let i = 0; i < count; i++) {
    const row: CellValue[] = Array<CellValue>(board.cols).fill('Z');
    row[holeColumn % board.cols] = null;
    board.grid.shift();
    board.grid.push(row);
  }
}

export function pieceCells(piece: ActivePiece): { x: number; y: number; type: PieceType }[] {
  const matrix = getMatrix(piece);
  const cells: { x: number; y: number; type: PieceType }[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      if (matrix[r][c]) cells.push({ x: piece.x + c, y: piece.y + r, type: piece.type });
    }
  }
  return cells;
}
