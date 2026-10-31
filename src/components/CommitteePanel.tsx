import { useGameStore } from '../store/gameStore';
import { findPosition, dutiesOf } from '../data/committee';

// 数值条：教师信任 / 班级纪律（沿用草稿纸状态条语言）
function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="committee__bar">
      <span className="committee__bar-label">{label}</span>
      <span className="committee__bar-track">
        <span className="committee__bar-fill" style={{ width: `${value}%` }} />
      </span>
      <span className="committee__bar-val">{value}</span>
    </div>
  );
}

// 班委权力面板：职务状态 + 教师信任 / 班级纪律 + 权力微操（管与不管的博弈）
export function CommitteePanel() {
  const committee = useGameStore((s) => s.committee);
  const useDuty = useGameStore((s) => s.useDuty);
  const resignPosition = useGameStore((s) => s.resignPosition);
  const locked = useGameStore((s) => !!s.qte || !!s.pendingEvent);

  const pos = findPosition(committee.positionId);
  const duties = dutiesOf(committee.positionId);

  return (
    <section className="committee">
      <div className="committee__title">
        班委 · 权力
        <span className="committee__pos">{pos ? pos.name : '群众'}</span>
      </div>

      {pos ? (
        <>
          <div className="committee__desc">{pos.desc}</div>
          <div className="committee__bars">
            <Bar label="教师信任" value={committee.teacherTrust} />
            <Bar label="班级纪律" value={committee.discipline} />
          </div>
          <div className="committee__stat">已处理班级事件 {committee.incidentsHandled} 次</div>
          <div className="committee__duties">
            {duties.map((d) => (
              <button
                key={d.id}
                className="committee__duty-btn"
                disabled={locked}
                onClick={() => useDuty(d.id)}
              >
                <span className="committee__duty-name">{d.name}</span>
                <span className="committee__duty-desc">{d.desc}</span>
              </button>
            ))}
          </div>
          <button className="committee__resign" disabled={locked} onClick={resignPosition}>
            辞去职务
          </button>
        </>
      ) : (
        <div className="committee__none">
          {committee.assignOffered
            ? '你推掉了班委，现在是普通群众。自习课的吵闹与你无关了。'
            : '你目前是群众。开学后的班会课上，班主任可能会念到你的名字。'}
        </div>
      )}
    </section>
  );
}
