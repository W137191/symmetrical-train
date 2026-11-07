import type { Npc, DialogueIntent } from '../store/types';
import { SUBJECT_NAMES } from './subjects';

// 语气标签（对话记录里给玩家看的"态度"，不是数值）
export const TONE_LABEL: Record<DialogueEntryTone, string> = {
  warm: '语气松了些', neutral: '平平淡淡', cold: '有点冷淡', mock: '阴阳怪气', ignore: '没接这茬',
};
type DialogueEntryTone = 'warm' | 'neutral' | 'cold' | 'mock' | 'ignore';

// 当前气氛：只给主观描述，绝不暴露好感 / 压力数值（与"标签化、废除进度条"一致）
export function moodLabel(rel: number, stress: number): string {
  const base = rel >= 60 ? '他把你当自己人，说话不设防。'
    : rel >= 20 ? '关系还行，能聊上几句。'
    : rel >= -10 ? '不算熟，客气里带着点距离。'
    : '明显不太想搭理你。';
  const tense = stress >= 70 ? '眼下有点乌青，语气发紧，像随时会炸。'
    : stress >= 45 ? '看起来有些累，耐心不多。'
    : '';
  return tense ? `${base}${tense}` : base;
}

// 意图快捷标签（7 个，UI 呈现；neutral 为自由输入且未命中任何关键词时的兜底）
export const INTENT_TAGS: { intent: DialogueIntent; label: string; hint: string }[] = [
  { intent: 'care', label: '关心', hint: '表达善意 / 问候 / 安慰，可能让对方卸下防备' },
  { intent: 'tease', label: '调侃', hint: '玩笑 / 互损 / 轻松' },
  { intent: 'ask', label: '求助', hint: '请帮忙 / 借东西 / 借作业 / 求带' },
  { intent: 'invite', label: '邀约', hint: '约着一起去、放学一起走' },
  { intent: 'apologize', label: '道歉', hint: '认错 / 缓和关系 / 降温' },
  { intent: 'probe', label: '试探', hint: '打探消息 / 旁敲侧击' },
  { intent: 'provoke', label: '挑衅', hint: '呛声 / 阴阳 / 找茬' },
];

// 自由输入的关键词 → 意图识别（命中其一即归类，顺序即优先级；供 IntentEngine 调用）
export const INTENT_KEYWORDS: { intent: DialogueIntent; words: string[] }[] = [
  { intent: 'provoke', words: ['挑衅', '找茬', '你算老几', '装什么', '废物', '滚', '闭嘴', '看不起', '有病', '傻', '别烦我', '烦着呢'] },
  { intent: 'apologize', words: ['对不起', '抱歉', '我的错', '不好意思', '别生气', '我错了', '道歉', ' Sorry'] },
  { intent: 'invite', words: ['一起去', '要不要一起', '约', '周末', '放学一起', '打球', '去小卖部', '一块儿', '一起走', '走呗'] },
  { intent: 'ask', words: ['借', '帮我', '求', '能不能', '可以吗', '教我', '带我', '替我', '帮个忙', '抄一下', '抄下', '对一眼'] },
  { intent: 'care', words: ['你还好吗', '注意休息', '别太累', '关心', '辛苦', '怎么了', '没事吧', '加油', '抱抱', '照顾', '遇到什么事', '是不是不舒服', '辣条', '给你留'] },
  { intent: 'probe', words: ['听说', '怎么看', '你觉得', '什么情况', '打听', '是不是', '怎么回事', '知不知道', '复习到', '考得', '昨晚去哪', '去哪了'] },
  { intent: 'tease', words: ['哈哈', '笑死', '逗', '调侃', '互相伤害', '菜', '菜鸡', '摸鱼', '你也', '服了', '笑你'] },
];

// 明显的"离谱/出戏"输入：NPC 会拒绝、阴阳或干脆无视（长文本交给环境拦截，不在此判离谱）
const ABSURD_WORDS = ['杀', '炸', '给我钱', '借我钱', '代考', '替我写', '抄我', '替考'];

// 润色用：清理口语中的刺眼词（克制、非低俗，只做轻度净化）
const ROUGH_MAP: Record<string, string> = {
  他妈: '真是', 草: '', 靠: '', 'sb': '', 'SB': '', 'tm': '', 'TM': '', '傻逼': '傻瓜', '废物': '那位的水平', '滚蛋': '先别说了',
};

