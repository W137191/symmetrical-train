# AGENTS.md — 多 AI 协作宪法（高中生存模拟器：3+1+2生存法则）

> 本文件是本项目所有 AI 协作者的"宪法"。优先级：**本文 > README.md > CHANGELOG.md > 代码**。
> 任何 AI 在动手之前必须先读完本文，并严格遵守。若与用户最新口头指令冲突，以用户指令为准，但不得突破第 1 条的绝对红线。

---

## 0. 项目身份

- **名称**：《高中生存模拟器：3+1+2生存法则》
- **类型**：单机、图文、UI 驱动型（UI-Heavy）Web 生存模拟游戏
- **形态**：非 Canvas 游戏，本质是"操作系统面板式"的高信息密度 Web 应用
- **工作目录**：`D:/1/校园游戏`（本目录）
- **一句话定位**：用草稿纸与批改红笔，复刻一场县中生存。

---

## 1. 绝对红线（不可协商，违反即回滚）

1. **画风红线**：禁止青春偶像剧滤镜、禁止二次元画风、禁止龙傲天 / 爽文剧情与数值膨胀。
2. **合规红线**：心理抑郁、霸凌、青春期生理、作弊等暗面系统，必须克制、医学客观视角呈现，严禁低俗。任何内容若游走在违规边缘，宁可不下笔。
3. **技术红线**：禁止用纯静态 HTML / 原生 JS 替代本项目的 React + TS + Vite 架构。本项目**明确偏离** `D:/1` 下其他原型的"纯静态"约定，以本文为准。禁止引入未经许可的框架 / 构建工具 / 外部 CDN / 外部字体 / 外部图标库（图标一律内联 SVG）。
4. **数据红线**：禁止把文本与数值硬编码进逻辑代码（见第 4 条）。

---

## 2. 核心基调（所有文案、UI、数值设计的审美锚点）

- 极度写实的中国县中 / 地级市高中生存体验
- 硬核资源管理 + 充满压迫感的应试体制
- 视觉语言：草稿纸材质、极简扁平、低饱和度、高信息密度、红色批改笔迹状态条
- 界面结构：操作系统面板（状态栏 + 主视窗 + 操作菜单）
- 沙盒原则：官方作息是"明规则"，班级潜规则是"暗压力"；NPC 拥有独立活跃的社交网络与丰富的官方 / 地下活动。

---

## 3. 技术栈铁律

| 关注点 | 强制方案 | 禁止 |
| --- | --- | --- |
| 构建 | React + TypeScript（strict） + Vite | 原生 JS、Canvas 引擎、其他框架 |
| 状态 | Zustand（集中式 store 管理全局状态） | 散落 props、滥用 context、Redux 等 |
| 样式 | CSS / TailwindCSS | 外部 UI 库、外部字体、外部图标库 |
| 数据 | JSON 或 TS 字典配置 | 写在 `.tsx` / `.ts` 逻辑里 |

