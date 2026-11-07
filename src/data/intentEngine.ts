// 自由文字互动 · 意图解析引擎（IntentEngine）纯逻辑层
// ---------------------------------------------------------------------------
// 职责：把【玩家意图】+【NPC 的 MBTI】+【三维隐藏关系（好感 / 信任 / 张力）】+【当前环境】
// 交叉判定成一段动态反应；同时解析「把小说藏在词典下面」这类书桌自然语言动作。
// 本文件是纯函数：不读 store、不写 store、不产生副作用；状态结算由 gameStore.IntentEngine 负责。

import { TimeNode } from '../store/types';
import type { Npc, NpcBond, DialogueIntent, DialogueTone } from '../store/types';
import type { DeskItem } from '../store/deskStore';
import { classifyIntent, generateNpcReply, isAbsurd } from './dialogue';

// ===== 一、环境规则：正课 / 晚修只能传纸条 =====
export interface EnvironmentRule {
  kind: 'class' | 'quiet' | 'free';
  label: string;
  noteOnly: boolean;       // 是否强制「只能传纸条」
  longTextLimit: number;   // 超过这个字数即视为"长篇大论"
}

export const NOTE_BLOCK_LINE = '现在是上课，你只能传纸条。';

export function environmentOf(node: TimeNode): EnvironmentRule {
  if (node === TimeNode.CLASS_MORNING || node === TimeNode.CLASS_AFTERNOON) {
    return { kind: 'class', label: '正课', noteOnly: true, longTextLimit: 18 };
  }
  // 正课 / 早读 / 自习 / 晚修 / 晚练：长篇大论只能传纸条。
  // 午休（NOON_BREAK）归为课余——趴着休息时低监督，可正常聊天，不再强制传纸条。
  if (
    node === TimeNode.MORNING_READ || node === TimeNode.SUBJECT_STUDY
    || node === TimeNode.EVENING_STUDY || node === TimeNode.EVENING_EXERCISE
  ) {
    return { kind: 'quiet', label: '自习 / 晚修', noteOnly: true, longTextLimit: 28 };
  }
  return { kind: 'free', label: '课余', noteOnly: false, longTextLimit: Number.POSITIVE_INFINITY };
}

// ===== 二、交叉判定输出 =====
export interface EngineContext {
  npc: Npc;
  bond: NpcBond;
  node: TimeNode;
  text: string;
  intent: DialogueIntent;
  channel: 'voice' | 'note'; // note = 传纸条，已绕过环境拦截
}

export interface EngineOutcome {
  // desk / missing / empty 由 store 层的派发分支构造（纯逻辑层只产出 reply / blocked）
  kind: 'reply' | 'blocked' | 'desk' | 'missing' | 'empty';
  reply: string;
  tone: DialogueTone;
  bondDelta: Partial<NpcBond>;  // 三维隐藏关系的净变化
  stressDelta: number;          // NPC 压力变化
  hint?: string;                // 主观氛围叙述，绝不暴露数值
  qte?: boolean;                // 是否需要进入传纸条隐蔽 QTE
  reveal?: 'family' | 'guard-down'; // 卸下防备 / 倾诉家庭矛盾
}

const isWarm = (mbti: string): boolean => /F/.test(mbti);
const isReserved = (mbti: string): boolean => /^I/.test(mbti);

// 三维关系的主观氛围（UI 只显示这句话，绝不把 trust / tension 数值摊给玩家）
export function bondMood(bond: NpcBond, stress: number): string {
  const base = bond.tension >= 60
    ? '话里带刺，像还记着上回那笔账。'
    : bond.affection >= 55 && bond.trust >= 50
      ? '他把你当自己人，说话不设防。'
      : bond.affection >= 20
        ? '关系还行，能聊上几句。'
        : bond.affection >= -10
          ? '不算熟，客气里带着点距离。'
          : '明显不太想搭理你。';
  const tense = stress >= 75 ? '眼下像随时会炸。' : stress >= 45 ? '看起来有些累，耐心不多。' : '';
  const trust = bond.trust >= 60 ? '有些事他愿意只跟你说。'
    : bond.trust < 25 ? '他还不太肯把事情交给你。' : '';
  return `${base}${tense}${trust}`;
}

