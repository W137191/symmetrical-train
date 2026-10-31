import { useGameStore } from '../store/gameStore';
import type { ActionLogEntry } from '../store/types';

// 文字事件流（Log）：手动游玩时每个"消耗时间"的行为推一条带时间戳的沉浸叙述。
// 最新在前，按 kind 上色（action / fantasy / warn / system）。
export function LogPanel() {
  const log = useGameStore((s) => s.actionLog);
  const reversed = [...log].reverse(); // 最新在前

  return (
    <section className="log">
      <div className="log__title">文字事件流</div>
      {reversed.length === 0 ? (
        <p className="log__empty">还没有发生什么。点击下方按钮，把时间花出去。</p>
      ) : (
        <ul className="log__list">
          {reversed.map((e: ActionLogEntry, i: number) => (
            <li key={`${e.day}-${e.clock}-${i}`} className={`log__item log__item--${e.kind}`}>
              <span className="log__clock">[{e.clock}]</span>
              <span className="log__text">{e.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
