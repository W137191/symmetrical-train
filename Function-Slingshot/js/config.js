/* 全局配置与关卡数据 */
/* 坐标系：x 向右为正，y 向上为正；渲染时 screenY = WORLD.height - worldY */

const WORLD = {
  width: 1200,
  height: 900,
  gravity: 980,            // px/s²，固定，不开放给玩家修改
  slingshotX: 120,         // 弹弓锚点（位于左侧高台顶端）
  slingshotY: 520,
  maxPullDistance: 140,
  minLaunchSpeed: 300,
  maxLaunchSpeed: 1400,
  trajectoryUnit: 400,     // 函数卡 Δy = a·(dx/400)² 的水平尺度
  cardRange: 900,          // 函数卡作用距离；超出后偏移保持边界值，避免无限发散
  groundY: 0,
  highPlatform: { x: 36, w: 168 },  // 左侧高台
};

const TUNING = {
  aMin: -120,
  aMax: 120,
  aStep: 5,
  tMin: 0.2,
  tMax: 1.6,
  tStep: 0.1,
};

/* 三种基础鸟：技能固定，不做任何融合或养成 */
const BIRDS = {
  red: {
    key: 'red', name: '红鸟', color: '#e2604c', dark: '#a83f31', radius: 17,
    skill: '无技能', desc: '弹道最稳定，适合校准落点',
  },
  blue: {
    key: 'blue', name: '蓝鸟', color: '#4b93d8', dark: '#2c639b', radius: 15,
    skill: '分裂', desc: '飞行中点击或到达设定时间，分裂为三只',
  },
  black: {
    key: 'black', name: '黑鸟', color: '#414654', dark: '#232730', radius: 19,
    skill: '引爆', desc: '飞行中点击引爆，造成范围冲击',
  },
};

/* 建筑材料：血量越高越难破坏 */
const MATERIALS = {
  wood: { name: '木', color: '#c98c52', edge: '#8c5c31', line: '#e0ad72', hp: 46 },
  stone: { name: '石', color: '#9aa6ad', edge: '#68747b', line: '#c0cbd0', hp: 130 },
  glass: { name: '玻璃', color: '#a4d9e4', edge: '#619cac', line: '#e0f6fb', hp: 20 },
};

/* 猪：normal 普通猪，spring 弹簧猪（首次受击会弹开小鸟，需二次命中或爆炸） */
const PIG_TYPES = {
  normal: { name: '普通猪', color: '#7cb85f', edge: '#4e8338' },
  spring: { name: '弹簧猪', color: '#8fc96e', edge: '#4e8338', ring: '#f2c14e' },
};

/*
 * 关卡数据
 * blocks: [左下角 x, 左下角 y, 宽, 高, 材质]
 * pigs:   { x, y, r, type }
 * 每关固定一张函数卡 Δy = a·x²；showSplit 为 true 时额外暴露蓝鸟分裂时间 t 滑块。
 */
const LEVELS = [
  {
    id: 1,
    name: '第一关 / 校准落点',
    brief: '拉弓决定初速度与角度，预测线就是小鸟的真实轨迹。',
    hint: '把落点对准右侧木架；a 保持 0 也能过关。',
    birds: ['red', 'blue', 'black'],
    tuneLimit: 8,
    parTunes: 3,
    card: { a: 0, splitTime: 0.8, showSplit: false },
    blocks: [
      [820, 0, 20, 120, 'wood'],
      [980, 0, 20, 120, 'wood'],
      [810, 120, 200, 18, 'wood'],
      [858, 138, 74, 18, 'wood'],
    ],
    pigs: [
      { x: 895, y: 178, r: 22, type: 'normal' },
      { x: 956, y: 160, r: 22, type: 'normal' },
    ],
  },
  {
    id: 2,
    name: '第二关 / 越过石墙',
    brief: '石墙挡住了直线路径，用函数卡把弹道抬起来。',
    hint: '试着给 a 一个正值抬高弹道，同时留意蓝鸟的分裂时间。',
    birds: ['blue', 'red', 'black'],
    tuneLimit: 7,
    parTunes: 3,
    card: { a: 0, splitTime: 0.8, showSplit: true },
    blocks: [
      [520, 0, 46, 430, 'stone'],
      [820, 0, 22, 300, 'stone'],
      [1000, 0, 22, 300, 'stone'],
      [810, 300, 212, 18, 'wood'],
      [850, 318, 24, 60, 'wood'],
      [948, 318, 24, 60, 'wood'],
    ],
    pigs: [
      { x: 890, y: 340, r: 22, type: 'normal' },
      { x: 990, y: 340, r: 22, type: 'spring' },
    ],
  },
  {
    id: 3,
    name: '第三关 / 高塔与弹簧猪',
    brief: '弹簧猪会把小鸟弹开，黑鸟的范围冲击或蓝鸟的分裂更可靠。',
    hint: '把 a 调成负值压低弹道，或直接让黑鸟在塔底引爆。',
    birds: ['black', 'blue', 'red'],
    tuneLimit: 6,
    parTunes: 2,
    card: { a: 0, splitTime: 0.8, showSplit: true },
    blocks: [
      [560, 0, 30, 250, 'stone'],
      [780, 0, 24, 180, 'stone'],
      [1000, 0, 24, 180, 'stone'],
      [770, 180, 254, 18, 'wood'],
      [800, 198, 24, 110, 'wood'],
      [978, 198, 24, 110, 'wood'],
      [790, 308, 214, 18, 'wood'],
      [850, 326, 24, 90, 'glass'],
      [930, 326, 24, 90, 'glass'],
      [840, 416, 130, 16, 'wood'],
    ],
    pigs: [
      { x: 905, y: 454, r: 22, type: 'spring' },
      { x: 848, y: 238, r: 22, type: 'normal' },
      { x: 958, y: 238, r: 22, type: 'normal' },
    ],
  },
];
