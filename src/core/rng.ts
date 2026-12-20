import { PIECE_TYPES } from '../config';
import type { PieceType } from './types';

// mulberry32：32 位种子伪随机数，测试可复现。
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function refillBag(bag: PieceType[], rng: () => number): void {
  const pool: PieceType[] = [...PIECE_TYPES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  bag.push(...pool);
}

export function drawPiece(bag: PieceType[], rng: () => number): PieceType {
  if (bag.length === 0) refillBag(bag, rng);
  return bag.shift()!;
}
