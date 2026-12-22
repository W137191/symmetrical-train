import { CELL_PX, COLS } from '../config';
import type { GameState } from '../core/types';
import {
  STRIKE_HOLD_MS,
  STRIKE_LINE_W,
  STRIKE_RED,
  STRIKE_STAGGER_MS,
  STRIKE_SWEEP_MS,
} from './palette';

const W = COLS * CELL_PX;

// 某一行在给定时刻的扫描进度（0..1）；返回 null 表示该行尚未开始或已结束。
// 纯函数，便于测试时序。
export function strikeFraction(rowIndex: number, clearTimer: number): number | null {
  const start = rowIndex * STRIKE_STAGGER_MS;
  const t = clearTimer - start;
  if (t < 0) return null;
  if (t >= STRIKE_SWEEP_MS + STRIKE_HOLD_MS) return null;
  return Math.min(t / STRIKE_SWEEP_MS, 1);
}

// 红色横线从左扫到右，停留后清空。无粒子、无残影。
export function drawClearStrikes(ctx: CanvasRenderingContext2D, state: GameState): void {
  if (state.status !== 'clearing') return;
  ctx.save();
  ctx.strokeStyle = STRIKE_RED;
  ctx.lineWidth = STRIKE_LINE_W;
  state.clearingRows.forEach((y, i) => {
    const fraction = strikeFraction(i, state.clearTimer);
    if (fraction === null) return;
    const py = y * CELL_PX + CELL_PX / 2;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(W * fraction, py);
    ctx.stroke();
  });
  ctx.restore();
}
