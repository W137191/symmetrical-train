import { mulberry32 } from '../core/rng';
import { simulateGame } from './simulate';
import type { Weights } from './features';

export interface TrainConfig {
  populationSize: number;  // 种群规模
  generations: number;     // 总代数
  seed: number;            // 方块序列种子，跨代固定以公平比较
  maxPieces: number;       // 每局最多放置方块数
  eliteCount: number;      // 精英保留数
  mutationRate: number;    // 每维变异概率
  mutationScale: number;   // 高斯变异标准差
}

export interface GenerationRecord {
  generation: number;
  best: number;            // 当代最高适应度
  average: number;         // 当代平均适应度
  bestLines: number;       // 最优个体消行数
  bestWeights: Weights;    // 历史最优权重
}

// Box-Muller 标准正态采样。
function gaussian(rng: () => number): number {
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function randomWeights(rng: () => number): Weights {
  return [
    rng() * 4 - 2,
    rng() * 4 - 2,
    rng() * 2 - 1,
    rng() * 2 - 1,
    rng() * 2 - 1,
    rng() * 2 - 1,
  ];
}

export function createPopulation(config: TrainConfig): Weights[] {
  const rng = mulberry32(config.seed ^ 0x5eed);
  return Array.from({ length: config.populationSize }, () => randomWeights(rng));
}

// 评估一代，返回统计与历史最优权重（精英主义：跨代保留最优）。
export function evaluateGeneration(
  population: Weights[],
  config: TrainConfig,
  generation: number,
  champion: Weights,
): GenerationRecord {
  let best = -Infinity;
  let bestLines = 0;
  let bestWeights: Weights = champion;
  let total = 0;

  for (const w of population) {
    const r = simulateGame(w, config.seed, config.maxPieces);
    total += r.fitness;
    if (r.fitness > best) {
      best = r.fitness;
      bestLines = r.lines;
      bestWeights = w;
    }
  }
  const championResult = simulateGame(champion, config.seed, config.maxPieces);
  if (championResult.fitness > best) {
    best = championResult.fitness;
    bestLines = championResult.lines;
    bestWeights = champion;
  }

  return {
    generation,
    best,
    average: total / population.length,
    bestLines,
    bestWeights,
  };
}

// 锦标赛选择 + 均匀交叉 + 高斯变异；精英原样进入下一代。
export function evolve(population: Weights[], config: TrainConfig, champion: Weights, generation: number): Weights[] {
  const rng = mulberry32(config.seed ^ (generation * 2654435761));
  const scored = population
    .map((w) => ({ w, fitness: simulateGame(w, config.seed, config.maxPieces).fitness }))
    .sort((a, b) => b.fitness - a.fitness);

  const next: Weights[] = [champion];
  for (let i = 0; i < config.eliteCount && next.length < config.populationSize; i++) {
    next.push(scored[i].w);
  }

  const pick = (): Weights => {
    const a = scored[Math.floor(rng() * scored.length)];
    const b = scored[Math.floor(rng() * scored.length)];
    return a.fitness >= b.fitness ? a.w : b.w;
  };

  while (next.length < config.populationSize) {
    const pa = pick();
    const pb = pick();
    const child = [0, 1, 2, 3, 4, 5].map((k) => {
      let v = rng() < 0.5 ? pa[k] : pb[k];
      if (rng() < config.mutationRate) v += gaussian(rng) * config.mutationScale;
      return v;
    });
    next.push(child as unknown as Weights);
  }
  return next;
}
