import { MAX_LOCK_RESETS } from '../config';
import { runtime } from '../runtime';
import { STRIKE_HOLD_MS, STRIKE_STAGGER_MS, STRIKE_SWEEP_MS } from '../render/palette';
import type { ActivePiece, Game, GameState, PieceType } from './types';
import { createBoard, clearBoard, collides, lockPiece, addGarbageRows } from './board';
import { drawPiece } from './rng';
import { canMoveDown, dropInterval } from './gravity';
import { getMatrix, kickOffsets, spawnPiece } from './piece';
import { findFullRows, resolveLines } from './lines';

function refillQueue(state: GameState, rng: () => number): void {
  while (state.queue.length < runtime.rules.nextCount) state.queue.push(drawPiece(state.bag, rng));
}

export function createGame(rng: () => number): Game {
  const state: GameState = {
    board: createBoard(),
    active: null,
    hold: null,
    holdUsed: false,
    queue: [],
    bag: [],
    cleared: 0,
    level: 1,
    quota: runtime.levels[0].quota,
    status: 'playing',
    clearingRows: [],
    clearTimer: 0,
    combo: 0,
  };
  const game: Game = {
    state, rng, dropTimer: 0, lockTimer: 0, lockResets: 0,
    grounded: false, softDropping: false, paused: false,
  };
  refillQueue(state, rng);
  spawnNext(game);
  return game;
}

export function spawnNext(game: Game): void {
  const s = game.state;
  const type: PieceType = s.queue.shift()!;
  refillQueue(s, game.rng);
  const piece = spawnPiece(type);
  if (collides(s.board, getMatrix(piece), piece.x, piece.y)) {
    s.active = null;
    s.status = 'dead';
    return;
  }
  s.active = piece;
  game.dropTimer = 0;
  game.lockTimer = 0;
  game.lockResets = 0;
  game.grounded = false;
}

// Hold：每块限一次，锁定下一块时重置。
// 首次存入当前块并取队列下一块；已有缓存则交换。
export function holdPiece(game: Game): boolean {
  const s = game.state;
  if (game.paused || s.status !== 'playing' || !s.active || s.holdUsed) return false;
  const cur = s.active.type;
  if (s.hold === null) {
    s.hold = cur;
    spawnNext(game);
  } else {
    const swap = s.hold;
    s.hold = cur;
    const piece = spawnPiece(swap);
    if (collides(s.board, getMatrix(piece), piece.x, piece.y)) {
      s.active = null;
      s.status = 'dead';
      return false;
    }
    s.active = piece;
    game.dropTimer = 0;
    game.lockTimer = 0;
    game.lockResets = 0;
    game.grounded = false;
  }
  s.holdUsed = true;
  return true;
}

function bumpLock(game: Game): void {
  if (!game.grounded) return;
  game.lockTimer = 0;
  game.lockResets++;
  if (game.lockResets > MAX_LOCK_RESETS) game.lockTimer = runtime.lockDelayMs;
}

export function moveHorizontal(game: Game, dx: number): boolean {
  const s = game.state;
  if (game.paused || s.status !== 'playing' || !s.active) return false;
  const p = s.active;
  if (collides(s.board, getMatrix(p), p.x + dx, p.y)) return false;
  s.active = { ...p, x: p.x + dx };
  bumpLock(game);
  return true;
}

export function rotateActive(game: Game, dir: 1 | -1): boolean {
  const s = game.state;
  if (game.paused || s.status !== 'playing' || !s.active) return false;
  const p = s.active;
  if (p.type === 'O') return false;
  const from = p.rotation;
  const to = ((from + (dir > 0 ? 1 : 3)) % 4) as 0 | 1 | 2 | 3;
  const matrix = getMatrix({ ...p, rotation: to });
  for (const [dx, dy] of kickOffsets(p.type, from, to)) {
    const nx = p.x + dx, ny = p.y + dy;
    if (!collides(s.board, matrix, nx, ny)) {
      s.active = { ...p, rotation: to, x: nx, y: ny };
      game.grounded = false;
      bumpLock(game);
      return true;
    }
  }
  return false;
}

export function softDrop(game: Game): void {
  const s = game.state;
  if (game.paused || s.status !== 'playing' || !s.active) return;
  const p = s.active;
  if (!canMoveDown(s.board, p)) return;
  s.active = { ...p, y: p.y + 1 };
  game.dropTimer = 0;
}

