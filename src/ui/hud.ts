import { runtime } from '../runtime';
import type { GameState } from '../core/types';
import { drawPreviewPiece, setupSizedCanvas } from '../render/canvas';
import { GRID_LINE } from '../render/palette';

interface HudElements {
  level: HTMLElement;
  cleared: HTMLElement;
  status: HTMLElement;
  nextCanvas: HTMLCanvasElement;
  nextCtx: CanvasRenderingContext2D;
  holdCtx: CanvasRenderingContext2D;
  drawnNext: number;
}

const PREVIEW_W = 120;
const SLOT_H = 56;
const CELL = 18;

const STATUS_TEXT: Record<GameState['status'], string> = {
  playing: '进行中',
  clearing: '核算中',
  result: '结算',
  dead: '因公殉职',
};

export function bindHud(): HudElements {
  const next = document.getElementById('ui-next') as HTMLCanvasElement;
  const hold = document.getElementById('ui-hold') as HTMLCanvasElement;
  return {
    level: document.getElementById('ui-level')!,
    cleared: document.getElementById('ui-cleared')!,
    status: document.getElementById('ui-status')!,
    nextCanvas: next,
    nextCtx: setupSizedCanvas(next, PREVIEW_W, SLOT_H * runtime.rules.nextCount),
    holdCtx: setupSizedCanvas(hold, PREVIEW_W, SLOT_H),
    drawnNext: runtime.rules.nextCount,
  };
}

export function renderHud(el: HudElements, state: GameState, paused: boolean): void {
  el.level.textContent = `${state.level} / ${runtime.levels.length}`;
  el.cleared.textContent = `${state.cleared} / ${state.quota}`;
  el.status.textContent = paused ? '暂停' : STATUS_TEXT[state.status];

  // 队列长度可能被 AI 改动，尺寸变化时才重建画布。
  const count = runtime.rules.nextCount;
  if (el.drawnNext !== count) {
    el.nextCtx = setupSizedCanvas(el.nextCanvas, PREVIEW_W, SLOT_H * count);
    el.drawnNext = count;
  }
  const nctx = el.nextCtx;
  nctx.clearRect(0, 0, PREVIEW_W, SLOT_H * count);
  for (let i = 0; i < count; i++) {
    const type = state.queue[i];
    if (type) {
      nctx.save();
      nctx.translate(0, i * SLOT_H);
      drawPreviewPiece(nctx, type, PREVIEW_W, SLOT_H, CELL);
      nctx.restore();
    }
    if (i < count - 1) {
      nctx.fillStyle = GRID_LINE;
      nctx.fillRect(0, (i + 1) * SLOT_H - 1, PREVIEW_W, 1);
    }
  }

  const hctx = el.holdCtx;
  hctx.clearRect(0, 0, PREVIEW_W, SLOT_H);
  if (state.hold) drawPreviewPiece(hctx, state.hold, PREVIEW_W, SLOT_H, CELL);
}
