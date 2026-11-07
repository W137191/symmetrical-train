import { TimeNode, type Stats, type Economy } from '../store/types';
// 语数英是 3+1+2 里的「3」，每天都有课，与 subjects.ts 的核心主科定义共用一份数据
import { CORE_SUBJECTS } from './subjects';

// 单个行为选项（数据驱动，不写死在组件里）
export interface ActionOption {
  id: string;
  label: string;
  effects: {
    stats?: Partial<Stats>;
    economy?: Partial<Economy>;
    ecology?: number; // 班级凝聚力变化（军训等集体活动影响）
  };
  // 时间预算：该行为消耗的分钟数（归零强制推进时段）
  duration?: number;
  // 沉浸叙述：推入文字事件流时使用的文案（缺省则用"你{label}。"）
  flavor?: string;
  // 走神 / 发呆：扣除时间并触发"幻想滤镜 + 中二台词"（UI 接管）
  fantasy?: boolean;
  // 暗面标记：标记为作弊的行为会先掷骰判定是否被发现（判定参数见 src/data/darkside.ts）
  cheat?: boolean;
  // 军训中暑风险概率（0-1）：站军姿 / 走正步时可能中暑，触发阻塞事件
  heatRisk?: number;
  // 社交加成：随机提升某 NPC 好感（宿舍夜聊等社交爆发期行为），并注入一条八卦
  bumpRelation?: number;
  // 分阶段行动：同一时段内，用过任一行动后按钮刷新到下一阶段（如洗漱后 → 去操场 / 去食堂）。
  // 缺省为 0；只有显式配置了更高 stage 的时段才做阶段切换，其余时段保持「各用一次」。
  stage?: number;
  // 兜底行动豁免「同一时段同一行动只许执行一次」的约束（如撑到铃响）
  repeatable?: boolean;
  // 课堂投入：执行该行动时为这些科目累计「有效学习次数」，分班继承时折算高一学年成果。
  // 走神 / 作弊 / 摸鱼不带此项 —— 混过的一节课不算积累。
  classSubjects?: string[];
}

