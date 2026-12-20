import { FIXED_STEP_MS, MAX_ACCUMULATOR_MS } from './config';
import { createGame, hardDrop, moveHorizontal, rotateActive, tick } from './core/game';
import { mulberry32 } from './core/rng';
import { render, setupCanvas } from './render/canvas';
import { bindHud, renderHud } from './ui/hud';

const canvas = document.getElementById('board') as HTMLCanvasElement;
const ctx = setupCanvas(canvas);
const hud = bindHud();
const game = createGame(mulberry32(Date.now() >>> 0));

const blocked = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ']);
document.addEventListener('keydown', (e) => {
  if (blocked.has(e.key)) e.preventDefault();
  if (e.key === 'ArrowLeft') moveHorizontal(game, -1);
  else if (e.key === 'ArrowRight') moveHorizontal(game, 1);
  else if (e.key === 'ArrowDown') game.softDropping = true;
  else if (e.key === 'ArrowUp' || e.key === 'x' || e.key === 'X') rotateActive(game, 1);
  else if (e.key === 'z' || e.key === 'Z') rotateActive(game, -1);
  else if (e.key === ' ') hardDrop(game);
});
document.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowDown') game.softDropping = false;
});

let last = performance.now();
let accumulator = 0;

function frame(now: number): void {
  accumulator += Math.min(now - last, MAX_ACCUMULATOR_MS);
  last = now;
  while (accumulator >= FIXED_STEP_MS) {
    tick(game, FIXED_STEP_MS);
    accumulator -= FIXED_STEP_MS;
  }
  render(ctx, game.state);
  renderHud(hud, game.state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
