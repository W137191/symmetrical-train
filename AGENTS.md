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
- **活动中心**：官方强制 / 地下自发 / 校园赛事三大类，消耗时间体力、恢复心情或影响班级生态（数据见 `src/data/activities.ts`，组件 `ActivityCenter` 可点击结算）。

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
- [x] 学习进度 UI 重构（标签化 + 书本磨损 + 情报战）：废除所有百分比进度条，学科掌握度改为 5 级主观标签（一片空白/一知半解/渐入佳境/融会贯通/登峰造极，`subjects.ts` 的 `tierOf`）；`bookWearOf` 由掌握度推算书本磨损 全新➔书页卷边➔布满笔记➔快被翻烂了（`BookIcon.tsx` 内联 SVG）；`dustOf` 一个月没碰蒙尘；生锈文字提示 `rustText`；NPC 隐藏学业状态（`hiddenMastery`/`lastStudied`/`deskNote`，玩家不可见数值）+ `NpcDeskPanel.tsx` 课桌观察与"打听"情报回复；月考 `examSubjectComments` 用标签做老师狠批"照妖镜"
- [x] 交互与沉浸感大重构（取消"点击即加数值"）：① NPC 自由文本对话——`Npc.dialogue` 动态对话记忆 + `data/dialogue.ts`（意图关键词识别 / 润色 / 离谱判定 / MBTI 四类人格 / 按好感+压力算接话意愿 / 人格×意图×语气回复池），`NpcDialoguePanel.tsx` 提供输入框 + 5 枚意图标签 +【润色】+ 动态对话记录，取消【搭话】直扣好感按钮；② 浮层文字事件——`EventOverlay` + `buildSpaceEvent`（各资源点"达成/落空"随机叙述、书山雪崩）+ `buildActionEvent`（含【默读】班主任从后门靠近专用文案），`useResource` 改为先弹浮层、点【继续】才结算（`dismissEventOverlay`），`applyAction` 每次行为也弹浮层；`FloatingEvent.tsx` 承载；③ 活动中心时间轴联动——`ActivityDef` 增 `allowedNodes`/`lockedHint` + `isActivityAvailable`，非时段按钮置灰并给具体提示（"现在在上课，去小卖部会被抓"），`runActivity` 在 store 层同样校验。（第四项"真实/幻想双轨滤镜 gameMode"经用户指令取消，未实现）
- [x] 课间 10 分钟互动系统（限时行动点博弈）：废除"点击跳过课间"，把每个课间（10 分钟常规课间 / 15 分钟大课间 / 5 分钟眼保健操）做成限时行动点博弈。`TimeNode` 增 `RECESS`/`EYE_EXERCISE`、`MORNING_RUN` 20→15；`injectActivities` 在早读后 / 午休后注入 RECESS、大课间后注入 EYE_EXERCISE；`NODE_DURATION` 同步；行动池 `RECESS_ACTIONS`（生理急救/社交情报/学习卷王 9 项，含冲刺去厕所 3-5′、跨班找死党 8-10′ 等可变耗时）与眼保健操三选一 `EYE_EXERCISE_ACTIONS`。`RecessPanel.tsx` 课间倒计时面板（行动池勾选组合 +【执行】+【上课了】+ 事件流），突发事件（拖堂 3′ / 课代表发卷子 2′ / 班主任后窗巡视吃光课间）、去厕所+接水用满触发【狂奔 QTE】（`recess-sprint`，失败→迟到）、没上厕所→下节课憋尿 DeBuff（进教学节点时结算专注减半）；隐蔽 QTE 抽成共享 `QtePanel.tsx`（活动查寝/狂奔/眼保健操偷写复用），`resolveQte` 增 `recess-sprint`/`eye-cheat` 分支。`ActionBar` 在课间节点让位提示。托管（Auto-Pilot）跳过课间不受影响。验证：tsc + vite build（82 模块）+ esbuild+node 冒烟 17/17。
- [x] 第一人称视角遮挡与空间几何（柜筒视线博弈）：废弃"讲台能看到柜筒"的错误设定——柜筒开口朝玩家，正常坐姿看不见内部，点【低头看柜筒】才切第一人称视角（`drawerView` + `.drawer__view` 深色面板）展示内部平铺物品；新增全局 `TeacherPosition`（PODIUM 讲台/BEHIND 身后/AWAY 不在教室）随时段演化（早读亦受监督），`lookIntoDrawer`/`blindReach` 按站位联动判定——讲台低头 90% 被点名、身后暴露违禁品或正看违禁品=人赃并获（`DESK_CAUGHT_EVENT` 扣诚信/信任/加压）、不在教室随便看；`DeskState` 增 `coverBook`（《牛津》堵最外层→后方隐蔽 +80%）/`outerItem`（塞最外面→背后一瞥即见）/`contents`/`holding`/`peekingItem`，`seenFromBehind` 统一判定；盲摸（安全低效、易出声）vs 低头（高效高风险）双路径；见 `src/data/space.ts`、`SpacePanel.tsx`
