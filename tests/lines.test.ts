import { describe, expect, it } from 'vitest';
import { createBoard } from '../src/core/board';
import { removeAndCollapse, resolveLines } from '../src/core/lines';

describe('消行', () => {
  it('构造两行同时满：两行都被消除，上方行整体下移两格，顶部补两空行', () => {
    const board = createBoard();
    board.grid[19].fill('I');
    board.grid[18].fill('O');
    board.grid[17][3] = 'T';
    board.grid[16][6] = 'S';

    expect(resolveLines(board)).toBe(2);
    expect(board.grid[19][3]).toBe('T');
    expect(board.grid[18][6]).toBe('S');
    expect(board.grid[17].every((c) => c === null)).toBe(true);
    expect(board.grid[16].every((c) => c === null)).toBe(true);
  });

  it('满行不相邻也一并消除，保留行相对顺序', () => {
    const board = createBoard();
    board.grid[19].fill('I');
    board.grid[10].fill('O');
    board.grid[5][0] = 'Z'; // 保留行，位于两个满行之上
    expect(resolveLines(board)).toBe(2);
    // 第 10、19 行被删，第 5 行下移两格到第 7 行。
    expect(board.grid[7][0]).toBe('Z');
  });

  it('removeAndCollapse 从下往上删，顶部补空行', () => {
    const board = createBoard();
    board.grid[17][0] = 'J'; // 保留行
    board.grid[12][1] = 'L'; // 待删行
    board.grid[18][2] = 'T'; // 待删行
    removeAndCollapse(board, [12, 18]);
    expect(board.grid[0].every((c) => c === null)).toBe(true);
    expect(board.grid[1].every((c) => c === null)).toBe(true);
    expect(board.grid[18][0]).toBe('J'); // 第 17 行：删 18 不变，删 12 后下移一格
  });

  it('无满行时不改动棋盘', () => {
    const board = createBoard();
    board.grid[19][0] = 'T';
    expect(resolveLines(board)).toBe(0);
    expect(board.grid[19][0]).toBe('T');
  });
});
