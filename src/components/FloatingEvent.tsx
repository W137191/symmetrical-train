import { useEffect } from 'react';
import { useGameStore } from '../store/gameStore';

// 浮层文字事件：点击底部行为 / 空间资源点后弹出的一段现场叙述。
// 空间事件的数值在玩家点【继续】时才结算，制造"事件感"而非"点击即加数值"。
export function FloatingEvent() {
  const ov = useGameStore((s) => s.eventOverlay);
  const dismiss = useGameStore((s) => s.dismissEventOverlay);

  useEffect(() => {
    if (!ov) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ov, dismiss]);

  if (!ov) return null;

  return (
    <div className="evov" role="dialog" aria-modal="true" aria-label="现场事件" onClick={dismiss}>
      <div
        className={`evov__card evov__card--${ov.kind}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="evov__tag">{ov.tag}</div>
        <div className="evov__title">{ov.title}</div>
        <p className="evov__text">{ov.text}</p>
        {ov.kind === 'space' && (
          <div className="evov__note">这次行动的结果，要点了继续才算数。</div>
        )}
        <div className="evov__foot">
          <span className="evov__esc">Esc / Enter 关闭</span>
          <button className="btn evov__btn" onClick={dismiss}>继续</button>
        </div>
      </div>
    </div>
  );
}
