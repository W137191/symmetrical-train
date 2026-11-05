import { useEffect, useState } from 'react';
import { useGameStore } from '../store/gameStore';
import {
  RECESS_ACTIONS, EYE_EXERCISE_ACTIONS, isRecessPoolNode, isEyeNode,
} from '../data/recess';
import { NODE_DURATION } from '../data/schedule';
import { QtePanel } from './QtePanel';

const CATEGORY_LABEL: Record<string, string> = { 急救: '生理急救', 社交: '社交情报', 卷王: '学习卷王' };
const CATEGORY_ORDER = ['急救', '社交', '卷王'];

// 行动池按分类分组（静态数据，模块级计算，避免 hook 在条件返回后调用）
const GROUPED: Record<string, typeof RECESS_ACTIONS> = { 急救: [], 社交: [], 卷王: [] };
RECESS_ACTIONS.forEach((a) => GROUPED[a.category].push(a));

// 课间倒计时面板：行动池勾选组合 -> 执行 -> 结算时间 / 属性 / 突发事件
// 眼保健操模式：三选一（B 走隐蔽 QTE，C 走掷骰被抓）
export function RecessPanel() {
  const recessActive = useGameStore((s) => s.recessActive);
  const node = useGameStore((s) => s.timeState.node);
  const timeLeft = useGameStore((s) => s.timeState.timeLeft);
  const recessLog = useGameStore((s) => s.recessLog);
  const recessToileted = useGameStore((s) => s.recessToileted);
  const qte = useGameStore((s) => s.qte);
  const pendingEvent = useGameStore((s) => s.pendingEvent);
  const eventOverlay = useGameStore((s) => s.eventOverlay);
  const runRecess = useGameStore((s) => s.runRecess);
  const endRecess = useGameStore((s) => s.endRecess);
  const runEyeExercise = useGameStore((s) => s.runEyeExercise);
  const resolveQte = useGameStore((s) => s.resolveQte);
  const nodeLabel = useGameStore((s) => s.timeState.label);

  const [selected, setSelected] = useState<string[]>([]);

  const eyeMode = isEyeNode(node);
  const poolMode = isRecessPoolNode(node);

  // 切换课间 / 结束课间时清空勾选
  useEffect(() => {
    setSelected([]);
  }, [node, recessActive]);

  // 阻塞事件 / 浮层优先：此时不显示课间面板
  if (!recessActive || pendingEvent || eventOverlay) return null;

  const duration = NODE_DURATION[node] ?? 0;
  const remaining = Math.max(0, Math.round(timeLeft));

  // 行动池按分类分组（已模块级预计算）
  const grouped = GROUPED;

  const minDur = (id: string): number => {
    const a = RECESS_ACTIONS.find((x) => x.id === id)!;
    return a.durRand ? a.durRand[0] : a.duration;
  };
  const selectedMinTotal = selected.reduce((s, id) => s + minDur(id), 0);
  const overBudget = selectedMinTotal > remaining;
  // 憋尿预警：剩余时间不够上厕所且还没去过
  const toiletWarning = poolMode && !recessToileted && remaining < 3;

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleExecute = () => {
    if (!selected.length || overBudget) return;
    runRecess(selected);
    setSelected([]);
  };

  return (
    <div className="recess">
      <div className="recess__panel">
        <div className="recess__head">
          <div className="recess__title">课间倒计时面板</div>
          <div className="recess__sub">{eyeMode ? '眼保健操 · 广播响起了' : `${nodeLabel} · 共 ${duration} 分钟`}</div>
        </div>

        {/* 倒计时大数字 */}
        <div className="recess__clock">
          <span className="recess__time">{remaining}</span>
          <span className="recess__unit">分钟</span>
        </div>

        {qte ? (
          <QtePanel qte={qte} onResolve={resolveQte} />
        ) : eyeMode ? (
          <div className="recess__eye">
            {EYE_EXERCISE_ACTIONS.map((o) => (
              <button key={o.id} className="recess__eye-btn" onClick={() => runEyeExercise(o.id)}>
                <div className="recess__eye-label">{o.label}</div>
                <div className="recess__eye-desc">{o.desc}</div>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="recess__pool">
              {CATEGORY_ORDER.map((cat) => (
                <div className="recess__group" key={cat}>
                  <div className="recess__cat">{CATEGORY_LABEL[cat]}</div>
                  {grouped[cat].map((a) => {
                    const minD = a.durRand ? a.durRand[0] : a.duration;
                    const maxD = a.durRand ? a.durRand[1] : a.duration;
                    const afford = minD <= remaining;
                    const checked = selected.includes(a.id);
                    return (
                      <label key={a.id} className={`recess__item${checked ? ' recess__item--on' : ''}${afford ? '' : ' recess__item--locked'}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!afford}
                          onChange={() => toggle(a.id)}
                        />
                        <span className="recess__item-label">{a.label}</span>
                        <span className="recess__item-dur">{a.durRand ? `${minD}-${maxD}′` : `${a.duration}′`}</span>
                        <span className="recess__item-desc">{afford ? a.desc : '时间不够，这会儿做不了'}</span>
                      </label>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="recess__bar">
              <span className="recess__sel">已选 {selected.length} 项 · 约 {selectedMinTotal}′</span>
              {overBudget && <span className="recess__over">超出剩余时间！</span>}
              {toiletWarning && <span className="recess__warn">再不去厕所，下节课要憋尿</span>}
              <button
                className="btn btn--primary recess__exec"
                disabled={!selected.length || overBudget}
                onClick={handleExecute}
              >
                执行
              </button>
              <button className="btn btn--ghost recess__done" onClick={() => endRecess()}>
                上课了
              </button>
            </div>
          </>
        )}

        {/* 课间事件流 */}
        <div className="recess__log">
          {recessLog.length === 0 && <div className="recess__log-empty">—— 行动会在下面留痕 ——</div>}
          {recessLog.map((l, i) => (
            <div key={i} className={`recess__log-line recess__log-line--${l.kind}`}>{l.text}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
