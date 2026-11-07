// ===== 阶段结算面板（Stage Settlement）=====
// 跨过核心节点（早读结束 / 上午五节课结束 / 晚修结束 / 熄灯）时强制弹出的半透明结算。
// 时间在这里是【冻结】的：玩家点【确认】才由 confirmStageSettlement 真正进入下一阶段。
import { useTimeStore, timeActions } from '../store/timeStore';
import type { StatDelta } from '../data/timeEngine';

const STAT_ROWS: { key: keyof StatDelta; label: string; goodUp: boolean }[] = [
  { key: 'focus', label: '精力 / 专注', goodUp: true },
  { key: 'stamina', label: '体力', goodUp: true },
  { key: 'fatigue', label: '疲劳', goodUp: false },
  { key: 'stress', label: '压力', goodUp: false },
];

function signed(n: number): string {
  const v = Math.round(n);
  return v > 0 ? `+${v}` : `${v}`;
}

export function StageSettlementPanel() {
  const settlement = useTimeStore((s) => s.stageSettlement);
  const stats = useTimeStore((s) => s.stats);
  const phys = useTimeStore((s) => s.physiology);
  const pendingToilet = useTimeStore((s) => s.pendingToilet);
  if (!settlement) return null;

  const debuffs: string[] = [];
  if (stats.fatigue > 70) debuffs.push('疲劳 > 70 · 学习耗时 +30%');
  if (phys.hunger < 20) debuffs.push('饥饿 < 20 · 智力收益减半');
  if (phys.bladder >= 60 && pendingToilet) debuffs.push('憋尿 + 喝水 · 专注减半');

  return (
    <div className="stage-settle" role="dialog" aria-modal="true" aria-label="阶段结算">
      <div className="stage-settle__card">
        <div className="stage-settle__tag">阶段结算 · 第 {settlement.day} 天</div>
        <div className="stage-settle__title">{settlement.title}，结束了</div>
        <div className="stage-settle__clock">
          {settlement.fromClock} → {settlement.toClock}
          <span>共 {settlement.minutes} 分钟</span>
        </div>

        <section className="stage-settle__block">
          <div className="stage-settle__head">这一段的消耗</div>
          <div className="stage-settle__stats">
            {STAT_ROWS.map((row) => {
              const v = Math.round(settlement.delta[row.key]);
              const good = row.goodUp ? v > 0 : v < 0;
              const cls = v === 0 ? '' : good ? ' is-gain' : ' is-cost';
              return (
                <div key={row.key} className={`stage-settle__stat${cls}`}>
                  <span>{row.label}</span>
                  <b>{signed(v)}</b>
                </div>
              );
            })}
          </div>
        </section>

        <section className="stage-settle__block">
          <div className="stage-settle__head">完成的事项</div>
          <ul className="stage-settle__list">
            {settlement.achievements.map((a, i) => (
              <li key={`a-${i}`} className="stage-settle__done">{a}</li>
            ))}
          </ul>
        </section>

        {settlement.incidents.length > 0 && (
          <section className="stage-settle__block">
            <div className="stage-settle__head stage-settle__head--warn">突发事件</div>
            <ul className="stage-settle__list">
              {settlement.incidents.map((t, i) => (
                <li key={`i-${i}`} className="stage-settle__incident">{t}</li>
              ))}
            </ul>
          </section>
        )}

        {debuffs.length > 0 && (
          <div className="stage-settle__debuff">
            身上还挂着：{debuffs.join('　/　')}
          </div>
        )}

        <div className="stage-settle__foot">
          <span className="stage-settle__next">下一阶段：{settlement.nextLabel}</span>
          <button className="btn btn--primary stage-settle__confirm" onClick={timeActions.confirmStageSettlement}>
            确认，进入下一阶段
          </button>
        </div>
      </div>
    </div>
  );
}