- **全局状态切片（store）**：`playerProfile`（年级 / 班级类型 / MBTI / 隐藏属性）、`timeState`（当前时间节点枚举 + 天数 / 周几 / 时刻）、`stats`（体力 / 疲劳 / 精力 / 压力）、`economy`（饭卡 / 现金）、`classEco`（班级生态：均分 / 班主任压榨度 / 排名 / 凝聚力）、`npcNetwork`（NPC 名册与关系网）。
- **动态时间状态机（重点系统）**：时间表随年级（高一上 / 高一下 / 高二 / 高三）与班级类型（重点 / 次尖 / 平行）动态收紧，日程表集中在 `src/data/schedule.ts` 数据驱动生成。
- **开学时间线（真实开学场景，优先级最高）**：`getDaySchedule(grade, classType, weekday, day)` 的第 4 参 `day` 决定阶段——第 1-5 天强制【军训期】（`MILITARY_TRAINING` 站军姿/走正步 + `DORM_CHAT` 宿舍夜聊，**无正课/作业/晚练**），第 6 天【发书日】强制触发 `BOOK_DISTRIBUTION_EVENT`；发书按 `data/desk.ts` 的 `BOOK_BATCHES` 分 3 批（第 6 天教科书+作业本 / 第 20 天**学校统一征订**的《配套导学案》+ 同步练习 / 第 36 天单元卷），由 `useDeskStore.applyBookBatch` 按批次 id 去重追加，柜筒**逐渐被塞满**而非开局满载。三个发放日常量集中在 `schedule.ts`，作业池 `assignments.ts` 也依赖它们解锁教辅类作业。`GAME_OVER_DAY = 45`（`autopilot.ts`）必须大于第三批发放日。班委任命邀请 `COMMITTEE.ASSIGN_DAY` 必须 ≥ `BOOK_DISTRIBUTION_DAY`（军训期尚未正式编班，不得弹出任职事件）。
- **自购教辅边界（不可回退的设定）**：《五三》《必刷题》《词汇手册》等**品牌教辅是学生自己花现金去书店买的，学校/课代表绝不统一征订下发**，因此它们**永远不能进入 `BOOK_BATCHES`**。数据链路：`data/desk.ts` 的 `SELF_BOUGHT_BOOKS`（`PurchasableBook`：price/thickness/taskName/workMinutes）→ `gameStore.buyWorkbook(id)`（军训期 `day <= MILITARY_TRAINING_DAYS` 封闭在校禁止购买；校验现金/重复后扣款）→ `deskStore.addPurchasedBook` 压到柜筒最外层并登记 `purchasedBooks`。作业链路：`generateAssignments(day, cash, subjects?, ownedWorkbooks)` 只从**已购买**的目录项动态生成自发刷题任务，`enterEvening` 传入 `purchasedBooks`；没买过就绝不凭空冒出品牌教辅任务。自购任务不受 `WORKBOOK_DAY` 限制（买回来当晚就能刷），但军训期屏蔽。`resetDesk()` 必须清空 `purchasedBooks`。
- **学科初始熟练度（严格限定作用域）**：`subjects.ts` 的 `buildInitialSubjects()` 把新生锁定在最低 3 级（一片空白/略有耳闻/一知半解），**禁止开局满级**；`tierOf` 为 6 级标签；`bookWearOf(k, t, lastStudiedDay)` 在 `lastStudiedDay<=0` 时恒返回 `new`（刚发的书崭新、无红笔批注）。⚠️ **此下限只适用于「高一新生开局」与 `reset()`，全局生命周期中仅调用一次；绝不可在分班、升年级、跨天衰减、书本换发时重新套用，更不得「一律锁定最低级」**。高一下 / 分班时熟练度必须只增不减，详见下一条。
- **学科熟练度阶段演进 / 分班继承（不可回退的设定）**：`SubjectData.effort` 累计有效投入（认真听讲 / 早读 / 刷题 / 晚修经 `ActionOption.classSubjects` 累加，走神 / 作弊 / 摸鱼不计）。`SubjectProgress` 四阶段曲线见 `PROGRESS_RULES`：`freshman`（高一打基础）/ `core`（语数英 ×1.15）/ `selected`（选科主攻 ×1.6）/ `maintained`（合格考维持，`gainMultiplier=0` 冻结增长、`decayMultiplier=0.35` 放缓遗忘），`applyStudy` / `decaySubject` / `scanSubjects` 一律读倍率。里程碑常量在 `schedule.ts`：`HIGH_ONE_SECOND_START_DAY=13` 起托底 `FRESHMAN_TERM_FLOOR=14`（不再有【一片空白】），`TRACK_ASSIGN_DAY=25` 分班并托底 `TRACKING_FLOOR=28`（一知半解）。分班必须走 `inheritSubjectsAtTracking(subjects, track, day)`：从**当前熟练度**做增量、绝不调用 `buildInitialSubjects`、绝不清零；语数英按 `effort` 渐近推到【渐入佳境】/【融会贯通】，选科给一次性衔接增益，非选科只托底不加成并切 `maintained`；`trackingDone` 保证幂等。书本池：`clearFreshmanBooks()` 只清高一旧书（`tb-`/`nb-`/`da-`/`tp-`，保留私人物品与自购教辅），再由 `buildAdvancedBookBatch()` 发【选择性必修】+《一轮复习资料》+ 真题卷 + 合格考纲要；`reviewStateOf()` 按高一结束时真实掌握度产出 `DeskItem.review` = `dogeared`（折角）/ `blank`（空白）。`getBookBatch(day, track, reviewBySubject)` 在分班后返回进阶卷而非高一单元卷。
- **活动中心**：官方强制 / 地下自发 / 校园赛事三大类，消耗时间体力、恢复心情或影响班级生态（数据见 `src/data/activities.ts`，组件 `ActivityCenter` 可点击结算）。
- **运行环境（避免"闪退"误判）**：dev server 若由 AI 会话的后台任务启动，会话结束 / 上下文压缩后进程会被回收，`localhost:5173` 返回 502，页面刷新即白屏，看起来像游戏闪退。**应由玩家在自己的 VSCode 终端执行 `npm run dev` 常驻**。服务器掉线时已打开的 SPA 状态仍在内存中，先别刷新，重启服务后继续即可。排查顺序：先 `curl http://localhost:5173/` 确认服务在线，再怀疑代码。
- **时间压迫系统（时间 UI 的唯一实现）**：顶部 `status-bar__time` 纯文字与旧 `.timebar` 已废除，时间显示一律走 `src/components/TimeUI.tsx`（`ClassroomClock` / `BlackboardCountdown` / `WeekCalendar` / `TimeProgressBar` / `TimeFlowOverlay` / `useTimeFlow`），文案与数值集中在 `src/data/timeline.ts`。**关键约定**：`gameStore` 只扣 `timeLeft`、不回写 `timeState.clock`，所以挂钟读数必须用 `displayClock(起始时刻, 节点, timeLeft)` 反推，禁止直接拿 `clock` 当当前时刻。`useTimeFlow()` 只在 `App` 调用一次并通过 props 分发，靠监听 `timeLeft` 减少覆盖所有扣时入口，不要拦截各面板的 action 调用。高三走「距离高考」紧急态，月考周期 10 天必须和 `gameStore` 的 `day % 10 === 0` 保持一致。`main.tsx` 的 `window.__GAME_STORE__` 是 dev-only 调试钩子，用于绕开 Vite HMR `?t=` 双实例问题，不得挪到生产路径。
- **事件分发器 / 行动唯一性（不可回退的约定，防「连洗两次脸」）**：项目里没有 `ActionPanel` / `executeAction`，等价实现是 `ActionBar` + `gameStore.applyAction(opt)`。五条铁律：① **一次点击只能调用一次 store action**，`ActionBar` 用 `useRef` 同步锁 + `disabled` 立即置灰 + 2 秒定时解锁 + `stopPropagation`，所有按钮（含 `resolveEvent`）共走唯一派发口 `fire()`；`useEffect` 只在卸载时清定时器（依赖 `[]`），**禁止在任何 `useEffect` 里自动执行行动**。⚠️ `fire(run, duringEvent=false)` 的第二参必须保留：**阻塞事件自身的选项按钮要传 `duringEvent=true`**，其 gate 只查 `locked || graduated`。因为 `pendingEvent` / `eventOverlay` 在事件进行中本就存在，若拿常规 `blocked`（含 `pendingEvent`）去拦事件按钮，玩家将永远无法选科 / 处理任何阻塞事件（真实浏览器 CDP 曾复现「点历史类没反应」）。常规行动按钮仍走 `blocked`。② `applyAction` 的 `判定 → 扣时 → 结算属性 → 推一条日志 → 登记已用行动` 必须在**同一个 `set` 回调**内原子完成，不得拆成多次更新。③ 守卫必须同时挡 `pendingEvent || eventOverlay || qte || graduated`，再加 `usedActionIds` 硬闸（同一时段同一行动只许一次，`repeatable` 兜底行动豁免）；`usedActionIds` 由 `advanceTimeOnce` 两个分支在换节点 / 跨天时清空，`reset` 亦清空。④ 所有日志必须经 `appendLogs()` / `addLog()` 统一发 `id`（`ActionLogEntry.id`，`LogPanel` 用 `e.id` 做 key），并拦截与最后一条 `day + clock + text` 完全相同的草稿；禁止手工拼 id 或直接 `[...actionLog, entry]`。⑤ 日志时间戳一律用 `clockAfter(ts, newLeft)` 按**累计已消耗分钟**反推，禁止用「本次耗时」`addMinutes(clock, dur)`（会把同一时段连续行动都记成同一分钟）。
- **按钮阶段化与兜底推进**：`ActionOption.stage` 控制分阶段按钮（起床 stage 0 洗漱/再躺会儿 → stage 1 去操场/去食堂/直接去教室，`wash.duration = 5` 分钟）；只有显式配了 `stage > 0` 的时段才做阶段切换，其余时段保持「每个行动本时段各用一次」。因行动唯一性可能导致剩余分钟无按钮可用，操作栏**必须**保留 `WAIT_OUT_ACTION`（现为「熬过 N 分钟」，`duration = min(10, timeLeft)`、`repeatable`，玩家一段段熬过去），否则会卡死。⚠️ **不得再改回「一次坐完剩余时间」**——那等于一键跳到下节课，违反动作驱动原则。新增阶段行动时务必保证该时段存在能走完预算的路径。
- **动作驱动时间引擎（不可回退的约定）**：⚠️ **时间不会自然流逝，只有执行行动才扣分钟；禁止任何「一键跳到下节课 / 整日 / 整周快进」的 UI**。唯一入口是 `src/store/timeStore.ts` 的 `advanceTime(actionId, duration)`（TimeStore 是 `gameStore` 的**时间域门面，共用同一 Zustand 实例**，不得新建第二个独立 store，否则 HMR `?t=` 双实例会让 setState 不驱动 UI）。`RoutinePanel` 的 `startDay` / `skipToEvening` / `skipToWeekend` 仅保留底层兼容，UI 不得暴露。`data/timeEngine.ts` 是唯一的数据/纯函数来源（阶段边界、Debuff、打断池、托管公式、台账），阈值与文案禁止写死在组件里。
- **阶段结算闸门（Stage Gate）**：`withStageGate()` 包在 `advanceTimeOnce` 外层，离开 `STAGE_NODES` 时**冻结时间**：`timeState` 保持旧节点 `timeLeft=0`、下一阶段补丁存 `pendingStagePatch`，只有 `confirmStageSettlement()` 才应用。所有推进入口自动受约束，**不要绕过 `advanceTimeOnce` 直接改 `timeState.node`**。`stageGate` 期间 `applyAction` / `advanceNode` / `autoSkipPhase` / 作业 / 课间 / 托管一律冻结；`makeNodeEntry` 在闸门期改推结算提示，确认后再补入场日志。`confirmStageSettlement` 同时重置 `stageLedger` 并清理跨节点的过期 `interruptedTask`。
- **托管 / 打断 / 生理 Debuff**：`autoSkipPhase()` 只对 `AUTO_SKIP_NODES` 开放，收益按 `AUTO_SKIP.GAIN = 0.8` 结算（`scaleStatGains` 只压有利收益、消耗不减免）；`rollAutoSkipInterrupt()` 命中时**时间只跑一半并立刻弹 QTE**，成败都不得替玩家把剩余时间快进掉（`resolveQte` 的 `auto-skip-*` 分支）。长行动（≥20 分钟）由 `rollInterrupt` 掷骰，命中则时间停在 `elapsedRatio`、弹 `interruptEvent` 全屏 Modal 并留 `interruptedTask.resumePenalty`（下次多做「找回手感」分钟数）；**突发事件绝不能被快进吞掉**。`Physiology.hunger` / `bladder` 驱动三项恶性修正：疲劳 >70 学习行动耗时 ×1.3、饥饿 <20 智力收益 ×0.5（时间流速不变）、憋尿 ≥60 且 `pendingToilet` 专注 ×0.5 且点名概率 +0.3。`ActionBar` 事件选项按钮仍必须传 `duringEvent=true`，否则 `blocked` 会把阻塞事件自己的按钮锁死。
- **自由文字互动 / IntentEngine（不可回退的约定）**：⚠️ 所有自由输入的判定与结算**只能经 `gameStore.IntentEngine(raw, chosen, npcId, mode)`**（UI 用薄封装 `submitFreeInput`；旧 `talkToNpc` 已委托给它），组件禁止自行修改 `npcBonds` / `playerRelations` / `npcNetwork`。`src/data/intentEngine.ts` 是**纯函数层**（环境阈值、意图交叉判定、书桌命令解析、氛围文案），阈值与文案禁止写死在组件里；`src/data/dialogue.ts` 继续承担关键词表、润色脚本与 MBTI×意图×语气模板池，不要另造第二套模板。五条铁律：① `NpcBond.affection` 的真相永远是 `playerRelations`（兼容 `befriend` / 事件奖励），`npcBonds` 只额外承载 `trust` / `tension`，`currentBond()` 读取时合并；UI 只显示 `bondMood()` 主观氛围，绝展示数值。② 上课 / 晚修长篇大论只在 `channel === 'voice'` 拦截，弹 `note-pass` QTE 并暂存 `pendingNote`，**确认前 NPC 收不到话**；纸条通道 `channel === 'note'` 必须绕过环境拦截，由 `resolveQte` 的 `note-pass` 分支结算。③ 书桌自然语言动作必须匹配到真实物品（`parseDeskCommand` 支持 `aliases`）才执行，动词命中但物品找不到返回 `missing` 并回落为普通对话，避免「把心事藏在心里」被误判。④ `deskStore.hideUnder()` 是「拖拽函数」的程序化入口，必须同时更替坐标**与**整桌 zIndex，让 `computeTactics()` 把目标算进 `hiddenContraband`。⑤ 阶段结算 / QTE / 阻塞事件 / 打断 / 毕业期间 `IntentEngine` 一律不结算，防止时间锁被绕过；反馈流 `FreeInputEntry.id` 由 `pushFree()` 统一发号，`reset()` 必须清空 `npcBonds` / `freeInputTarget` / `freeInputLog` / `pendingNote`。`.qte-overlay` 的 z-index 为 110，不得低于托管遮罩 / 打断 / 结算面板。

