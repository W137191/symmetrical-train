import type { Board } from './types';

// 检测满行，索引从上到下返回，供清除动画使用。
export function findFullRows(board: Board): number[] {
  const full: number[] = [];
  for (let y = 0; y < board.rows; y++) {
    if (board.grid[y].every((c) => c !== null)) full.push(y);
  }
  return full;
}

// 从下往上删满行，删完后在顶部补足空行。
// 注意：不能边删边补——unshift 会让待删行索引漂移，导致删错行。
export function removeAndCollapse(board: Board, full: number[]): void {
  const rows = [...full].sort((a, b) => b - a);
  for (const y of rows) board.grid.splice(y, 1);
  for (let i = 0; i < rows.length; i++) {
    board.grid.unshift(Array(board.cols).fill(null));
  }
}

// 消行后重新扫描整个棋盘，不允许只处理一次。
export function resolveLines(board: Board): number {
  let total = 0;
  let guard = 0;
  while (guard++ < 20) {
    const full: number[] = [];
    for (let y = 0; y < board.rows; y++) {
      if (board.grid[y].every((c) => c !== null)) full.push(y);
    }
    if (full.length === 0) break;
    removeAndCollapse(board, full);
    total += full.length;
  }
  return total;
}