// 各时间节点对应的行为选项：底部按钮按当前 timeState 动态渲染。
// 每条都绑定 duration（分钟），点击即扣除时段剩余时间；时长不够会触发"匆忙"提示。
export const NODE_ACTIONS: Record<TimeNode, ActionOption[]> = {
  // 起床分两阶段：先决定「洗不洗脸」，再决定「出门去哪」。
  // 洗脸严格只扣 5 分钟；用过任一阶段 0 行动后，按钮刷新为阶段 1（不会再出现【洗脸】）。
  [TimeNode.WAKE_UP]: [
    { id: 'wash', label: '洗漱', duration: 5, stage: 0, flavor: '你用冷水拍醒脸，镜子里的人比闹钟还困。', effects: { stats: { fatigue: -5 } } },
    { id: 'lie', label: '再躺会儿', duration: 15, stage: 0, flavor: '你把被子拉过头顶，多偷了十五分钟不属于自己的安静。', effects: { stats: { fatigue: 5, focus: -3 } } },
    { id: 'to-playground', label: '去操场', duration: 10, stage: 1, flavor: '你拎着水杯往操场走，晨雾还没散，跑道上已经有人在压腿。', effects: { stats: { stamina: 4, fatigue: 2 } } },
    { id: 'to-canteen', label: '去食堂', duration: 5, stage: 1, flavor: '你绕去食堂，第一笼包子刚揭盖，热气糊了眼镜一下。', effects: { stats: { stamina: 8 }, economy: { mealCard: -3 } } },
    { id: 'to-classroom', label: '直接去教室', duration: 5, stage: 1, flavor: '你抄近路进了教室，灯还没全开，只有值日生在擦黑板。', effects: { stats: { focus: 3 } } },
  ],
  [TimeNode.MORNING_READ]: [
    { id: 'aloud', label: '大声朗读', duration: 10, classSubjects: ['语文', '英语'], flavor: '你翻开语文课本，喉结震动，把困意晃出窗外。', effects: { stats: { focus: 5, fatigue: 3 } } },
    { id: 'silent', label: '默读', duration: 10, classSubjects: ['语文', '英语'], flavor: '你盯着单词表，嘴唇不动，脑子里却把每个字母念出了声。', effects: { stats: { focus: 3, fatigue: 1 } } },
  ],
  [TimeNode.CLASS_MORNING]: [
    { id: 'listen', label: '认真听讲', duration: 40, classSubjects: CORE_SUBJECTS, flavor: '粉笔在黑板上跑，你在笔记本上追，差一拍就漏掉半章。', effects: { stats: { focus: -5, fatigue: 8, stamina: -5 } } },
    { id: 'zone', label: '神游', duration: 10, fantasy: true, flavor: '你盯着老师的嘴，声音渐渐变成海浪。', effects: { stats: { focus: 2, fatigue: -3 } } },
  ],
  [TimeNode.LUNCH]: [
    { id: 'canteen', label: '食堂吃饭', duration: 25, flavor: '你端着餐盘挤进长队，饭卡机嘀的一声，钱包又瘦了一圈。', effects: { stats: { stamina: 12 }, economy: { mealCard: -8 } } },
    { id: 'store', label: '小卖部', duration: 15, flavor: '你溜去小卖部，冰柜的冷气扑在脸上，像偷来的假期。', effects: { stats: { stamina: 6 }, economy: { mealCard: -5, cash: -3 } } },
  ],
  [TimeNode.NOON_BREAK]: [
    { id: 'sleep', label: '趴桌午睡', duration: 40, flavor: '你把脸埋进臂弯，课桌的木纹里浮起一个很短的梦。', effects: { stats: { fatigue: -15, stress: -5 } } },
    { id: 'chat', label: '和同桌闲扯', duration: 15, flavor: '你和同桌压低声音扯闲篇，把午休聊成一场小型脱口秀。', effects: { stats: { stress: -8, focus: -3 } } },
    { id: 'zone', label: '发呆走神', duration: 10, fantasy: true, flavor: '你望着窗外的梧桐，叶子落得很慢，慢到时间忘了走。', effects: { stats: { focus: 1 } } },
  ],
  [TimeNode.CLASS_AFTERNOON]: [
    { id: 'listen2', label: '认真听讲', duration: 40, classSubjects: CORE_SUBJECTS, flavor: '下午的困意像潮水，你咬着笔杆把自己钉在椅子上。', effects: { stats: { focus: -5, fatigue: 8, stamina: -5 } } },
    { id: 'doodle', label: '在草稿纸上乱画', duration: 10, flavor: '你在草稿纸角画了一列小人对抗函数曲线，老师路过时赶紧盖住。', effects: { stats: { focus: 2, stress: -3, fatigue: -2 } } },
  ],
  [TimeNode.SUBJECT_STUDY]: [
    { id: 'self', label: '自主刷题', duration: 20, classSubjects: ['数学'], flavor: '你翻开卷子，开始狂算导数题，感觉脑细胞在快速死亡。', effects: { stats: { focus: -4, fatigue: 6 } } },
    { id: 'peek', label: '偷瞄别人答案', duration: 5, cheat: true, flavor: '你用眼角余光扫描同桌的答题卡，心跳比做题还快。', effects: { stats: { focus: 1 } } },
    { id: 'zone', label: '发呆走神', duration: 10, fantasy: true, flavor: '你盯着练习册上的空白，空白里似乎长出一片星海。', effects: { stats: { focus: 1 } } },
  ],
  [TimeNode.EVENING_EXERCISE]: [
    { id: 'test', label: '做卷子', duration: 40, classSubjects: ['数学', '英语'], flavor: '一张小测卷拍在桌上，你掐着表，把会的先抢下来。', effects: { stats: { fatigue: 8, stamina: -6 } } },
    { id: 'copy', label: '抄答案', duration: 10, cheat: true, flavor: '你飞快描着参考答案，笔尖不敢停，怕被巡场的眼睛逮住。', effects: { stats: { stress: -4 } } },
  ],
  [TimeNode.EVENING_STUDY]: [
    { id: 'grind', label: '刷题', duration: 20, classSubjects: ['数学', '英语'], flavor: '晚修的日光灯惨白，你在题海里划桨，桨是自己磨的。', effects: { stats: { focus: -6, fatigue: 10 } } },
    { id: 'novel', label: '偷看小说', duration: 20, flavor: '你把小说夹在课本里，每翻一页都像在逃课。', effects: { stats: { stress: -6, focus: -2 } } },
  ],
  [TimeNode.FLAG_CEREMONY]: [
    { id: 'zone', label: '走神脑内推演', duration: 10, fantasy: true, flavor: '你在升旗的间隙推演一场不存在的战役，自己是唯一的主帅。', effects: { stats: { focus: 3, stress: -2 } } },
    { id: 'word', label: '偷偷背单词', duration: 10, classSubjects: ['英语'], flavor: '你借着国歌的掩护，在心里默背了二十个单词。', effects: { stats: { focus: 5 } } },
    { id: 'stand', label: '老实罚站', duration: 10, flavor: '你站得笔直，风把校服吹得鼓起来，像一面投降的白旗。', effects: { stats: { stress: 2 } } },
  ],
  [TimeNode.MORNING_RUN]: [
    { id: 'run', label: '认真跑', duration: 20, flavor: '你踩着跑操的鼓点，鞋底把操场跑道碾出一圈圈白印。', effects: { stats: { stamina: -8 } } },
    { id: 'slack', label: '摸鱼走', duration: 10, flavor: '你混在队伍里慢悠悠挪，把八百米走成了散步。', effects: { stats: { stress: 2 } } },
  ],
  // 课间（10 分钟）/ 眼保健操（5 分钟）由【课间倒计时面板】接管，操作栏不渲染常规按钮
  [TimeNode.RECESS]: [],
  [TimeNode.EYE_EXERCISE]: [],
  // ===== 开学军训期：站军姿 / 走正步 =====
  // 极度消耗体力、极易中暑（heatRisk），但大幅提升班级凝聚力（ecology）与同学好感（bumpRelation）。
  [TimeNode.MILITARY_TRAINING]: [
    // 站军姿 / 走正步为可重复：180 分钟操练靠「站军姿×4 / 走正步×4」填满，不依赖「熬过」兜底。
    // 否则四个军训动作都是一次性，玩家只能靠「熬过 10 分钟」把军训跳过去，违背军训沉浸感。
    { id: 'drill-stand', label: '站军姿', duration: 45, repeatable: true, heatRisk: 0.32, bumpRelation: 2,
      flavor: '汗水顺着后颈往下爬，你盯着前面那个人的后脑勺，连眼皮都不敢多眨一下。散场时前后排互相扶了一把，谁也没说话。',
      effects: { stats: { stamina: -18, fatigue: 16, stress: 3 }, ecology: 4 } },
    { id: 'drill-goose', label: '走正步', duration: 45, repeatable: true, heatRisk: 0.45, bumpRelation: 3,
      flavor: '教官的口令一下一下砸下来，整排人的腿齐得像一把尺子，膝盖却开始发飘。一排人一起挨晒，好像忽然熟了起来。',
      effects: { stats: { stamina: -22, fatigue: 20, stress: 2 }, ecology: 6 } },
    { id: 'drill-slack', label: '借口打水摸鱼', duration: 20,
      flavor: '你举了下手说去打水，在树荫底下多站了五分钟，回来时队伍已经换了方向。',
      effects: { stats: { stamina: 4, fatigue: -6, stress: -3 }, ecology: -2 } },
    { id: 'drill-chant', label: '跟隔壁班拉歌', duration: 25, bumpRelation: 6,
      flavor: '两个班隔着半个操场对喊，嗓子哑了，但不知怎么，忽然觉得自己是这堆人里的一分子。',
      effects: { stats: { stamina: -4, stress: -8 }, ecology: 8 } },
  ],
  // ===== 军训社交爆发期：宿舍夜聊（解锁同学情报 / 缔结死党）=====
  [TimeNode.DORM_CHAT]: [
    { id: 'dorm-gossip', label: '听卧谈会八卦', duration: 25, bumpRelation: 5,
      flavor: '熄灯后有人先开了口：谁中考多少分、谁和谁初中同班、谁桌上摆着没拆封的信，一句句在黑暗里传过来。',
      effects: { stats: { stress: -6, fatigue: 4 } } },
    { id: 'dorm-bond', label: '认个死党', duration: 30, bumpRelation: 12,
      flavor: '你和下铺聊到很晚，从吐槽教官聊到怕分班，末了互相报了生日——这大概就算定下来了。',
      effects: { stats: { stress: -10, fatigue: 6 } } },
    { id: 'dorm-sleep', label: '蒙头就睡', duration: 15,
      flavor: '你实在撑不住了，把被子拉过头顶，外面的说笑声渐渐沉进黑暗里。',
      effects: { stats: { fatigue: -12, stamina: 5 } } },
  ],
  [TimeNode.LIGHTS_OUT]: [
    { id: 'meditate', label: '睡前冥想', duration: 20, flavor: '你闭眼数呼吸，把一天的公式和 gossip 关进同一个抽屉。', effects: { stats: { stress: -4 } } },
    { id: 'scroll', label: '躲被窝刷手机', duration: 20, flavor: '你蒙着被子亮起一小块光，屏幕蓝得像深夜的窗。', effects: { stats: { fatigue: 8, stress: 3 } } },
  ],
  [TimeNode.WEEKEND]: [
    { id: 'rest', label: '在家躺平', duration: 60, flavor: '你把自己摊在床上，天花板成了唯一值得凝视的风景。', effects: { stats: { fatigue: -20, stress: -15 } } },
    { id: 'study', label: '自发补课', duration: 60, classSubjects: CORE_SUBJECTS, flavor: '你摊开教辅，给落下的章节补课，像在给漏水的船舀水。', effects: { stats: { fatigue: 10, focus: -5 } } },
    { id: 'social', label: '出门社交', duration: 60, flavor: '你约了人出去，把校服换掉的那一刻，好像也换了个人。', effects: { stats: { stress: -10 } } },
  ],
};