---

## 4. 数据驱动原则

- 所有**事件、书籍、NPC 属性、消耗品、对话、结局分支**必须以数据形式存在（`src/data/*.json` 或 `*.ts` 字典）。
- 逻辑代码只"消费"数据，不"生产"具体文案与数值。
- 新增内容 = 新增 / 修改数据条目，而非修改逻辑分支。
- 改动数据接口（字段增删、类型变化）时，必须同步更新 README 中对应说明。

---

## 5. 代码与目录约定

- **语言**：TypeScript，开启 strict 模式。
- **注释与 UI 文案**：一律简体中文。
- **图标**：一律内联 SVG，不引入图标库。
- **推荐目录**（非强制，但并行协作时以此划分边界）：
  - `src/store/` — Zustand stores（`playerProfile` / `timeState` / `stats` / `economy` / `classEco` / …）
  - `src/data/` — 数据字典（`schedule` / `actions` / `fragments` / `events` / `books` / `npc` / `items`）
  - `src/components/` — UI 组件（`StatusBar` / `MainView` / `ActionBar` / …）
  - `src/systems/` — 系统逻辑（时间机 / 经济 / 分班 / 社交 / 生理）
  - `src/styles/` — 草稿纸主题 CSS
- **变更留痕**：每次有意义的改动，在 `CHANGELOG.md`（若不存在则创建）追加一条简记，格式：`日期 - 模块 - 改动摘要`。

