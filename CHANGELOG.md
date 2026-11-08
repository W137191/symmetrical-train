# CHANGELOG

## 2026-11-07 · 新增：游戏内存档/读档（localStorage 持久化）
> 用户要求实现"把一次游玩进度持久化到 localStorage，下次打开能继续"。

- **新增 `src/store/saveLoad.ts`**：集中封装 `saveGame` / `loadGame` / `hasSave` / `readSaveMeta` / `clearSave` / `installAutoSave`。
  - 项目只有两个真实 Zustand 实例（`useGameStore` 主状态、`useDeskStore` 桌子系统；`timeStore` 是同实例门面不另存）。存档分别序列化两 store 的**纯数据字段**（白名单 `GAME_DATA_KEYS` 54 项 + `DESK_DATA_KEYS` 5 项），所有动作函数一律剔除，避免覆盖 store 初始实现。
  - 版本化：`SAVE_KEY='hss-save-v1'`、`SAVE_VERSION=1`；版本不符或解析失败 `loadGame` 返回 false，损坏档由调用方清除。
  - 防软锁：存档时把纯运行时蒙层 `autoSkipMask` 与走神台词 `fantasyText` 置空——二者依赖 UI 计时器，重载后无计时器会卡死 / 显旧。
  - 自动存档：`installAutoSave` 订阅两 store，`started===true` 时防抖 700ms 落盘，保证"下次打开能继续"；未开局（含问卷态/新游戏）不写档，避免把"未开始"状态存下导致续档跳过问卷。
- **启动续档**：`App.tsx` 在 `useEffect` 中 `if (hasSave()) loadGame()`（损坏档 `clearSave()`），随后 `installAutoSave()`；`started` 恢复为真后问卷浮层不再出现，直接续到上次进度。
- **状态栏控件**：`StatusBar.tsx` 新增「保存进度 / 新游戏」按钮 +「上次存档·第 N 天·周 X·自动存档开启」提示与保存闪信；「新游戏」二次确认后 `clearSave()` + `reset()`（同步 `resetDesk()`），回到问卷态。`.status-bar__save` 等样式入 `theme.css`。
- **验证**：`tsc --noEmit`（0 报错）+ `vite build`（95 模块，CSS 73.43 kB / JS 339.60 kB）通过；node 脚本核对 `GAME_DATA_KEYS` 54 项全部命中 `GameState` 接口字段（无遗漏/无函数混入）；dev server HMR 已生效（curl 确认 served 源码含 `installAutoSave` / `loadGame`）。未提交。

## 2026-11-07 · 修复：军训可被「熬过」跳过 + 黑板虚假期末考倒计时 + 自由文字/托管/QTE 若干缺陷
> 玩家实测反馈两处设计错误，并完成一轮代码审查的缺陷修正。

- **一、军训期被「熬过」跳过（玩家实测）**：`actions.ts` 的 `drill-stand`/`drill-goose` 增加 `repeatable: true`，使 180 分钟操练靠「站军姿×4 / 走正步×4」填满；`ActionBar.tsx` 在 `TimeNode.MILITARY_TRAINING` 隐藏「熬过 N 分钟」兜底按钮，逼玩家真站军姿，不再能用学习/等待跳过军训。
- **二、黑板虚假「11 天期末考」（玩家实测）**：`timeline.ts` 的 `examCountdown` 原以 `TERM_END_DAY` 倒计时并写「距离期末考还有」，但第 12 天并无考试（真实考试只有 `day%10===0` 的月考与高三高考）。改为：非高三→「距离下次月考还有」对齐 `monthlyLeft`（第 1 天=9 天，day10 真实月考）；高三→「距离高考还有」对齐 `GAME_OVER_DAY`。移除不再使用的 `TERM_END_DAY` 常量，黑板不再许诺不存在的考试。
- **三、自由文字误吞社交句**：`gameStore.IntentEngine` 原对每个自由输入都跑 `parseDeskCommand`；改为仅在 `mode==='desk'` 时解析书桌命令，社交模式直接走对话，避免「压/藏/掖」等动词把闲聊误判为书桌动作。
- **四、书桌口语「放在抽屉里」无法识别**：`intentEngine.parseDeskCommand` 抽屉正则补充「在」连词与「里/内/中」后缀，兼容口语表达。
- **五、午休被强制传纸条**：`environmentOf` 把 `NOON_BREAK` 从「自习/晚修(quiet)」改归「课余(free)」，午休可正常聊天。
- **六、托管写死「数学 +1」**：`gameStore` 自动托管整段结算改为随机落到一门已开科目，更贴近真实复习分布。
- **七、QTE 计时器依赖脆弱**：`QtePanel` 的 `useEffect` 依赖由 `[qte, onResolve]` 改为 `[qte.activityId, qte.windowMs]`，避免内联 `onResolve` 每次渲染重置计时器导致 QTE 永不超时。
- **八、学科页在军训期可偷学（场景闸门缺失）**：`gameStore.studySubject` 此前只校验事件 / 阶段闸门，从不检查 `timeState.node`，于是军训期点开「学科」页点「学习 / 复习」会直接扣掉军训 180 分钟时段里的 15 分钟并白拿学科熟练度——和此前「熬过」跳军训是同一类旁路漏洞（学科页是并联的、不受时段约束的时间漏斗，玩家感知上像"不耗费时间"地白学）。新增 `schedule.canSelfStudy(node)` 白名单（仅 早读 / 正课 / 自习 / 晚修 / 午休 / 周末 允许自主学习；军训 / 跑操 / 课间 / 眼操 / 升旗 / 就餐 / 熄灯 / 夜聊 一律禁止），`studySubject` 增加 `if (!canSelfStudy(node)) return {}` 权威拦截；`SubjectPanel` 读取当前 node 禁用按钮并提示「军训期间不许偷学 · 先站军姿」/「现在不是学习的时候」。
- **验证**：`tsc --noEmit` 与 `vite build`（94 模块，CSS 72.93 kB / JS 336.68 kB）通过；倒计时算术与军训 180 分钟填充可行性用 node 定点校验通过；dev server 已 HMR 生效（curl 确认 served 源码含 `canSelfStudy` 闸门）。未能跑无头浏览器（本环境无 Chromium/Playwright），建议后续以 CDP 复测军训节点操作栏、黑板文案与学科页按钮禁用。未提交（用户未要求）。
- **未修（已识别，待复测）**：① `gameStore` 跨日结算在 `set` reducer 内调用 `applyBookBatch`（Zustand 下单次执行、批次 id 去重兜底，风险低）；② 拥挤「作业 +20%」HUD 未接入 `doAssignment`（需引入 `computeTactics` 耦合）；③ 打断分支未登记 `usedActionIds`（需结合打断流程浏览器复测）；④ note-pass 三处反馈流冗余（清理）。

## 2026-11-05 · 桌子系统（Desk System）第一阶段 + 整桌规格
> 用户指定开发核心系统「桌子系统」。第一阶段：硬核物理数据结构 + 基础 UI；随后补充「整桌（桌面+桌腿）规格」模型并与抽屉系统衔接。

- **一、底层数据结构（数据驱动）**：新增 `src/store/deskStore.ts` 定义 `DeskItem`（id/name/type/posture/thickness/coordinates/zIndex/isTorn）、`DrawerStack`（底→顶数组）；种子数据 `src/data/desk.ts`（桌面 4 件 + 柜筒 2 件：小说埋底、牛津词典厚 7 压最外层，为第二步遮挡预留）。
- **二、三个核心动作**：`moveDesktopItem`（拖拽即 zIndex=最高+1，修层级 Bug）、`moveToDrawer`（入柜压最外层）、`extractFromDrawer`（force vs 厚度：所需最小力度=厚度；薄物≤3 用力>厚+3 撕裂，成功放回桌面）。
- **三、基础 UI**：`DeskSystemPanel.tsx` —— CSS 方块占位（蓝=竖放教材/白=薄卷子）、指针捕获拖拽（touch-action:none）、入柜按钮、柜筒列表+力度滑块+结果反馈；MainView 新增「书桌」分页签挂载。
- **四、整桌规格模型（尺寸/结构/材质/桌腿衔接）**：`Desk` 类型（`DeskDimensions`/`DeskMaterialSpec`/`DeskLeg`/`DeskStructure`）；`DEFAULT_DESK`=标准钢木课桌（40×60×1.8cm、离地 76cm、四钢腿螺丝衔接、带围板与柜筒、承重 15kg）；纯函数 `deskLoadKg`/`deskStability`/`stabilityGrade`/`JOINT_LABEL`。UI 渲染「桌面规格」卡片（尺寸/材质/桌腿/承载/稳定性），桌面板底色取材质色，按 `drawerBay` 画出「柜筒开口」衔接区（pointer-events:none 不挡拖拽）。
- **五、布局收紧**：应要求压缩桌子面板留白——桌面高度 300→232px、背景格线 38→28px、柜筒内边距/行距/字号收紧。
- **验证**：`tsc --noEmit` 与 `vite build`（85 模块）通过；dev server 在线（http://localhost:5173/）。未提交（用户未要求）。
- **决策**：保留旧 `SpacePanel`/`space.ts` 柜筒视线遮挡系统并存，第二步遮挡判定时再合并进 `DeskItem` 体系；整桌模型与现有 `DeskItem`/`DrawerStack` 协调（承载由桌面物品 thickness 累计、柜筒开口由 `drawerBay` 衔接）。

## 2026-11-06 · 越权访问修复（场景/位置隔离校验）
> 玩家报告 Bug：处于教室场景时，宿舍等其它场景专属功能被错误开放。根因：`SpacePanel` 可自由切 `currentLocationId` 到任意地点、且 `navigateLocation`/`useResource` 与柜筒动作**完全未做时段↔地点授权**；`currentLocationId` 初值 'classroom' 且切节点从不重置，导致"滞留教室却调用宿舍/食堂功能"。

- **一、新增时段↔地点权限表（数据驱动）**：`data/space.ts` 新增 `NODE_LOCATIONS: Record<TimeNode, string[]>`（15 个时段各自允许出现的地点，如 WAKE_UP/LIGHTS_OUT→['dorm']、MORNING_READ/CLASS_*→['classroom']、LUNCH→['canteen','store','hallway']、WEEKEND→全开放），并导出 `allowedLocationsForNode(node)` / `primaryLocationForNode(node)`。
- **二、store 层纵深防御（核心修复）**：
  - `navigateLocation(locId)`：拒绝 `!allowedLocationsForNode(node).includes(locId)` 的切换（绕开 UI 同样不结算）。
  - `useResource(resId)`：顶部加 `currentLocationId` 不在本时段允许集合则 `return {}`。
  - 柜筒 6 个动作（lookIntoDrawer / blindReach / takeDrawerItem / setCoverBook / setOuterItem / discardHolding）：统一加 `if (currentLocationId !== 'classroom') return {}`——柜筒为教室课桌专属，禁止跨场景调用。
  - `advanceTimeOnce` 两分支（当日下一节点 + 跨天）：强制把 `currentLocationId` 重置为 `primaryLocationForNode(entry.node)`，使所在位置严格跟随时段，**杜绝滞留教室调用其它场景**。
- **三、UI 层联动（信息面）**：`SpacePanel` 引入 `allowedLocIds`：导航按钮对不在集合的地点显示 🔒 + 虚线红框并 `disabled`，hover 提示"此时段不可前往"；当前地点资源按钮在越权时显示 🔒 锁定；柜筒区在非教室时整体置灰（`.drawer--locked`）+ "🔒 课桌与柜筒仅在教室可用"提示；`theme.css` 补 `.space__nav-btn--blocked` / `.space__loc-blocked` / `.drawer--locked` / `.drawer__scene-hint`。
- **验证**：`tsc --noEmit` 与 `vite build`（85 模块）均通过；dev server 在线（http://localhost:5173/）。未提交（用户未要求）。

## 2026-11-06 · 书桌系统修复：桌面功能澄清 + 书本朝向切换
> 玩家报两处问题：① 桌子桌面功能不符合预期；② 书本无法调整摆放方向。本次明确桌面定位并补齐朝向交互。

