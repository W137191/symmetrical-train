import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useGameStore } from '../store/gameStore';
import type { DialogueIntent } from '../store/types';
import { INTENT_TAGS, TONE_LABEL, polishText, classifyIntent, moodLabel } from '../data/dialogue';

// 自由文本 + 意图识别对话子界面。
// 系统按【玩家输入意图】+【NPC 的 MBTI】+【NPC 当前压力 / 好感】动态生成回复，
// 并结算好感与压力；离谱输入会被拒绝、阴阳怪气或无视。
export function NpcDialoguePanel() {
  const npcId = useGameStore((s) => s.dialogueNpcId);
  const npcNetwork = useGameStore((s) => s.npcNetwork);
  const playerRelations = useGameStore((s) => s.playerRelations);
  const closeDialogue = useGameStore((s) => s.closeDialogue);
  const talkToNpc = useGameStore((s) => s.talkToNpc);

  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<DialogueIntent | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  const npc = npcNetwork.npcs.find((n) => n.id === npcId) ?? null;
  const history = npc?.dialogue ?? [];
  const rel = npc ? (playerRelations[npc.id] ?? 0) : 0;

  // 新消息后自动滚到最新一条
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [history.length, npcId]);

  if (!npc) return null;

  const send = () => {
    const value = text.trim();
    if (!value) return;
    talkToNpc(npc.id, value, chosen);
    setText('');
    setChosen(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const effectiveIntent = classifyIntent(text, chosen);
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

        <div className="dlg__mood">【当前气氛】{moodLabel(rel, npc.stress)}</div>

        <div className="dlg__log" ref={logRef}>
          {history.length === 0 && (
            <div className="dlg__empty">你们还没说过话。想说什么就打，也可以先点一个意图标签。</div>
          )}
          {history.map((e, i) => (
            <div className="dlg__entry" key={`${e.day}-${i}`}>
              <div className="dlg__you"><span className="dlg__who">你</span>{e.playerText}</div>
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
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="想说什么就打什么，比如「借我抄下数学作业」「你听说了吗，班主任今天心情不好」"
            rows={2}
          />
          <div className="dlg__actions">
            <span className="dlg__hint">识别为：{intentLabel}{chosen ? '（你指定）' : '（自动识别）'}</span>
            <button className="btn btn--xs" onClick={() => setText(polishText(text))} disabled={!text.trim()}>
              润色
            </button>
            <button className="btn btn--xs btn--primary" onClick={send} disabled={!text.trim()}>
              发送
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