// 高中语境润色脚本：命中干瘪 / 粗俗的常见输入，改写成同座之间才说得出口的连贯表达。
// 只做本地文本变换，不调任何接口；未命中则走通用净化 + 补称谓。
const POLISH_SCRIPTS: { match: RegExp; text: string }[] = [
  { match: /(借|抄|对一眼).{0,6}(作业|卷子|答案)/, text: '那个……作业借我对一眼呗，就最后两道，我改几个字再交，别让老师看出来。' },
  { match: /(昨晚|昨天|刚才).{0,6}(去哪|去哪儿|哪儿了|去哪了)/, text: '昨天晚修完就没见着你人，去哪儿了？没摊上什么事吧。' },
  { match: /(别烦我|想静静|静静|别理我)/, text: '我这会儿脑子有点乱，想自己待一会儿，等下课再找你啊。' },
  { match: /(辣条|薯片|饮料|零食|请你吃)/, text: '喏，这包辣条给你，上次那事儿谢了，别跟别人说啊。' },
  { match: /(对不起|抱歉|我的错|我错了)/, text: '上午那事儿是我不对，说话重了点，你别往心里去。' },
  { match: /(给|递|塞).{0,4}(一包|一块|半块)/, text: '给你留了点，别客气，下回考试还指望你罩我呢。' },
];

// 将自由文本归类为意图：若玩家已主动点选标签，则优先采用；否则关键词识别
export function classifyIntent(text: string, chosen?: DialogueIntent | null): DialogueIntent {
  if (chosen) return chosen;
  const t = text.trim();
  if (!t) return 'neutral';
  for (const { intent, words } of INTENT_KEYWORDS) {
    if (words.some((w) => t.includes(w))) return intent;
  }
  return 'neutral';
}

// 是否离谱 / 出戏（触发 NPC 拒绝 / 无视）；长篇大论交给上课环境拦截，不在此误判
export function isAbsurd(text: string): boolean {
  const t = text.trim();
  if (t.length > 100) return true;
  return ABSURD_WORDS.some((w) => t.includes(w));
}

// 润色：把干瘪 / 粗俗的输入，改写成符合高中语境的连贯表达。
// 命中 POLISH_SCRIPTS 直接给同座口吻的整句；否则做净化 + 称谓 / 语气补全。纯本地文本变换。
export function polishText(text: string, intent?: DialogueIntent | null): string {
  const raw = text.trim();
  if (!raw) return text;
  const normalized = raw.replace(/\s+/g, ' ');
  for (const script of POLISH_SCRIPTS) {
    if (script.match.test(normalized)) return script.text;
  }

  let t = normalized;
  for (const [k, v] of Object.entries(ROUGH_MAP)) t = t.split(k).join(v);
  t = t.replace(/[?？]+$/, '？').replace(/[!！]+$/, '。');
  if (!t) return raw;

  // 按意图补一句自然的开口 / 收尾，让干瘪的话连得起来
  if (intent === 'care' && t.length < 16) t = `${t}要是累了就先歇会儿，别硬撑。`;
  if (intent === 'ask' && !/^(那个|同学|哎|麻烦|能不能)/.test(t)) t = `那个……${t}，方便的话帮我一下呗。`;
  if (intent === 'apologize' && t.length < 12) t = `${t}这事儿是我没分寸，你别往心里去。`;
  if (intent === 'invite' && !/[？?]$/.test(t)) t = `${t}，一起去呗？`;
  if (t.length < 4 && !/[？?！!。.]/.test(t)) t = `${t}，你觉着呢？`;
  if (/[？?]$/.test(t) && !/^(你|我|他|她|这|那|同|咱|请问|那个|哎)/.test(t)) t = `同学，${t}`;
  return t.slice(0, 80);
}

// 润色结果（UI 用来提示"已改写，请确认后再发送"）
export interface PolishResult {
  text: string;
  changed: boolean;
}
export function polishResult(text: string, intent?: DialogueIntent | null): PolishResult {
  const out = polishText(text, intent);
  return { text: out, changed: out.trim() !== text.trim() };
}

