import { CELL_PX, COLS, ROWS } from '../config';
import type { GameState, PieceType } from '../core/types';
import { getMatrix } from '../core/piece';
import { ghostY } from '../core/gravity';
import { BG, GHOST_COLOR, GRID_LINE, PIECE_COLORS } from './palette';
import { drawClearStrikes } from './fx';

const W = COLS * CELL_PX;
const H = ROWS * CELL_PX;

export function setupCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  return setupSizedCanvas(canvas, W, H);
}

// 小画布（Next / Hold 预览）用相同的 DPR 处理。
export function setupSizedCanvas(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  return ctx;
}

// 在预览区居中绘制一个方块，沿用主棋盘的填充 + 顶部亮边规则。
export function drawPreviewPiece(ctx: CanvasRenderingContext2D, type: PieceType, width: number, height: number, cell: number): void {
  const m = getMatrix({ type, rotation: 0, x: 0, y: 0 });
  let minX = m.length, maxX = 0, minY = m.length, maxY = 0;
  for (let r = 0; r < m.length; r++) {
    for (let c = 0; c < m[r].length; c++) {
      if (!m[r][c]) continue;
      minX = Math.min(minX, c);
      maxX = Math.max(maxX, c);
      minY = Math.min(minY, r);
      maxY = Math.max(maxY, r);
    }
  }
  const ox = (width - (maxX - minX + 1) * cell) / 2;
  const oy = (height - (maxY - minY + 1) * cell) / 2;
  const color = PIECE_COLORS[type];
  for (let r = 0; r < m.length; r++) {
    for (let c = 0; c < m[r].length; c++) {
      if (!m[r][c]) continue;
      const px = ox + (c - minX) * cell;
      const py = oy + (r - minY) * cell;
      ctx.fillStyle = color.fill;
      ctx.fillRect(px, py, cell, cell);
      ctx.fillStyle = color.edge;
      ctx.fillRect(px, py, cell, 3);
    }
  }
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

  drawClearStrikes(ctx, state);
}
