import { describe, expect, it } from 'vitest';
import { collides, createBoard } from '../src/core/board';
import { getMatrix, kickOffsets, SHAPES } from '../src/core/piece';

describe('SRS 旋转', () => {
  it('七种方块各有四个旋转态', () => {
    for (const shape of Object.values(SHAPES)) expect(shape).toHaveLength(4);
  });

  it('I 与 JLSTZ 的踢墙表不同', () => {
    expect(kickOffsets('I', 0, 1)).not.toEqual(kickOffsets('T', 0, 1));
  });

  it('贴墙旋转按 SRS 踢墙，不穿墙', () => {
    const board = createBoard();
    // 竖直 I 贴左墙，转到横向时首个踢墙偏移 -2 会越界，后续偏移应能落位。
    const verticalI = { type: 'I' as const, rotation: 1 as const, x: 0, y: 5 };
    const horizontal = getMatrix({ ...verticalI, rotation: 0 });
    const valid = kickOffsets('I', 1, 0).some(([dx, dy]) =>
      !collides(board, horizontal, verticalI.x + dx, verticalI.y + dy));
    expect(valid).toBe(true);
  });

  it('旋转态矩阵尺寸一致', () => {
    for (const [type, states] of Object.entries(SHAPES)) {
      const n = states[0].length;
      for (const state of states) {
        expect(state).toHaveLength(n);
        for (const row of state) expect(row).toHaveLength(n);
      }
      expect(n).toBeGreaterThan(0);
      expect(type.length).toBe(1);
    }
  });
});