// 家庭矛盾倾诉：克制、校园日常、不涉敏；关心 + 高压力 + 有一定信任才触发
const FAMILY_CONFESSIONS: string[] = [
  '他把笔搁下，声音压得很低：「昨晚我爸妈又吵了一架，我其实一整节课什么都没听进去……你别跟别人说。」',
  '「……我爸这阵子总念叨我考不上，家里安静得吓人。」他顿了顿，「跟你说完，好像松了口气。」',
  '「我妈把我那本闲书收走了，说是分心。」他忽然笑了一下，「其实不是书的事。算了，谢谢你问。」',
];

/**
 * 核心交叉判定：环境 → 离谱输入 → 隐藏压力 → 关心破防 → 借作业（关系分支）
 * → 道歉降温 → 兜底模板（MBTI × 意图 × 语气）→ 张力修正。
 */
export function runIntentEngine(ctx: EngineContext): EngineOutcome {
  const { npc, bond, node, text, intent, channel } = ctx;
  const env = environmentOf(node);
  const clean = text.trim();

  // ① 环境限制：正课 / 晚修的长篇大论被强制拦成纸条，进入隐蔽 QTE
  if (channel === 'voice' && env.noteOnly && clean.length > env.longTextLimit) {
    return {
      kind: 'blocked',
      reply: `${NOTE_BLOCK_LINE}${npc.name}用笔帽敲了敲桌沿，压低声音：「下课再说。」你把话缩成一张纸条，得趁老师转身递过去。`,
      tone: 'neutral',
      bondDelta: {},
      stressDelta: 0,
      hint: `${env.label} · 开口会惊动老师，只能传纸条`,
      qte: true,
    };
  }

  // ② 离谱 / 出戏：拒绝或无视
  if (isAbsurd(clean)) {
    const tone: DialogueTone = bond.affection < 0 ? 'ignore' : 'mock';
    return {
      kind: 'reply',
      reply: tone === 'ignore' ? '（对方看了你一眼，把头转回去了，没接这茬。）' : '「你这话说得，我都不知怎么接。」',
      tone,
      bondDelta: { affection: -4, tension: 4 },
      stressDelta: 2,
      hint: '这话一出，气氛有点僵。',
    };
  }

  // ③ 隐藏压力极高：搭话直接被顶回来（关心 / 道歉除外）
  if (npc.stress >= 75 && intent !== 'care' && intent !== 'apologize') {
    return {
      kind: 'reply',
      reply: isReserved(npc.mbti) ? '「……别理我，烦着呢。」' : '「别理我，烦着呢。」',
      tone: 'cold',
      bondDelta: { affection: -2, tension: 6 },
      stressDelta: 2,
      hint: '他这会儿一点就着，话没过脑子就顶回来了。',
    };
  }

  // ④ 关心 → 卸下防备 / 倾诉家庭矛盾（好感暴增）
  if (intent === 'care' && npc.stress >= 55 && bond.trust >= 35) {
    const idx = Math.floor(Math.random() * FAMILY_CONFESSIONS.length);
    return {
      kind: 'reply',
      reply: FAMILY_CONFESSIONS[idx],
      tone: 'warm',
      bondDelta: { affection: 18, trust: 10, tension: -6 },
      stressDelta: -8,
      hint: '他卸下防备，把家里的事说了一点给你听。',
      reveal: 'family',
    };
  }
  if (intent === 'care' && npc.stress >= 55) {
    return {
      kind: 'reply',
      reply: isWarm(npc.mbti)
        ? '「……嗯，我没事。」他没抬头，但握笔的手松了点。'
        : '「我自己的事自己有数。」话是这么说，他还是停了两秒。',
      tone: 'neutral',
      bondDelta: { affection: 5, trust: 3 },
      stressDelta: -3,
      hint: '他没接你的话茬，但也没再把门关上。',
      reveal: 'guard-down',
    };
  }

  // ⑤ 借作业：铁哥们直接给 / 高张力嘲讽 / 中间态看信任
  if (intent === 'ask' && /(作业|卷子|答案|抄|借)/.test(clean)) {
    if (bond.affection >= 55 && bond.trust >= 50 && bond.tension < 40) {
      return {
        kind: 'reply',
        reply: '死党白了你一眼，把卷子推给你：「改几个字啊，别被老师看出来了。」',
        tone: 'warm',
        bondDelta: { affection: 2, trust: 3 },
        stressDelta: 2,
        hint: '这种事他连犹豫都没犹豫。',
      };
    }
    if (bond.tension >= 55) {
      return {
        kind: 'reply',
        reply: '同桌冷笑一声：「你历史考那么高，还能被数学难倒？」',
        tone: 'mock',
        bondDelta: { affection: -5, tension: 4 },
        stressDelta: 1,
        hint: '这句话明摆着是冲你来的。',
      };
    }
    if (bond.trust >= 45) {
      return {
        kind: 'reply',
        reply: '他把本子往你这边挪了半寸，眼睛还盯着黑板：「下课自己拿，别让人看见。」',
        tone: 'neutral',
        bondDelta: { affection: 1, trust: 1 },
        stressDelta: 1,
      };
    }
    return {
      kind: 'reply',
      reply: '「我自己都还没写完呢。」他把本子往里一收，没再抬头。',
      tone: 'cold',
      bondDelta: { affection: -2 },
      stressDelta: 0,
      hint: '还没到能开口借这个的交情。',
    };
  }

  // ⑥ 道歉：给积怨降温
  if (intent === 'apologize' && bond.tension >= 40) {
    return {
      kind: 'reply',
      reply: isReserved(npc.mbti)
        ? '「……行吧，这事儿翻篇。」他没看你，但把椅子往你这边挪了一点。'
        : '「行，翻篇了。下回别这样啊。」他拿笔帽敲了下你的草稿纸。',
      tone: 'neutral',
      bondDelta: { affection: 4, trust: 6, tension: -14 },
      stressDelta: -3,
      hint: '绷着的那口气，总算松了些。',
    };
  }

  // ⑦ 兜底：交给既有的 MBTI × 意图 × 语气模板池，再叠加张力 / 信任修正
  const base = generateNpcReply(npc, clean, intent, bond.affection);
  let reply = base.reply;
  let tone = base.tone;
  if (bond.tension >= 55 && tone === 'warm') {
    tone = 'neutral';
    reply = `${reply}（他顿了顿，没再把话说下去。）`;
  }
  const trustDelta = intent === 'care' ? 2
    : intent === 'provoke' ? -3
      : intent === 'apologize' ? 4
        : intent === 'probe' ? -1 : 0;
  const tensionDelta = intent === 'provoke' ? 8
    : intent === 'apologize' ? -8
      : intent === 'tease' && bond.tension > 50 ? 3 : 0;

  return {
    kind: 'reply',
    reply,
    tone,
    bondDelta: { affection: base.favorDelta, trust: trustDelta, tension: tensionDelta },
    stressDelta: base.stressDelta,
    hint: bond.tension >= 60 && intent !== 'provoke' ? '他记着上回那件事，话里留着刺。' : undefined,
  };
}

