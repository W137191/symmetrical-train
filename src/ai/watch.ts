import type { Game } from '../core/types';
import { hardDrop, moveHorizontal, rotateActive } from '../core/game';
import { findBestPlacement, planActions, type AiAction } from './agent';
import type { Weights } from './features';

export interface WatchDriver {
  actions: AiAction[];
}

export function createWatchDriver(): WatchDriver {
  return { actions: [] };
}

export function resetWatchDriver(driver: WatchDriver): void {
  driver.actions = [];
}

// 执行一步 AI 操作。moveTo 是持续动作，到位才出队。
// 返回本次是否落下了一个方块，供调用方决定换关/重开等流程。
export function stepWatchDriver(game: Game, weights: Weights, driver: WatchDriver): boolean {
  const s = game.state;
  if (s.status !== 'playing' || !s.active) return false;

  if (driver.actions.length === 0) {
    const placement = findBestPlacement(s.board, s.active.type, weights);
    if (!placement) return false;
    driver.actions = planActions(s.active, placement);
  }

  const action = driver.actions[0];
  if (action.kind === 'rotate') {
    rotateActive(game, action.dir);
    driver.actions.shift();
    return false;
  }
  if (action.kind === 'drop') {
    hardDrop(game);
    resetWatchDriver(driver);
    return true;
  }
  const p = s.active;
  if (!p) {
    resetWatchDriver(driver);
    return false;
  }
  if (p.x < action.x) moveHorizontal(game, 1);
  else if (p.x > action.x) moveHorizontal(game, -1);
  else driver.actions.shift();
  return false;
}