- **一、明确桌面功能（修正"功能不符预期"）**：桌面定位为「摆放与朝向整理台」——拖动归位（抓握即 zIndex 置顶）、书本点『翻』在横向平放/竖向立放间切换并持久保持、点『柜』收入柜筒；朝向为后续"视线遮挡判定"预留。修复"柜筒开口"为假装饰的问题：该开口此前 `pointer-events:none` 纯装饰、暗示可投放却无功能 → 改为**真实可达入口**，点击滚动并高亮下方柜筒区（`desk-drawer--flash` 一次性动画），不再是死 overlay。
- **二、书本朝向切换（核心新增）**：`deskStore` 新增 `setPosture(id, posture)` 与 `togglePosture(id)`（FLAT↔VERTICAL，书本专属）。`DeskSystemPanel` 每件书本加『翻』按钮（右下角，停传播以免触发拖拽），并加『立/平』角标；竖向立放的书用 `writing-mode: vertical-rl` 纵向排标签避免窄方块横向溢出。
- **三、朝向状态持久保持**：`moveToDrawer` 与 `extractFromDrawer` 不再强制归正为 FLAT，改为**保留物品原朝向**——从桌面收进柜筒再抽出后回到原朝向；`moveDesktopItem` 本来就只改坐标+zIndex，翻面后拖动不丢失朝向；柜筒行也显示『立/平』标记印证保持。
- **样式**：`theme.css` 增 `.desk-item--vertical .desk-item__name`（纵向）、`.desk-item__posture`（立/平角标，竖立即配 accent 色）、`.desk-item__flip`（翻按钮）、`.desk-bay--clickable`（可点入口 + hover）、`.desk-drawer--flash`/`@keyframes drawer-flash`、`.desk-drawer__posture`。
- **验证**：`tsc --noEmit` 与 `vite build`（85 模块）通过；dev server 在线（http://localhost:5173/）。未提交（用户未要求）。

## 2026-11-06 · 书桌系统 UI 彻底重写（拟物化 · 2.5D 堆叠 · 柜筒侧剖视 · 老师雷达）
> 玩家批评书桌面板"太像管理后台（表格+参数），失去物理桌面的沉浸感与压迫感"，要求重写 UI/样式、废弃承重/稳定性/材质/重量等数值，仅保留并强化物理堆叠。

- **一、桌面视图 2.5D 拟物重写**：废除网格底色与规格卡片。桌面 `desk-surface` 用多层渐变+径向光做木纹/磨损，`:before` 做前缘厚度唇边、`:after` 画浅划痕，三处内联 SVG 涂鸦（爱心/涂写/小人）点缀；四向 inset 阴影做边缘高光与暗角。
- **二、书本变实体图层（厚度）**：书本不再用方块，改用带厚度的 CSS 卡片——`--depth`（=thickness）驱动 `box-shadow` 落影与 `::after` 书页侧露白；**平放**=封面宽扁、底部露书页；**竖放**=书脊窄高、微倾 4° 靠在右侧金属**书立**上。其它物品（卷子/文具/食物/违禁）也做成材质卡片。
- **三、Z-index 堆叠 + 整组搬运**：拖动某件时，自动识别"压在它上面"的物品（层级更高且中心落在 footprint 内），`liftDesktopGroup` 把整组抬到最上层并保持组内上下顺序；拖动时 base 与 followers 同步平移（`moveDesktopItem(id,x,y,bump=false)` 仅移坐标不改层级）。实现"拖动某一层带动上面的东西一起移动"。
- **四、朝向切换不再用按钮**：废除"立/平"角标与文字按钮；**双击书本**翻面（平放⇄立放），悬停才显形一个 `⇄` 小钮，不破坏沉浸。朝向状态持久（仅改 posture，坐标与 z 不动）。
- **五、柜筒侧剖视（废除列表）**：`pod__box` 画成长条扁平空心盒子（前壁低、盒口暗示开口、`column-reverse` 让最深处沉底、最外层在最上）；每层高度=`thickness×7px` 直观表现厚度；牛津(厚7)压在小说(厚2)上方，肉眼可见"小说被压在下面"。**点击最上层直接抽出**；**点击被压住的下层**→ 提示「上面压着《牛津词典》，你需要先搬开。」；新增**【盲摸】**按钮，盒子变黑并随机弹出触觉文字描述（`BLIND_REACH_TEXTS`）。
- **六、老师视角雷达（核心压迫感）**：`DeskSystemPanel` 接入主 store 的 `teacherPos`（与"第一人称遮挡"同源）。右上角雷达显示 `讲台/后门/巡视中`；当老师在**后门/背后**（`BEHIND`）→ 面板框红 + 视口边缘泛红 `.teacher-danger` 脉冲 + 警告「老师在靠近，请注意你的动作幅度。」（仅书桌分页挂载，符合"在桌前才紧张"的语境）。
- **七、废弃无用数值**：移除规格卡片与 `deskLoadKg`/`deskStability`/`stabilityGrade`/`JOINT_LABEL` 及 `ITEM_DENSITY`/`JOINT_STABILITY` 常量（材质/重量/承载/稳定性全部不展示）；`DEFAULT_DESK` 仅保留 `hasDrawer`/`drawerBay` 用于定位桌面"柜筒口"凹陷。
- **样式**：`theme.css` 桌面段全量重写（`.desk-surface`/`.desk-doodle`/`.desk-item*`/`.desk-bookend`/`.desk-hole`/`.radar*`/`.teacher-danger`/`.pod*` 等），删除旧 `.desk-board`/`.desk-drawer`/`.desk-bay`/`.desk-spec`。`drawer-flash`→`pod-flash`。
- **验证**：`tsc --noEmit` 与 `vite build`（85 模块）通过；dev server 在线（http://localhost:5173/）。未提交（用户未要求）。

## 2026-11-06 · UI 收敛：分页签 + QTE 全局浮层 + 状态栏压缩
> 玩家反馈"UI 太乱了"——根因是 `MainView` 把 10 个面板纵向全堆在一屏，且课间触发 QTE 时活动中心与课间面板各渲染一份（重复）。本次重构只动布局，不动玩法数值。

- **一、主视图分页签（收敛信息面）**：`MainView.tsx` 改为"顶部常驻当前场景锚点 + 草稿纸风格分页签 + 单面板内容区"。标签页：概览 / 行动 / 社交 / 班委 / 空间 / 托管 / 学科 / 作业 / 课桌，一次只渲染一个面板；【概览】展示文字事件流（`LogPanel`）。新增 `.tabs` / `.tab` / `.tab--on` / `.tab-body` 样式（选中态红笔下划线）。
- **二、QTE 收敛为全局浮层**：从 `ActivityCenter` 与 `RecessPanel` 移除各自的 `QtePanel` 渲染，改在 `App.tsx` 统一渲染（`s.qte` 置真即显示，z-index 85 的 `.qte-overlay`）。修掉课间重复 QTE，并保证玩家切到任意标签页时隐蔽 QTE 都可见、可点。
- **三、状态栏压缩**：`StatusBar.tsx` 把 4 条基础属性 + 3 条身体限制器合成一行自适应网格（`.status-bar__stats` 改 `repeat(auto-fit, minmax(96px,1fr))`）；学业 / 操行 / 人物卡三行合并成一行信息带（`.status-bar__info`，可换行）。状态栏由 8 行降到约 4 行。
- **验证**：`tsc --noEmit` 与 `vite build`（82 模块）均通过；开发服务器运行中（http://localhost:5173/）。

## 2026-11-06 · 课间 10 分钟互动系统（限时行动点博弈）
> 玩家要求废除"点击跳过课间"，把每个课间（10 分钟常规课间 / 15 分钟大课间 / 5 分钟眼保健操）做成限时行动点博弈：勾选行动组合、点【执行】结算时间扣减 / 属性变化 / 突发事件。

- **一、课间倒计时面板（UI）**：新增 `RecessPanel.tsx` —— 全屏模态，顶部大号剩余分钟倒计时；行动池按三类（生理急救 / 社交情报 / 学习卷王）分组、可勾选多项的 Checkbox 组合；底部显示"已选 N 项 · 约 X′"与【执行】/【上课了】；时间不足的选项自动置灰（"时间不够，这会儿做不了"）。
- **二、行动池（耗时与收益，`data/recess.ts` 的 `RECESS_ACTIONS`，数据驱动）**：
  - 生理急救：【冲刺去厕所】3-5′（去→消除憋尿隐患；不去→下节课憋尿 DeBuff）、【去水房接水】3′（恢复专注）、【趴桌补觉】10′（微量体力）。
  - 社交情报：【和前后桌闲聊】5′（降压力，但有 `FALSE_INTEL_CHANCE` 假情报）、【跨班找死党】8-10′（高体力消耗，`CROSS_*` 摸到零食 / 跨班情报）、【传纸条 / 对答案】3′。
  - 学习卷王：【去办公室问问题】8′（`OFFICE_DETAIN_CHANCE` 被老师留下→迟到）、【找课代表提前看作业】5′、【疯狂补作业】10′。
- **三、核心冲突与突发事件（结算时掷骰）**：① 老师拖堂（`recessOverrun`，进入常规课间 / 大课间 30% 概率被上一节课拖掉 3 分钟，倒计时直接变少）；② 课代表发卷子（`PAPER_DIST_CHANCE` 每次执行有概率白耗 2 分钟）；③ 班主任后窗巡视（本次选了"闲聊"才有 `PATROL_CATCH_CHANCE` 被抓，吃掉整个课间、扣班级纪律）。
- **四、极限统筹（QTE 联动）**：去厕所 + 接水 把课间用满（剩余 ≤2′）→ 预备铃响 → 触发【狂奔 QTE】（`recess-sprint`，反应窗口随体力缩短 `sprintWindowMs`）；狂奔失败 → `lateNextClass` 迟到 DeBuff。若剩余时间不够上厕所且没去 → 憋尿危机预警。
- **五、眼保健操（5 分钟，三选一）**：`EYE_EXERCISE_ACTIONS` —— A【闭眼认真做】微量恢复；B【睁眼偷偷写作业】走隐蔽 QTE（`eye-cheat`，成功推进作业、被抓扣纪律）；C【趁机趴下闭目养神】恢复最多，但 `risk` 概率被巡课点名批评（扣纪律）。
- **六、DeBuff 结算时机**：憋尿 / 迟到只在"进入下一节上课节点"时结算（`advanceTimeOnce` 的 `isTeachingNode` 分支，专注减半 / 压力上升），避免跨存读档重复结算；结算后清除标记。
- **七、日程接入**：`TimeNode` 增 `RECESS` / `EYE_EXERCISE`；`NODE_DURATION` 增 RECESS:10 / EYE_EXERCISE:5、大课间 `MORNING_RUN` 由 20→15；`injectActivities` 在早读后 / 午休后注入 RECESS，大课间后注入 EYE_EXERCISE。`ActionBar` 在课间 / 眼保健操节点让位提示，交给面板接管。
- **八、复用与解耦**：隐蔽 QTE 抽成共享组件 `QtePanel.tsx`（活动中心查寝 / 课间狂奔 / 眼保健操偷写三处复用）；`resolveQte` 新增 `recess-sprint` / `eye-cheat` 分支。托管（Auto-Pilot）跳过课间（不调用 `runRecess`，直接推进），不受影响。`GameState` 增 `recessActive` / `recessLog` / `recessToileted` / `pendingToilet` / `lateNextClass` / `recessDebuffLog` 与 `runRecess` / `endRecess` / `runEyeExercise`。
- **验证**：`tsc --noEmit` 通过、`vite build` 通过（82 模块）；esbuild + node 冒烟测试 17/17 全过（行动池扣时 / 超支拒绝 / 狂奔 QTE 触发与失败迟到 / 憋尿 DeBuff 结算 / 眼保健操 B 偷写 QTE / C 被点名扣纪律）。

## 2026-11-06 · 第一人称视角遮挡与空间几何（柜筒视线博弈）
> 玩家精准修正"老师站在讲台就能看到柜筒"的错误设定：柜筒开口朝玩家，正常坐姿看不见内部；安全度由【教师站位】与【低头/盲摸】动作联动判定。

- **一、柜筒开口朝向与第一人称视角**：`DeskState` 增 `drawerView`；新增 `DrawerItem`（柜筒内部平铺叠放物品，小说/手机标 `contraband`）。点【低头看柜筒】弯腰低头，切换为第一人称视角（`SpacePanel` 内 `.drawer__view` 深色面板），展示柜筒内部与可【取出】的物品；正常坐姿看不到内部。
- **二、教师站位与视线判定（核心博弈）**：新增全局 `TeacherPosition`（PODIUM 讲台 / BEHIND 身后 / AWAY 不在教室）与 `teacherPos` 状态；`data/space.ts` 的 `rollTeacherPosition(node)` 在每次进入时段演化站位（课堂多在前方/巡视，非课堂多不在教室；早读亦视为受监督时段）。
  - 讲台（PODIUM）：看不到柜筒内部；但【低头】动作幅度大，90% 触发"那个谁，低着头在桌子底下干嘛呢？把头抬起来！"；若手里正拿违禁品被点名 → 人赃并获。
  - 身后（BEHIND）：顺着肩膀往下看，最外层藏手机/小说或正低头看违禁品 → 人赃并获（`DESK_CAUGHT_EVENT` 阻塞事件，扣诚信/教师信任/加压）。
  - 不在教室（AWAY）：随便看、随便摸。
  - 课堂上每次低头/盲摸动作瞬间，有概率"老师刚好巡视到你身后"（重掷为 BEHIND），制造"悄悄走到你背后"的紧张。
