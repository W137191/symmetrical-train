import { CELL_PX, COLS, ROWS } from '../config';
import type { GameState, PieceType } from '../core/types';
import { getMatrix } from '../core/piece';
import { ghostY } from '../core/gravity';
import { BG, GHOST_COLOR, GRID_LINE, PIECE_COLORS } from './palette';

const W = COLS * CELL_PX;
const H = ROWS * CELL_PX;

export function setupCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  return ctx;
}

function drawCell(ctx: CanvasRenderingContext2D, x: number, y: number, type: PieceType): void {
  const px = x * CELL_PX;
  const py = y * CELL_PX;
  const c = PIECE_COLORS[type];
  ctx.fillStyle = c.fill;
  ctx.fillRect(px, py, CELL_PX, CELL_PX);
  ctx.fillStyle = c.edge;
  ctx.fillRect(px, py, CELL_PX, 3);
}

function drawGhost(ctx: CanvasRenderingContext2D, state: GameState): void {
  const p = state.active;
  if (!p) return;
  const gy = ghostY(state.board, p);
  if (gy === p.y) return;
  const m = getMatrix(p);
  ctx.save();
  ctx.strokeStyle = GHOST_COLOR;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  for (let r = 0; r < m.length; r++) {
    for (let c = 0; c < m[r].length; c++) {
      if (!m[r][c]) continue;
      const y = gy + r;
      if (y < 0) continue;
      ctx.strokeRect(p.x * CELL_PX + c * CELL_PX + 0.5, y * CELL_PX + 0.5, CELL_PX - 1, CELL_PX - 1);
    }
  }
  ctx.restore();
}

export function render(ctx: CanvasRenderingContext2D, state: GameState): void {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = GRID_LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= COLS; x++) {
    ctx.moveTo(x * CELL_PX + 0.5, 0);
    ctx.lineTo(x * CELL_PX + 0.5, H);
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.moveTo(0, y * CELL_PX + 0.5);
    ctx.lineTo(W, y * CELL_PX + 0.5);
  }
  ctx.stroke();

  drawGhost(ctx, state);

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const v = state.board.grid[y][x];
      if (v) drawCell(ctx, x, y, v);
    }
  }

  const p = state.active;
  if (p) {
    const m = getMatrix(p);
    for (let r = 0; r < m.length; r++) {
      for (let c = 0; c < m[r].length; c++) {
        if (!m[r][c]) continue;
        const y = p.y + r;
        if (y >= 0) drawCell(ctx, p.x + c, y, p.type);
      }
    }
  }
}
