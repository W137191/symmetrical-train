import { FIXED_STEP_MS, MAX_ACCUMULATOR_MS } from './config';
import { createGame, hardDrop, holdPiece, isFinalLevel, moveHorizontal, nextLevel, restartGame, rotateActive, tick } from './core/game';
import { createDasState, pressDas, releaseDas, stepDas } from './core/input';
import { mulberry32 } from './core/rng';
import { render, setupCanvas } from './render/canvas';
import { bindHud, renderHud } from './ui/hud';
import { bindResult, renderResult } from './ui/result';

const canvas = document.getElementById('board') as HTMLCanvasElement;
const ctx = setupCanvas(canvas);
const hud = bindHud();
const result = bindResult();
const game = createGame(mulberry32(Date.now() >>> 0));
const das = createDasState();

const blocked = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Control', 'Shift',
]);

document.addEventListener('keydown', (e) => {
  if (blocked.has(e.key)) e.preventDefault();
  if (e.key === 'Escape') {
    game.paused = !game.paused;
    if (game.paused) {
      das.dir = 0;
      game.softDropping = false;
    }
    return;
  }
  if (game.paused) return;
  if (e.key === 'ArrowLeft') {
    if (!e.repeat) { moveHorizontal(game, -1); pressDas(das, -1); }
  } else if (e.key === 'ArrowRight') {
    if (!e.repeat) { moveHorizontal(game, 1); pressDas(das, 1); }
  } else if (e.key === 'ArrowDown') {
    game.softDropping = true;
  } else if (e.key === 'ArrowUp' || e.key === 'x' || e.key === 'X') {
    if (!e.repeat) rotateActive(game, 1);
  } else if (e.key === 'z' || e.key === 'Z' || e.key === 'Control') {
    if (!e.repeat) rotateActive(game, -1);
  } else if (e.key === 'c' || e.key === 'C' || e.key === 'Shift') {
    if (!e.repeat) holdPiece(game);
  } else if (e.key === ' ') {
    if (!e.repeat) hardDrop(game);
  }
});

document.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft') releaseDas(das, -1);
  else if (e.key === 'ArrowRight') releaseDas(das, 1);
  else if (e.key === 'ArrowDown') game.softDropping = false;
});

let pendingAction: ReturnType<typeof renderResult> = null;

result.action.addEventListener('click', () => {
  if (pendingAction === 'continue') nextLevel(game);
  else if (pendingAction === 'restart') restartGame(game);
  das.dir = 0;
  game.softDropping = false;
});

let last = performance.now();
let accumulator = 0;

function frame(now: number): void {
  accumulator += Math.min(now - last, MAX_ACCUMULATOR_MS);
  last = now;
  while (accumulator >= FIXED_STEP_MS) {
    if (!game.paused) {
      const steps = stepDas(das, FIXED_STEP_MS);
      for (let i = 0; i < steps; i++) moveHorizontal(game, das.dir);
      tick(game, FIXED_STEP_MS);
    }
    accumulator -= FIXED_STEP_MS;
  }
  render(ctx, game.state);
  renderHud(hud, game.state, game.paused);
  pendingAction = renderResult(result, game.state, isFinalLevel(game.state));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
