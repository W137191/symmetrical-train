// 克制的暗面系统数据（数据驱动）：作弊风险 / 高压情绪耗竭
// 合规红线：心理与躯体反应一律以医学客观视角呈现，克制、非低俗；文案只陈述事实与后果
import type { PendingEvent } from '../store/types';

// ===== 情绪耗竭（burnout）累积参数 =====
export const BURNOUT = {
  STRESS_HIGH: 65,        // 压力高于此值开始累积耗竭
  FATIGUE_HIGH: 70,       // 疲劳高于此值开始累积耗竭
  STRESS_RECOVER: 40,     // 压力低于此值且疲劳低于下值才开始消退
  FATIGUE_RECOVER: 45,
  ACCUMULATE_STRESS: 4,   // 每次推进节点，高压累积量
  ACCUMULATE_FATIGUE: 3,  // 每次推进节点，高疲劳累积量
  DECAY: 6,               // 状态好转时消退量
  WARN_THRESHOLD: 70,     // 触发「身体在报警」预警事件
  SUSPEND_THRESHOLD: 95,  // 触发「请长假」事件
};

// ===== 作弊判定参数 =====
export const CHEAT = {
  DETECT_CHANCE: 0.35,  // 选择作弊类行为时被发现的概率
  INTEGRITY_LOSS: 18,   // 被抓时学术诚信下降
  SCORE_PENALTY: 30,    // 被抓时本次成绩作废的扣分量
};

// ===== 作弊被抓（阻塞事件）=====
export const CHEAT_EVENT: PendingEvent = {
  id: 'cheat-caught',
  title: '作弊被抓',
  desc: '老师在你身后站了一会儿，没有说话。你的卷子上有一道和同桌步骤完全一样的错题。他把卷子抽走，只说了句"下课来办公室"。',
  options: [
    { label: '承认，接受处分', action: 'cheat-admit', stress: 12, focus: -5, integrity: -8 },
    { label: '辩解说是巧合', action: 'cheat-deny', stress: 18, focus: -3, integrity: -20 },
  ],
};

// ===== 情绪耗竭预警（阶段一）=====
export const BURNOUT_EVENT: PendingEvent = {
  id: 'burnout-warn',
  title: '身体在报警',
  desc: '连着几晚躺下后两三个小时都睡不着，白天上课时纸上的字会重影，安静下来能听见自己的心跳。校医量了血压，说这是长期睡眠不足和精神紧张下的常见反应，建议先保证休息。',
  options: [
    { label: '去医务室量个血压', action: 'burnout-clinic', stress: -8, burnout: -15, stamina: -3 },
    { label: '向班主任请一天假', action: 'burnout-leave', stress: -18, burnout: -30, leaveDays: 1 },
    { label: '先撑过这周再说', action: 'burnout-hold', stress: 6, burnout: 8, focus: -5 },
  ],
};

// ===== 请长假休整（阶段二，耗竭触顶）=====
export const SUSPEND_EVENT: PendingEvent = {
  id: 'burnout-suspend',
  title: '请长假',
  desc: '医务室和班主任都建议先停课休整几天。你收拾书包的时候，同桌没说话，只是把这几天的笔记推到你桌洞里。',
  options: [
    { label: '回家休息三天', action: 'suspend-home', stress: -30, burnout: -70, leaveDays: 3, score: -15, focus: 10, fatigue: -30 },
    { label: '只请一天，明天就回来', action: 'suspend-short', stress: -15, burnout: -35, leaveDays: 1, score: -8, focus: 5 },
  ],
};

// 耗竭程度分级文案（医学客观，仅描述状态）
export function burnoutLabel(v: number): string {
  if (v >= BURNOUT.SUSPEND_THRESHOLD) return '需要停课休整';
  if (v >= BURNOUT.WARN_THRESHOLD) return '持续透支';
  if (v >= 40) return '明显疲劳';
  if (v >= 20) return '轻微疲劳';
  return '状态平稳';
}
