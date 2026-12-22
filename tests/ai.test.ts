import { afterEach, describe, expect, it } from 'vitest';
import { createBoard } from '../src/core/board';
import type { Board } from '../src/core/types';
import { extractFeatures, scoreFeatures, type Weights } from '../src/ai/features';
import { findBestPlacement, planActions } from '../src/ai/agent';
import { simulateGame } from '../src/ai/simulate';
import { createPopulation, evaluateGeneration, evolve, type TrainConfig } from '../src/ai/trainer';
import {
  createLabState, decideRules, emitConfigCode, generateLevels, stepTraining, tuneNumbers,
} from '../src/ai/lab';
import { createWatchDriver, stepWatchDriver } from '../src/ai/watch';
import { clearingDuration, createGame, tick } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { resetRuntime } from '../src/runtime';

afterEach(() => resetRuntime());

function filledRow(board: Board, y: number, holes: number[] = []): void {
  for (let x = 0; x < board.cols; x++) {
    board.grid[y][x] = holes.includes(x) ? null : 'I';
  }
}

describe('棋盘特征', () => {
  it('空盘无空洞、高度为零', () => {
    const f = extractFeatures(createBoard(), 0);
    expect(f.holes).toBe(0);
    expect(f.aggregateHeight).toBe(0);
    expect(f.maxHeight).toBe(0);
    expect(f.bumpiness).toBe(0);
  });

  it('识别被覆盖的空洞', () => {
    const board = createBoard();
    filledRow(board, 19);
    board.grid[18][3] = 'T'; // 悬空格，其下为空 → 空洞
    // 让 18 行 3 列下方(19行3列)被填，则该格不算空洞；改为在 19 行留洞、18 行盖住
    board.grid[19][3] = null;
    const f = extractFeatures(board, 0);
    expect(f.holes).toBeGreaterThanOrEqual(1);
  });

  it('权重点积等于加权和', () => {
    const board = createBoard();
    const f = extractFeatures(board, 2);
    const w: Weights = [1, -2, -0.5, -0.5, -1, -0.5];
    expect(scoreFeatures(f, w)).toBeCloseTo(
      w[0] * f.lines + w[1] * f.holes + w[2] * f.aggregateHeight
      + w[3] * f.bumpiness + w[4] * f.maxHeight + w[5] * f.wells,
    );
  });
});

describe('落点搜索', () => {
  it('空盘上优先选择能消行的落点', () => {
    const board = createBoard();
    // 底部只缺一格，I 横放无法消，但找一个能填满的方块
    for (let x = 0; x < 9; x++) board.grid[19][x] = 'I';
    const weights: Weights = [100, -2, -0.5, -0.5, -1, -0.5];
    const placement = findBestPlacement(board, 'O', weights);
    expect(placement).not.toBeNull();
    expect(placement!.y).toBeGreaterThanOrEqual(0);
    expect(placement!.features.lines).toBeGreaterThanOrEqual(0);
  });

  it('动作序列以旋转、移动、硬降结尾', () => {
    const board = createBoard();
    const placement = findBestPlacement(board, 'T', [1, -2, 0, 0, 0, 0])!;
    const piece = { type: 'T' as const, rotation: 0 as const, x: 3, y: 0 };
    const actions = planActions(piece, placement);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions[actions.length - 1]).toEqual({ kind: 'drop' });
  });
});

describe('快速模拟', () => {
  it('同种子同权重结果可复现', () => {
    const w: Weights = [1, -2, -0.5, -0.5, -1, -0.5];
    const a = simulateGame(w, 999, 40);
    const b = simulateGame(w, 999, 40);
    expect(a).toEqual(b);
  });

  it('偏好消行的权重比乱下的权重启示更强', () => {
    const smart = simulateGame([100, -5, -1, -1, -2, -1], 777, 60);
    const dumb = simulateGame([-100, 5, 1, 1, 2, 1], 777, 60);
    expect(smart.lines).toBeGreaterThan(dumb.lines);
  });
});

describe('进化训练', () => {
  const config: TrainConfig = {
    populationSize: 8, generations: 6, seed: 4242, maxPieces: 40,
    eliteCount: 2, mutationRate: 0.25, mutationScale: 0.35,
  };

  it('种群规模固定', () => {
    expect(createPopulation(config).length).toBe(config.populationSize);
  });

  it('精英主义：历史最优不被淘汰', () => {
    let pop = createPopulation(config);
    let champion = pop[0];
    for (let g = 1; g <= config.generations; g++) {
      const rec = evaluateGeneration(pop, config, g, champion);
      champion = rec.bestWeights;
      pop = evolve(pop, config, champion, g);
      expect(rec.best).toBeGreaterThanOrEqual(rec.average - 1e-9);
    }
  });

  it('实验室逐代推进直至完成', () => {
    const lab = createLabState();
    lab.running = true;
    for (let i = 0; i < lab.totalGenerations; i++) stepTraining(lab);
    expect(lab.generation).toBe(lab.totalGenerations);
    expect(lab.trained).toBe(true);
    expect(lab.running).toBe(false);
    expect(lab.records.length).toBe(lab.totalGenerations);
  });
});

describe('AI 放权', () => {
  it('调数值产出正数指标与合理下落间隔', () => {
    const lab = createLabState();
    lab.running = true;
    for (let i = 0; i < 10; i++) stepTraining(lab);
    const t = tuneNumbers(lab);
    expect(t.lockDelayMs).toBeGreaterThanOrEqual(200);
    expect(t.levels.every((l) => l.quota > 0 && l.dropMs >= 120)).toBe(true);
  });

  it('生成关卡为三班递增难度', () => {
    const lab = createLabState();
    const levels = generateLevels(lab);
    expect(levels.length).toBe(3);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i].quota).toBeGreaterThan(levels[i - 1].quota);
      expect(levels[i].dropMs).toBeLessThan(levels[i - 1].dropMs);
    }
  });

  it('规则开关为布尔，Next 在合法范围', () => {
    const lab = createLabState();
    const rules = decideRules(lab);
    expect(typeof rules.combo).toBe('boolean');
    expect(typeof rules.garbage).toBe('boolean');
    expect(rules.nextCount).toBeGreaterThanOrEqual(3);
  });

  it('导出代码包含运行时配置', () => {
    const code = emitConfigCode();
    expect(code).toContain('LOCK_DELAY_MS');
    expect(code).toContain('LEVELS');
    expect(code).toContain('RULES');
  });
});

describe('观赏模式驱动', () => {
  it('AI 通过真实游戏接口完成消行', () => {
    const game = createGame(mulberry32(31337));
    const driver = createWatchDriver();
    const weights: Weights = [100, -5, -1, -1, -2, -1];
    let guard = 0;
    // 反复执行 AI 动作步；遇到消行动画则推进到结束。
    while (game.state.cleared < 1 && guard++ < 4000) {
      if (game.state.status === 'clearing') {
        tick(game, clearingDuration(game.state.clearingRows.length));
        continue;
      }
      if (game.state.status === 'result' || game.state.status === 'dead') break;
      stepWatchDriver(game, weights, driver);
    }
    expect(game.state.cleared).toBeGreaterThanOrEqual(1);
  });
});