// MBTI → 人格原型（两轴：外倾/内倾 × 情感/思考）
// warm-social(EF) / warm-reserved(IF) / cool-social(ET) / cool-reserved(IT)
type Persona = 'warm-social' | 'warm-reserved' | 'cool-social' | 'cool-reserved';

function mbtiPersona(mbti: string): Persona {
  const ei = /^[E]/.test(mbti) ? 'social' : 'reserved';
  const ft = /[F]/.test(mbti) ? 'warm' : 'cool';
  return `${ft}-${ei}` as Persona;
}

// 回复模板池：persona × intent × tone → 多条候选（随机取一条）
const REPLY_POOL: Record<Persona, Partial<Record<DialogueIntent, Record<string, string[]>>>> = {
  'warm-social': {
    care: {
      warm: ['「你也太贴心了吧，谢谢你呀。」', '「嘿，被你这么一说，心情好多了。」', '「难得你关心我，挺暖的。」'],
      neutral: ['「啊？我挺好的啦，谢了。」', '「还行还行，没你想的那么惨。」'],
    },
    probe: {
      neutral: ['「这事啊……我也不太清楚，瞎猜的别信。」', '「嘿，你消息还挺灵通，不过我也只是听说。」'],
      cold: ['「关你什么事儿呀，别刨根问底啦。」', '「我哪知道，自己猜去。」'],
    },
    ask: {
      warm: ['「行啊，包在我身上！」', '「没问题，咱俩谁跟谁。」'],
      neutral: ['「可以啊，不过得等我忙完这阵。」'],
      cold: ['「这个嘛……不太方便哎，下次吧。」'],
    },
    tease: {
      warm: ['「哈哈哈你这张嘴，服了服了。」', '「就你会贫，不过怪好笑的。」'],
      neutral: ['「少来这套，我可不上当。」'],
    },
    provoke: {
      mock: ['「哟，来劲了是吧？逗你玩呢别急。」', '「哈哈哈你生气啦？脾气有点爆哦。」'],
      cold: ['「好好说话行不行，我懒得吵。」'],
      ignore: ['（她笑着把头转回去了，没接这茬。）'],
    },
  },
  'warm-reserved': {
    care: {
      warm: ['「……谢谢。其实最近是有点累。」', '「嗯，被你发现了。我会注意的。」'],
      neutral: ['「我没事，不用特意担心。」'],
    },
    probe: {
      neutral: ['「……我能说的也不多，你别往外传。」', '「嗯，大概是这样，细节就不讲了。」'],
      cold: ['「这种事问我也没用，我真的不清楚。」'],
    },
    ask: {
      warm: ['「好，我尽量帮你。』（她顿了顿）『……别声张。」'],
      neutral: ['「可以，不过要等我自己的事做完。」'],
      cold: ['「现在不太行，真抱歉。」'],
    },
    tease: {
      warm: ['「……你这个人，真是的。」（嘴角动了一下）'],
      neutral: ['「……别闹。」'],
    },
    provoke: {
      mock: ['「……有意思吗？」'],
      cold: ['「我不想吵架，你先冷静一下。」'],
      ignore: ['（她低着头，假装没听见。）'],
    },
  },
  'cool-social': {
    care: {
      warm: ['「谢了。不过我自己的事自己有数。」', '「行，收到你的关心了。」'],
      neutral: ['「还行，死不了。」', '「操心你自己吧，我好着呢。」'],
    },
    probe: {
      neutral: ['「你想问就直说，绕弯子干嘛。」', '「据我所知是这样，信不信由你。」'],
      cold: ['「打探情报呢？我可不免费提供。」'],
    },
    ask: {
      warm: ['「成，这忙我帮了。」'],
      neutral: ['「看情况，不是不行。」'],
      cold: ['「凭啥帮你？咱俩关系没到吧。」'],
    },
    tease: {
      warm: ['「哈哈，你小子可以啊。」'],
      neutral: ['「少贫，说正事。」'],
    },
    provoke: {
      mock: ['「激将法？幼稚。」', '「哟，急眼了？」'],
      cold: ['「有话直说，别阴阳怪气的。」', '「再哔哔一句试试。」'],
      ignore: ['（他嗤笑一声，懒得理你。）'],
    },
  },
  'cool-reserved': {
    care: {
      warm: ['「……多管闲事。不过，谢了。」'],
      neutral: ['「我自己的状态，我自己清楚。」'],
    },
    probe: {
      neutral: ['「……你猜。」', '「无可奉告。问别人去。」'],
      cold: ['「我没义务回答你。」'],
    },
    ask: {
      warm: ['「……行吧，仅此一次。」'],
      neutral: ['「原则上可以，看我心情。」'],
      cold: ['「不帮。别问了。」'],
    },
    tease: {
      warm: ['「……无聊。」（但没否认）'],
      neutral: ['「幼稚。」'],
    },
    provoke: {
      mock: ['「就这？」'],
      cold: ['「适可而止。」', '「你吵不吵。」'],
      ignore: ['（他推了下眼镜，继续写题，当你不存在。）'],
    },
  },
};

