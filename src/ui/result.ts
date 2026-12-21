import { DOCUMENTS } from '../content/documents';
import { EPITAPHS } from '../content/epitaphs';
import type { GameState } from '../core/types';

interface ResultElements {
  overlay: HTMLElement;
  title: HTMLElement;
  stats: HTMLElement;
  doc: HTMLElement;
  action: HTMLButtonElement;
}

export type ResultAction = 'continue' | 'restart';

export function bindResult(): ResultElements {
  return {
    overlay: document.getElementById('ui-overlay')!,
    title: document.getElementById('ov-title')!,
    stats: document.getElementById('ov-stats')!,
    doc: document.getElementById('ov-doc')!,
    action: document.getElementById('ov-action') as HTMLButtonElement,
  };
}

function statsText(state: GameState): string {
  return `完成指标 ${state.cleared} / ${state.quota}`;
}

// 返回当前应触发的动作；无面板时返回 null。
export function renderResult(el: ResultElements, state: GameState, final: boolean): ResultAction | null {
  if (state.status === 'playing' || state.status === 'clearing') {
    el.overlay.classList.remove('show');
    return null;
  }

  el.overlay.classList.add('show');
  if (state.status === 'dead') {
    el.title.textContent = '因公殉职';
    el.stats.textContent = statsText(state);
    el.doc.textContent = EPITAPHS[Math.min(state.level - 1, EPITAPHS.length - 1)];
    el.action.textContent = '重新入职';
    return 'restart';
  }

  // result：末班为结束画面，不循环；其余班结算后可继续。
  el.stats.textContent = statsText(state);
  if (final) {
    el.title.textContent = '作业终止';
    el.doc.textContent = DOCUMENTS[state.level - 1];
    el.action.textContent = '重新入职';
    return 'restart';
  }
  el.title.textContent = `第 ${state.level} 班 · 结算`;
  el.doc.textContent = DOCUMENTS[state.level - 1];
  el.action.textContent = '继续';
  return 'continue';
}