---

## 6. AI 协作工作流

1. **先读后动**：开工前读完 README.md 与本文，确认基调与技术约束已理解。
2. **大步确认**：涉及架构、Store 设计、系统拆分等结构性改动，先给方案让用户确认，再写代码。
3. **小步增量**：按"时间机 → 空间 / 进度 → 经济 → 学习 / 分班 → 社交"的顺序逐步开发，每个模块可独立交付、可独立运行。
4. **数据先行**：新增系统时先定义数据接口与配置样例，再写 UI 与逻辑。
5. **可运行优先**：每段交付必须是能 `npm run dev` 跑起来的完整代码，不是孤立片段。
6. **类型守门**：提交前确保 `tsc` / `npm run build` 通过。

---

## 7. 多 AI 协作规则（核心）

- **单一事实源**：所有设定以 README.md 与 `src/data/` 为准；AI 之间不各自发明设定、不互相覆盖对方的数据文件。
- **模块认领**：并行开发时，每位 AI 认领独立模块 / 目录（见第 5 条），避免同时改同一文件；确需共享时只改自己负责的 store / 数据分区。
- **冲突裁决优先级**：当两份改动冲突，按以下顺序裁决：
  1. 不破坏第 1 条绝对红线；
  2. 不破坏第 4 条数据驱动；
  3. 不破坏既有 Store 的 state 形状与 action 签名（接口契约）。