// 消除动画总时长：最后一行延迟 + 扫过 + 停留。
export function clearingDuration(rowCount: number): number {
  if (rowCount <= 0) return 0;
  return (rowCount - 1) * STRIKE_STAGGER_MS + STRIKE_SWEEP_MS + STRIKE_HOLD_MS;
}

function lockActive(game: Game): void {
  const s = game.state;
  if (!s.active) return;
  const topOut = lockPiece(s.board, s.active);
  s.active = null;
  if (topOut) {
    s.status = 'dead';
    return;
  }
  const full = findFullRows(s.board);
  if (full.length > 0) {
    s.clearingRows = full;
    s.clearTimer = 0;
    s.status = 'clearing';
    return;
  }
  finishLock(game);
}

// 动画结束后真正消行，再判断达标与生成下一块。
function finishLock(game: Game): void {
  const s = game.state;
  const lines = resolveLines(s.board);
  // 连击规则：连续消行时每次额外计入 combo-1 行指标，未消行则清零。
  if (lines > 0) {
    s.combo += 1;
    s.cleared += lines + (runtime.rules.combo ? s.combo - 1 : 0);
  } else {
    s.combo = 0;
  }
  s.clearingRows = [];
  s.clearTimer = 0;
  s.status = 'playing';
  if (s.cleared >= s.quota) {
    s.status = 'result';
    return;
  }
  s.holdUsed = false;
  spawnNext(game);
}

// 换关：指标清零、棋盘重置、层级递增。决议 1：不结转溢出行数。
export function nextLevel(game: Game): boolean {
  const s = game.state;
  if (s.status !== 'result' || s.level >= runtime.levels.length) return false;
  s.cleared = 0;
  s.level++;
  s.quota = runtime.levels[s.level - 1].quota;
  clearBoard(s.board);
  // 垃圾行规则：换关时从底部注入残留行，抬高起始堆积。
  if (runtime.rules.garbage) addGarbageRows(s.board, s.level - 1);
  s.hold = null;
  s.holdUsed = false;
  s.clearingRows = [];
  s.clearTimer = 0;
  s.combo = 0;
  s.status = 'playing';
  game.paused = false;
  game.dropTimer = 0;
  game.lockTimer = 0;
  spawnNext(game);
  return true;
}

// 重开：回到第 1 班（殉职后或通关结束）。
export function restartGame(game: Game): void {
  const s = game.state;
  s.cleared = 0;
  s.level = 1;
  s.quota = runtime.levels[0].quota;
  clearBoard(s.board);
  s.hold = null;
  s.holdUsed = false;
  s.combo = 0;
  s.queue = [];
  s.bag = [];
  refillQueue(s, game.rng);
  s.clearingRows = [];
  s.clearTimer = 0;
  s.status = 'playing';
  game.paused = false;
  game.dropTimer = 0;
  game.lockTimer = 0;
  spawnNext(game);
}

export function isFinalLevel(state: GameState): boolean {
  return state.level >= runtime.levels.length;
}

// 硬降：落底并立即锁定，之后不再接受二次移动。
export function hardDrop(game: Game): void {
  const s = game.state;
  if (game.paused || s.status !== 'playing' || !s.active) return;
  const p = s.active;
  let y = p.y;
  while (!collides(s.board, getMatrix(p), p.x, y + 1)) y++;
  s.active = { ...p, y } as ActivePiece;
  lockActive(game);
}

export function tick(game: Game, dt: number): void {
  const s = game.state;
  if (game.paused) return;
  if (s.status === 'clearing') {
    s.clearTimer += dt;
    if (s.clearTimer >= clearingDuration(s.clearingRows.length)) finishLock(game);
    return;
  }
  if (s.status !== 'playing' || !s.active) return;
  const interval = game.softDropping ? runtime.softDropIntervalMs : dropInterval(s.level);
  game.dropTimer += dt;
  if (canMoveDown(s.board, s.active)) {
    game.grounded = false;
    if (game.dropTimer >= interval) {
      game.dropTimer = 0;
      s.active = { ...s.active, y: s.active.y + 1 };
    }
  } else {
    game.grounded = true;
    game.lockTimer += dt;
    if (game.lockTimer >= runtime.lockDelayMs) lockActive(game);
  }
}
