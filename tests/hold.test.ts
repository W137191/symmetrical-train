import { describe, expect, it } from 'vitest';
import { createGame, hardDrop, holdPiece } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';

describe('Hold 暂存', () => {
  it('首次暂存存入当前块并取出下一个', () => {
    const game = createGame(mulberry32(5));
    const cur = game.state.active!;
    const next = game.state.queue[0];
    expect(holdPiece(game)).toBe(true);
    expect(game.state.hold).toBe(cur.type);
    expect(game.state.active!.type).toBe(next);
    expect(game.state.holdUsed).toBe(true);
  });

  it('每块限一次，暂存后再次调用无效', () => {
    const game = createGame(mulberry32(6));
    expect(holdPiece(game)).toBe(true);
    const held = game.state.hold;
    const active = game.state.active!.type;
    expect(holdPiece(game)).toBe(false);
    expect(game.state.hold).toBe(held);
    expect(game.state.active!.type).toBe(active);
  });

  it('锁定后重置暂存次数', () => {
    const game = createGame(mulberry32(8));
    holdPiece(game);
    expect(game.state.holdUsed).toBe(true);
    hardDrop(game);
    expect(game.state.holdUsed).toBe(false);
  });

  it('再次暂存交换当前块与缓存块', () => {
    const game = createGame(mulberry32(9));
    const first = game.state.active!.type;
    holdPiece(game);
    hardDrop(game);
    const second = game.state.active!.type;
    expect(holdPiece(game)).toBe(true);
    expect(game.state.hold).toBe(second);
    expect(game.state.active!.type).toBe(first);
  });
});
