import {
  AI_TRAIN_INTERVAL_MS, AI_WATCH_STEP_MS, FIXED_STEP_MS, MAX_ACCUMULATOR_MS,
} from './config';
import {
  createGame, hardDrop, holdPiece, isFinalLevel, moveHorizontal, nextLevel,
  restartGame, rotateActive, tick,
} from './core/game';
import { createDasState, pressDas, releaseDas, stepDas } from './core/input';
import { mulberry32 } from './core/rng';
import { runtime } from './runtime';
import { createWatchDriver, resetWatchDriver, stepWatchDriver, type WatchDriver } from './ai/watch';
import {
  createLabState, decideRules, emitConfigCode, generateLevels, pauseTraining,
  resetTraining, startTraining, stepTraining, tuneNumbers, type LabState,
} from './ai/lab';
import { render, setupCanvas } from './render/canvas';
import { bindHud, renderHud } from './ui/hud';
import { bindResult, renderResult } from './ui/result';
import {
  bindLab, renderCurve, renderLabStats, setWatchButton, showOutput,
} from './ui/lab';

const canvas = document.getElementById('board') as HTMLCanvasElement;
const ctx = setupCanvas(canvas);
const hud = bindHud();
const result = bindResult();
const labEl = bindLab();
const game = createGame(mulberry32(Date.now() >>> 0));
const das = createDasState();
const lab: LabState = createLabState();

const blocked = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Control', 'Shift',
]);

// 观赏模式：AI 接管当前方块，按动作序列逐帧操作。
let watching = false;
const watchDriver: WatchDriver = createWatchDriver();
let aiStepMs = 0;

function resetAiPlan(): void {
  resetWatchDriver(watchDriver);
  aiStepMs = 0;
}

function stepWatch(dt: number): void {
  const s = game.state;
  if (s.status === 'result') {
    if (isFinalLevel(s)) restartGame(game);
    else nextLevel(game);
    resetAiPlan();
    return;
  }
  if (s.status === 'dead') {
    restartGame(game);
    resetAiPlan();
    return;
  }
  aiStepMs += dt;
  if (aiStepMs < AI_WATCH_STEP_MS) return;
  aiStepMs = 0;
  if (stepWatchDriver(game, lab.champion, watchDriver)) resetAiPlan();
}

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
  if (watching || game.paused) return;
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
  resetAiPlan();
});

// ---- 实验室控制 ----

labEl.start.addEventListener('click', () => {
  startTraining(lab);
  showOutput(labEl, '训练中。观察上方曲线。', false, false);
});

labEl.pause.addEventListener('click', () => {
  pauseTraining(lab);
});

labEl.reset.addEventListener('click', () => {
  resetTraining(lab);
  resetAiPlan();
  showOutput(labEl, '已重置。', false, false);
});

labEl.watch.addEventListener('click', () => {
  watching = !watching;
  setWatchButton(labEl, watching);
  game.paused = false;
  das.dir = 0;
  resetAiPlan();
  showOutput(labEl, watching ? '观赏模式。AI 接管操作。' : '观赏模式关闭。', false, false);
});

// 待应用的配置：{ code, apply }。apply 走内存对象，不 eval。
let pendingApply: (() => void) | null = null;

labEl.tune.addEventListener('click', () => {
  const tuned = tuneNumbers(lab);
  pendingApply = () => {
    runtime.lockDelayMs = tuned.lockDelayMs;
    runtime.softDropIntervalMs = tuned.softDropIntervalMs;
    runtime.levels = tuned.levels;
    restartGame(game);
  };
  showOutput(
    labEl,
    `锁定延迟 ${tuned.lockDelayMs}ms\n软降间隔 ${tuned.softDropIntervalMs}ms\n` +
    tuned.levels.map((l, i) => `第${i + 1}班 指标${l.quota} 下落${l.dropMs}ms`).join('\n'),
    true, false,
  );
});

labEl.levels.addEventListener('click', () => {
  const levels = generateLevels(lab);
  pendingApply = () => {
    runtime.levels = levels;
    restartGame(game);
  };
  showOutput(
    labEl,
    levels.map((l, i) => `第${i + 1}班 指标${l.quota} 下落${l.dropMs}ms`).join('\n'),
    true, false,
  );
});

labEl.rules.addEventListener('click', () => {
  const rules = decideRules(lab);
  pendingApply = () => {
    runtime.rules.combo = rules.combo;
    runtime.rules.garbage = rules.garbage;
    runtime.rules.nextCount = rules.nextCount;
    restartGame(game);
  };
  showOutput(
    labEl,
    `连击奖励 ${rules.combo ? '开' : '关'}\n` +
    `残留行 ${rules.garbage ? '开' : '关'}\n` +
    `Next 预览 ${rules.nextCount} 格`,
    true, false,
  );
});

labEl.code.addEventListener('click', () => {
  const code = emitConfigCode();
  showOutput(labEl, code, false, true);
});

labEl.apply.addEventListener('click', () => {
  if (pendingApply) {
    pendingApply();
    showOutput(labEl, '已应用。当前局已重开以生效。', false, false);
  }
});

labEl.copy.addEventListener('click', async () => {
  const text = labEl.out.textContent ?? '';
  try {
    await navigator.clipboard.writeText(text);
    showOutput(labEl, '已复制到剪贴板。', false, false);
  } catch {
    showOutput(labEl, '复制失败。请手动选择文本。', false, true);
  }
});

let last = performance.now();
let accumulator = 0;

function frame(now: number): void {
  accumulator += Math.min(now - last, MAX_ACCUMULATOR_MS);
  last = now;

  // 训练调度：以固定间隔推进一代，单代计算可能略长，但不阻塞渲染帧间刷新。
  if (lab.running && now - lab.lastTick >= AI_TRAIN_INTERVAL_MS) {
    lab.lastTick = now;
    stepTraining(lab);
  }

  while (accumulator >= FIXED_STEP_MS) {
    if (!game.paused) {
      if (watching) {
        stepWatch(FIXED_STEP_MS);
      } else {
        const steps = stepDas(das, FIXED_STEP_MS);
        for (let i = 0; i < steps; i++) moveHorizontal(game, das.dir);
      }
      tick(game, FIXED_STEP_MS);
    }
    accumulator -= FIXED_STEP_MS;
  }
  render(ctx, game.state);
  renderHud(hud, game.state, game.paused);
  renderCurve(labEl, lab);
  renderLabStats(labEl, lab);
  pendingAction = renderResult(result, game.state, isFinalLevel(game.state));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