// ===== 兜底行动（动作驱动：一次只熬 10 分钟，绝不一键跳到下节课）=====
// 「同一时段同一行动只许执行一次」生效后，可能出现本时段所有行动都用过、但仍有剩余分钟的情况。
// 这条行动由 ActionBar 按当前 timeLeft 动态填 duration（上限 10 分钟），玩家要一段段熬过去。
// repeatable 让它豁免唯一性约束；它的 id 不出现在 NODE_ACTIONS 里，只由操作栏追加。
export const WAIT_OUT_ACTION: ActionOption = {
  id: 'wait-out',
  label: '熬过 10 分钟',
  duration: 0,
  repeatable: true,
  flavor: '你盯着黑板角落的钟，把接下来十分钟一笔带过。',
  effects: { stats: { stress: -1 } },
};

// 走神 / 发呆时随机触发的中二（chuunibyou）幻想台词：UI 以"幻想滤镜"呈现
export const FANTASY_LINES: string[] = [
  '你幻想自己用圆规刺杀了导数魔王。',
  '你看见黑板上的公式化作星轨，绕着你旋转成一座小小的银河。',
  '你听见平行宇宙里另一个你正在交白卷，笑得很甜。',
  '你觉得自己是中二病晚期，体内封印着一位名为"高考"的旧神。',
  '你幻想用一支笔劈开了二次函数，碎片落进同桌的卷子。',
  '你看见时间裂成两半：一半用来发呆，一半用来后悔。',
  '你以为自己是被选中的人，只是录取通知书寄丢了。',
  '你在脑内重写了校规第三条，把晚自习改成星际远航。',
];

