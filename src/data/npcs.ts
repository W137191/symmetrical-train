import type { NpcNetwork, Npc } from '../store/types';

// 初始 NPC 名册与关系网（数据驱动；后续由自动社交 / 八卦系统演化）
// 番号鄙视链与班级生态见 README 第二节；relations 为对其他 NPC 的关系值（-100~100）
export const INITIAL_NPC_NETWORK: NpcNetwork = {
  npcs: [
    { id: 'n1', name: '陈默', mbti: 'INTJ', classNo: '高二9班', stress: 40, clique: '学霸圈', relations: { n2: 30, n3: -10 } },
    { id: 'n2', name: '林涛', mbti: 'ESTP', classNo: '高二9班', stress: 25, clique: '体育圈', relations: { n1: 20, n4: 40 } },
    { id: 'n3', name: '苏晓', mbti: 'INFP', classNo: '高二6班', stress: 55, clique: '摸鱼党', relations: { n1: -5, n5: 35 } },
    { id: 'n4', name: '王浩', mbti: 'ENTJ', classNo: '高二9班', stress: 30, clique: '班干部', relations: { n2: 35, n3: 10 } },
    { id: 'n5', name: '赵琳', mbti: 'ENFP', classNo: '高二14班', stress: 35, clique: '文艺圈', relations: { n3: 40, n6: 20 } },
    { id: 'n6', name: '周一', mbti: 'ISTP', classNo: '高二17班', stress: 20, clique: '摸鱼党', relations: { n5: 15 } },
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