- **三、上课寻物：盲摸 vs 低头**：【盲摸】坐姿正常手伸进柜筒，前方看不出异常（低效、易出声被听见），后方暴露违禁品仍被抓；【低头看】精准定位但必须判定站位，巡视时=找死。
- **四、桌面掩体与后方视野**：`DeskState` 增 `coverBook`（用《牛津高阶词典》堵最外层 → 后方隐蔽度 +80%，只看得到书背）、`outerItem`（强行把手机/小说塞最外面 → 背后一瞥即见）；`seenFromBehind()` 统一判定。
- 新增 `setCoverBook` / `setOuterItem` / `takeDrawerItem` / `closeDrawerView` / `discardHolding` / `lookIntoDrawer` / `blindReach`。`EventOverlay.kind` 增 `'warn'`。验证：`tsc` + `vite build`(79 模块) 通过；esbuild+node 冒烟 25/25 全过（遮挡/站位演化/低头各站位结局/盲摸/被抓/掩体）。

## 2026-11-06 · 书桌系统补全：桌面常用物品 + 战术判定层（隐蔽度/拥挤/暴露）
> 玩家指出"桌面交互功能没有完全实装，桌面是个空壳"。复核发现拖拽/双击翻面/拖入柜筒开口的渲染与 API 绑定在上一轮拟物化重写中已落地；真正缺失的是：① 用户列举的常用桌面物品（笔袋/水杯/小说）未全部上桌；② 物理与战术判定函数（书墙掩体/杂物压叠/空间拥挤/老师暴露）与对应 UI 反馈尚未实现。

- **一、补全桌面常用物品**：`data/desk.ts` 的 `INITIAL_DESKTOP` 由 4 件扩到 7 件——新增【笔袋 SUPPLIES】、【水杯 FOOD】、【小说 CONTRABAND】，连同原有的数学(竖)/物理卷/英语本/电子表，构成"正在上的课本+文具+水杯+违禁品"的完整桌面。故意把【电子表】压在【小说】之上（z 更高且重叠），开局即演示"杂物压叠"隐藏效果。
- **二、尺寸表单一来源**：把组件内重复的 `SIZE` 尺寸表上提到 `data/desk.ts` 的 `ITEM_SIZE`/`sizeOf`，渲染与判定共用同一套尺寸（避免两套数据漂移）。
- **三、战术判定纯函数（核心新增）**：`data/desk.ts` 新增 `computeTactics(items, teacherPos)` 与 `DeskTactics` 接口，覆盖用户要求的四类判定：
  - **书墙掩体**：检测竖向 BOOK 在四条边（front 顶/y<25、back 底/y>75、left x<22、right x>78）成墙（≥2 本）；老师视线来向（讲台→front、后门→back、巡视中→side）与墙边一致即触发 **+30% 隐蔽度** Buff。
  - **杂物压叠**：违禁品被更高层物品压住 → 判定为"已藏好"（讲台看不见）；每件藏好的违禁品 **+18%** 隐蔽度（最多算 2 件）。开局电子表压着小说即命中。
  - **空间拥挤惩罚**：按物品 footprint 面积之和 / 桌面参考面积（×可玩性系数 8）算占用率；>0.5 即拥挤 → **写字空间压缩、作业耗时 +20%**（HUD 提示），且桌面有"杯"时触发 **手肘碰倒水杯** 事件。
  - **老师暴露判定**：讲台(PODIUM)只看得见**顶层**违禁品（暴露件会被抓，藏好的安全）；后门(BEHIND)贴脸 → 桌面上**所有**违禁品都危险；巡视中(AWAY)看顶层。结果实时给出 `caughtNow` 列表。
- **四、战术 HUD 与事件 UI**：`DeskSystemPanel` 接入 `computeTactics`，在桌面与柜筒之间新增 `.desk-hud`——隐蔽度条（绿/黄/红）、拥挤度条、状态标签（书墙掩体 / 已藏好 / 顶层暴露会被抓 / 太挤作业+20% / 碰倒水杯）；拥挤转拥挤那刻弹一次 `.desk-cup-toast` 提示。`theme.css` 补全套 HUD / toast 样式。
- **验证**：`tsc --noEmit` 与 `vite build`（85 模块，CSS 49.1 kB）均通过；dev server 在线（http://localhost:5173/）。未提交（用户未要求）。
- **说明**：拥挤惩罚中的"作业 +20%"目前仅由 HUD 提示，尚未反向接入作业计时器（`doAssignment` 的 `BLOCK_EFF`）；`computeTactics` 已导出，作业系统可直接消费 `tactics.isCrowded` 做二次结算。

## 2026-11-06 · 开学时间线底层重构（军训 / 发书日 / 分批发放 / 新生熟练度）
> 玩家指出"系统时间线和初始数值完全脱离真实开学场景"：开局全科【融会贯通】、开学即上课、抽屉开局满载、练习册与卷子提前出现。本次按真实高一开学流程重做底层。

- **一、学科初始熟练度锁定最低级（废除满级）**：`subjects.ts` 把 9 科初始掌握度从 62-72 降到新生区间，并按科目分配 3 种起始标签——【一片空白】生物/政治（高中才开）、【略有耳闻】语数英历（初中沾边、高中全新）、【一知半解】物化地（勉强看懂第一章）。`MASTERY_TIERS` 由 5 级扩为 **6 级**（新增"略有耳闻"），`tierOf` 阈值重划（12/28/46/68/90）。熟练度只能靠上课 / 学习 / 复习 / 考试缓慢爬升。`bookWearOf(k,t,lastStudiedDay)` 新增第三参：`lastStudiedDay<=0`（从未触碰）恒返回 `new`，刚发的书绝不提前出现卷边 / 红笔批注。
- **二、开学前 5 天强制【军训期】**：`types.ts` 新增 `TimeNode.MILITARY_TRAINING` / `DORM_CHAT`；`schedule.ts` 新增 `MILITARY_TRAINING_DAYS=5`、`BOOK_DISTRIBUTION_DAY=6` 与 `getDaySchedule(grade,classType,weekday,day)` 第 4 参按天分支——第 1-5 天走军训日程（起床→上午操练→午餐→午休→下午操练→宿舍夜聊→熄灯），**无正课 / 无作业 / 无晚练**；第 6 天发书日走正式课表。补 `NODE_DURATION`（操练 180′ / 夜聊 60′）、`NODE_LABEL` / `NODE_ENTRY_TEXT`、`space.ts` 的 `NODE_LOCATIONS`（操场 / 宿舍）。`gameStore` 的 3 处 `getDaySchedule` 调用全部传入 `day`；开局 `INITIAL_SPACE` 落点改为宿舍、`teacherPos` 改为 AWAY。
- **三、军训行为与社交爆发期**：`ActionOption` 扩展 `ecology`（凝聚力）/ `heatRisk`（中暑概率）/ `bumpRelation`（同学好感）。`NODE_ACTIONS` 新增【站军姿】【走正步】（体力 -18/-22、疲劳高、中暑 32%/45%、凝聚力 +4/+6）、【借口打水摸鱼】、【跟隔壁班拉歌】；宿舍夜聊【听卧谈会八卦】【认个死党】【蒙头就睡】。`applyActionEffects` 统一结算凝聚力、随机 NPC 好感（≥5 才注入一条八卦，避免刷屏）、中暑掷骰 → `HEATSTROKE_EVENT` 阻塞事件（含"打报告缓一缓 / 咬牙站完"两选项）。`applyAction` 让阻塞事件优先于浮层文字事件。`pickRoutineAction` 补两节点默认动作，托管军训期不再空转。
- **四、发书日 + 分批次下发（重写物品发放队列）**：`data/desk.ts` 的 `INITIAL_DESKTOP` **收回为 4 件私人物品**（笔袋/水杯/小说/电子表，保留"电子表压小说"的杂物压叠演示）、`INITIAL_DRAWER` **清空**——发书前桌面没有教科书、柜筒空空如也。新增 `BOOK_BATCHES` + `getBookBatch(day)`：① 第 6 天【发书日】9 门必修教科书（语数英政史地物化生）+ 9 本薄作业本，此时**无练习册**；② 第 20 天（第 3-4 周）学校统一征订的《配套导学案》/ 同步练习（**不含品牌教辅**）；③ 第 36 天（第 5-6 周）各科单元测试卷合集。`deskStore` 新增 `applyBookBatch`（桌面/柜筒双投放、按物品 id 与批次 id 双重去重、自动重算 zIndex、新书压在最外层）与 `resetDesk()`。`gameStore` 在跨日推进时调用发放，并在第 6 天**强制触发** `BOOK_DISTRIBUTION_EVENT`（课代表推车砸书、油墨味、抽屉合不上）；`reset` 同步复位桌子系统。
- **五、时间线一致性收尾**：三个发放日常量集中在 `schedule.ts` 供桌子系统与作业池共用；`assignments.ts` 拆出 EARLY/LATE 作业池——前两周只有课本例题 / 基础作业本，第 3-4 周起才出现统一征订的《导学案》/ 配套练习，第 5-6 周起复习任务改为"重做单元测试卷"（品牌教辅后来改为**自购专属**，见下一条）。`space.ts` 的旧柜筒初始内容移除《五三》与数学卷子，`INITIAL_SPACE.desk.books` 12→2。`GAME_OVER_DAY` 30→45、`gradeFromDay` 重新分段（12/24/36），否则第 36 天发放会落在毕业之后永远触发不到。
- **六、UI 标签适配**：`StatusBar` 新增开学阶段 chip（军训期第 N 天 / 发书日 / 开学前两周 / 发教辅·第3-4周 / 发单元卷·第5-6周），"学科均势"随新熟练度自动落到【一片空白】~【一知半解】；`SubjectPanel` 摘要加"新生起步"、书本标签显示**【崭新 · 油墨未干】**；`NpcDeskPanel` 开学初期不再出现"翻烂了/红笔批注"；`theme.css` 补 `.subj__tier-badge--heard` / `.subj__wear-label--new` / `.status-bar__phase`，并给 `.pod__box` 加 `max-height:300px` 滚动上限以承载分批发放后的 30+ 层。
- **验证**：`tsc --noEmit` 与 `vite build`（85 模块，CSS 49.43 kB / JS 279.05 kB）通过；esbuild + node 冒烟 **41/41 全过**（9 科起始标签 / 书本崭新 / 军训期无正课作业晚练 / 3 批发放内容与时间点 / 作业池不提前出教辅 / 实际推进 45 天三批全部发放、柜筒逐批递增、发书事件强制触发 / 毕业日仍为高三）。未提交（用户未要求）。

## 2026-11-06 · 时间 UI 重构：拟物化、多维度的动态时间压迫系统
> 玩家指出「时间 UI 太像网页后台的纯文本，没有高中的压迫感」。废除顶部干瘪的日期/时钟文字与旧 `.timebar`，改为挂钟 + 黑板倒计时 + 手撕周历 + 行动流逝特效 + 剩余时间进度条五件套。

