import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/config';
import { clearingDuration, createGame, hardDrop, isFinalLevel, nextLevel, restartGame, tick } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';

describe('三关循环', () => {
  it('达标进入 result，不结转溢出行数', () => {
    const game = createGame(mulberry32(21));
    game.state.cleared = game.state.quota - 1;
    // 构造最后一行仅缺一格，硬降补足。
    const row = game.state.board.rows - 1;
    for (let x = 0; x < game.state.board.cols; x++) {
      if (x !== 4) game.state.board.grid[row][x] = 'I';
    }
    // 强制当前块为 O，移动到缺口处硬降
    game.state.active = { type: 'O', rotation: 0, x: 4, y: 18 };
    hardDrop(game);
    // P3：先进入消除动画，动画结束才结算。
    expect(game.state.status).toBe('clearing');
    tick(game, clearingDuration(game.state.clearingRows.length));
    expect(game.state.status).toBe('result');
  });

  it('换关清零、棋盘重置、层级递增', () => {
    const game = createGame(mulberry32(22));
    game.state.status = 'result';
    game.state.cleared = 15;
    game.state.board.grid[0][0] = 'T';
    expect(nextLevel(game)).toBe(true);
    expect(game.state.level).toBe(2);
    expect(game.state.quota).toBe(LEVELS[1].quota);
    expect(game.state.cleared).toBe(0);
    expect(game.state.board.grid[0][0]).toBeNull();
    expect(game.state.status).toBe('playing');
  });

  it('末班 result 不再换关，isFinalLevel 为真', () => {
    const game = createGame(mulberry32(23));
    game.state.level = LEVELS.length;
    game.state.status = 'result';
    expect(isFinalLevel(game.state)).toBe(true);
    expect(nextLevel(game)).toBe(false);
  });

  it('重开回到第 1 班并清空进度', () => {
    const game = createGame(mulberry32(24));
    game.state.level = 3;
    game.state.cleared = 20;
    game.state.status = 'dead';
    restartGame(game);
    expect(game.state.level).toBe(1);
    expect(game.state.quota).toBe(LEVELS[0].quota);
    expect(game.state.cleared).toBe(0);
    expect(game.state.status).toBe('playing');
    expect(game.state.active).not.toBeNull();
  });

  it('可从第 1 班连续打到第 3 班', () => {
    const game = createGame(mulberry32(25));
    for (let i = 0; i < LEVELS.length; i++) {
      game.state.status = 'result';
      game.state.cleared = game.state.quota;
      if (isFinalLevel(game.state)) break;
      expect(nextLevel(game)).toBe(true);
    }
    expect(game.state.level).toBe(LEVELS.length);
    expect(isFinalLevel(game.state)).toBe(true);
  });
});
