import type { NpcNetwork, Npc } from '../store/types';
import { SUBJECT_NAMES } from './subjects';

// 每个 NPC 的小团体决定其基础学业水平（隐藏，玩家看不到数值）
const CLIQUE_BASE: Record<string, number> = {
  学霸圈: 84, 班干部: 74, 文艺圈: 66, 体育圈: 58, 摸鱼党: 32,
};

// 程序化生成某 NPC 的隐藏学业状态：每科 = 基础 ± 抖动；部分科目"很久没碰"（蒙尘推断）
function genHidden(clique: string, opts: { dustySubjects?: string[]; weakSubjects?: string[] } = {}): {
  hiddenMastery: Record<string, number>;
  lastStudied: Record<string, number>;
} {
  const base = CLIQUE_BASE[clique] ?? 55;
  const hiddenMastery: Record<string, number> = {};
  const lastStudied: Record<string, number> = {};
  for (const subj of SUBJECT_NAMES) {
    let v = base + Math.round(Math.random() * 24 - 12);
    if (opts.weakSubjects?.includes(subj)) v = Math.round(Math.random() * 18);      // 完全没学
    hiddenMastery[subj] = Math.max(0, Math.min(100, v));
    // 默认都"近期碰过"（lastStudied 接近第 1 天）；指定蒙尘的科目直接丢到 40 天前
    lastStudied[subj] = opts.dustySubjects?.includes(subj) ? -40 : (Math.random() < 0.3 ? 0 : 1);
  }
  return { hiddenMastery, lastStudied };
}

// 初始 NPC 名册与关系网（数据驱动；后续由自动社交 / 八卦系统演化）
// 番号鄙视链与班级生态见 README 第二节；relations 为对其他 NPC 的关系值（-100~100）
// 隐藏学业状态在此生成：学霸圈普遍高且书翻烂，摸鱼党有科目完全没学且蒙尘。
export const INITIAL_NPC_NETWORK: NpcNetwork = {
  npcs: [
    { id: 'n1', name: '陈默', mbti: 'INTJ', classNo: '高二9班', stress: 40, clique: '学霸圈', relations: { n2: 30, n3: -10 },
      deskNote: '草稿纸上密密麻麻全是圆锥曲线的推导，旁边放着一本快翻掉页的理综错题本。',
      ...genHidden('学霸圈'), dialogue: [] },
    { id: 'n2', name: '林涛', mbti: 'ESTP', classNo: '高二9班', stress: 25, clique: '体育圈', relations: { n1: 20, n4: 40 },
      ...genHidden('体育圈', { weakSubjects: ['英语', '历史'] }), dialogue: [] },
    { id: 'n3', name: '苏晓', mbti: 'INFP', classNo: '高二6班', stress: 55, clique: '摸鱼党', relations: { n1: -5, n5: 35 },
      deskNote: '课桌上干干净净，连一本书都没摊开，倒是贴了一排明星贴纸。',
      ...genHidden('摸鱼党', { weakSubjects: ['数学', '物理'], dustySubjects: ['数学', '物理', '英语'] }), dialogue: [] },
    { id: 'n4', name: '王浩', mbti: 'ENTJ', classNo: '高二9班', stress: 30, clique: '班干部', relations: { n2: 35, n3: 10 },
      ...genHidden('班干部'), dialogue: [] },
    { id: 'n5', name: '赵琳', mbti: 'ENFP', classNo: '高二14班', stress: 35, clique: '文艺圈', relations: { n3: 40, n6: 20 },
      ...genHidden('文艺圈', { weakSubjects: ['物理'] }), dialogue: [] },
    { id: 'n6', name: '周一', mbti: 'ISTP', classNo: '高二17班', stress: 20, clique: '摸鱼党', relations: { n5: 15 },
      ...genHidden('摸鱼党', { weakSubjects: ['语文', '政治', '历史'], dustySubjects: ['语文', '政治', '历史', '地理'] }), dialogue: [] },
  ],
  gossips: [],
};

