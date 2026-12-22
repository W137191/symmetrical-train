# AGENTS.md · 铁底湾项目协作宪法

> 本文件是 `D:/1/铁底湾` 的最高约束。优先级：**AGENTS.md > READM.md > CHANGELOG.md > 代码注释**。
> 任何 AI / 协作者在本目录动手之前，必须完整读完本文件。
> 本项目与同目录的 `D:/1/兵棋` **完全解耦**：不共享代码、不共享命名空间、不共享设定，互不引用。

## 一、项目定位

- 项目：**《铁底湾的回响 · 人机对战》**——把桌上战术级海战兵棋《铁底湾的回响 IV》（Iron Bottom Sound IV）的核心流程改造成**单人可玩的人机对战**。
- 类型：纯前端、单机、**战术级六角格水面夜战兵棋**；双盲同步写指令、同时结算；玩家可执美军或日军，对手由 AI 指挥，AI 有普通 / 困难两档。
- 交付目标：双击 `index.html` 即可在浏览器游玩，**不需要服务器、不需要联网**。
- 题材：1942 年瓜达尔卡纳尔战役的两次夜战——**第二次瓜岛海战（1942.11.15）**与**萨沃岛海战（1942.08.09）**；史实旁白仅作氛围，兵力与初始位置为可玩性做了平衡化。
- 尺度严格对齐原版：**1 格 = 600 码（约 550 米）· 1 回合 = 3 分钟 · 1 算子 = 1 舰**。不得改成航母战役尺度或战略层。
- 复刻范围：双盲同步指令、七阶段同时结算、独立鱼雷算子逐格推进、炮塔分组与射界、三段速度序列、命中部位损伤表、夜战能见度 / 雷达 / 探照灯 / 照明弹；视觉上还复刻**深蓝硬板海图 + 独立岛屿纸片 + 双面方形纸算子**的形制。原版的「裁判作图 + 查表」改为自动结算；掷点使用可复现的 seeded PRNG。

## 二、技术红线（不可违反）

1. 纯静态：**原生 HTML + CSS + 原生 JavaScript（ES2020+）**。
2. **禁止**：构建工具（Vite / Webpack / npm 脚本）、前端框架（React / Vue / Svelte）、外部 CDN、外部字体、外部图标库、外部图片、任何网络请求（`fetch` / `XHR` / `WebSocket` 一律不出现）。
3. 图标一律**内联 SVG**：以路径字符串在 JS 中生成，或直接内联在 HTML 中。海图算子采用原版**双面方形纸算子**形制（浅冷灰纸底 + 左侧阵营色带 + 实心舰船剪影 + 左上舰种缩写 + 右上三段速度 + 整体按航向旋转），剪影由 `js/data.js` 的 `IB.SILHOUETTE` 生成，不得引入外部图片、图标库或原版扫描素材。
4. **不使用 ES Module**（不写 `import` / `export`）。为保证 `file://` 直接打开可用，全部脚本用传统 `<script src="...">` 顺序加载，统一挂在全局命名空间 `window.IB` 下。
5. 海图、算子、鱼雷、照明区、舰影一律用**内联 SVG + DOM** 渲染，不使用 Canvas。
6. 所有**注释、UI 文案、文档**一律简体中文；代码标识符用英文小驼峰；舰名、代号、数字按史实书写。
7. 设计令牌（颜色 / 间距 / 字号 / 描边）集中在 `css/app.css` 的 `:root`，组件内不得散落硬编码颜色；阵营色、状态色一律引用变量。
8. 视觉语言：**冷灰深蓝海图 + 银白细边线 + 细体白标签 + 极简 HUD + 图标优先于文字**；不引用任何游戏 IP，不加圆角卡通化、不加收集类装饰。
9. 每次实质改动都要在 `CHANGELOG.md` 追加条目（版本号 + 日期 + 变更点）。

## 三、目录结构

