import { useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { SUBJECT_NAMES, bookWearOf, dustOf, WEAR_LABEL } from '../data/subjects';
import { WORKBOOK_DAY } from '../data/schedule';
import { BookIcon } from './BookIcon';
import type { Npc } from '../store/types';

// 课桌观察：把 NPC 的隐藏学业状态翻译成"只可推断、不可读数"的物理线索
function bookInference(subject: string, hidden: number, lastStudied: number, day: number): { wear: ReturnType<typeof bookWearOf>; dusty: boolean; text: string } {
  // 开学头几周：大家手里的都是刚发的新书，不该出现"翻烂了 / 红笔批注密密麻麻"
  const newTerm = day < WORKBOOK_DAY;
  const dusty = !newTerm && dustOf(lastStudied, day);
  const wear = bookWearOf(hidden, hidden, newTerm ? 0 : lastStudied);
  let text: string;
  if (newTerm) {
    if (hidden >= 68) {
      text = `《${subject}》还是崭新的，但他已经翻到很后面的章节了。（推断：初中底子很硬）`;
    } else if (hidden < 24) {
      text = `《${subject}》崭新得连名字都没写。（推断：他${subject}完全没学）`;
    } else {
      text = `《${subject}》油墨味还没散，边角已经压出一点折痕。（推断：他${subject}在跟着走）`;
    }
  } else if (dusty) {
    text = `《${subject}》蒙着一层灰，书角都卷了。（推断：他${subject}已经生锈，最近完全没碰）`;
  } else if (hidden >= 68) {
    text = `《${subject}》快被翻烂了，红笔批注密密麻麻。（推断：他${subject}杀疯了）`;
  } else if (hidden < 24) {
    text = `《${subject}》像新的一样，连名字都没写。（推断：他${subject}完全没学）`;
  } else {
    text = `《${subject}》翻得有些旧，但还能用。（推断：他${subject}在学，但不算拔尖）`;
  }
  return { wear, dusty, text };
}

// 打听：用对话试探 NPC，得到脚本化情报（依据其隐藏熟练度，但绝不透露数字）
function probeResponse(subject: string, hidden: number, lastStudied: number, day: number): string {
  const dusty = dustOf(lastStudied, day);
  if (dusty) return `「${subject}？早忘光了，最近没碰。」`;
  if (hidden >= 68) return `「还在死磕${subject}的压轴题，前面的都滚瓜烂熟了。」`;
  if (hidden < 24) return `「还在死磕${subject}，前面的全忘了。」`;
  return `「${subject}还行吧，中档题能做，压轴就随缘。」`;
}

// 情报战 · 课桌观察：玩家看不到 NPC 熟练度，只能通过观察其课桌与打听来推断
export function NpcDeskPanel() {
  const npcNetwork = useGameStore((s) => s.npcNetwork);
  const day = useGameStore((s) => s.timeState.day);
  const [openId, setOpenId] = useState<string | null>(null);
  const [probe, setProbe] = useState<{ npc: string; text: string } | null>(null);

  const open = npcNetwork.npcs.find((n) => n.id === openId) ?? null;

  const renderDesk = (n: Npc) => (
    <div className="deskview">
      <div className="deskview__head">
        <span className="deskview__name">{n.name} 的课桌</span>
        <span className="deskview__clique">{n.clique} · {n.classNo}</span>
      </div>
      {n.deskNote && <p className="deskview__note">{n.deskNote}</p>}
      <ul className="deskview__books">
        {SUBJECT_NAMES.map((subj) => {
          const hidden = n.hiddenMastery[subj] ?? 0;
          const last = n.lastStudied[subj] ?? 0;
          const info = bookInference(subj, hidden, last, day);
          return (
            <li key={subj} className="deskview__book">
              <BookIcon wear={info.wear} dusty={info.dusty} size={34} />
              <div className="deskview__book-body">
                <div className="deskview__book-head">
                  <span className="deskview__subject">{subj}</span>
                  <span className="deskview__wear">{info.dusty ? '蒙尘' : WEAR_LABEL[info.wear]}</span>
                </div>
                <div className="deskview__infer">{info.text}</div>
                <button
                  className="btn btn--xs btn--ghost"
                  onClick={() => setProbe({ npc: n.name, text: probeResponse(subj, hidden, last, day) })}
                >
                  打听：{subj}复习到哪了？
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {probe && probe.npc === n.name && (
        <div className="deskview__dialogue">
          <span className="deskview__dialogue-who">{probe.npc}：</span>
          <span>{probe.text}</span>
        </div>
      )}
      <button className="btn btn--xs deskview__close" onClick={() => { setOpenId(null); setProbe(null); }}>
        收起课桌
      </button>
    </div>
  );

  return (
    <section className="intel">
      <div className="intel__title">
        情报战 · 课桌观察
        <span className="intel__hint">你看不到他们的分数，只能从课桌与打听里推断</span>
      </div>
      <ul className="intel__roster">
        {npcNetwork.npcs.map((n) => (
          <li key={n.id} className="intel__item">
            <div className="intel__meta">
              <span className="intel__name">{n.name}</span>
              <span className="intel__clique">{n.clique}</span>
            </div>
            <button
              className={`btn btn--xs${openId === n.id ? ' btn--primary' : ''}`}
              onClick={() => { setOpenId(openId === n.id ? null : n.id); setProbe(null); }}
            >
              {openId === n.id ? '收起' : '观察课桌'}
            </button>
            {n.remedial && (
              <div className="intel__observe">有人传：他高一的{n.remedial}全忘光了，正疯狂补救。</div>
            )}
          </li>
        ))}
      </ul>
      {open && renderDesk(open)}
    </section>
  );
}
