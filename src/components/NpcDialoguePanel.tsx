import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useGameStore } from '../store/gameStore';
import type { DialogueIntent, NpcBond } from '../store/types';
import { INTENT_TAGS, TONE_LABEL, polishResult } from '../data/dialogue';
import { bondMood, intentOf } from '../data/intentEngine';

// 与某个 NPC 的对话弹窗：保留聊天记录，composer 走同一套 Zustand IntentEngine。
// 玩家意图 + NPC 的 MBTI + 三维隐藏关系（好感/信任/张力）+ 当前环境 → 动态文本反馈。
export function NpcDialoguePanel() {
  const npcId = useGameStore((s) => s.dialogueNpcId);
  const npcNetwork = useGameStore((s) => s.npcNetwork);
  const playerRelations = useGameStore((s) => s.playerRelations);
  const npcBonds = useGameStore((s) => s.npcBonds);
  const closeDialogue = useGameStore((s) => s.closeDialogue);
  const submitFreeInput = useGameStore((s) => s.submitFreeInput);
  const qte = useGameStore((s) => s.qte);
  const pendingEvent = useGameStore((s) => s.pendingEvent);
  const stageGate = useGameStore((s) => s.stageGate);

  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<DialogueIntent | null>(null);
  const [polished, setPolished] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const lock = useRef(false);

  const npc = npcNetwork.npcs.find((n) => n.id === npcId) ?? null;
  const history = npc?.dialogue ?? [];
  const blocked = !!qte || !!pendingEvent || stageGate;

  // 新消息后自动滚到最新一条
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [history.length, npcId]);

  if (!npc) return null;

  const base: NpcBond = npcBonds[npc.id] ?? { affection: 0, trust: 20, tension: 0 };
  const bond: NpcBond = { ...base, affection: playerRelations[npc.id] ?? base.affection };

  const send = () => {
    const value = text.trim();
    if (!value || blocked || lock.current) return;
    lock.current = true;
    submitFreeInput(value, chosen, 'social', npc.id);
    setText('');
    setChosen(null);
    setPolished(false);
    setHint(null);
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
    const r = polishResult(text, intentOf(text, chosen));
    setText(r.text);
    setPolished(r.changed);
    setHint(r.changed ? '已改成同桌之间说得出口的话，确认后点【发送】。' : '这句已经挺自然了。');
  };

  const effectiveIntent = intentOf(text, chosen);
  const intentLabel = INTENT_TAGS.find((t) => t.intent === effectiveIntent)?.label ?? '随口说说';

  return (
    <div className="dlg" role="dialog" aria-modal="true" aria-label={`与${npc.name}对话`}>
      <div className="dlg__card">
        <div className="dlg__head">
          <div>
            <div className="dlg__name">{npc.name}</div>
            <div className="dlg__meta">{npc.classNo} · {npc.mbti} · {npc.clique}</div>
          </div>
          <button className="dlg__close" onClick={closeDialogue}>收起对话</button>
        </div>

        <div className="dlg__mood">【当前气氛】{bondMood(bond, npc.stress)}</div>

        <div className="dlg__log" ref={logRef}>
          {history.length === 0 && (
            <div className="dlg__empty">你们还没说过话。想说什么就打，也可以先点一个意图标签。</div>
          )}
          {history.map((e, i) => (
            <div className="dlg__entry" key={`${e.day}-${i}`}>
              <div className="dlg__you">
                <span className="dlg__who">{e.channel === 'note' ? '你 · 纸条' : '你'}</span>{e.playerText}
              </div>
              <div className={`dlg__npc dlg__npc--${e.tone}`}>
                <span className="dlg__who">{npc.name}</span>{e.npcText}
                <span className="dlg__tone">{TONE_LABEL[e.tone]}</span>
              </div>
              <div className="dlg__when">{e.node} · 第{e.day}天</div>
            </div>
          ))}
        </div>

        <div className="dlg__composer">
          <div className="dlg__tags">
            <span className="dlg__tags-label">意图</span>
            {INTENT_TAGS.map((t) => (
              <button
                key={t.intent}
                className={`dlg__tag${chosen === t.intent ? ' dlg__tag--active' : ''}`}
                title={t.hint}
                onClick={() => setChosen(chosen === t.intent ? null : t.intent)}
              >
                {t.label}
              </button>
            ))}
            {chosen && (
              <button className="dlg__tag-clear" onClick={() => setChosen(null)}>清除</button>
            )}
          </div>
          <textarea
            className="dlg__input"
            value={text}
            onChange={(e) => { setText(e.target.value); setPolished(false); setHint(null); }}
            onKeyDown={onKeyDown}
            placeholder="想说什么就打什么：借我抄下数学作业 / 你昨晚去哪了 / 你是不是遇到什么事了"
            rows={2}
          />
          <div className="dlg__actions">
            <span className="dlg__hint">
              识别为：{intentLabel}{chosen ? '（你指定）' : '（自动识别）'}
              {polished && <b className="dlg__polished"> · 已润色，确认后发送</b>}
            </span>
            <button className="btn btn--xs" onClick={doPolish} disabled={!text.trim()}>润色</button>
            <button className="btn btn--xs btn--primary" onClick={send} disabled={!text.trim() || blocked}>发送</button>
          </div>
          {hint && <div className="dlg__polish-hint" role="status">{hint}</div>}
        </div>
      </div>
    </div>
  );
}
