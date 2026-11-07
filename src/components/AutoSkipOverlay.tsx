// ===== 托管快进遮罩（Auto-Skip）=====
// 点【托管当前时段】后盖一层灰色蒙层，出现「⏩ 时间飞逝...」；
// 遮罩的关闭由这里的定时器驱动（store 不持有计时器，避免 HMR / 重渲染重复触发）。
// 若托管途中被重大事件拦截，QTE 浮层优先级更高，本遮罩主动让位。
import { useEffect } from 'react';
import { useTimeStore, timeActions } from '../store/timeStore';
import { AUTO_SKIP } from '../data/timeEngine';

export function AutoSkipOverlay() {
  const mask = useTimeStore((s) => s.autoSkipMask);
  const qte = useTimeStore((s) => s.qte);

  useEffect(() => {
    if (!mask) return;
    const t = window.setTimeout(() => timeActions.clearAutoSkipMask(), AUTO_SKIP.MASK_MS);
    return () => window.clearTimeout(t);
  }, [mask?.token]);

  // 托管若正好跨过核心节点，结算面板已经在后面等着；遮罩仍先盖 1.2 秒，
  // 让「⏩ 时间飞逝」先被看见。它 pointer-events:none，不会挡住确认按钮。
  if (!mask || qte) return null;

  return (
    <div className="auto-skip" role="status" aria-live="polite">
      <div className="auto-skip__card">
        <div className="auto-skip__mark">⏩ 时间飞逝...</div>
        <div className="auto-skip__label">{mask.label} · 托管中</div>
        <p className="auto-skip__text">{mask.text}</p>
        <div className="auto-skip__bar" aria-hidden><span /></div>
        <div className="auto-skip__note">基础收益按 80% 结算 · 重大事件会立刻打断</div>
      </div>
    </div>
  );
}
