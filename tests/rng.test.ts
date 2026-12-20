import { describe, expect, it } from 'vitest';
import { PIECE_TYPES } from '../src/config';
import { drawPiece, mulberry32 } from '../src/core/rng';
import type { PieceType } from '../src/core/types';

describe('7-bag 随机', () => {
  it('抽 700 个方块，每种恰好 100 次，每 7 个内无重复', () => {
    const rng = mulberry32(20261017);
    const bag: PieceType[] = [];
    const drawn: PieceType[] = [];
    for (let i = 0; i < 700; i++) drawn.push(drawPiece(bag, rng));

    for (const type of PIECE_TYPES) {
      expect(drawn.filter((t) => t === type)).toHaveLength(100);
    }
    for (let i = 0; i < drawn.length; i += 7) {
      expect(new Set(drawn.slice(i, i + 7)).size).toBe(7);
    }
  });

  it('同一种子可复现', () => {
    const seq = (): PieceType[] => {
      const rng = mulberry32(42);
      const bag: PieceType[] = [];
      return Array.from({ length: 14 }, () => drawPiece(bag, rng));
    };
    expect(seq()).toEqual(seq());
  });
});
