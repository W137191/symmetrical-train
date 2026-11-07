import { useEffect, useRef } from 'react';

// 隐蔽 QTE 面板：在 windowMs 内点击"隐蔽！"则躲过，否则超时即被抓
// 复用点：活动中心查寝 / 课间狂奔 / 眼保健操偷写 等处
export function QtePanel({
  qte,
  onResolve,
}: {
  qte: { activityId: string; prompt: string; windowMs: number; buttonLabel?: string };
  onResolve: (success: boolean) => void;
}) {
  const timer = useRef<number | null>(null);

  // 依赖用 activityId + windowMs（同一场 QTE 的身份），避免 onResolve 内联箭头每次渲染都重置计时器、
  // 导致 QTE 永不超时；也避免 qte 对象字面量重渲染时误清计时器。
  useEffect(() => {
    timer.current = window.setTimeout(() => onResolve(false), qte.windowMs);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [qte.activityId, qte.windowMs]);

  const handleHide = () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    onResolve(true);
  };

  return (
    <div className="qte">
      <div className="qte__prompt">{qte.prompt}</div>
      <div className="qte__bar">
        <span className="qte__bar-fill" style={{ animationDuration: `${qte.windowMs}ms` }} />
      </div>
      <button className="qte__btn" onClick={handleHide}>{qte.buttonLabel ?? '隐蔽！'}</button>
      <div className="qte__hint">在进度条耗尽前点击</div>
    </div>
  );
}
