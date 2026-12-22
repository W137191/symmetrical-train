import { LEVELS, LOCK_DELAY_MS, SOFT_DROP_INTERVAL_MS, NEXT_COUNT } from './config';

// AI 可修改的运行时配置。默认值等于 config 常量，未应用 AI 参数时行为与原来完全一致。
// 这是「AI 改游戏」的落点：改的是内存中的对象，不碰源码文件。

export interface LevelSpec {
  quota: number;
  dropMs: number;
  docLen: number;
}

export interface Rules {
  combo: boolean;   // 连击奖励：连续消行额外计入指标
  garbage: boolean; // 垃圾行：换关时底部注入残留行
  nextCount: number; // Next 预览长度
}

export interface Runtime {
  levels: LevelSpec[];
  lockDelayMs: number;
  softDropIntervalMs: number;
  rules: Rules;
}

function cloneLevels(): LevelSpec[] {
  return LEVELS.map((l) => ({ quota: l.quota, dropMs: l.dropMs, docLen: l.docLen }));
}

export const runtime: Runtime = {
  levels: cloneLevels(),
  lockDelayMs: LOCK_DELAY_MS,
  softDropIntervalMs: SOFT_DROP_INTERVAL_MS,
  rules: { combo: false, garbage: false, nextCount: NEXT_COUNT },
};

// 恢复默认配置，供「重置」与测试使用。
export function resetRuntime(): void {
  runtime.levels = cloneLevels();
  runtime.lockDelayMs = LOCK_DELAY_MS;
  runtime.softDropIntervalMs = SOFT_DROP_INTERVAL_MS;
  runtime.rules = { combo: false, garbage: false, nextCount: NEXT_COUNT };
}