- **一、数据层先行**：新增 `src/data/timeline.ts`，集中所有文案与数值——`TERM_END_DAY`（高一上 12 / 高一下 24 / 高二 36 / 高三 = `GAME_OVER_DAY` 45）、月考周期 10 与临近阈值 2、`examCountdown(day, grade)`、`weekTitle` / `buildWeekCells`（军训 / 发书 / 发教辅 / 发卷子 / 月考 / 周末标记）、`NODE_PERIOD_NAME`（如「下午第七节课」）、`NODE_END_NAME`（下课 / 下晚修 / 收操 / 查寝 / 熄灯，避免所有时段都写「下课」）、时钟换算函数。组件只消费数据。
- **二、微观时钟**：`ClassroomClock` 用纯 CSS 画出教室挂钟（渐变表盘 + 木/金属边框 + 玻璃高光 + 12 根刻度 + 12/3/6/9 数字 + 时针/分针/红秒针 + 中心轴）；秒针 `clock-second` 60s 匀速走动，旁边配厚重电子表读数（冒号每秒闪烁）。**关键修正**：`gameStore` 的 `applyAction` / `doAssignment` 只扣 `timeLeft`、不回写 `clock`，因此挂钟读数由 `displayClock(起始时刻, 节点, timeLeft)` 反推「已消耗分钟」得到，覆盖所有扣时入口，无需改 store 接口。红色粉笔便签显示「当前：下午第七节课」「距离下课还有 X 分钟」。
- **三、黑板死亡宣告**：`BlackboardCountdown` 置于主视图顶部，深绿黑板 + 木框 + 粉笔灰纹理 + 粉笔字；高一高二「距离期末考还有 X 天」，高三「距离高考还有 X 天」并 `blackboard--urgent`（加粗变红 + `chalk-pulse` 呼吸）；距月考 ≤2 天时叠加 `blackboard__circle` 红粉笔圈注与手写批注「今天月考 / 月考只剩 N 天」。
- **四、行动流逝特效**：新增 `useTimeFlow()`（挂在 `App`），监听 `timeState.timeLeft` 在**同一天、同一时段、同一起始时刻**内减少，判定为一次耗时行动——不拦点击、不改 action 签名，自动覆盖行为 / 作业 / 课间 / 空间 / 学习等所有扣时入口。触发后 950ms 内：中央 `TimeFlowOverlay` 沙漏遮罩（「时间正在流逝……」+ `−N 分钟` + `起止时刻`）、挂钟 `clock-face--spin`（秒针加速到 0.18s/圈、时分针 0.9s 追针）、电子表按 20 帧插值跳字。`pointer-events:none` 不阻挡操作。
- **五、剩余时间进度条**：`TimeProgressBar` 置于底部操作栏上方，晚修节点以 `EVENING_TOTAL - pool.clock` 为权威、其余用 `timeLeft / NODE_DURATION`；标出 20% 警戒线，低于 20% 切 `time-progress--danger`（红条闪烁 + 「⚠ 即将下课」）。
- **六、手撕周历**：`WeekCalendar` 默认一行「开学第一周 / 第 N 周 · 第 N 天 · 周X」，点「撕开周历」展开 7 张撕角纸片；军训日蓝、发书/发教辅/发卷子日黄、周末绿、月考日红圈、今天红框 + 图钉，过去日期置灰，未开学/毕业后淡出。取代旧纯文字日期。
- **七、接线与兼容**：`StatusBar` 接收 `flow` prop 渲染挂钟与周历，保留年级/开学阶段 chip 与属性条；`MainView` 顶部挂黑板；`App` 统一持有 `flow` 并挂载进度条与全局遮罩。`main.tsx` 增加 `import.meta.env.DEV` 条件下把 store 挂到 `window.__GAME_STORE__` 的调试钩子（Vite HMR 的 `?t=` 会让外部 `import()` 拿到另一个实例；生产构建剔除）。`src/vite-env.d.ts` 原本已存在，无需新增。
- **验证**：`tsc --noEmit` + `vite build`（87 模块，CSS 61.09 kB / JS 290.59 kB）通过；数据层冒烟 **30/30**（大考/月考倒计时、周历标记、时段称谓、时钟反推）；无头 Chrome + CDP 真实页面验证 **27/27**（表盘 12 刻度三针、黑板文案、周历 7 纸片、行动触发遮罩/快转/跳字/进度条缩减、低于 20% 红闪、高三高考红色态与月考红圈、零运行时异常）；全周期 SSR **420 步 / 44 次跨天 / 45 天** 逐个渲染 7 个时间 UI 组件无异常。未提交（用户未要求）。

## 2026-11-06 · 排查「玩一天后闪退」+ 修正班委任命时间线
> 玩家反馈「玩到一天后就闪退」。诊断为**环境问题而非游戏代码崩溃**：进入本轮时 `http://localhost:5173/` 返回 502、`netstat` 显示 5173 无监听 —— Vite dev server 进程已被回收，页面刷新 / HMR 时拿不到模块，表现为白屏似「闪退」。已重启恢复（HTTP 200）。

- **一、三重验证排除代码崩溃**：① esbuild + node SSR 冒烟：跑完整校历 **420 步 / 44 次跨天 / 45 天毕业**，每一步逐个 `renderToString` 全部 18 个组件（含 `SpacePanel`、`DeskSystemPanel`、`AssignmentPanel`），零异常；② 无头 Chrome + CDP 真实加载页面，逐步 `advanceNode` 跨天 1→2→3，`window.onerror` / `unhandledrejection` / CDP `Runtime.exceptionThrown` 全为空；③ 同一浏览器模拟玩家**点击行为按钮**玩满 2 天 34 步（含中暑事件、浮层事件、班委事件），零运行时错误、零 HTTP ≥400 资源、页面始终存活。结论：`advanceTimeOnce` 跨天链路、`getDaySchedule` 按天分支、`applyBookBatch`、`pendingEvent` 与各面板渲染均无崩溃点。
- **二、根因与规避**：dev server 由 AI 会话的后台任务启动，会话结束 / 上下文压缩后进程被回收（上一轮也曾两次出现 502 并靠重启恢复）。**建议玩家在自己的 VSCode 终端里执行 `npm run dev` 常驻**，不要依赖 AI 后台任务；进程掉线时已打开的 SPA 状态仍在内存中，**先别刷新页面**，重启服务后继续即可。
- **三、顺带修掉诊断中发现的真实设定 bug**：`data/committee.ts` 的 `COMMITTEE.ASSIGN_DAY` 原为 **2**，导致「班委任命邀请」在军训期第 2 天就弹出（诊断日志可见 `day 2: committee-assign`），与"前 5 天只有军训 / 还没正式编班"冲突。改为引用共享时间线常量 `BOOK_DISTRIBUTION_DAY`（第 6 天发书日正式开课），避免开学阶段调整后再次漂移。冒烟验证：day 1-5 全无阻塞事件，day 6 才出现 `book-distribution` 与 `committee-assign`。
- **验证**：`tsc --noEmit`、`vite build`（85 模块，CSS 51.38 kB / JS 282.56 kB）通过；dev server HTTP 200；诊断用的临时脚本与浏览器配置目录已清理。未提交（用户未要求）。

## 2026-11-06 · 修正发放边界：《五三》《必刷题》只能自购，学校绝不统一发
> 玩家纠正上一轮发书队列的设定错误：「《五三》这类都是你自己去买的」。品牌教辅属于学生自愿到书店花钱购买，**不属于课代表收资料费统一征订下发**的资料。本次把「学校统一征订」与「自购教辅」拆成两条完全独立的数据/逻辑链路。

- **一、发放队列去品牌化**：`data/desk.ts` 的 `BATCH_2`（第 20 天）移除《五三》《必刷题》，改为《配套导学案》+ 各科同步练习（物品名显式标注"（学校征订）"）；标题改为「第一单元讲完了 · 发统一征订资料」，叙述里写明"班里有人已经自己买了《五三》摆在桌上，那不在这一摞里"。`BOOK_BATCHES` 三批共 39 件物品里**不再有任何一个品牌教辅**。
- **二、新增自购目录（数据驱动）**：`PurchasableBook` + `SELF_BOUGHT_BOOKS`（5 本：《五年高考三年模拟》数学/物理 28 元、《必刷题》英语/化学 22 元、《高中英语词汇手册》12 元），每本带 `price` / `thickness` / `taskName` / `workMinutes` / `desc`；`findPurchasableBook(id)` 供 store 查询。初始现金 50 元，买不起第二本厚砖头是刻意的经济取舍。
- **三、实装自购渠道（现金 → 柜筒）**：`gameStore` 新增 `buyWorkbook(id): boolean`——校验时间（军训期 `day <= MILITARY_TRAINING_DAYS` 封闭在校，出不了校门）、现金、重复购买后扣款，记一条 `ActionLogEntry`，再调用 `deskStore.addPurchasedBook(book)`；`deskStore` 新增 `purchasedBooks: string[]` 记录，把书以 `BOOK/FLAT` 压到**柜筒最外层**（开口处），并按 id 去重防重复塞书；`resetDesk()` 与 `reset()` 同步清空自购记录。
- **四、作业池以「已购买」为前提**：`generateAssignments(day, cash, subjects?, ownedWorkbooks = [])` 增第 4 参，删除会凭空生成《五三》的固定 `SELF_POOL`，改由 `SELF_BOUGHT_BOOKS.filter(b => ownedWorkbooks.includes(b.id))` 动态生成自发刷题任务；`enterEvening` 传入 `useDeskStore.getState().purchasedBooks`。自购任务**不受 `WORKBOOK_DAY` 限制**（自己买的书当晚就能刷），但军训期仍被屏蔽；没买过则无论第几天都不出现品牌教辅任务，只可能是整理笔记/抄单词。
- **五、书桌 UI 增加「校门口书店 · 自购教辅」面板**：`DeskSystemPanel.tsx` 新增 `onBuy` 与 `canBuy`（军训期禁用提示）、`buyMsg` 反馈，展示零花钱余额、5 本书价格/书店叙述/已购状态，明确写出"课代表发的是学校统一征订的《配套导学案》和同步练习；《五三》《必刷题》只能自己掏钱买"；买成功后让柜筒闪烁并滚动定位，让"书确实塞进桌斗"可见。`theme.css` 补 `.bookshop*` 全套样式（深色 HUD 面板 + 价格 chip + 已购置灰 + 反馈条）。
- **验证**：`tsc --noEmit` 与 `vite build`（85 模块，CSS 51.38 kB / JS 282.54 kB）通过；esbuild + node 冒烟 **50/50 全过**（发放队列 39 件无品牌教辅 / 自购目录 / 军训期买不了且不扣钱 / 第 6 天购买扣现金 50→22 且书压柜筒最外层 / 重复与余额不足不扣钱 / 未购买时 80 次作业生成零泄漏 / 买后必出《五三》压轴 / 军训期强制传自购记录也不冒出 / `enterEvening` 读到已购 / reset 清空 / 三批发放柜筒 15→26→35 递增）；dev server 在线（http://localhost:5173/，HTTP 200）。未提交（用户未要求）。

## 2026-11-06 · 修复「连洗两次脸」：Event Dispatcher 去重 + 行动唯一性 + 原子结算
> 玩家报严重重复执行 Bug：06:40 同一分钟连续输出两条一模一样的洗漱日志，且玩家只应该洗一次脸。排查结论：项目里没有 `ActionPanel` / `executeAction`，等价实现是 `ActionBar.applyAction`；`useEffect` 全项目 8 处均只做定时器 / 键盘监听 / 滚动，**没有任何一处自动执行行动**。真正根因是按钮无锁 + Store 层无唯一性约束 + 日志时间戳用了「本次耗时」而非「累计已消耗」+ 日志没有独立 ID。

- **一、日志分发器（Store 层兜底去重）**：`types.ts` 的 `ActionLogEntry` 增加 `id: string`，新增 `ActionLogDraft = Omit<ActionLogEntry,'id'>`；`gameStore` 新增纯函数 `appendLogs(log, drafts)` 统一发号（`log-${++logSeq}`），并在推入前比对数组**最后一条**的 `day + clock + text`，完全一致则直接拦截；所有 `actionLog` 写入点（约 14 处）改走该函数，新增统一入口 `addLog(draft)`。`LogPanel` 列表 key 由 `${day}-${clock}-${i}` 改为 `e.id`，根治 UI 重复。
- **二、时间戳反推修正**：新增 `clockAfter(ts, newLeft) = addMinutes(ts.clock, NODE_DURATION[node] - newLeft)`。旧实现 `addMinutes(ts0.clock, dur)` 把同一时段内连续两次行动都记成 06:40，既造成视觉上的"同一分钟两条"、又让去重失效；现在按累计消耗推进，`applyAction` / `studySubject` / 时间不足分支全部改用该函数。
- **三、原子结算 + 行动唯一性**：`applyAction` 严格 `① 判定 → ② 扣时 → ③ 结算属性 → ④ 推入一条日志 → ⑤ 登记已用行动`，全部在**同一个 `set` 回调**里完成。守卫扩为 `pendingEvent || eventOverlay || qte || graduated`，再加 `usedActionIds.includes(opt.id)` 硬闸（`repeatable` 兜底行动豁免）；新增 `GameState.usedActionIds: string[]`，在初始状态 / `reset` 清空，并由 `advanceTimeOnce` 的两个分支（同日换节点、跨天换日）自动清空，保证唯一性按节点计、不跨节点累积。托管 `runRoutine` 走 `applyActionEffects` 纯函数，不受影响。
- **四、洗脸交互与阶段化按钮**：`actions.ts` 的 `wash.duration` 10 → **5 分钟**；`ActionOption` 增加 `stage?: number` / `repeatable?: boolean`。起床时段改为两阶段——阶段 0【洗漱】【再躺会儿】，用过任一行动后按钮**刷新为阶段 1**【去操场】【去食堂】【直接去教室】，【洗脸】彻底消失。新增 `WAIT_OUT_ACTION`（「撑到铃响」，`duration` 由操作栏按 `timeLeft` 动态填入），避免「每个行动本时段只一次」把还有剩余时间的时段卡死。
- **五、前端防连点**：`ActionBar.tsx` 重写唯一派发口 `fire()`——`useRef` 同步锁（同一帧第二次点击当场丢弃）+ `disabled` 立即置灰 + **2 秒定时解锁** + `preventDefault/stopPropagation`；阻塞事件 / 浮层 / QTE / 毕业期间按钮全禁用；按 `usedActionIds` 过滤已用行动并按 stage 计算可见按钮；定时器只在 `useEffect(..., [])` 卸载清理，重渲染不重复执行。`resolveEvent` 也走同一派发口。CSS 补 `.btn--wait` / `.btn--lock` / `.action-bar__note`。`index.html` 加内联 SVG favicon，消除浏览器 `/favicon.ico` 404 噪声。
- **验证**：`tsc --noEmit` 与 `vite build`（87 模块，CSS 61.37 kB / JS 292.31 kB）通过；esbuild + node 定点冒烟 **36/36**（扣 5 分钟 / 体力同 set 结算 / 只 1 条日志 / 时间戳 +5 / 浮层守卫与 usedActionIds 双重拦截 / addLog 连续重复拦截 / ID 全唯一 / 阶段刷新无【洗漱】 / 跨节点清空 / 兜底推进 / reset）；无头 Chrome + CDP **真实 DOM 连点 3 次**验证 **19/19**（只扣 5 分钟、只 1 条洗漱日志、按钮立即置灰、2 秒后解锁、阶段 1 按钮刷新、绕过 UI 直灌 `applyAction` 也被拦、零 JS 异常、零 404）；全程点击式通关回归 **7/7**（1466 步 / 525 次常规行动 / 208 次兜底推进 / 走到第 45 天，无卡死、无相邻重复日志、日志 ID 全程唯一）。未提交（用户未要求）。

