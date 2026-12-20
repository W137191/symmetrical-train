import { ARR_MS, DAS_MS } from '../config';

// DAS/ARR 状态机：纯逻辑，不依赖 DOM。
// 按下方向键时立即移动一次（由调用方执行），随后等待 DAS_MS，
// 之后每 ARR_MS 重复一次。
export interface DasState {
  dir: -1 | 0 | 1;
  timer: number;
  repeating: boolean;
}

export function createDasState(): DasState {
  return { dir: 0, timer: 0, repeating: false };
}

export function pressDas(state: DasState, dir: -1 | 1): void {
  if (state.dir === dir) return;
  state.dir = dir;
  state.timer = 0;
  state.repeating = false;
}

export function releaseDas(state: DasState, dir: -1 | 1): void {
  if (state.dir !== dir) return;
  state.dir = 0;
  state.timer = 0;
  state.repeating = false;
}

// 返回一个固定步长内应重复移动的次数。
export function stepDas(state: DasState, dt: number): number {
  if (state.dir === 0) return 0;
  state.timer += dt;
  if (!state.repeating) {
    if (state.timer >= DAS_MS) {
      state.repeating = true;
      state.timer -= DAS_MS;
      return 1;
    }
    return 0;
  }
  const steps = Math.floor(state.timer / ARR_MS);
  state.timer -= steps * ARR_MS;
  return steps;
}