```
D:/1/铁底湾/
├─ AGENTS.md          本文件，协作宪法
├─ READM.md           项目说明（玩法、规则速览、历史背景、验收）
├─ CHANGELOG.md       变更记录（追加式）
├─ index.html         页面骨架，按依赖顺序引入脚本
├─ css/app.css        全部样式与设计令牌
└─ js/
   ├─ data.js         尺度配置、舰船表、部位损伤表、气象、剧本注册表、史实文本、规则文本
   ├─ hex.js          odd-r 六角格几何、六向航向、相对射界、视线遮挡
   ├─ rules.js        索敌、三段速度、炮塔射界、齐射、部位损伤、鱼雷、胜负（纯计算）
   ├─ game.js         状态机、双盲指令、七阶段同步结算、鱼雷算子、存档、PRNG
   ├─ ai.js           AI 指令规划、目标分配、提前量、困难难度预测
   ├─ ui.js           SVG 海图 / 舰船表 / 指令面板 / 日志 / 弹窗渲染
   └─ main.js         启动、事件绑定、指令派发、照明弹模式、回合执行、本地存档
```

脚本加载顺序固定：`data → hex → rules → game → ai → ui → main`，不得调整。

## 四、命名空间约定

```js
window.IB = window.IB || {};
(function (IB) { /* ... */ })(window.IB);
```

各模块导出：`IB.CONFIG / IB.SILHOUETTE / IB.SILHOUETTE_DEFAULT / IB.CLASS_INFO / IB.FACTIONS / IB.TEMPLATES / IB.HIT_TABLE / IB.PART_ARMOR / IB.PART_NAME / IB.WEATHER / IB.SCENARIOS / IB.SCENARIO / IB.useScenario / IB.scenarioList / IB.BRIEF_HTML / IB.RULES_HTML`、
`IB.hex`（含 `DIR_ANGLE / corners / landOutline`）、`IB.rules`、`IB.game`、`IB.ai`、`IB.ui`（含 `counterView`）。模块之间只通过 `IB.*` 通信；`rules.js` 为纯计算，不得写 `state`（唯一例外是 `landSet()` 惰性缓存 `_landSet`）。`IB.GLYPH` 已于 v1.1.0 删除，不得再引用。

## 五、游戏设计约定