## 2026-11-06 · 学科熟练度阶段演进：分班继承 / 成长曲线 / 分班换书
> 玩家指出严重逻辑 Bug：「分班时（如高一下或高二），玩家的熟练度绝不可能是『一片空白』」。根因是上一条开学重构留下的「一律锁定最低级」指令被错误地套用到了整个生命周期。本次废除一刀切清零，实装阶段化成长曲线与状态继承，并同步更新书本物品池。

- **一、废除「一律锁定最低级」的作用域错误**：`buildInitialSubjects()` 的新生下限（一片空白 / 略有耳闻 / 一知半解）**严格收窄为「高一新生开局一次 + `reset()`」**，不再在任何分班 / 升年级 / 跨天路径上重新套用。`AGENTS.md` 已修订该条约定并标注 ⚠️，避免后续 AI 再按旧指令把熟练度打回起点。
- **二、`SubjectProgress` 四阶段成长曲线（数据层 `src/data/subjects.ts`）**：`SubjectData` 新增 `effort`（累计有效投入）；`types.ts` 新增 `ProgressStage` / `SubjectProgress`。`PROGRESS_RULES` 定义 `freshman`(×1.0) / `core` 语数英(×1.15，遗忘 ×0.85) / `selected` 选科主攻(×1.6) / `maintained` 合格考维持(**`gainMultiplier=0` 冻结增长**、`decayMultiplier=0.35` 放缓遗忘)。`applyStudy(mode, day, progress?)` 按倍率增益并累加 `effort`，`decaySubject` / `scanSubjects` 按 `decayMultiplier` 衰减。`ActionOption.classSubjects` 给早读 / 认真听讲 / 自主刷题 / 做卷子 / 晚修刷题 / 偷偷背单词 / 周末补课标注科目，走神 / 作弊 / 摸鱼**不计投入**，保证「上课刷题足够才涨得快」是玩家行为的真实结果而非脚本硬编码。
- **三、阶段里程碑与分班继承**：`schedule.ts` 新增 `HIGH_ONE_SECOND_START_DAY=13`、`TRACK_ASSIGN_DAY=25`；跨日 `scanSubjects` 后按里程碑调 `applyMasteryFloor()` 幂等托底（高一下 `FRESHMAN_TERM_FLOOR=14` 起不再有【一片空白】，分班日 `TRACKING_FLOOR=28` 托底【一知半解】）。`inheritSubjectsAtTracking(subjects, track, day)` 是唯一继承入口：**从当前熟练度做增量，绝不调用 `buildInitialSubjects`、绝不回退**；语数英按 `effort` 用渐近目标（`CORE_TARGET=82` + `STRONG_SUBJECT_BONUS=6`）推到【渐入佳境】甚至【融会贯通】，选科科目继承基础并给一次性衔接增益（`SELECTED_TARGET=68`），非选科只托底不加成并切 `maintained`。`GameState` 新增 `subjectProgress` / `trackingDone`（保证继承幂等），`studySubject` / `doAssignment` 均读当前阶段曲线。
- **四、书本物品池随分班更新**：`deskStore.clearFreshmanBooks()` 按 id 前缀清走高一旧书（`tb-`/`nb-`/`da-`/`tp-`），**保留私人物品与自购教辅**；`buildAdvancedBookBatch(track, reviewBySubject, day)` 发全新进阶教材——桌面【语数英选择性必修】，柜筒【选科选择性必修】+《一轮复习资料》+ 真题卷 + 合格考纲要，厚度明显大于高一薄必修（历史类时柜筒从「几本薄薄的必修」变成「几本厚重的专攻资料」）。`reviewStateOf()` 按高一结束时的真实掌握度推导 `DeskItem.review`，`withReview()` 写入书页状态；`getBookBatch(day, track, reviewBySubject)` 在分班后返回进阶卷而非高一单元卷。`DeskSystemPanel` 加桌面折角角标 `.desk-item__dogear`、柜筒「折角 / 空白」标签与 `.pod__review-legend` 图例。
- **五、UI 阶段标签与时间线标记**：`SubjectPanel` 读 `subjectProgress` 渲染 9 科阶段徽章，维持科按钮改「翻两页（合格考）」并显示维持说明，分班后提示写明「熟练度绝不回退到新生起点」；`StatusBar` 增加「高一下 · 底子已铺开」「选科分班」「历史类 / 物理类 · 一轮复习」阶段；`timeline.ts` 的 `DayMarker` 增加 `tracking`，周历圈出高一下与选科分班日；`theme.css` 补 `.subj__stage*` / `.subj__maintained-note` / `.desk-item--dogeared|blank` / `.pod__slab-review*` / `.calendar__page--tracking`。
- **六、修复两个连带隐藏 Bug**：
  - `resolveEvent` 此前把本地副本以 `profile` 键返回，而状态字段叫 `playerProfile` → **选科结果从未真正写入状态**；改为 `playerProfile: profile`，`trackingDone` 幂等随之生效。
  - 上一轮 Event Dispatcher 给 `fire()` 加的 `blocked` 守卫含 `pendingEvent`，导致**阻塞事件自身的选项按钮点了没反应**（玩家无法选科 / 处理任何事件）。改为 `fire(run, duringEvent=false)`：事件按钮传 `duringEvent=true`，gate 只查 `locked || graduated`；常规行动仍走 `blocked`。`AGENTS.md` 已写入该约定。
- **验证**：`npx tsc --noEmit` 与 `npx vite build`（87 模块，CSS 62.98 kB / JS 299.01 kB）通过；esbuild + node 定点冒烟 **81/81**（继承只增不减、语数英层级、选科加速、维持科目学习后不涨、高一下后无【一片空白】、`reset` 回到 freshman、`reviewStateOf` 一致等）；45 天全程点击式通关回归 **14/14**（1466 步 / 525 次常规行动 / 208 次兜底推进 / 64 次事件结算 / 分班于第 25 天 / 书斗换成进阶教材 / 日志 ID 全程唯一 / 无相邻重复日志）；无头 Chrome + CDP 真实页面 **24/24**（点击「历史类（文）」→ `playerProfile.track` 落库 → 9 个阶段徽章 → 桌面选择性必修与折角 → 柜筒一轮复习资料、合格考纲要、折角 / 空白标签 → 零 JS 异常）。未提交（用户未要求）。

## 2026-11-06 · 时间状态机全面升级：动作驱动 / 阶段结算 / 托管快进 / 强制打断
> 玩家要求引入类似《太吾绘卷》的「动作驱动、阶段结算、托管快进、强制打断」机制。项目里原本没有独立 `TimeStore`（时间逻辑散在 `gameStore.advanceTimeOnce` / `applyAction` / `runRoutine`），本次新建时间引擎数据层与 TimeStore 门面并重接全部推进入口。

- **一、绝对的动作驱动（废除一键跳）**：新增 `src/data/timeEngine.ts`（纯数据 + 纯函数）与 `src/store/timeStore.ts`（时间域门面，**刻意复用同一个 Zustand 实例**，避免 Vite HMR `?t=` 双实例导致 setState 不驱动 UI）。对外的 `advanceTime(actionId, duration)` 只从 `NODE_ACTIONS` 取行动定义并按 `duration` 扣分钟；时间不会自然流逝。`WAIT_OUT_ACTION` 由「撑到铃响（一次坐完剩余时间）」改为**「熬过 N 分钟」（上限 10 分钟、可重复）**；`RoutinePanel` 移除「开始今天 / 跳到晚修结束 / 快进到周末」三个一键跳按钮，只保留【⏩ 托管当前时段】。底层 `startDay` / `skipTo*` 保留供兼容，但 UI 不再暴露。
- **二、阶段结算面板（Stage Settlement）**：`withStageGate()` 包在 `advanceTimeOnce` 外层，离开核心节点（早读 / 上午五节课 / 下午课 / 晚修 / 熄灯 / 自习 / 操练 / 夜聊 / 周末）时**冻结时间**——`timeState` 仍是旧节点 `timeLeft=0`，下一阶段的完整补丁存进 `pendingStagePatch`；玩家点【确认】由 `confirmStageSettlement()` 才一次性应用。这样所有 12 个推进入口（行为 / 作业 / 课间 / 眼操 / 活动 / 托管 / QTE）自动受闸门约束，不必逐个改。`StageSettlementPanel` 为半透明 Modal，列出本段耗时、精力/体力/疲劳/压力净变化、完成事项、突发事件与下一阶段；`makeNodeEntry` 在闸门期间改推「结算已弹出」提示，确认后补真正的入场日志。
- **三、托管与快进（Auto-Skip）**：`autoSkipPhase()` 只对 `AUTO_SKIP_NODES`（无聊的课 / 自习 / 升旗 / 午休 / 熄灯 / 周末）开放，按 **80%** 结算基础收益（`scaleStatGains` 压缩有利收益、消耗不减免，`focus +6→+5`、`fatigue -8→-6`，知识点只 +1）。文案池含「你趴在桌上发了一整节课的呆，老师的声音像白噪音。」。`rollAutoSkipInterrupt()` 命中重大事件时**时间只跑一半立刻暂停**并弹 QTE（`resolveQte` 新增 `auto-skip-*` 分支，成败都不替玩家把剩下的时间快进掉），绝不吞事件。托管触发灰色遮罩 `⏩ 时间飞逝...`（`AutoSkipOverlay`，1.2 秒由 UI 定时器收起，store 不持有计时器）与挂钟持续快转（`.clock-face--fast`）。
- **四、强制打断与时间锁（Interrupt）**：长耗时行动（≥20 分钟）后台掷骰，`INTERRUPT_EVENTS` 含班主任停笔 / 后门查岗 / 老师点名 / 疲劳走神 / 食堂插队。命中则时间停在 `elapsedRatio` 处，生成 `interruptEvent`（全屏 `InterruptModal`，不可点外部关闭）与 `interruptedTask`（完成度停滞、`resumePenalty` 让下次多做「找回手感」分钟数）。跨节点后过期任务由 `confirmStageSettlement` 清理，避免永久挂死任务。
- **五、生理状态对时间的恶性修正**：`Physiology` 新增 `hunger`（饱腹度）/ `bladder`（尿意），吃饭 / 接水 / 上厕所 / 上课 / 操练 / 跨天都会演化。`fatigue > 70` → 学习行动 `duration ×1.3`（20→26，`studySubject` 同步）、走神打断概率 0.35；`hunger < 20` → 智力行动收益 ×0.5（时间流速不变）、不再累计有效投入；`bladder ≥ 60` 且课间没去厕所 → 专注判定 ×0.5、被点名概率 +0.3。结算面板按真实生理值生成「由于没吃早饭，第四节课你饿得头晕」等突发叙述，操作栏常驻 Debuff 提示行。
- **六、接线与守卫**：`applyAction` 仍严格「判定 → 扣时 → 结算 → 一条日志 → 登记已用行动」在**一个 `set`** 内原子完成，守卫扩为 `pendingEvent / eventOverlay / qte / interruptEvent / stageGate / stageSettlement / autoSkipMask / graduated`；`ActionBar` 常规按钮改走 `timeActions.advanceTime`，事件选项按钮仍保留 `duringEvent=true`（否则阻塞事件点不动，上次踩过的坑）。`runRoutine` 遇 `stageGate` / `interruptEvent` 强制暂停；`reset()` 清空全部新编排态并恢复 hunger/bladder 基线。
- **验证**：`tsc --noEmit` 与 `vite build`（92 模块，CSS 69.49 kB / JS 318.81 kB）通过；esbuild + node 定点冒烟 **79/79**（动作驱动、确认前不推进、结算锁冻结 `advanceNode`、Debuff 数值、打断/找回手感、托管 80%、QTE 拦截、废除一键跳、reset）；45 天全程点击式通关回归 **973 步 / 478 常规行动 / 495 兜底熬 / 252 次结算确认 / 走到第 45 天**，无卡死、日志 ID 唯一、无相邻重复日志；无头 Chrome + CDP 真实 DOM 点击 **40/40**（结算面板内容、确认后才换节点、灰色遮罩与 `⏩ 时间飞逝`、挂钟快转 class、打断 Modal、Debuff 提示、界面无一键跳按钮、零 JS 异常）。未提交（用户未要求）。

