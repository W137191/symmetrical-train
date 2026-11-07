import { useRef, useState, type KeyboardEvent } from 'react';
import { useGameStore } from '../store/gameStore';
import type { DialogueIntent, FreeInputMode, NpcBond } from '../store/types';
import { INTENT_TAGS, polishResult } from '../data/dialogue';
import { DESK_EXAMPLES, bondMood, environmentOf, intentOf } from '../data/intentEngine';

// 【自由文字互动 · React Input 组件】
// 社交 / 书桌两个分页底部的常驻聊天框：自由文本 + 7 个快捷意图 + 润色（填入输入框待确认发送）。
// 所有判定与状态结算都交给 Zustand 的 IntentEngine，本组件只负责收集输入与呈现反馈流。
export function FreeInput({
  mode, npcId, compact = false,
}: {
  mode: FreeInputMode;
  npcId?: string;         // 对话弹窗里可锁定对象；不传则用 store 里当前选中的 NPC
  compact?: boolean;      // 弹窗内嵌时收起对象选择 / 反馈流，只留 composer
}) {
  const npcNetwork = useGameStore((s) => s.npcNetwork);
  const playerRelations = useGameStore((s) => s.playerRelations);
  const npcBonds = useGameStore((s) => s.npcBonds);
  const freeInputTarget = useGameStore((s) => s.freeInputTarget);
  const freeInputLog = useGameStore((s) => s.freeInputLog);
  const node = useGameStore((s) => s.timeState.node);
  const qte = useGameStore((s) => s.qte);
  const pendingEvent = useGameStore((s) => s.pendingEvent);
  const stageGate = useGameStore((s) => s.stageGate);
  const submitFreeInput = useGameStore((s) => s.submitFreeInput);
  const setFreeInputTarget = useGameStore((s) => s.setFreeInputTarget);

  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<DialogueIntent | null>(null);
  const [polished, setPolished] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const lock = useRef(false); // 同步锁：一次点击只派发一次，防连点重复结算

  const targetId = npcId ?? freeInputTarget ?? npcNetwork.npcs[0]?.id ?? null;
  const npc = npcNetwork.npcs.find((n) => n.id === targetId) ?? null;
  const baseBond: NpcBond = (targetId ? npcBonds[targetId] : undefined) ?? { affection: 0, trust: 20, tension: 0 };
  const bond: NpcBond = {
    ...baseBond,
    affection: (targetId ? playerRelations[targetId] : undefined) ?? baseBond.affection,
  };
  const env = environmentOf(node);
  const intent = intentOf(text, chosen);
  const intentLabel = INTENT_TAGS.find((t) => t.intent === intent)?.label ?? '随口说说';
  const feed = freeInputLog.filter((e) => e.mode === mode).slice(-4);
  const blocked = !!qte || !!pendingEvent || stageGate;

  const send = () => {
    const value = text.trim();
    if (!value || blocked || lock.current) return;
    lock.current = true;
    submitFreeInput(value, chosen, mode, npcId ?? null);
    setText('');
    setChosen(null);
    setPolished(false);
    setFlash(null);
    window.setTimeout(() => { lock.current = false; }, 250);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const doPolish = () => {
    if (!text.trim()) return;
    const r = polishResult(text, intent);
    setText(r.text);
    setPolished(r.changed);
    setFlash(r.changed
      ? '已改成同桌之间说得出口的话——看一眼，确认后点【发送】。'
      : '这句已经挺自然了，直接发就行。');
  };

  return (
    <section className={`fi fi--${mode}${compact ? ' fi--compact' : ''}`}>
      <div className="fi__head">
        <span className="fi__title">
          {mode === 'social' ? '传话 · 想说什么就打什么' : '对桌子说话 · 自然语言动作'}
        </span>
        <span className={`fi__env fi__env--${env.kind}`}>
          {env.noteOnly ? `${env.label} · 长句只能传纸条` : `${env.label} · 可以敞开说`}
        </span>
      </div>

      {/* 社交模式：选一个说话对象；三维关系只以主观氛围呈现，绝不露数值 */}
      {mode === 'social' && !compact && (
        <div className="fi__targets">
          <span className="fi__label">说给谁</span>
          {npcNetwork.npcs.map((n) => (
            <button
              key={n.id}
              className={`fi__chip${targetId === n.id ? ' fi__chip--on' : ''}`}
              onClick={() => setFreeInputTarget(n.id)}
              title={`${n.classNo} · ${n.mbti}`}
            >
              {n.name}
            </button>
          ))}
        </div>
      )}
      {mode === 'social' && npc && (
        <div className="fi__mood">【当前气氛】{bondMood(bond, npc.stress)}</div>
      )}

      {/* 反馈流：一条输入 = 一条反馈，key 用 store 发的独立 id */}
      {!compact && feed.length > 0 && (
        <div className="fi__feed">
          {feed.map((e) => (
            <div className={`fi__line fi__line--${e.tone}`} key={e.id}>
              <div className="fi__you"><span className="fi__who">你</span>{e.playerText}</div>
              <div className="fi__reply">
                <span className="fi__who">
                  {e.channel === 'desk' ? '桌面' : e.channel === 'system' ? '现场' : (npc?.name ?? '对方')}
                </span>
                {e.reply}
              </div>
              {e.hint && <div className="fi__hintline">{e.hint}</div>}
            </div>
          ))}
        </div>
      )}

      {/* 快捷意图 / 动作速记 */}
      <div className="fi__tags">
        <span className="fi__label">{mode === 'social' ? '意图' : '动作速记'}</span>
        {mode === 'social'
          ? INTENT_TAGS.map((t) => (
              <button
                key={t.intent}
                className={`fi__chip${chosen === t.intent ? ' fi__chip--on' : ''}`}
                title={t.hint}
                onClick={() => setChosen(chosen === t.intent ? null : t.intent)}
              >
                {t.label}
              </button>
            ))
          : DESK_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                className="fi__chip"
                title={ex.text}
                onClick={() => { setText(ex.text); setPolished(false); setFlash(null); }}
              >
                {ex.label}
              </button>
            ))}
        {mode === 'social' && chosen && (
          <button className="fi__chip fi__chip--clear" onClick={() => setChosen(null)}>清除</button>
        )}
      </div>

      <textarea
        className="fi__input"
        value={text}
        onChange={(e) => { setText(e.target.value); setPolished(false); setFlash(null); }}
        onKeyDown={onKeyDown}
        placeholder={mode === 'social'
          ? '借我抄下数学作业 / 你昨晚去哪了 / 别烦我，我想静静 / 给死党一包辣条'
          : '把小说藏在词典下面 / 把小说收进柜筒 / 把词典立起来 / 把词典拿出来'}
        rows={2}
      />

      <div className="fi__actions">
        <span className="fi__recognize">
          {mode === 'social'
            ? `识别为：${intentLabel}${chosen ? '（你指定）' : '（自动识别）'}`
            : '识别为：书桌动作'}
        </span>
        {polished && <span className="fi__polished">✓ 已润色 · 确认后发送</span>}
        <button className="btn btn--xs" onClick={doPolish} disabled={!text.trim()}>润色</button>
        <button className="btn btn--xs btn--primary" onClick={send} disabled={!text.trim() || blocked}>发送</button>
      </div>
      {flash && <div className="fi__flash" role="status">{flash}</div>}
      {blocked && <div className="fi__flash fi__flash--warn">眼前还有没处理完的事，先把手上的事办完。</div>}
    </section>
  );
}

// 兼容名称：这就是玩家自由文字输入的 Input 组件
export const Input = FreeInput;