- 地图：16 × 10 六角格，`odd-r`（奇数行右移）偏移坐标，`HEX_R = 32`，`W = √3·R`，`V = 1.5R`；轴向距离用于射程、索敌与照明半径。
- **六向绝对航向**：`0 东 / 1 东北 / 2 西北 / 3 西 / 4 西南 / 5 东南`。`relDir(a,b,heading)` 返回相对舰艏方向（`0` 正前、`1/2` 右舷、`3` 正后、`4/5` 左舷），用于炮塔射界。
- **算子形制（v1.1.0）**：对齐原版双面纸算子。`IB.SILHOUETTE` 按 9 个舰船模板（`SIL_SPEC`）各生成 `side`（侧视水线轮廓）/ `top`（俯视纺锤轮廓）两种实心剪影，统一 viewBox `0 0 60 26`、舰艏朝右；`IB.SILHOUETTE_DEFAULT` 为兜底模板。`IB.hex.DIR_ANGLE = [0,-60,-120,180,120,60]` 是六向航向对应的旋转角，`ui.unitSvg()` **只对算子本体**（底板 / 色带 / 剪影）施加 `rotate()`；舰种 / 速度角标、航向箭头、血条、舰名属于**电子化 HUD，不得随算子旋转**，保证任何航向都水平可读。`IB.ui.counterView`（`'top' | 'side'`）由顶栏 `#btnView` 切换，只影响呈现，**不写入 `state`、不进存档、不影响双盲指令**；`ui.reset()` 不得重置该偏好。
- **板图形制（v1.2.0）**：对齐原版 dark blue 硬板地图。深蓝平涂夜海 + 双层图廓 / 四角刻度 + 行列索引（A–P / 1–10）+ 每格格号（160 个）+ 600 码条形比例尺 + 八角罗盘玫瑰 + 图名条。`IB.hex.corners / landOutline` 把 `state.land` 的六角格边界去掉内部共享边、串成闭合环，绘成**带白色裁切边与投影的独立岛屿纸片**（原版 cut-out island）。原版海面除岛屿外无特殊地形，**禁止加浅滩 / 礁石 / 水深 / 等深线**。所有装饰层必须放进 `pointer-events="none"` 的 `.chart-deco` 分组，否则岛片会挡住陆地格点击；`state.land` / `R.landSet()` / 视线遮挡 / 通行判定不得因绘制改动而变化。
- **鱼雷方向 `torpDir` 是绝对航向 `0..5`，`0` 是合法的「东」**；「不发」必须用 `null` / 空字符串，禁止用 `0` 兼作哨兵值。发射按扇面 `[0, -1, +1, -2, +2]` 生成独立鱼雷算子。
- 一回合**七阶段同步结算**：`A 增援 → B 指令（双盲封存）→ C 鱼雷发射 → D 移动执行 → E 炮击实行 → F 雷击影响 → G 灭火整备`。
- **同时开火**：E 阶段先收集全部 `shots`、算完 `pending`，再统一落账；本回合沉没的舰仍能完成已下达的齐射。
- **鱼雷接触判定**：D 阶段每个子步在「移动前 / 舰移动后 / 雷移动后 / 换位穿越」四种情形各查一次，覆盖迎面相撞、追及与交错而过；命中进入 `state.contacts`，F 阶段统一结算。鱼雷装填计时不得因连续发射被反复重置。
- 舰船表：`hull`（船体耐久格）、`float`（浮力系数）、`armor`（belt/turret/deck/bridge）、`speeds`（三段速度序列）、`turrets`（火力 / 口径 / 射界分组）、`torp`（tubes/ammo/warhead/speed/range/reload）、`radar`、`nightVision`。
- 命中判定：`判定值 = 2D6 + DRM`；`≤ 4` 脱靶，否则 `命中数 = round(火力 × 判定值 / 100)`，单组上限 3。每次命中再掷 `2D6 + 口径修正` 查 `IB.HIT_TABLE`，穿甲阈值与伤害均按口径缩放。
- 胜负：击沉敌方旗舰（由剧本 `targets` 给出）、一方全舰沉没、或到达 `maxTurn` 按 VP 裁定。规则层**不得按剧本 id 分支**，全部从 `state.scenario` 读取。
- 难度：`planFor(state, side, level)` 的 `level` 显式传入；AI 侧用 `state.aiLevel`，玩家点「建议指令」永远传 `'normal'`，避免难度把双方一起变强。困难 AI 的 `+1 炮击 DRM` 由 `rules.gunDRM` 依据 `state.aiSide` / `state.aiLevel` 施加，并在战报 DRM 明细中列出。
- 随机数统一走 `js/game.js` 的 seeded PRNG：`IB.game.rngFor(state)` 取随机源、`IB.game.nextRandom(state)` 推进状态，便于复盘与自测。
- 存档：`IB.game.serialize / restore`，`localStorage` key `ib_ironbottom_human_vs_ai_v1`；`restore` 负责重建 `Set`、`_landSet` 与旧存档缺失字段。

## 六、协作与验收

- 改规则先改 `js/data.js` 的数值表与 `js/rules.js` 的公式，再改 `READM.md` 与 `IB.RULES_HTML` 的规则速览，最后记 `CHANGELOG.md`。**公式改动必须同步规则文本**，禁止文档与实现各写一套数字。
- 新增舰船模板必须同时补齐：`IB.TEMPLATES` 舰船表、`SIL_SPEC` 剪影模板（侧视 / 俯视）、海图算子渲染、左栏 / 右栏小图标、AI 目标偏好、规则速览；`u.sheet` 必须能命中 `IB.SILHOUETTE`，否则会静默回退到默认模板。
- 新增剧本必须同时补齐：`IB.SCENARIOS` 条目、史实旁白、简报、双方 `targets`、至少一局无头自测。
- 验收：浏览器直接打开 `index.html`；控制台零报错；**两个剧本 × 两个阵营 × 两个难度**都能从第 1 回合打到分出胜负；切换剧本 / 阵营 / 难度后状态完全重置；旧存档可读取；AI 阶段不死锁；`torpDir = 0` 仍能以「东」发射；算子在俯视 / 侧视两面都能渲染，`#btnView` 翻面后剪影确实变化且不产生 JS 报错；岛屿纸片不得遮挡陆地格点击（照明弹模式须能在岛格落点）。
- 无头回归用 Node 直接 `eval` 加载 `data/hex/rules/game/ai` 五个非模块脚本（顺序同上），检查几何、建局、存档往返、齐射、整局模拟、雷击接触、部位损伤与不变量（无越界 / 无 NaN / 无死锁）。
