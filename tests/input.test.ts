import { describe, expect, it } from 'vitest';
import { ARR_MS, DAS_MS, FIXED_STEP_MS } from '../src/config';
import { createDasState, pressDas, releaseDas, stepDas } from '../src/core/input';

describe('DAS / ARR', () => {
  it('按下后先等 DAS_MS 才重复', () => {
    const s = createDasState();
    pressDas(s, 1);
    const steps = Math.ceil(DAS_MS / FIXED_STEP_MS) - 1;
    let total = 0;
    for (let i = 0; i < steps; i++) total += stepDas(s, FIXED_STEP_MS);
    expect(total).toBe(0);
    total += stepDas(s, FIXED_STEP_MS);
    expect(total).toBe(1);
  });

  it('进入重复后按 ARR_MS 间隔连续触发', () => {
    const s = createDasState();
    pressDas(s, -1);
    // 恰好推到 DAS 阈值，首次重复触发一次。
    expect(stepDas(s, DAS_MS)).toBe(1);
    // 之后每 ARR_MS 一次。
    let total = 0;
    for (let i = 0; i < 6; i++) total += stepDas(s, ARR_MS);
    expect(total).toBe(6);
  });

  it('松开后停止重复', () => {
    const s = createDasState();
    pressDas(s, 1);
    stepDas(s, DAS_MS);
    releaseDas(s, 1);
    expect(stepDas(s, 1000)).toBe(0);
  });

  it('反向按键重置计时', () => {
    const s = createDasState();
    pressDas(s, 1);
    stepDas(s, DAS_MS - 1);
    pressDas(s, -1);
    expect(stepDas(s, FIXED_STEP_MS)).toBe(0);
    expect(s.dir).toBe(-1);
  });
});
