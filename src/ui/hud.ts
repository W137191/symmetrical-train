import { LEVELS } from '../config';
import type { GameState } from '../core/types';

interface HudElements {
  level: HTMLElement;
  cleared: HTMLElement;
  status: HTMLElement;
}

const STATUS_TEXT: Record<GameState['status'], string> = {
  playing: '进行中',
  clearing: '核算中',
  result: '结算',
  dead: '因公殉职',
};

export function bindHud(): HudElements {
  return {
    level: document.getElementById('ui-level')!,
    cleared: document.getElementById('ui-cleared')!,
    status: document.getElementById('ui-status')!,
  };
}

export function renderHud(el: HudElements, state: GameState): void {
  el.level.textContent = `${state.level} / ${LEVELS.length}`;
  el.cleared.textContent = `${state.cleared} / ${state.quota}`;
  el.status.textContent = STATUS_TEXT[state.status];
}