- **接口契约**：Store 的 state 形状与 action 签名是模块间契约；修改契约须先同步，不得静默改动其他模块依赖的字段。
- **留痕同步**：任何 AI 完成改动都写 CHANGELOG 一行；重大设计决策写入 README 或本文对应章节。
- **不擅自发布**：不推送远程仓库、不部署上线、不对外暴露，除非用户明确指令。
- **Git 署名**：各 AI 使用自己的身份署名，不得冒用其他 AI 或统一署名为"千问工作助理"。

---

## 8. 完成定义（Definition of Done）

- [ ] 未触碰任何第 1 条绝对红线
- [ ] 通过 `npm run build` / `tsc` 类型检查
- [ ] 新增内容有对应数据条目（非硬编码）
- [ ] 改动已记入 `CHANGELOG.md`
- [ ] 用户已确认效果 / 视觉符合"草稿纸 + 红笔批改"基调

---

## 9. 当前进度（由 AI 维护）

- [x] 初始化项目文档（README.md / AGENTS.md）
- [x] 搭建 React + TS + Vite 脚手架
- [x] 初始化 Zustand 全局 Store（playerProfile / timeState / stats / economy / classEco / npcNetwork）
- [x] 主界面骨架（StatusBar / MainView / ActionBar）+ 活动中心占位
- [x] NPC 信息网络切片（npcNetwork）与活动中心占位模块
- [x] 草稿纸主题 CSS 初版（含场景卡 / 动态操作按钮）
- [x] 动态时间状态机（按年级/班级膨胀，数据驱动；getDaySchedule 注入升旗/跑操）
- [x] 活动系统（官方/地下/赛事三类；节点入日程 + 活动中心可交互结算）
- [x] 隐蔽 QTE / 防抓包（地下活动 risk 查寝概率 + 反应时限小游戏，被抓按 caughtEffects 惩罚）
- [x] 生理限制器（冲动值 / 胃健康 + 物理暴击 / 胃病阻塞事件）
- [x] NPC 信息网络（每日自动社交 / 关系漂移 / 八卦传播 + 名册与八卦流面板）
- [x] 经济博弈（饭卡见底家长施压）+ 年级推进 + 文理分科阻塞事件（track 选择影响 teacherPressure）
- [x] 学习与分班细化：月考成绩 / 班级排名动态系统（成绩随状态结算、双轨选科加权）；走班与双轨课表差异待做
- [x] 社交与地下恋爱深化：玩家主动关系网（搭话/好感条）+ 地下恋爱线阻塞事件（表白代价/保持距离）
- [x] 打磨：开局问卷生成 MBTI / 人物卡（beginGame 写入画像，状态栏展示）
- [x] 空间管理与进度系统（教室/宿舍/小卖部地图与资源点 + 书山雪崩 QTE）
- [x] 班委权力系统（班长/纪律/电教/学委职务 + 教师信任 + 班级纪律 + 管/不管权力微操 + 班级突发事件 + 任职邀请；CommitteePanel）
- [x] 克制的暗面系统（作弊风险判定 + 被抓处置事件；情绪耗竭累积/预警/请长假，医学客观、无低俗）
- [x] 时间托管与快进系统（Auto-Pilot：周作息模板 + 一键托管日 + 日/周快进 + 日志流；晚练/晚修/事件/QTE 强制交还手动；毕业生成《高中回忆录》；RoutinePanel）
- [x] 作业处理与任务分配系统（晚修专项：动态债务池 forced/self/review；三节精力切片 100%/80%/50% 与疲劳倍率；卡题死磕/跳过事件；死线狂暴警告；抄作业隐蔽判定 COPY_DETECT + 糊弄学；下一天课代表收作业 + 老师批改结算应激/约谈；AssignmentPanel + 【作业面板】UI + 死磕 QTE / 抄作业判定逻辑）
- [x] 遗忘曲线系统（Memory Decay）：每科双维度掌握度（知识点 knowledge 慢忘 / 答题模板 template 快忘，文科背诵衰减最快）；连续 7 天未学触发衰减（宽限期后乘性下滑，政史英雪崩最剧：7天微降→14天一知半解→30天形同虚设积灰）；滞后惩罚仅给文字/灰尘反馈不显数值；复习比首学快约 50% 回升；月考 avgMastery 折入总分（核心压力源）；NPC 同辈遗忘（摆烂→补救，观察可得）；SubjectData 增 lastStudiedDay/decayRate/knowledgeDecay，跨天全局扫描所有科目衰减
- [x] 时间预算系统（Time Budget）：重构交互内核为"硬核时间管理"——`TimeState.timeLeft` 记录当前时段剩余分钟，`data/schedule.ts` 的 `NODE_DURATION` 定义各时段总预算（早读 20 / 一节课 40 / 午休 40 / 晚修三节 170 等）；`ActionOption` 绑定 `duration`（行为耗分钟）；`applyAction` 点击扣时+推文字事件流、归零强制推进、时长不够弹"匆忙写选择题"警告；`ActionLogEntry` 文字事件流（LogPanel）+ 顶部收缩时间预算条（StatusBar）+ 走神幻想滤镜（FantasyOverlay）；`studySubject` 学/复习扣 15 分钟并事件流
- [x] 学习进度 UI 重构（标签化 + 书本磨损 + 情报战）：废除所有百分比进度条，学科掌握度改为 6 级主观标签（一片空白/略有耳闻/一知半解/渐入佳境/融会贯通/登峰造极，`subjects.ts` 的 `tierOf`）；`bookWearOf` 由掌握度推算书本磨损 全新➔书页卷边➔布满笔记➔快被翻烂了（`BookIcon.tsx` 内联 SVG）；`dustOf` 一个月没碰蒙尘；生锈文字提示 `rustText`；NPC 隐藏学业状态（`hiddenMastery`/`lastStudied`/`deskNote`，玩家不可见数值）+ `NpcDeskPanel.tsx` 课桌观察与"打听"情报回复；月考 `examSubjectComments` 用标签做老师狠批"照妖镜"
- [x] 交互与沉浸感大重构（取消"点击即加数值"）：① NPC 自由文本对话——`Npc.dialogue` 动态对话记忆 + `data/dialogue.ts`（意图关键词识别 / 润色 / 离谱判定 / MBTI 四类人格 / 按好感+压力算接话意愿 / 人格×意图×语气回复池），`NpcDialoguePanel.tsx` 提供输入框 + 5 枚意图标签 +【润色】+ 动态对话记录，取消【搭话】直扣好感按钮；② 浮层文字事件——`EventOverlay` + `buildSpaceEvent`（各资源点"达成/落空"随机叙述、书山雪崩）+ `buildActionEvent`（含【默读】班主任从后门靠近专用文案），`useResource` 改为先弹浮层、点【继续】才结算（`dismissEventOverlay`），`applyAction` 每次行为也弹浮层；`FloatingEvent.tsx` 承载；③ 活动中心时间轴联动——`ActivityDef` 增 `allowedNodes`/`lockedHint` + `isActivityAvailable`，非时段按钮置灰并给具体提示（"现在在上课，去小卖部会被抓"），`runActivity` 在 store 层同样校验。（第四项"真实/幻想双轨滤镜 gameMode"经用户指令取消，未实现）
- [x] 课间 10 分钟互动系统（限时行动点博弈）：废除"点击跳过课间"，把每个课间（10 分钟常规课间 / 15 分钟大课间 / 5 分钟眼保健操）做成限时行动点博弈。`TimeNode` 增 `RECESS`/`EYE_EXERCISE`、`MORNING_RUN` 20→15；`injectActivities` 在早读后 / 午休后注入 RECESS、大课间后注入 EYE_EXERCISE；`NODE_DURATION` 同步；行动池 `RECESS_ACTIONS`（生理急救/社交情报/学习卷王 9 项，含冲刺去厕所 3-5′、跨班找死党 8-10′ 等可变耗时）与眼保健操三选一 `EYE_EXERCISE_ACTIONS`。`RecessPanel.tsx` 课间倒计时面板（行动池勾选组合 +【执行】+【上课了】+ 事件流），突发事件（拖堂 3′ / 课代表发卷子 2′ / 班主任后窗巡视吃光课间）、去厕所+接水用满触发【狂奔 QTE】（`recess-sprint`，失败→迟到）、没上厕所→下节课憋尿 DeBuff（进教学节点时结算专注减半）；隐蔽 QTE 抽成共享 `QtePanel.tsx`（活动查寝/狂奔/眼保健操偷写复用），`resolveQte` 增 `recess-sprint`/`eye-cheat` 分支。`ActionBar` 在课间节点让位提示。托管（Auto-Pilot）跳过课间不受影响。验证：tsc + vite build（82 模块）+ esbuild+node 冒烟 17/17。
- [x] 第一人称视角遮挡与空间几何（柜筒视线博弈）：废弃"讲台能看到柜筒"的错误设定——柜筒开口朝玩家，正常坐姿看不见内部，点【低头看柜筒】才切第一人称视角（`drawerView` + `.drawer__view` 深色面板）展示内部平铺物品；新增全局 `TeacherPosition`（PODIUM 讲台/BEHIND 身后/AWAY 不在教室）随时段演化（早读亦受监督），`lookIntoDrawer`/`blindReach` 按站位联动判定——讲台低头 90% 被点名、身后暴露违禁品或正看违禁品=人赃并获（`DESK_CAUGHT_EVENT` 扣诚信/信任/加压）、不在教室随便看；`DeskState` 增 `coverBook`（《牛津》堵最外层→后方隐蔽 +80%）/`outerItem`（塞最外面→背后一瞥即见）/`contents`/`holding`/`peekingItem`，`seenFromBehind` 统一判定；盲摸（安全低效、易出声）vs 低头（高效高风险）双路径；见 `src/data/space.ts`、`SpacePanel.tsx`
- [x] 开学时间线与分批发书（真实开学场景重构）：废除"开学即上课 + 全科满级 + 开局满载抽屉"。① 学科初始熟练度锁定最低 3 级（生物/政治 一片空白、语数英历 略有耳闻、物化地 一知半解），`MASTERY_TIERS` 扩为 6 级；熟练度只能靠上课/学习/复习缓慢爬升。② 前 5 天强制军训期（新增 `TimeNode.MILITARY_TRAINING` / `DORM_CHAT`，`NODE_ACTIONS` 增站军姿/走正步/摸鱼/拉歌与夜聊/认死党/蒙头睡；`ActionOption` 扩 `ecology`/`heatRisk`/`bumpRelation`，中暑按概率弹 `HEATSTROKE_EVENT`，社交加成随机提升 NPC 好感并注入八卦）；无正课、无作业、无晚练。③ 第 6 天【发书日】强制触发 `BOOK_DISTRIBUTION_EVENT`，课代表推车砸下 9 门必修教科书 + 基础作业本；`BOOK_BATCHES` 第 20 天下发学校统一征订的《配套导学案》/同步练习（品牌教辅不进发放队列，见下一条）、第 36 天下发单元测试卷合集，`applyBookBatch` 桌面/柜筒双投放且按 id 去重，`resetDesk()` 供重开复位。④ UI：`StatusBar` 增开学阶段 chip、`SubjectPanel` 显示"崭新·油墨未干"、`NpcDeskPanel` 开学初期不出现红笔批注、`.pod__box` 加滚动上限承载 30+ 层；作业池按 `WORKBOOK_DAY`/`TESTPAPER_DAY` 解锁教辅类作业；`GAME_OVER_DAY` 30→45、`gradeFromDay` 重新分段。验证：tsc + vite build（85 模块）+ esbuild/node 冒烟 41/41。
- [x] 自购教辅边界（玩家纠正"《五三》这类都是你自己去买的"）：把「学校统一征订」与「自购品牌教辅」拆成两条独立链路。① `BATCH_2` 移除《五三》《必刷题》，改为《配套导学案》+ 同步练习（标注"学校征订"），三批 39 件发放物品零品牌教辅；② `desk.ts` 新增 `SELF_BOUGHT_BOOKS`（5 本，12~28 元）与 `findPurchasableBook`；③ `gameStore.buyWorkbook` 校验军训期封闭在校 / 现金 / 重复购买后扣款并记日志，`deskStore.addPurchasedBook` 把书压进柜筒最外层、登记 `purchasedBooks`，`resetDesk` 清空；④ `generateAssignments` 增第 4 参 `ownedWorkbooks`，删除凭空生成《五三》的固定 `SELF_POOL`，只按已购买目录动态出自发刷题任务（买回来当晚就能刷，不受 `WORKBOOK_DAY` 限制，军训期屏蔽），`enterEvening` 传入 `purchasedBooks`；⑤ `DeskSystemPanel` 增「校门口书店 · 自购教辅」面板（`onBuy`/`canBuy`/`buyMsg`、余额与已购状态、买后柜筒闪烁定位），`theme.css` 补 `.bookshop*`。验证：tsc + vite build（85 模块，CSS 51.38 kB / JS 282.54 kB）+ esbuild/node 冒烟 **50/50**；dev server HTTP 200。
- [x] 时间 UI 重构（拟物化动态时间压迫系统）：废除顶部纯文字时间/旧 timebar。① `data/timeline.ts` 集中大考日/月考周期/周历标记/时段称谓/下课文案/时钟换算；② `TimeUI.tsx` 纯 CSS 教室挂钟（表盘+12刻度+三针+走动秒针）+ 厚重电子表跳字 + 红色粉笔便签，读数由 `timeLeft` 反推而非直接用 `clock`；③ 主视图黑板粉笔字「距离期末考/高考还有 X 天」，高三加粗变红脉动、临近月考红圈注；④ `useTimeFlow` 监听预算减少 → 950ms 沙漏遮罩 + 指针快转 + 20 帧数字跳字；⑤ 底部操作栏上方剩余时间进度条，<20% 红闪「即将下课」；⑥ 可展开手撕周历（军训/发书/周末/月考分色圈注 + 今天图钉）。接线 `StatusBar(flow)` / `MainView` / `App`，`main.tsx` 加 dev-only store 调试钩子。验证：tsc + vite build（87 模块，CSS 61.09 kB / JS 290.59 kB）+ 数据层冒烟 30/30 + 无头 Chrome CDP 27/27 + 全周期 SSR 420 步/44 次跨天 7 组件无异常。
- [x] 修复「连洗两次脸」重复执行 Bug（Event Dispatcher）：`ActionLogEntry.id` + `appendLogs()`/`addLog()` 统一发号与「时间戳+文本」去重；`clockAfter` 改按累计消耗推时间戳；`applyAction` 单 `set` 原子结算 + `pendingEvent/eventOverlay/qte/graduated/usedActionIds` 五重守卫，节点切换清空已用行动；`ActionBar` 重写唯一派发口（`useRef` 同步锁 + 立即置灰 + 2 秒解锁 + 阶段化按钮刷新 + 「撑到铃响」兜底）；`wash.duration` 10→5，`WAKE_UP` 拆两阶段（洗漱/再躺会儿 → 去操场/去食堂/直接去教室）；`LogPanel` 改用 `key={e.id}`；`index.html` 补内联 SVG favicon 消除 404。验证：tsc + vite build（87 模块，CSS 61.37 kB / JS 292.31 kB）+ 定点冒烟 36/36 + 无头 Chrome CDP 真实 DOM 连点 3 次 19/19 + 全程点击式通关 1466 步/45 天 7/7（无卡死、无重复日志）。
- [x] 学科熟练度阶段演进 / 分班继承 / 分班换书：新生下限只作用于开局；`SubjectData.effort` 折算高一成果，`inheritSubjectsAtTracking()` 只增不减，分班发【选择性必修】+《一轮复习资料》，书页按高一成果显示折角 / 空白。验证 81/81 + 14/14 + CDP 24/24。
- [x] 时间状态机全面升级：动作驱动 `advanceTime(actionId, duration)`、阶段结算闸门、托管 80% 结算 + QTE 拦截、长行动强制打断与找回手感、生理 Debuff、挂钟快转与托管遮罩。验证 79/79 + 45 天全程 + CDP 40/40。
- [x] 自由文字互动与意图解析系统（IntentEngine）：`FreeInput` 常驻【社交】/【书桌】底部（7 意图标签 + 润色待确认 + 反馈流）；`data/intentEngine.ts` 纯逻辑层做「意图 + MBTI + 好感/信任/张力 + 环境」交叉判定；上课长文本拦成传纸条 QTE；书桌自然语言动作经 `deskStore.hideUnder()` 自动完成位置更替。验证 tsc + vite build（94 模块）+ 定点冒烟 80/80 + 无头 Chrome CDP 真实输入点击 45/45。
