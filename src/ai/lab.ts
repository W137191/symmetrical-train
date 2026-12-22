import {
  AI_ELITE_COUNT, AI_GENERATIONS, AI_MAX_PIECES, AI_MUTATION_RATE,
  AI_MUTATION_SCALE, AI_POPULATION,
} from '../config';
import { runtime, type LevelSpec } from '../runtime';
import type { Weights } from './features';
import { createPopulation, evaluateGeneration, evolve, type GenerationRecord, type TrainConfig } from './trainer';

// 训练完成后 AI 给出的最终权重。
export interface LabState {
  running: boolean;
  generation: number;
  totalGenerations: number;
  records: GenerationRecord[];
  population: Weights[];
  champion: Weights;
  trained: boolean;
  lastTick: number;
}

export function createLabState(): LabState {
  return {
    running: false,
    generation: 0,
    totalGenerations: AI_GENERATIONS,
    records: [],
    population: [],
    champion: [1, -2, -0.5, -0.5, -1, -0.5],
    trained: false,
    lastTick: 0,
  };
}

function trainConfig(): TrainConfig {
  return {
    populationSize: AI_POPULATION,
    generations: AI_GENERATIONS,
    seed: 20261222,
    maxPieces: AI_MAX_PIECES,
    eliteCount: AI_ELITE_COUNT,
    mutationRate: AI_MUTATION_RATE,
    mutationScale: AI_MUTATION_SCALE,
  };
}

// 每次调用推进一代。训练调度由主循环按间隔驱动，避免阻塞渲染。
export function stepTraining(lab: LabState): void {
  if (!lab.running || lab.generation >= lab.totalGenerations) return;
  const config = trainConfig();
  if (lab.generation === 0) lab.population = createPopulation(config);
  else lab.population = evolve(lab.population, config, lab.champion, lab.generation);

  const record = evaluateGeneration(lab.population, config, lab.generation + 1, lab.champion);
  lab.records.push(record);
  lab.champion = record.bestWeights;
  lab.generation += 1;
  if (lab.generation >= lab.totalGenerations) {
    lab.running = false;
    lab.trained = true;
  }
}

export function startTraining(lab: LabState): void {
  lab.running = true;
  lab.lastTick = 0;
}

export function pauseTraining(lab: LabState): void {
  lab.running = false;
}

export function resetTraining(lab: LabState): void {
  lab.running = false;
  lab.generation = 0;
  lab.records = [];
  lab.population = [];
  lab.champion = [1, -2, -0.5, -0.5, -1, -0.5];
  lab.trained = false;
}

// 第一层：AI 把训练得到的偏好转成游戏数值。下落更快、指标更高，随代数增长。
export function tuneNumbers(lab: LabState): { lockDelayMs: number; softDropIntervalMs: number; levels: LevelSpec[] } {
  const strength = lab.trained ? 1 : Math.min(lab.generation / Math.max(1, lab.totalGenerations), 1);
  const base = runtime.levels;
  const levels: LevelSpec[] = base.map((l, i) => ({
    quota: l.quota + Math.round(strength * (4 + i * 3)),
    dropMs: Math.max(120, Math.round(l.dropMs * (1 - strength * 0.25))),
    docLen: l.docLen,
  }));
  return {
    lockDelayMs: Math.max(200, Math.round(500 - strength * 150)),
    softDropIntervalMs: Math.max(20, Math.round(40 - strength * 12)),
    levels,
  };
}

// 第二层：AI 生成三班难度曲线，带轻微随机但整体递增。
export function generateLevels(lab: LabState): LevelSpec[] {
  const strength = lab.trained ? 1 : Math.min(lab.generation / Math.max(1, lab.totalGenerations), 1);
  const rng = seedFromWeights(lab.champion);
  const quotas: number[] = [];
  const drops: number[] = [];
  let q = 8 + Math.floor(rng() * 4);
  let d = 820 + Math.floor(rng() * 120);
  for (let i = 0; i < runtime.levels.length; i++) {
    quotas.push(q);
    drops.push(d);
    q += 7 + Math.floor(rng() * 6) + Math.round(strength * 3);
    d = Math.max(180, d - 140 - Math.floor(rng() * 60));
  }
  return quotas.map((quota, i) => ({
    quota,
    dropMs: drops[i],
    docLen: 0, // 文书长度由内容层决定，此处不生成
  }));
}

// 第三层：AI 依据训练表现决定是否开启规则。
export function decideRules(lab: LabState): { combo: boolean; garbage: boolean; nextCount: number } {
  const strength = lab.trained ? 1 : Math.min(lab.generation / Math.max(1, lab.totalGenerations), 1);
  const rng = seedFromWeights(lab.champion);
  const combo = strength > 0.3 && rng() > 0.35;
  const garbage = strength > 0.6 && rng() > 0.6;
  const nextCount = strength > 0.5 && rng() > 0.5 ? 4 : 3;
  return { combo, garbage, nextCount };
}

// 第四层：把当前运行时配置导出为可复写的 config.ts 片段。
export function emitConfigCode(): string {
  const levels = runtime.levels
    .map((l) => `  { quota: ${l.quota}, dropMs: ${l.dropMs}, docLen: ${l.docLen} },`)
    .join('\n');
  const rules = runtime.rules;
  return `// 由 AI 实验室生成 · 可复制覆盖 src/config.ts 中对应常量
export const LOCK_DELAY_MS = ${runtime.lockDelayMs};
export const SOFT_DROP_INTERVAL_MS = ${runtime.softDropIntervalMs};
export const NEXT_COUNT = ${rules.nextCount};

export const LEVELS = [
${levels}
] as const;

// 规则开关：combo=连击奖励，garbage=换关残留行
export const RULES = {
  combo: ${rules.combo},
  garbage: ${rules.garbage},
} as const;`;
}

// 用权重点积派生一个稳定的 0..1 种子，保证同一权重生成同样的关卡/规则。
function seedFromWeights(w: Weights): () => number {
  let x = 2166136261;
  for (let i = 0; i < w.length; i++) {
    x ^= Math.round(w[i] * 1000) + i;
    x = Math.imul(x, 16777619);
  }
  return function () {
    x += 0x6d2b79f5;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 供 UI 绘制训练曲线：返回 best 与 average 两条序列。
export function curveData(lab: LabState): { best: number[]; average: number[] } {
  return {
    best: lab.records.map((r) => r.best),
    average: lab.records.map((r) => r.average),
  };
}