## 2026-11-07 · 自由文字互动与意图解析系统（IntentEngine）
> 玩家指出「互动系统全是死板的固定按钮，完全没有实装最核心的【自由文字互动与意图解析系统】」。复核发现项目已有一套 `dialogue.ts` + `NpcDialoguePanel`（5 个意图标签 / 简单润色 / MBTI×压力×好感模板池），但**没有** Zustand `IntentEngine`、没有邀约 / 道歉、没有信任 / 张力、没有环境限制与传纸条 QTE、没有书桌自然语言动作。本次**保留并复用既有模板池**，在其上补齐完整链路，不推倒重来。

- **一、React 常驻 Input 组件**：新增 `src/components/FreeInput.tsx`（导出 `FreeInput` / 别名 `Input`），同时嵌入【社交】`NpcPanel` 与【书桌】`DeskSystemPanel` 底部。文本框支持自由输入（「借我抄下数学作业」「你昨晚去哪了」「别烦我，我想静静」「给死党一包辣条」）、7 个快捷意图按钮、社交模式的 NPC 对象选择、书桌模式的 4 个动作速记、识别意图实时提示、反馈流（一条输入 = 一条反馈，`key` 用 store 发的独立 id）。`useRef` 同步锁防连点重复派发；Enter 发送 / Shift+Enter 换行。
- **二、润色（填入输入框待确认发送）**：`dialogue.ts` 的 `polishText(text, intent?)` 升级为「高中语境连贯表达」——6 条 `POLISH_SCRIPTS` 把干瘪 / 粗俗输入改写成同座口吻（借作业 → 「那个……作业借我对一眼呗，就最后两道，我改几个字再交，别让老师看出来。」），未命中则净化刺眼词 + 按意图补称谓 / 语气；新增 `polishResult()` 返回 `changed`。**润色只填回输入框，不直接发送**，UI 显示「✓ 已润色 · 确认后发送」。`NpcDialoguePanel` 同步升级为 7 标签 + 新润色回执 + 三维氛围，并改走同一引擎。
- **三、底层意图解析引擎**：新增 `src/data/intentEngine.ts`（纯逻辑层，不读不写 store）。`runIntentEngine(ctx)` 按【环境 → 离谱输入 → 隐藏压力 → 关心破防 → 借作业关系分支 → 道歉降温 → MBTI×意图×语气模板兜底 → 张力修正】交叉判定，输入为 `npc / bond / node / text / intent / channel`。具体分支：铁哥们（好感≥55 & 信任≥50 & 张力<40）借作业直接给「死党白了你一眼，把卷子推给你：『改几个字啊，别被老师看出来了。』」；高张力（≥55）借作业被嘲讽「你历史考那么高，还能被数学难倒？」；隐藏压力≥75 搭话暴躁「别理我，烦着呢。」；【关心】+ 高压 + 信任≥35 触发卸下防备 / 倾诉家庭矛盾，好感 **+18**、信任 +10、张力 −6、压力 −8。
- **四、三维隐藏关系**：`types.ts` 新增 `NpcBond { affection / trust / tension }`、`FreeInputEntry`、`PendingNote`，`DialogueIntent` 补 `invite` / `apologize`，`DialogueEntry` 补 `channel: 'voice' | 'note'`。**决策：`affection` 的真相仍是 `playerRelations`**（兼容 `befriend` / 事件奖励等旧入口），`npcBonds` 额外承载 trust / tension，`currentBond()` 读取时合并，绝不出现两套好感分叉。UI 只用 `bondMood()` 给主观氛围，绝展示数值。
- **五、环境限制与传纸条隐蔽 QTE**：`environmentOf(node)` 定义正课（长文本阈值 18 字）/ 自习晚修（28 字）/ 课余三档。正课 / 晚修输入长篇大论 → 强制拦截「现在是上课，你只能传纸条。」，冻结并弹 `note-pass` QTE（`QtePanel` 支持可选 `buttonLabel`，此处显示【按住纸条】）；`pendingNote` 暂存内容，**确认前 NPC 收不到话**。QTE 成功 → 以 `channel='note'` 重跑引擎并原子结算，对话记忆标记纸条；失败 → 纸条被截获、纪律 −6、压力 +8、张力 +10。`.qte-overlay` z-index 85→**110**，确保压过托管遮罩 / 打断 / 结算面板。
- **六、书桌自由动作联动**：`intentEngine.ts` 的 `parseDeskCommand()` 解析「把小说藏在词典下面 / 塞到词典背后 / 收进柜筒 / 立起来 / 拿出来」，按物品名 + `aliases` 匹配真实物品；动词命中但物品不存在返回 `missing`，避免「把心事藏在心里」被误判成动作。`deskStore` 新增 `hideUnder(targetId, coverId)`：目标 / 掩体若还在柜筒先按厚度安全抽出，再把目标移到掩体坐标、重排整桌 zIndex，使 `computeTactics()` 把它算进 `hiddenContraband`，并返回「你悄悄把《无人生还》塞到词典背后，完美挡住了老师的视线。」。种子桌面新增厚词典（`dictionary`，别名「牛津高阶」），小说加别名「无人生还」。
- **七、Zustand `IntentEngine`**：`gameStore` 新增 `IntentEngine(raw, chosen, npcId, mode)` 作为**唯一派发口**（书桌动作 / 社交交叉判定 / 上课拦截的副作用都在这里一次性结算），`submitFreeInput()` 为 UI 薄封装，旧 `talkToNpc()` 委托给它避免两套判定分叉。新增 `npcBonds` / `freeInputTarget` / `freeInputLog` / `pendingNote` 状态与 `setFreeInputTarget()`；阶段结算 / QTE / 阻塞事件 / 打断 / 毕业期间一律不结算自由输入。`resolveQte()` 增 `note-pass` 分支；`reset()` 清空全部新字段并重建 6 个 NPC 的三维关系。
- **八、样式**：`theme.css` 追加 `.fi*` 便签纸质感（撕边胶带 + 横线纸 + 4 档环境徽章 + 语气色左边线 + 润色回执），沿草稿纸基调，无外部字体 / 图标库。
- **验证**：`tsc --noEmit` 与 `vite build`（94 模块，CSS 72.93 kB / JS 336.12 kB）通过；esbuild + node 定点冒烟 **80/80**（7 类意图、润色、铁哥们 / 高张力 / 高压力 / 关心破防、环境与传纸条、书桌命令解析、hideUnder 层级与隐蔽度、三维关系结算、QTE 成败、reset 与守卫）；无头 Chrome + CDP **真实输入 / 点击 45/45**（社交与书桌两个常驻输入框、7 个标签、润色填入未发送、发送后反馈流、自然语言藏小说触发 HUD「已藏好」、上课长文本弹出【按住纸条】并送达、对话弹窗 7 标签、零 JS 异常）。dev server HTTP 200。未提交（用户未要求）。
- **决策 / 勿回退**：① `src/data/intentEngine.ts` 是纯函数层，阈值与文案禁止写死在组件里；② 所有自由文字的状态变更必须经 `gameStore.IntentEngine`，UI 不得自行改 `npcBonds` / `playerRelations`；③ `affection` 只认 `playerRelations`，`npcBonds` 只用来存 trust / tension；④ 上课拦截只在 `channel==='voice'` 生效，纸条通道必须绕过；⑤ 书桌动作解析必须匹配到真实物品才执行，否则回落为普通对话。

## 2026-11-05 · 交互与沉浸感大重构（自由对话 + 浮层事件 + 活动时间窗）
> 玩家反馈"退化成了点击按钮加数值的放置游戏"，本次把交互内核从"按钮直扣数值"改为"文字感知 + 事件感"。第四项（真实/幻想双轨 UI 滤镜 `gameMode`）按用户后续指令取消，未实现；原有走神幻想滤镜保留。

- **一、NPC 互动：从"搭话按钮"升级为【自由文本 + 意图识别】**
  - 取消 `NpcPanel` 里直接 +8 好感的【搭话】按钮（store 的 `befriend` 仅保留签名以不破坏接口契约 §7，UI 不再调用）。点任意 NPC 改为打开【对话子界面】。
  - `types.ts`：`Npc` 增 `dialogue: DialogueEntry[]`（动态对话记忆，保留最近 12 条）；新增 `DialogueIntent`（关心/试探/求助/调侃/挑衅/随口）、`DialogueEntry`（含 tone 态度与文本，绝不暴露数值）。
  - 新增 `src/data/dialogue.ts`（数据驱动）：`INTENT_KEYWORDS` 关键词识别 + 快捷标签覆盖、`isAbsurd` 离谱输入判定、`polishText` 润色（净化口语 / 补称谓 / 补问句）、`mbtiPersona` 把 MBTI 映射为 4 类人格（外倾/内倾 × 情感/思考）、`REPLY_POOL` 人格×意图×语气模板池、`disposition` 用玩家好感 + NPC 压力算接话意愿、`generateNpcReply` 动态生成回复并结算好感/压力。离谱输入会被拒绝、阴阳怪气或无视；高压 + 挑衅会让 NPC 压力上升；试探具体科目时 NPC 会接上该科目且绝不露数字。
  - 新增 `NpcDialoguePanel.tsx`：自由输入框（Enter 发送 / Shift+Enter 换行）+ 5 枚意图快捷标签 + 【润色】+【发送】+ 动态对话记录（按语气配色）+ 只给主观描述的【当前气氛】（`moodLabel`，不含数值）。`gameStore` 新增 `dialogueNpcId` / `openDialogue` / `closeDialogue` / `talkToNpc`，并把对话写进 `actionLog` 文字事件流。
- **二、空间行动：增加"事件感"与随机性**
  - `types.ts` 新增 `EventOverlay` / `SpaceEventSettlement`。`gameStore` 新增 `eventOverlay` 与 `dismissEventOverlay`：`useResource` 改为**只弹浮层、不结算**，玩家点【继续】后才应用数值并标记"今日已用"，制造"读完才知道找到没有"的事件感。
  - `data/space.ts` 新增 `SPACE_EVENT_POOL`（13 个资源点各配"达成 / 落空"两条现场叙述，含玩家举例的课桌顶层【查找】："摸到了一手灰……在死党的英语书下面抽出了它，上面还沾着半块薯片渣"）、`TYPE_FALLBACK` 兜底池、`buildSpaceEvent` 随机抽取 + 判定书山雪崩 + 决定结算效果（找不到则不给收益）。
  - `data/actions.ts` 新增 `ACTION_EVENTS`（含玩家举例的【默读】："班主任从后门悄悄靠近，你立刻调动面部肌肉，开始无声地快速念经。班主任满意地走开了"）、`TIME_SHORT_EVENT`、`buildActionEvent`；`applyAction` 现在每次行为弹出浮层文字事件（若推进时段立刻触发阻塞事件，浮层让位）。
  - 新增 `FloatingEvent.tsx` 全屏浮层（Esc / Enter / 点击遮罩关闭）；`SpacePanel` 按钮文案由"翻找"改为【查找】，并提示"结果要等看完才算数"。