// 邀约 / 道歉：新增两个意图的人格化模板（独立补充池，不改动既有 REPLY_POOL）
const EXTRA_REPLY: Record<Persona, Partial<Record<DialogueIntent, Record<string, string[]>>>> = {
  'warm-social': {
    invite: {
      warm: ['「走啊！我早就想去了，等我收下书包。」', '「算我一个，放学门口等你啊。」'],
      neutral: ['「行吧，看写完作业来不来得及。」'],
      cold: ['「今天不太行，改天吧。」'],
    },
    apologize: {
      warm: ['「哎，都过去了，我没往心里去。」', '「你还特意说这个，怪不好意思的。」'],
      neutral: ['「嗯，知道了。」'],
    },
  },
  'warm-reserved': {
    invite: {
      warm: ['「……好，我等你一起走。」', '「可以，别太吵就行。」'],
      neutral: ['「我得先把手上这题写完。」'],
      cold: ['「……今天算了。」'],
    },
    apologize: {
      warm: ['「……没事，其实我也有不对。」'],
      neutral: ['「嗯，我听见了。」'],
    },
  },
  'cool-social': {
    invite: {
      warm: ['「行，几点？别放我鸽子。」'],
      neutral: ['「看情况，作业写完再说。」'],
      cold: ['「没空，你自己去。」'],
    },
    apologize: {
      warm: ['「行，翻篇了。下回注意。」'],
      neutral: ['「知道了，不用反复说。」'],
      cold: ['「一句抱歉就完了？」'],
    },
  },
  'cool-reserved': {
    invite: {
      warm: ['「……可以。你先走，我随后。」'],
      neutral: ['「再说吧。」'],
      cold: ['「不去。」'],
    },
    apologize: {
      warm: ['「……嗯。别再有下次。」'],
      neutral: ['「知道了。」'],
      cold: ['「随你。」'],
    },
  },
};

// 兜底：任何 persona/intent 都能落到 neutral × tone
const FALLBACK: Record<string, string[]> = {
  warm: ['「嗯，可以。」', '「行，挺好的。」'],
  neutral: ['「哦。」', '「这样啊。」', '「嗯，我知道了。」'],
  cold: ['「……不太想聊这个。」', '「再说吧。」'],
  mock: ['「呵。」', '「有意思。」'],
  ignore: ['（对方没接话。）'],
};

// 探测玩家是否提到了某科目（用于"试探/关心"时让 NPC 接上具体科目，绝不暴露数字）
function detectSubject(text: string): string | null {
  return SUBJECT_NAMES.find((s) => text.includes(s)) ?? null;
}

// 主角对 NPC 的"好感归一"（0~1）：好感越高、对方压力越低，越愿意接话
function disposition(rel: number, stress: number): number {
  const relNorm = Math.max(0, Math.min(1, (rel + 20) / 120));
  const stressNorm = Math.max(0, Math.min(1, stress / 100));
  return relNorm * 0.7 + (1 - stressNorm) * 0.3;
}

export interface DialogueResult {
  reply: string;
  favorDelta: number;   // 对玩家好感的变化
  stressDelta: number;  // 对 NPC 自身压力的变化
  tone: 'warm' | 'neutral' | 'cold' | 'mock' | 'ignore';
}