// 供 UI 显示「系统会把这句话识别成什么意图」
export function intentOf(text: string, chosen?: DialogueIntent | null): DialogueIntent {
  return classifyIntent(text, chosen ?? null);
}

// ===== 三、书桌自然语言动作解析 =====
export type DeskCommandKind = 'hide' | 'drawer' | 'posture' | 'extract' | 'missing' | 'unknown';

export interface DeskCommand {
  kind: DeskCommandKind;
  targetId?: string;
  coverId?: string;
  targetName?: string;
  coverName?: string;
  posture?: 'FLAT' | 'VERTICAL';
  rawTarget?: string;
  rawCover?: string;
  reason?: string; // kind='missing' 时的提示
}

// 书桌页给玩家的快捷动作示例（点一下填进输入框，仍可自己改写）
export const DESK_EXAMPLES: { label: string; text: string }[] = [
  { label: '藏小说', text: '把小说藏在词典下面' },
  { label: '收进桌斗', text: '把小说收进柜筒' },
  { label: '立起词典', text: '把词典立起来' },
  { label: '取出词典', text: '把词典拿出来' },
];

const bare = (s: string): string => s.replace(/[《》「」“”‘’"'\s]/g, '');

// 名称匹配：先精确，再双向包含，最后别名（「小说」也能用《无人生还》叫出来）
function matchItem(token: string, items: DeskItem[]): DeskItem | undefined {
  const t = bare(token);
  if (!t) return undefined;
  return items.find((it) => bare(it.name) === t)
    ?? items.find((it) => bare(it.name).includes(t) || t.includes(bare(it.name)))
    ?? items.find((it) => (it.aliases ?? []).some((a) => bare(a).includes(t) || t.includes(bare(a))));
}

/**
 * 把一句自然语言翻成书桌动作。只有匹配到真实物品才算命中；
 * 动词命中但物品找不到时返回 missing，避免「把心事藏在心里」被误当成书桌动作。
 */
export function parseDeskCommand(text: string, items: DeskItem[]): DeskCommand {
  const t = text.trim().replace(/\s+/g, '');
  if (!t) return { kind: 'unknown' };

  const hide = /(?:把|将)?(.{1,10}?)(?:藏|塞|夹|压|掖|垫)(?:在|到|进|于)?(.{1,10}?)(?:下面|底下|背后|后面|下|后|里)/.exec(t);
  if (hide) {
    const target = matchItem(hide[1], items);
    const cover = matchItem(hide[2], items);
    if (!target || !cover || target.id === cover.id) {
      return { kind: 'missing', rawTarget: hide[1], rawCover: hide[2], reason: `桌上没有「${bare(hide[1])}」或「${bare(hide[2])}」，先看看桌面上都有什么。` };
    }
    return {
      kind: 'hide', targetId: target.id, coverId: cover.id,
      targetName: target.name, coverName: cover.name,
    };
  }

  const drawer = /(?:把|将)?(.{1,10}?)(?:收|塞|放|丢|扔|搁)(?:进|到|回|入|在)(?:柜筒|桌斗|抽屉|柜子|桌肚)(?:里|内|中)?/.exec(t);
  if (drawer) {
    const target = matchItem(drawer[1], items);
    if (!target) return { kind: 'missing', rawTarget: drawer[1], reason: `桌上没有「${bare(drawer[1])}」。` };
    return { kind: 'drawer', targetId: target.id, targetName: target.name };
  }

  const vertical = /(?:把|将)?(.{1,10}?)(?:立起来|竖起来|竖放|立放|立着)/.exec(t);
  const flat = /(?:把|将)?(.{1,10}?)(?:平放|放平|躺平|摊平)/.exec(t);
  if (vertical || flat) {
    const m = (vertical ?? flat)!;
    const target = matchItem(m[1], items);
    if (!target) return { kind: 'missing', rawTarget: m[1], reason: `桌上没有「${bare(m[1])}」。` };
    return {
      kind: 'posture', targetId: target.id, targetName: target.name,
      posture: vertical ? 'VERTICAL' : 'FLAT',
    };
  }

  const take = /(?:把|将)?(.{1,10}?)(?:拿|取|抽|掏)(?:出来|出)/.exec(t);
  if (take) {
    const target = matchItem(take[1], items);
    if (!target) return { kind: 'missing', rawTarget: take[1], reason: `桌斗里没有「${bare(take[1])}」。` };
    return { kind: 'extract', targetId: target.id, targetName: target.name };
  }

  return { kind: 'unknown' };
}