- **三、活动中心的时间轴联动**
  - `ActivityDef` 增 `allowedNodes: TimeNode[]` 与 `lockedHint`（不可用时的具体提示），8 项活动逐一配置；新增 `isActivityAvailable(a, node)` 供 store 与 UI 共用。
  - `ActivityCenter` 读取 `timeState.node` / `label`：不在时段的按钮置灰（虚线 + 删除线）并显示提示，如"现在在上课，去小卖部会被抓"；`runActivity` 在 store 层也做防御性校验，绕过 UI 同样不结算。
- **样式**：`theme.css` 新增对话弹窗 `.dlg*`、浮层事件 `.evov*`、活动锁定 `.activity__*--locked` / `.activity__locked-hint`、`.btn--primary`、`.npc__hint` / `.space__loc-hint`；沿用草稿纸米黄底 + 红笔批改，无二次元 / 高饱和滤镜。
- **验证**：`tsc --noEmit` 通过、`npm run build` 通过（79 模块）；esbuild + node 冒烟测试 48 项全过（意图识别 / 润色 / 离谱判定 / MBTI 差异 / 找到与找不到随机性 / 雪崩 / 活动时间窗 / store 延迟结算时序 / 重置清理）。

## 2026-10-31 · 学习进度 UI 重构：标签化 + 书本磨损 + 情报战
- **废除所有百分比进度条**：学科掌握度改为 5 级主观标签（【一片空白】/【一知半解】/【渐入佳境】/【融会贯通】/【登峰造极】，见 `subjects.ts` 的 `MASTERY_TIERS`/`tierOf`），知识点与答题模板各显示一枚标签徽章（按层级配色，绝不显示数字）。
- **书本磨损物理反馈**：`bookWearOf(k,t)` 由（知识点+模板）均值推算磨损度 全新➔书页卷边➔布满笔记与红笔批注➔快被翻烂了；新增 `BookIcon.tsx`（内联 SVG，按磨损度变化外观 + 蒙尘灰点叠层）。`dustOf(lastStudiedDay, day)`：一个月（30 天）没碰即蒙尘，提示"遗忘曲线正在起作用"。
- **生锈文字提示**：`rustText(subject, idleDays)` 替代旧 decayFeedback，按 7/14/30 天阈值给出"公式眼熟但想不起变形规则（提示：知识点正在生锈）"等文字（无数字）；`SubjectPanel` 复习按钮改名为【擦拭生锈（复习）】。
- **情报战 · 课桌观察（NPC 隐藏学业）**：`Npc` 增 `hiddenMastery`/`lastStudied`/`deskNote`（玩家不可见数值）；`INITIAL_NPC_NETWORK` 程序化生成（学霸圈高且书翻烂、摸鱼党有科目完全没学且蒙尘）；`tickNpcForgetting(net, day)` 新增隐藏熟练度每日演化（长期不碰缓慢生锈、偶尔偷偷进步、与 remedial 联动）。新增 `NpcDeskPanel.tsx`：点"观察课桌"拉近视图，按科目显示书本图标 + 推断文字（"像新的一样连名字都没写（推断：他英语完全没学）"等）+ deskNote 氛围线索 + "打听：X复习到哪了？"脚本化情报回复（绝不透露数字）。
- **月考"照妖镜"**：`exam.ts` `runExam` 现接收 `subjects`，`examSubjectMastery` 按考场压力 + 生锈惩罚（背诵科雪崩更狠）重新折算每科实战掌握度，`examSubjectComments` 挑最低且低于"渐入佳境"的科目用标签生成老师狠批语（"你这地理背得不行啊，模板熟练度连【一知半解】都没到！"），追加到月考事件 desc。
- `StatusBar` 学科均掌握改为"学科均势【标签】"；`SubjectPanel` 全面重排为标签 + 书本图标 + 生锈文案。`npm run build` 通过（76 模块，TS 严格模式无报错）；冒烟测试覆盖：5 级标签阈值、磨损度、灰尘阈值、生锈无数字、考场折算、NPC 隐藏生成（苏晓数学<24 且蒙尘、陈默全科≥60）、tick 演化不崩。

## 2026-10-31 · 时间预算系统（Time Budget）落地
- 重构交互内核：把"无时间成本的点击面板"改为"硬核时间管理"——每个时段有总分钟数预算（`data/schedule.ts` 新增 `NODE_DURATION`：早读 20 / 一节课 40 / 午休 40 / 晚修三节合计 170 等），全局 `timeState.timeLeft` 记录当前时段剩余分钟。
- `types.ts`：`TimeState` 增 `timeLeft`；`ActionOption` 增 `duration`（行为耗分钟）/ `flavor`（沉浸叙述）/ `fantasy`（走神标记）；新增 `ActionLogEntry`（带时间戳的文字事件流条目）。
- `data/actions.ts`：所有行为选项绑定 `duration` 与 `flavor`；新增 `FANTASY_LINES`（中二幻想台词池）。
- `gameStore`：重写 `applyAction`——点击先按 `duration` 扣 `timeLeft`、推入 `actionLog`（时间戳叙述）并结算属性；`timeLeft` 归零则强制推进到下一节点（`advanceTimeOnce` 重置新时段预算）；若 `duration > timeLeft` 推"时间不够了，你只能匆忙写个选择题。"警告并强制结束时段。`advanceNode` / `studySubject`（学/复习扣 15 分钟）同样推"进入时段"系统行与事件流，`reset` 清空 `actionLog`/`fantasyText`。
- 新增 `addMinutes(hhmm, mins)` 推算事件流时间戳（跨午夜回绕）。
- UI：新增 `LogPanel.tsx`（文字事件流面板，按 kind 上色：action/fantasy/warn/system，最新在前）；`StatusBar` 顶部加收缩"时间预算条"（剩余/总量，≤25% 变红）；`MainView` 挂载 `LogPanel` 与 `FantasyOverlay`，走神时盖"幻想滤镜"+ 中二台词（约 1.7s 自动清除）；`theme.css` 增时间条 / 日志 / 幻想滤镜样式。
- 晚修时段预算条以作业池 `EVENING_TOTAL - pool.clock` 为权威（与作业冲刺系统对齐）。
- `npm run build` 通过（74 模块，TS 严格模式无报错）；冒烟测试覆盖：时段预算初始化、早读 20 分钟两动作耗尽强制推进、时间不够警告、走神幻想触发、晚修 170、studySubject 扣时与事件流、reset 清空。

## 2026-10-31 · 遗忘曲线系统（Memory Decay）
- 新增 `data/subjects.ts`（数据驱动）：9 门科目定义（logic/rote/mixed 分类与各自 knowledgeDecay/templateDecay）、初始掌握度、`DECAY_GRACE=7`（宽限期）、`decaySubject`/`scanSubjects`（宽限后乘性衰减，每日跨天全局扫描）、`subjectTier`（含积灰阈值）、`decayFeedback`（7/14/30 天滞后惩罚文案）、`STUDY_GAIN`/`REVIEW_GAIN`（复习比首学快约 50%）、`applyStudy`/`markStudied`/`mostDecayedSubject`/`subjectMasteryAvg`/`buildInitialSubjects`/`SUBJECT_NAMES`。
- `types.ts` 增 `SubjectData`（subject/category/knowledge/template/lastStudiedDay/decayRate/knowledgeDecay）；`Npc` 增 `remedial`/`slacked`；`GameState` 增 `subjects` 与 `studySubject`。
- `gameStore`：跨天 `advanceTimeOnce` 集成 `scanSubjects`（每科衰减）+ `tickNpcForgetting`（NPC 遗忘）+ 月考传入 `subjectMasteryAvg`（avgMastery 折入总分，使遗忘真正拖累成绩）；新增 `studySubject`（学习/复习回写 lastStudiedDay、提升掌握度，每日每科限一次）；`doAssignment` 写/复习作业回写对应真实科目掌握度；`enterEvening` 将最生锈科目设为复习任务目标。
- `exam.ts`：`runExam` 增第 5 参 `avgMastery`，按 (avgMastery-60)×0.9 折入总分（核心压力源）。
- `npcs.ts`：`tickNpcForgetting`（每日小概率让 NPC 摆烂遗忘某科→补救，生成克制八卦）。
- 新增 `SubjectPanel.tsx`（学科掌握度面板：双维度条/层级/积灰/滞后文案/学习·复习按钮，均掌握与生锈数提示）；`StatusBar` 加学科均掌握与生锈警示；`NpcPanel` 显示 remedial 观察提示；`MainView` 挂载 `SubjectPanel`。
- `npm run build` 通过（72 模块，TS 严格模式无报错）；冒烟测试覆盖：科目初始化、衰减 7/14/30 区间数值、知识点(逻辑)慢忘对照、学习/复习增益与回写、跨天衰减集成、月考折分、最生锈科目选取、NPC 遗忘触发。

## 2026-10-31 · 作业处理与任务分配系统（晚修专项）
- 新增 `types`：`AssignmentTask`（subject/type/name/total/done/deadline/status）、`AssignmentType`(forced|self|review)、`AssignmentStatus`(pending|done|copied|slacked|skipped)、`AssignmentEvent`/`AssignmentEventOption`、`AssignmentPool`（active/generatedDay/clock/block/deathline/tasks/event/stuckTaskId/mastery/lastSettlement）；`GameState` 新增 `assignmentPool` 与 4 个动作（enterEvening / doAssignment / resolveAssignmentEvent / settleEvening）。
- 新增 `data/assignments.ts`（数据驱动）：晚修三节精力切片 `BLOCK_EFF=[1.0,0.8,0.5]` 与疲劳倍率 `BLOCK_FATIGUE_MULT=[1.0,1.2,1.5]`、`EVENING_TOTAL=170`、`blockOf(clock)`；`generateAssignments(day,cash)` 产出 3-4 条强制作业 + 条件自发(五三/必刷题) + 复习任务（对抗遗忘）；`STUCK_EVENT`(死磕+20min 60%成功或 stress+15) / `COPY_CAUGHT_EVENT`(抄作业被发现) / `MEETING_EVENT`(班主任约谈)；`gradeAssignmentSummary` 下一天批改结算（应激/缺交约谈/表扬）。
- 核心博弈实装：`doAssignment` 按节次效率折算进度，硬科 35% 概率触发卡题事件（死磕/跳过）；抄作业 `COPY_DETECT=0.3` 隐蔽判定（被发现则交还手动处置，并扣最佳关系 NPC 好感 + 注入八卦）；糊弄学 `slack`（只写解+公式、半对）；剩余 ≤30min 且强制未完 → `deathline` 狂暴警告。
- `gameStore` 跨天结算集成：次日早读后调用 `gradeAssignmentSummary`，依据强制完成度施加 stress/focus/teacherTrust 增减、缺交触发 `MEETING_EVENT`、记录 `lastSettlement`（供 UI 反馈）；晚修为独立手动子游戏，不复用全局 `pendingEvent`，避免与白天事件冲突。
- 新增 `AssignmentPanel.tsx`：仅 EVENING_STUDY 显示；未进入时"进入晚修作业冲刺"按钮；进行中展示三节芯片/效率/剩余/死线警告/任务清单(写/糊弄/抄按钮+进度条+强制·自发·复习·Deadline 标签)/趴一会回神/交作业结算，并内联渲染 `pool.event` 用 `resolveAssignmentEvent` 结算；已结束回到「交作业」入口。
- `ActionBar` 在 EVENING_STUDY 让位提示，将晚修交给作业面板；`MainView` 挂载 `AssignmentPanel`。
- 草稿纸主题 CSS 新增全套 `.assign*` 样式（面板/节次芯片按三色/死线警告/任务项/进度条/状态标签/事件框）+ `.btn--xs` + `.action-bar__hint`。
- `npm run build` 通过（70 模块，TS 严格模式无报错）；冒烟测试覆盖：作业生成、进入晚修、写作业循环(含卡题事件结算)、结算入熄灯、批改函数应激/约谈判定。