// ===== 浮层文字事件文案（数据驱动）=====
// 点击底部行为时弹出的"现场叙述"。优先取此处的随机一条；未配置则回退 opt.flavor。
// 每条都是一段有场景、有动作、有意外的小事件，而不是一句"你 X 了"。
export const ACTION_EVENTS: Record<string, string[]> = {
  silent: [
    '你盯着历史书，嘴巴微张。班主任从后门悄悄靠近，你立刻调动面部肌肉，开始无声地快速念经。班主任满意地走开了。',
    '你把单词表立在课本后面，嘴唇几乎不动。同桌侧过脸看了你两秒，又转回去背他的古文，谁也没拆穿谁。',
  ],
  aloud: [
    '你刚读出第一段，前排就有人跟着念了起来，声音一层叠一层。窗外梧桐上有只鸟被惊得飞走了。',
    '你读到"潦倒新停浊酒杯"时卡了壳，硬着头皮把那个字念成半边音，前后桌都没抬头，只有自己耳根发热。',
  ],
  wash: [
    '冷水兜头拍下去，镜子里那张脸比闹钟还困。牙刷挤多了，泡沫滴在袖口上，今天第一节课它会一直提醒你。',
  ],
  lie: [
    '你把被子拉过头顶，多偷了十五分钟不属于自己的安静。宿舍门被推开又带上，有人已经走了，脚步声越来越远。',
  ],
  listen: [
    '粉笔在黑板上跑，你在笔记本上追。写到第三行跟丢了，抬头发现老师已经擦掉前半块板书，那半页笔记永远缺一块。',
  ],
  canteen: [
    '你端着餐盘挤进长队，阿姨的手一抖，勺里的荤菜少了两块。你没吭声，端着盘子找了个靠墙的位置坐下。',
  ],
  store: [
    '下课铃还差三十秒，走廊上已经有脚步声在冲刺。你侧身挤进小卖部，冰柜的冷气扑在脸上，像偷来的假期。',
  ],
  sleep: [
    '你把脸埋进臂弯，日光灯隔着眼皮还是白晃晃的。不知过了多久，有人在收椅子，你醒来时嘴角压出一道红印。',
  ],
  chat: [
    '你和同桌压低声音扯闲篇，从食堂的菜扯到上周的月考。值日生从讲台那边看过来，两个人同时低头翻开了书。',
  ],
  doodle: [
    '你在草稿纸角画了一列小人对抗函数曲线。老师路过时你用手肘盖住，等脚步声远了才挪开——最右边那个小人已经举起了白旗。',
  ],
  grind: [
    '晚修的日光灯惨白，你在题海里划桨。倒数第二道卡了十分钟，换了个思路才过去，抬头发现第二节已经过半。',
  ],
  novel: [
    '你把小说夹在课本里，每翻一页都像在逃课。走廊传来一阵脚步，你把书页压平，装作在找某一道例题。',
  ],
  meditate: [
    '你闭眼数呼吸，把一天的公式和八卦关进同一个抽屉。数到第十七下，隔壁床已经有人开始打呼了。',
  ],
};

// 时间预算耗尽时的浮层叙述
export const TIME_SHORT_EVENT = {
  title: '时间不够了',
  tag: '催促',
  text: '铃已经响了，你只能匆忙写个选择题，把笔一丢跟着人流往外走。刚才那点打算，只能留到下一个时段。',
};

export interface ActionEventText {
  title: string;
  tag: string;
  text: string;
  kind: 'action' | 'fantasy';
}

// 组装浮层文字事件文案（逻辑只消费数据，不生产具体句子）
export function buildActionEvent(
  opt: ActionOption,
  nodeLabel: string,
  fantasyLine: string | null,
): ActionEventText {
  const pool = ACTION_EVENTS[opt.id];
  const base = pool && pool.length
    ? pool[Math.floor(Math.random() * pool.length)]
    : (opt.flavor ?? `你${opt.label}。`);
  return {
    title: opt.label,
    tag: `${nodeLabel} · ${opt.label}`,
    text: fantasyLine ? `${base}（${fantasyLine}）` : base,
    kind: fantasyLine ? 'fantasy' : 'action',
  };
}
