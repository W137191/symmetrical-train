import { describe, expect, it } from 'vitest';
import { STRIKE_HOLD_MS, STRIKE_STAGGER_MS, STRIKE_SWEEP_MS } from '../src/render/palette';
import { clearingDuration, createGame, hardDrop, tick } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { strikeFraction } from '../src/render/fx';

describe('消行划线动画', () => {
  it('动画总时长按行数错开计算', () => {
    expect(clearingDuration(1)).toBe(STRIKE_SWEEP_MS + STRIKE_HOLD_MS);
    expect(clearingDuration(2)).toBe(STRIKE_STAGGER_MS + STRIKE_SWEEP_MS + STRIKE_HOLD_MS);
    expect(clearingDuration(4)).toBe(3 * STRIKE_STAGGER_MS + STRIKE_SWEEP_MS + STRIKE_HOLD_MS);
    expect(clearingDuration(0)).toBe(0);
  });

  it('第一行 120ms 扫完、停留至 180ms 后结束', () => {
    expect(strikeFraction(0, 0)).toBe(0);
    expect(strikeFraction(0, STRIKE_SWEEP_MS / 2)).toBe(0.5);
    expect(strikeFraction(0, STRIKE_SWEEP_MS)).toBe(1);
    expect(strikeFraction(0, STRIKE_SWEEP_MS + STRIKE_HOLD_MS - 1)).toBe(1);
    expect(strikeFraction(0, STRIKE_SWEEP_MS + STRIKE_HOLD_MS)).toBeNull();
  });

  it('多行从上到下依次启动，每行延迟 30ms', () => {
    expect(strikeFraction(1, 0)).toBeNull();
    expect(strikeFraction(1, STRIKE_STAGGER_MS)).toBe(0);
    expect(strikeFraction(1, STRIKE_STAGGER_MS + STRIKE_SWEEP_MS)).toBe(1);
  });

  it('锁定满行进入 clearing，满行暂留棋盘', () => {
    const game = createGame(mulberry32(31));
    const row = game.state.board.rows - 1;
    for (let x = 0; x < game.state.board.cols; x++) {
      if (x !== 4) game.state.board.grid[row][x] = 'I';
    }
    game.state.active = { type: 'O', rotation: 0, x: 4, y: 18 };
    hardDrop(game);
    expect(game.state.status).toBe('clearing');
    expect(game.state.clearingRows).toEqual([row]);
    expect(game.state.clearTimer).toBe(0);
    expect(game.state.board.grid[row].every((c) => c !== null)).toBe(true);
  });

  it('动画未结束不消行，结束后才清空并生成下一块', () => {
    const game = createGame(mulberry32(32));
    const row = game.state.board.rows - 1;
    for (let x = 0; x < game.state.board.cols; x++) {
      if (x !== 4) game.state.board.grid[row][x] = 'I';
    }
    game.state.active = { type: 'O', rotation: 0, x: 4, y: 18 };
    hardDrop(game);
    tick(game, STRIKE_SWEEP_MS);
    expect(game.state.status).toBe('clearing');
    expect(game.state.cleared).toBe(0);
    expect(game.state.active).toBeNull();

    tick(game, STRIKE_HOLD_MS);
    expect(game.state.status).toBe('playing');
    expect(game.state.cleared).toBe(1);
    expect(game.state.clearingRows).toEqual([]);
    expect(game.state.active).not.toBeNull();
  });

  it('clearing 期间暂停冻结动画', () => {
    const game = createGame(mulberry32(33));
    const row = game.state.board.rows - 1;
    for (let x = 0; x < game.state.board.cols; x++) {
      if (x !== 4) game.state.board.grid[row][x] = 'I';
    }
    game.state.active = { type: 'O', rotation: 0, x: 4, y: 18 };
    hardDrop(game);
    game.paused = true;
    tick(game, clearingDuration(1));
    expect(game.state.status).toBe('clearing');
    expect(game.state.clearTimer).toBe(0);
  });
});
