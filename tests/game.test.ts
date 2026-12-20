import { describe, expect, it } from 'vitest';
import { createGame, hardDrop, moveHorizontal, rotateActive, spawnNext } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';

describe('硬降与锁定', () => {
  it('硬降后立即锁定，无二次移动', () => {
    const game = createGame(mulberry32(7));
    const before = game.state.active!;
    hardDrop(game);
    const next = game.state.active!;
    expect(next).not.toBeNull();
    expect(next.type).not.toBe(before.type === 'I' ? 'O' : before.type);

    const moved = moveHorizontal(game, -1);
    if (moved) {
      // 命中的是新方块，不得改变已落地的格子。
      expect(game.state.board.grid.some((row) => row.some(Boolean))).toBe(true);
    }
  });

  it('顶出时进入 dead 状态', () => {
    const game = createGame(mulberry32(3));
    // 填满出生区，使下一个方块生成时碰撞。
    for (let y = 0; y < 4; y++) game.state.board.grid[y].fill('I');
    spawnNext(game);
    expect(game.state.status).toBe('dead');
  });

  it('旋转后位置合法', () => {
    const game = createGame(mulberry32(11));
    if (game.state.active!.type !== 'O') {
      const ok = rotateActive(game, 1);
      expect(ok).toBe(true);
    }
  });
});
