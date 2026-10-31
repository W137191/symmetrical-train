import { useGameStore } from '../store/gameStore';

// NPC 信息网络面板：名册（番号 / 小团体 / 压力）+ 玩家好感 + 主动社交 + 最近八卦流
export function NpcPanel() {
  const npcNetwork = useGameStore((s) => s.npcNetwork);
  const playerRelations = useGameStore((s) => s.playerRelations);
  const cohesion = useGameStore((s) => s.classEco.cohesion);
  const befriend = useGameStore((s) => s.befriend);
  const locked = useGameStore((s) => !!s.qte || !!s.pendingEvent);

  return (
    <section className="npc">
      <div className="npc__title">
        信息网络
        <span className="npc__count">在册 {npcNetwork.npcs.length} 人 · 凝聚力 {cohesion}</span>
      </div>

      <ul className="npc__roster">
        {npcNetwork.npcs.map((n) => {
          const rel = playerRelations[n.id] ?? 0;
          return (
            <li className="npc__item" key={n.id}>
              <div className="npc__head">
                <span className="npc__name">{n.name}</span>
                <span className="npc__clique">{n.clique}</span>
              </div>
              <div className="npc__meta">{n.classNo} · {n.mbti}</div>
              <div className="npc__stress">
                <span className="npc__stress-label">压力</span>
                <span className="npc__stress-bar">
                  <span className="npc__stress-fill" style={{ width: `${n.stress}%` }} />
                </span>
              </div>
              <div className="npc__rel">
                <span className="npc__rel-label">好感</span>
                <span className="npc__rel-bar">
                  <span className="npc__rel-fill" style={{ width: `${Math.max(0, rel)}%` }} />
                </span>
                <span className="npc__rel-val">{rel}</span>
              </div>
              <button className="npc__btn" disabled={locked} onClick={() => befriend(n.id)}>
                搭话
              </button>
              {n.remedial && (
                <div className="npc__observe">观察：他高一的{n.remedial}全忘光了，现在正在疯狂补救。</div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="npc__gossip-title">最近八卦</div>
      <ul className="npc__gossip">
        {npcNetwork.gossips.length === 0 && <li className="npc__gossip-empty">风平浪静，暂无消息。</li>}
        {npcNetwork.gossips.map((g, i) => (
          <li className="npc__gossip-item" key={i}>{g}</li>
        ))}
      </ul>
    </section>
  );
}
