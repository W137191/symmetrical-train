# CHANGELOG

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