## 2026-10-31 · 时间托管与快进系统（Auto-Pilot & Time Skip）
- 新增 `types`：`RoutinePlan`（wake/noon/evening 三维度作息模板）、`LogEntry`（日志流条目）、`MemoirData`（毕业回忆录）；`GameState` 新增 `autoPilotMode`/`currentRoutinePlan`/`logStream`/`paused`/`pausedReason`/`graduated`/`memoir` 与 6 个动作。
- 新增 `data/autopilot.ts`：作息模板表单选项、节点->动作映射 `pickRoutineAction`（只取无风险常规动作，绝不触发 QTE）、学段标签 `termLabel`、毕业日 `GAME_OVER_DAY=30`、回忆录生成 `buildMemoir`（按终局数据拼装，无硬编码文案）。
- `gameStore` 重构：`advanceNode` 与 `applyAction` 的效果结算抽成无副作用纯函数 `advanceTimeOnce` / `applyActionEffects`，供手动与自动共用；新增自动运行引擎 `runRoutine(mode: day|evening|week)`，遇阻塞事件/QTE/毕业强制停止。
- 三个自动动作：`startDay`（托管日，跑到晚练/晚修前交还手动）、`skipToEvening`（日快进到当晚晚修结束）、`skipToWeekend`（周快进到周末）；`setRoutinePlan`/`clearRoutinePlan`/`generateMemoir`。日终结算、月考、恋爱、分科、班委、暗面事件均自动触发并中断快进。
- 新增 `RoutinePanel.tsx`：未设模板时提供三档作息表单；设好后展示模板芯片 + 三个快进按钮 + 日志流（跑团式文字记录，最新在前）+ 毕业回忆录。状态栏新增学段标签与"已毕业"提示。
- `npm run build` 通过（68 模块，TS 严格模式无报错）；冒烟测试覆盖托管日暂停、手动续跑、狂奔至毕业、回忆录生成、周快进等路径。

## 2026-10-30 · 班委权力系统
- 新增 `types.CommitteeState`（positionId/teacherTrust/discipline/incidentsHandled/assignOffered）与 `data/committee.ts`：4 类职务（班长/纪律委员/电教委员/学委）+ 权力微操（记名字/睁一只眼/包庇/严法，影响纪律·教师信任·全班好感）+ 班级突发事件 + 任职邀请事件。
- `gameStore` 新增 `committee` 切片、`useDuty(dutyId)`（权力微操）、`resignPosition()`（辞职，失去教师信任）；阻塞事件结算扩展支持纪律/教师信任/群体好感字段与职务映射。
- 新增 `CommitteePanel.tsx` 展示现任职务、教师信任/班级纪律条、微操按钮（事件/QTE 时禁用）与辞职按钮；`assignOffered` 保证任职邀请只弹一次。

## 2026-10-30 · 克制的暗面系统（作弊风险 + 高压情绪耗竭）
- `types.Physiology` 新增 `burnout`/`burnoutStage`；`ConductState` 记录诚信/作弊次数/请假天数。
- `data/darkside.ts`：作弊判定参数 + 被抓处置事件；情绪耗竭累积/预警/请长假三阶段事件（医学客观、无低俗），按阶段只触发一次。
- `gameStore`：行为系统接入作弊掷骰判定（被发现→诚信下降+成绩作废+处置事件）；推进节点时累积/消退耗竭；阻塞事件优先级链加入耗竭与班委；`maybeTriggerEvent` 支持跨天参数以触发任职邀请。

## 2026-10-30 · 空间管理与进度系统（教室/宿舍/小卖部地图与资源点）
- 新增 `types.SpaceState`（当前位置 / 课桌稳定性·堆书数 / 当日已用资源）、`ResourcePoint`、`Location`、`DeskState` 类型。
- 新增 `data/space.ts`：6 个校园地点（教室/宿舍/小卖部/食堂/走廊/操场），每个地点 2-3 个资源节点（翻找/休息/社交/消费/查看），附场景文案与结算效果；书山雪崩概率公式 `calcCollapseRisk` 与雪崩事件 `DESK_COLLAPSE_EVENT`。
- `gameStore` 新增 `space` 状态切片与 `navigateLocation(locId)` / `useResource(resId)` 动作：翻找课桌带雪崩风险（稳定性越低越危险），雪崩触发阻塞事件；资源每日限用一次；跨日自动恢复课桌稳定性并清空已用记录。
- 新增 `SpacePanel.tsx`：地点导航按钮组 + 课桌状态可视化（书山稳定度条 + SVG 书堆图标）+ 当前地点资源卡片（类型标签/雪崩风险标注/使用状态）。
- `MainView` 接入 `SpacePanel`；CSS 新增空间面板完整样式（导航栏/资源卡片/课桌状态条）。
- `npm run build` 通过（63 模块，TS 严格模式无报错）。

## 2026-10-30 · 打磨：开局问卷生成 MBTI / 人物卡
- 新增 `data/questionnaire.ts`：8 题问卷覆盖 MBTI 四组维度（各 2 题），`computeProfile` 算出 MBTI 与隐藏特质（社交欲/计划性/思辨，归一至 0-100），附 16 型中性标签 `MBTI_TAG`。
- `gameStore` 新增 `started` 状态与 `beginGame(profile)` 动作；`reset` 回到问卷（started=false）。
- 新增 `Questionnaire.tsx` 全屏浮层：逐步答题 -> 生成人物卡（MBTI+标签+特质）-> 「开始高中生活」写入画像。未完成问卷时整屏覆盖游戏。
- `StatusBar` 新增"人物卡"行展示 MBTI 与隐藏特质；`App.tsx` 在未开始时渲染问卷浮层。
- `npm run build` 通过（61 模块，TS 严格模式无报错）。

## 2026-10-30 · 社交与地下恋爱深化（玩家主动关系网 + 恋爱线事件）
- 新增 `playerRelations`（玩家对各 NPC 好感）、`romanceDone`、`romanceNpcId` 状态切片 + `befriend(npcId)` 主动社交动作。
- `NpcPanel` 改造为可交互：每人显示"好感"条 + "搭话"按钮（好感 +8，QTE/事件时禁用）；社交类地下活动（偷溜/小卖部/社团）成功后随机提升玩家好感并注入八卦。
- 恋爱线：`data/romance.ts` 的 `buildRomanceEvent`（阈值 `ROMANCE_THRESHOLD=65`）；好感越线且未处理过的 NPC 在跨日时触发"心动·地下恋情"阻塞事件，表白（好感+20、被传八卦、分心）或保持距离（好感-15）；均标记已处理避免重复。
- `resolveEvent` 增加恋爱分支定向结算（好感/八卦/romanceDone）；`npm run build` 通过（59 模块，TS 严格模式无报错）。

## 2026-10-30 · 学习与分班细化：月考成绩 / 班级排名动态系统
- 新增 `types.Performance`（score 总分 / rank 班排 / lastExam）+ `data/exam.ts` 的 `runExam`（纯函数结算）。
- 月考逻辑：逢 10 天（day%10===0）触发，依据当日状态（专注 - 压力×0.6 - 疲劳×0.8）与选科方向加权（物理类+18 / 历史类+12）算出总分与班排；成绩以"月考成绩"阻塞事件呈现，玩家二选一反应（复盘 / 假装没看见）。
- `classEco.avgScore` 初值改为可信的 460（原 0），排名按与均分差映射 1~50。
- `StatusBar` 增加"学业 · 总分 / 班排"读数；`performance` 接入 store 初始/重置与 advanceNode 结算。`npm run build` 通过（58 模块，TS 严格模式无报错）。

## 2026-10-30 · 沙盒核心三件套：生理限制器 / NPC 信息网络 / 经济·分科
- **生理限制器**（`types.Physiology` + `data/physiology.ts`）：新增冲动值 `impulse` 与胃健康 `stomach`；行为消耗累积冲动，睡眠时回落；压力>60 时胃健康每日受损。触发两类阻塞事件：
  - 情绪临界·物理暴击（stress>70 且 impulse>60）：忍住 or 摔笔离场（扣凝聚力/胃健康、生成八卦）。
  - 胃病发作（胃健康<25，医学客观视角）：硬扛 or 去医务室。
- **NPC 信息网络**（`data/npcs.ts` 的 `makeGossip` + `tickNpcNetwork`）：每日自动社交——NPC 压力漂移、关系随机微调、生成克制八卦；新增 `NpcPanel` 展示名册（番号/小团体/压力条）与"最近八卦"流；社交类地下活动（偷溜/小卖部/社团）成功后向网络注入八卦。
- **经济博弈 / 分班 / 文理双轨**：饭卡见底（<15）触发家长施压（次日 stress+）；新增 `gradeFromDay` 简化校历（每 10 天升一级，驱动日程膨胀）；进入高二且未分科时触发"文理分科"阻塞事件（物理类/历史类，影响 `teacherPressure` 与 `track`）。`profile.track` 显示在状态栏。
- **通用阻塞事件系统**（`pendingEvent` + `resolveEvent`）：选科/胃病/物理暴击共用一套机制，出现时操作栏被其选项占据，必须选择才能继续；活动中心在事件/QTE 进行中禁用。
- `StatusBar` 增加身体限制器双条与分科显示；`ActionBar` 渲染阻塞事件；`reset` 同步新状态。`npm run build` 通过（57 模块，TS 严格模式无报错）。

## 2026-10-30 · 隐蔽 QTE / 防抓包机制（地下活动风险结算）
- 活动数据 `activities.ts` 新增 `risk`（被查概率 0~1）、`caughtEffects`（被抓惩罚）、`qtePrompt`（场景化提示）；地下活动按风险标注 ⚠风险。
- `gameStore.runActivity`：无风险活动直接结算；有风险活动先掷骰判定是否触发查寝，命中则进入隐蔽 QTE（反应窗口随风险缩短，约 1150~1600ms）；未触发则安全结算。
- 新增 `resolveQte(success)`：反应够快→正常效果结算（险险躲过）；超时/未点→按 `caughtEffects` 惩罚（被抓），压力飙升、可能扣凝聚力。
- `ActivityCenter` 新增 QTE 面板：红框预警 + 收缩进度条倒计时 + "隐蔽！"按钮；QTE 进行中禁用其他活动按钮；最近活动区分"安全/被抓"样式。
- 草稿纸主题 CSS 增加 `.qte` 面板与 `@keyframes qte-shrink`，以及 `.activity__risk` / `.activity__last--caught`。
- `npm run build` 通过（54 模块，TS 严格模式无报错）。

## 2026-10-30 · 修正：移除"操场夜跑"官方节点，改为地下"偷溜散步"
-  realism 修正：中学无"夜跑"安排，移除 `TimeNode.NIGHT_WALK` 枚举成员与 `schedule.ts` 的注入、`actions.ts` 的节点按钮、`MainView.tsx` 的场景文案。
- 原"操场夜跑"改造为地下自发活动"操场偷溜散步"（`activities.ts` 的 `nightwalk`）：晚修后偷溜去操场散步、聊八卦或触发地下恋爱，带查寝风险；不再作为学校强制日程节点。
- 晚修（EVENING_STUDY）后直接熄灯（LIGHTS_OUT），日程更贴合真实寄宿制节奏。
- README.md 活动描述同步改为"操场散步/逗留（晚修后偷溜）"。

## 2026-10-30 · 活动系统落地（节点入日程 + 中心可结算）
- 活动节点接入每日日程（`src/data/schedule.ts` 的 `injectActivities`）：周一升旗仪式、每日大课间跑操；底部动态按钮随节点切换显示官方/地下活动选项，体现"官方活动与地下活动的切换"。
- 活动中心可交互：`gameStore.runActivity(id)` 结算活动效果（消耗体力 / 降低压力 / 影响班级凝聚力 `classEco.cohesion`）；`ActivityCenter` 改为可点击按钮，实时显示凝聚力与"刚刚做了什么"。
- `classEco` 新增 `cohesion`（班级凝聚力）字段，活动效果可改变它；`ACTIVITIES` 效果占位接通实际结算。
- 草稿纸主题 CSS 增加活动按钮 / 凝聚力 / 最近活动样式。

## 2026-10-30 · 沙盒化扩展：npcNetwork 与活动中心（第一步·第三版）
- 按新版《最高指令》扩展：新增核心原则"官方明规则 vs 班级暗压力"，NPC 独立活跃社交网络与丰富的官方/地下活动。
- 新增 `npcNetwork` 全局状态切片（`types.ts` 增加 `Npc` / `NpcNetwork`），`src/data/npcs.ts` 初始名册与关系网（含番号鄙视链示例）。
- 新增**活动系统**数据 `src/data/activities.ts`：官方强制 / 地下自发 / 大型赛事三大类，含时间·体力·压力·班级生态效果占位。
- 新增"活动中心"占位模块 `src/components/ActivityCenter.tsx`，接入主视图（`MainView`）。
- 时间状态机细化：高二重点班早读私下提前至 07:00（暗规则）；高一无暗规则 07:20；高三维持 06:40。
- `classEco` 增加 `cohesion`（班级凝聚力）字段，供活动系统影响。
- 草稿纸主题 CSS 扩充（活动中心卡片 / 分类标签）。

## 2026-10-30 · 脚手架与全局状态初始化（第一步·修订版）
- 按上一版《最高指令》重构全局状态：拆分为 `playerProfile` / `timeState` / `stats` / `economy` / `classEco`，动态膨胀时间状态机，`src/data` 数据驱动。
