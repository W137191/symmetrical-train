import { LEVELS, NEXT_COUNT } from '../config';
import type { GameState } from '../core/types';
import { drawPreviewPiece, setupSizedCanvas } from '../render/canvas';
import { GRID_LINE } from '../render/palette';

interface HudElements {
  level: HTMLElement;
  cleared: HTMLElement;
  status: HTMLElement;
  nextCtx: CanvasRenderingContext2D;
  holdCtx: CanvasRenderingContext2D;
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
    nextCtx: setupSizedCanvas(next, PREVIEW_W, SLOT_H * NEXT_COUNT),
    holdCtx: setupSizedCanvas(hold, PREVIEW_W, SLOT_H),
  };
}

export function renderHud(el: HudElements, state: GameState, paused: boolean): void {
  el.level.textContent = `${state.level} / ${LEVELS.length}`;
  el.cleared.textContent = `${state.cleared} / ${state.quota}`;
  el.status.textContent = paused ? '暂停' : STATUS_TEXT[state.status];

  const nctx = el.nextCtx;
  nctx.clearRect(0, 0, PREVIEW_W, SLOT_H * NEXT_COUNT);
  for (let i = 0; i < NEXT_COUNT; i++) {
    const type = state.queue[i];
    if (type) {
      nctx.save();
      nctx.translate(0, i * SLOT_H);
      drawPreviewPiece(nctx, type, PREVIEW_W, SLOT_H, CELL);
      nctx.restore();
    }
    if (i < NEXT_COUNT - 1) {
      nctx.fillStyle = GRID_LINE;
      nctx.fillRect(0, (i + 1) * SLOT_H - 1, PREVIEW_W, 1);
    }
  }

  const hctx = el.holdCtx;
  hctx.clearRect(0, 0, PREVIEW_W, SLOT_H);
  if (state.hold) drawPreviewPiece(hctx, state.hold, PREVIEW_W, SLOT_H, CELL);
}
