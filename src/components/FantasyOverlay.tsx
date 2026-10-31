import { useEffect } from 'react';
import { useGameStore } from '../store/gameStore';

// 走神 / 发呆的"幻想滤镜"：盖一层中二台词 + 扭曲滤镜，约 1.7 秒后由 store 清除。
export function FantasyOverlay() {
  const fantasyText = useGameStore((s) => s.fantasyText);
  const clearFantasy = useGameStore((s) => s.clearFantasy);

  useEffect(() => {
    if (!fantasyText) return;
    const t = setTimeout(() => clearFantasy(), 1700);
    return () => clearTimeout(t);
  }, [fantasyText, clearFantasy]);

  if (!fantasyText) return null;
  return (
    <div className="fantasy" role="status" aria-live="polite">
      <div className="fantasy__frame">
        <div className="fantasy__line">{fantasyText}</div>
        <div className="fantasy__sub">—— 你走神了</div>
      </div>
    </div>
  );
}