// 核心：根据【玩家意图】+【NPC 当前 MBTI】+【NPC 压力 / 好感】动态生成回复并结算
export function generateNpcReply(
  npc: Npc,
  playerText: string,
  intent: DialogueIntent,
  playerRel: number,
): DialogueResult {
  const persona = mbtiPersona(npc.mbti);
  const disp = disposition(playerRel, npc.stress);

  // 离谱 / 出戏：直接拒绝或无视，好感下降
  if (isAbsurd(playerText)) {
    const tone: DialogueResult['tone'] = disp < 0.4 ? 'ignore' : 'mock';
    const pool = REPLY_POOL[persona]?.provoke?.[tone] ?? FALLBACK[tone];
    return { reply: pool[Math.floor(Math.random() * pool.length)], favorDelta: -4, stressDelta: 2, tone };
  }
  if (intent === 'neutral' && playerText.trim().length === 0) {
    return { reply: '（你没说话，空气安静了一秒。）', favorDelta: -1, stressDelta: 0, tone: 'ignore' };
  }

  let tone: DialogueResult['tone'];
  let favorDelta: number;
  let stressDelta: number;

  switch (intent) {
    case 'invite': {
      if (disp > 0.5) { tone = persona.startsWith('warm') ? 'warm' : 'neutral'; favorDelta = 3; }
      else { tone = 'cold'; favorDelta = -1; }
      stressDelta = -1;
      break;
    }
    case 'apologize': {
      if (disp > 0.35) { tone = 'neutral'; favorDelta = 3; }
      else { tone = 'cold'; favorDelta = 0; }
      stressDelta = tone === 'neutral' ? -1 : 0;
      break;
    }
    case 'care': {
      tone = disp > 0.4 ? 'warm' : 'neutral';
      favorDelta = persona.startsWith('warm') ? 6 : 4;
      stressDelta = tone === 'warm' ? -2 : 0; // 被关心，压力略降
      break;
    }
    case 'probe': {
      if (disp > 0.55) { tone = 'neutral'; favorDelta = 2; stressDelta = 0; }
      else { tone = 'cold'; favorDelta = 0; stressDelta = 1; }
      break;
    }
    case 'ask': {
      const helps = persona.startsWith('warm') || disp > 0.6;
      if (helps) { tone = persona.startsWith('warm') ? 'warm' : 'neutral'; favorDelta = 3; stressDelta = 2; }
      else { tone = disp < 0.3 ? 'mock' : 'cold'; favorDelta = -2; stressDelta = 0; }
      break;
    }
    case 'tease': {
      if (persona.startsWith('warm')) { tone = 'warm'; favorDelta = 2; stressDelta = -1; }
      else if (disp > 0.5) { tone = 'neutral'; favorDelta = 1; stressDelta = 0; }
      else { tone = 'mock'; favorDelta = 0; stressDelta = 0; }
      break;
    }
    case 'provoke': {
      favorDelta = -8; stressDelta = npc.stress > 55 ? 5 : 1;
      tone = disp < 0.3 ? 'ignore' : (disp < 0.6 ? 'cold' : 'mock');
      break;
    }
    default: { // neutral：普通搭话
      if (disp > 0.6) { tone = 'warm'; favorDelta = 1; }
      else if (disp > 0.3) { tone = 'neutral'; favorDelta = 0; }
      else { tone = 'cold'; favorDelta = -1; }
      stressDelta = 0;
    }
  }

  // 取模板：既有池优先，邀约 / 道歉等新意图落到补充池
  const byIntent = REPLY_POOL[persona]?.[intent] ?? {};
  const extra = EXTRA_REPLY[persona][intent] ?? {};
  const pool = byIntent[tone] ?? extra[tone] ?? FALLBACK[tone];
  let reply = pool[Math.floor(Math.random() * pool.length)];

  // 若玩家提到了具体科目且是"试探/关心"，让 NPC 接上科目（不露数字）
  const subj = detectSubject(playerText);
  if (subj && (intent === 'probe' || intent === 'care')) {
    const flavor = npc.hiddenMastery[subj] != null
      ? (npc.lastStudied[subj] != null && npc.lastStudied[subj] < -10
          ? `「${subj}？别提了，我早忘光了。」`
          : `「${subj}啊……我也还在磕，一言难尽。」`)
      : `「${subj}？」`;
    reply = `${flavor} ${reply}`;
  }

  return { reply, favorDelta, stressDelta, tone };
}