// 八卦 / 谣言模板（克制、校园日常、非低俗）；{a}{b}{c} 由随机 NPC 名字填充
const GOSSIP_POOL: string[] = [
  '{a}和{b}又因为值日吵起来了。',
  '听说{c}这次月考进步了十名。',
  '{a}在走廊被班主任叫去谈话。',
  '{b}说小卖部涨价了，吐槽半天。',
  '下周要调座位，{a}和{c}都想坐后排。',
  '{b}体育课又请假了，据说胃不太舒服。',
  '有人看见{a}晚修后往操场方向溜。',
  '{c}的草稿纸上画满了乱七八糟的小人。',
];

// 生成一条八卦（从名册随机取名字填充模板）
export function makeGossip(npcs: Npc[]): string {
  const tpl = GOSSIP_POOL[Math.floor(Math.random() * GOSSIP_POOL.length)];
  const pick = (): string => (npcs[Math.floor(Math.random() * npcs.length)]?.name ?? '某人');
  return tpl.replace('{a}', pick()).replace('{b}', pick()).replace('{c}', pick());
}

// 遗忘曲线的同辈压力：NPC 也会摆烂遗忘、再疯狂补救（克制、校园日常）
// 每日跨天调用一次：小概率让某 NPC 开始遗忘某科（remedial），其补救状态偶尔补回或持续暴露；
// 同时推进隐藏学业状态——长期不碰的科目缓慢生锈，偶尔有 NPC 在"偷偷进步"。
export function tickNpcForgetting(net: NpcNetwork, day: number): NpcNetwork {
  const npcs: Npc[] = net.npcs.map((n) => ({
    ...n,
    hiddenMastery: { ...n.hiddenMastery },
    lastStudied: { ...n.lastStudied },
  }));
  let gossip: string | null = null;
  const randSubj = (): string => SUBJECT_NAMES[Math.floor(Math.random() * SUBJECT_NAMES.length)];
  const clamp = (v: number) => Math.max(0, Math.min(100, v));

  // 隐藏学业演化：长期不碰的科目缓慢生锈；偶尔偷偷进步
  for (const n of npcs) {
    for (const subj of SUBJECT_NAMES) {
      const idle = day - (n.lastStudied[subj] ?? 0);
      if (idle >= 7) {
        // 生锈：背诵科掉得更快
        const drop = subj === '英语' || subj === '政治' || subj === '历史' ? 2.2 : 1.0;
        n.hiddenMastery[subj] = clamp(n.hiddenMastery[subj] - drop);
      }
    }
    if (Math.random() < 0.3) {
      const subj = randSubj();
      n.hiddenMastery[subj] = clamp(n.hiddenMastery[subj] + 5);
      n.lastStudied[subj] = day; // 近期碰过，不再蒙尘
    }
  }

  if (Math.random() < 0.12) {
    // 摆烂：挑一个尚未补救的 NPC，开始遗忘某科
    const cands = npcs.filter((n) => !n.remedial);
    if (cands.length) {
      const n = cands[Math.floor(Math.random() * cands.length)];
      const subj = randSubj();
      n.remedial = subj; n.slacked = true;
      n.hiddenMastery[subj] = 18; // 真实熟练度崩到"一知半解"以下
      gossip = `${n.name}最近彻底摆烂，连高一的${subj}都快忘光了。`;
    }
  } else {
    // 否则：若有正在补救的，展示其补救中，偶尔补回来
    const rem = npcs.filter((n) => n.remedial);
    if (rem.length && Math.random() < 0.5) {
      const n = rem[Math.floor(Math.random() * rem.length)];
      const subj = n.remedial!;
      if (Math.random() < 0.4) {
        gossip = `${n.name}终于把落下的${subj}补回来了，松了口气。`;
        n.hiddenMastery[subj] = 60;
        n.lastStudied[subj] = day;
        n.remedial = undefined;
      } else {
        gossip = `${n.name}在狂翻旧课本，正疯狂补救${subj}。`;
        n.hiddenMastery[subj] = clamp(n.hiddenMastery[subj] + 4);
        n.lastStudied[subj] = day;
      }
    }
  }
  const gossips = gossip ? [gossip, ...net.gossips].slice(0, 6) : net.gossips;
  return { npcs, gossips };
}
