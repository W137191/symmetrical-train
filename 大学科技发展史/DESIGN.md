# DESIGN.md — 大学科技发展史（奶娃二创向导版）

## 全局视觉约定

### 奶娃形象定义（全篇统一，来自二创梗图考据）
- 原型：儿童 3D 动画《奶龙》的 AI 畸变二创「奶娃 / 奶蛙 / 大笑奶龙」（2026 现象级抽象梗）
- 关键特征：明黄色梨形膨大身躯、头身比严重失调（小头大肚）、细长四肢、巨大翠绿色圆眼、咧嘴狂笑表情、光泽感 3D 渲染
- 风格：AI 生成感 + 荒诞抽象幽默；**不做**可爱幼态，要"怪萌 + 魔性"
- 设计概念：把这只脑腐梗图奶娃放进严肃的「大学科技发展史」课堂，用反差制造记忆点——奶娃做讲解向导，一本正经地狂笑式讲述千年科技史

### ① 画布与安全区
- 画布 1280×720，padding 上下 60 / 左右 60，内容区 1160×600（x 60–1220, y 60–660）
- 页尾固定 y=670，字号 14，左下角章节标识 + 右下角页码
- 封面 / 章节页 / 封底允许全出血；内容页与目录页元素不得越安全区

### ② 配色方案（暖白 + 学院蓝 + 明黄梗奶娃，活泼而不失严肃）
- 主色 accent：`#2E5AAC`（学院蓝，顶条 / 编号 / 强调 / 结构线）
- 辅色 surface：`#EEF3FB`（浅蓝卡片底）；分隔线 line：`#D6E0F0`
- 强调色 highlight：`#F26B4E`（珊瑚橙，关键数字 / 结论条）；奶娃明黄 `#FFD23F` 作点缀（面积 ≤ 8%）
- 底色 bg：`#FFF9F2`（暖白）；内容底 `#FFFFFF`
- 正文色 ink：`#1B2A44` / 二级 `#3E4E68` / 正文 `#33415C` / 辅助 `#7A869C`
- 深色块 deep_bg：`#1E3358`，on_deep `#FFFFFF`
- 6 图表系列色：`#2E5AAC` `#F26B4E` `#FFD23F` `#3FA7A0` `#8C6BB1` `#5B7CA8`
- 面积纪律：主色 ≤55% / 辅色 ≤30% / 强调+黄 ≤12%；Hero 页奶娃黄可到 15%

### ③ 字体系统
- 中文：思源黑体（Source Han Sans SC）；标题 Bold，正文 Regular
- 西文/数字：思源黑体
- 字号阶梯：封面主标 72 / 章节大字 66 / 巨型数据 96 / 页主标 36 / 卡片小标 26 / 正文 19-20 / 标签 16 / 页脚 14

### ④ 视觉母题
- 主标题下 1px 学院蓝贯通细线（仅内容页主标题一处）
- 每页右下角固定「奶娃」小向导（位置固定 x≈1070,y≈500，尺寸约 140px，魔性狂笑）
- 页脚左下角统一奶娃黄色小圆章（24×24）+ 章节名

### ⑤ 配图清单（跨页全局）
统一画风关键词（所有 ImageGen 复用同一组）：grotesque AI-generated 3D meme creature, mustard-yellow pear-shaped inflated belly body, disproportionately tiny head, spindly thin limbs, huge glossy emerald-green round eyes, wide maniacal grin, distorted body proportions, glossy clay render, meme aesthetic, absurd humor, soft studio lighting, clean background。

生成策略：先生成奶娃母版 `mascot_base.png`，之后各姿势用图生图（以母版为 image1，高保真）保持一致。

| 文件 | 用途 | 生成方式 | 真实内容 | 使用页 |
| ---- | ---- | -------- | -------- | ------ |
| `mascot_base.png` | 母版 | ImageGen | 黄色梨形奶娃正面全身像 | 参考母版 |
| `mascot_cover.png` | 主角 | ImageGen(图生图) | 奶娃戴学士帽、举学位庆祝 | P1/P15 |
| `mascot_wave.png` | 向导 | ImageGen(图生图) | 奶娃招手站立像，透明底 | P2-P14 角标复用 |
| `mascot_point.png` | 向导 | ImageGen(图生图) | 奶娃侧身指向前方 | P3/P6/P9/P12 |
| `scene_ancient.png` | evidence | ImageGen | 古代书院 + 浑天仪竹简 | P4 |
| `scene_revolution.png` | evidence | ImageGen | 望远镜 + 行星轨道手稿 | P5 |
| `scene_industry.png` | evidence | ImageGen | 早期电机齿轮蒸汽实验室 | P7 |
| `scene_electric.png` | evidence | ImageGen | 灯泡电磁波实验室 | P8 |
| `scene_info.png` | evidence | ImageGen | 大型计算机穿孔带网络节点 | P10 |
| `scene_future.png` | anchor | ImageGen | 芯片量子AI未来校园 | P14 |
| 时间线 / 里程碑卡片 | 结构 | SVG | 自建时间轴与节点 | P11/P13 |

配图规则：全篇主视觉统一为 3D Q 版畸变梗图；时间线等结构化元素用 SVG；奶娃形象全篇同一只。

---

## 逐页设计

### P1 封面 · 大学科技发展史
- type: cover / role: hero / rhythm: peak
- layout: 满版暖白底 + 左侧大字标题 + 右侧奶娃主角（L1）
- visual: mascot_cover.png 占右 42%；标题左 55%
- density: 字数约 45 / 图片 1 / 留白约 32%
- title: 大学科技发展史
- 核心要点: 副标「从书院到智能时代 · 奶娃带你穿越千年学府科技」；底部「公元前 4 世纪 — 未来」
- anti_pattern: 禁止浅灰底+小标题；禁止等宽卡片；禁止页尾
- description: 封面大字主标，戴学士帽狂笑的奶娃做引导，点明"大学"与"科技发展史"双主线

### P2 目录 · 五个时代的旅程
- type: catalog / role: supporting / rhythm: valley
- layout: 左 CONTENTS 大字 + 右 5 章清单，1px 分隔线
- visual: mascot_wave.png 右下角向导
- density: 字数约 90 / 图片 1 / 留白约 40%
- title: 目录 CONTENTS
- 核心要点: 01 古典萌芽 / 02 科学革命 / 03 工业与电气 / 04 信息时代 / 05 智能未来
- anti_pattern: 禁止卡片容器 / 行底色填充；禁止页尾装饰条
- description: 五个时代章节清单，编号+名称+页码三列对齐

### P3 章节页 01 · 古典萌芽
- type: section / role: transition / rhythm: transition
- layout: 超大编号 01 + 章节名 + 一行概述
- visual: mascot_point.png 指引入场
- density: 字数约 35 / 图片 1 / 留白约 55%
- title: 古典萌芽
- 核心要点: 从柏拉图学园到中国古代书院，大学作为知识圣地的起源
- anti_pattern: 禁止四卡片预览；禁止铺满正文；禁止页尾
- description: 第一章过渡，奶娃指向前方引入古典时代

### P4 内容 · 知识圣地的起源
- type: content / role: supporting / rhythm: valley
- layout: 左图右文（6:4）+ 底部结论条
- visual: scene_ancient.png 占左 56% + 奶娃角标
- density: 字数约 210 / 图片 2 / 留白约 18%
- title: 知识圣地的起源
- 核心要点: 前 387 柏拉图学园；汉代太学、唐宋书院；1088 博洛尼亚大学；天文数学医学
- 人物: 柏拉图、亚里士多德、张衡、沈括
- anti_pattern: 禁止 50:50 等分；禁止把结论塞进图片角落
- description: 古典大学/书院作为科技知识孕育地的代表性成果与人物

### P5 内容 · 科学革命的摇篮
- type: content / role: supporting / rhythm: valley
- layout: 左标题色块 + 右内容，右栏三组人物卡
- visual: scene_revolution.png 顶部氛围图 + 奶娃角标
- density: 字数约 230 / 图片 2 / 留白约 15%
- title: 科学革命的摇篮
- 核心要点: 哥白尼日心说、伽利略望远镜、牛顿经典力学；大学成为科研中心；观测实验取代权威
- anti_pattern: 禁止等宽三卡；禁止层级被压平
- description: 科学革命时期代表性人物与成果，大学角色转变

### P6 章节页 02 · 工业与电气
- type: section / role: transition / rhythm: transition
- layout: 章节大字（编号 02）
- visual: mascot_point.png
- density: 字数约 35 / 图片 1 / 留白约 55%
- title: 工业与电气
- 核心要点: 工业革命催生现代大学，工科与实验科学登上历史舞台
- anti_pattern: 禁止四卡片预览；禁止页尾
- description: 第二章过渡

### P7 内容 · 工科大学的崛起
- type: content / role: supporting / rhythm: valley
- layout: 横向时间轴 4 节点 + 底部结论条
- visual: SVG 时间轴 + scene_industry.png 小图 + 奶娃
- density: 字数约 200 / 图片 2 / 留白约 20%
- title: 工科大学的崛起
- 核心要点: 1861 麻省理工；1870s 德国研究型大学；1895 北洋大学堂、1898 京师大学堂；工程教育体系化
- anti_pattern: 禁止节点>6；禁止时序关系不清
- description: 工业革命时期现代大学与工程教育的形成

### P8 内容 · 点亮世界的电气时代
- type: content / role: supporting / rhythm: valley
- layout: 左图右文 + 底部结论条，3 张不等高卡
- visual: scene_electric.png 主图 + 奶娃
- density: 字数约 220 / 图片 2 / 留白约 16%
- title: 点亮世界的电气时代
- 核心要点: 法拉第电磁感应、麦克斯韦电磁方程、贝尔电话、爱迪生电灯；大学—实验室—产业联动
- anti_pattern: 禁止等宽三卡均分；禁止卡片>4
- description: 电气时代关键人物、成果与其影响

### P9 章节页 03 · 信息时代
- type: section / role: transition / rhythm: transition
- layout: 章节大字（编号 03）
- visual: mascot_point.png
- density: 字数约 35 / 图片 1 / 留白约 55%
- title: 信息时代
- 核心要点: 从图灵的构想到万维网，大学点燃数字革命
- anti_pattern: 禁止四卡片预览；禁止页尾
- description: 第三章过渡

### P10 内容 · 从计算机到互联网
- type: content / role: supporting / rhythm: valley
- layout: 左图右文（6:4）
- visual: scene_info.png 占左 58% + 奶娃
- density: 字数约 215 / 图片 2 / 留白约 18%
- title: 从计算机到互联网
- 核心要点: 1936 图灵机（剑桥）；1946 宾大 ENIAC；1969 UCLA 的 ARPANET；1989 CERN 万维网；大学是发源地
- anti_pattern: 禁止 50:50 等分；禁止图旁无结论
- description: 信息时代里程碑事件与大学的关系

### P11 高潮 · 千年时间线
- type: content / role: hero / rhythm: peak
- layout: 横向时间轴大图，8 个关键节点
- visual: SVG 巨型时间轴 + 奶娃主角小幅
- density: 字数约 180 / 图片 1 / 留白约 22%
- title: 穿越千年的科技坐标
- 核心要点: 1088 博洛尼亚 → 1687 牛顿原理 → 1861 MIT → 1946 ENIAC → 1969 ARPANET → 1989 WWW → 2003 人类基因组 → 2022 生成式 AI
- anti_pattern: 禁止节点>8 拥挤；禁止核心节点塞角落
- description: 全篇高潮，一览大学科技发展关键时间坐标

### P12 章节页 04 · 智能未来
- type: section / role: transition / rhythm: transition
- layout: 章节大字（编号 04）
- visual: mascot_point.png
- density: 字数约 35 / 图片 1 / 留白约 55%
- title: 智能未来
- 核心要点: 当大学遇上 AI、量子与交叉学科，下一个千年正在书写
- anti_pattern: 禁止四卡片预览；禁止页尾
- description: 第四章过渡

### P13 内容 · 里程碑与它的影响
- type: content / role: supporting / rhythm: valley
- layout: 左标题色块 + 右内容，右侧 3 条里程碑卡片
- visual: 奶娃角标 + SVG 影响箭头
- density: 字数约 240 / 图片 1 / 留白约 14%
- title: 改变世界的里程碑
- 核心要点: 登月计划→航天时代；人类基因组计划→生物信息学；开源与 AI 论文→人工智能浪潮；每个事件的影响链
- anti_pattern: 禁止清单裸行列；禁止无结论条
- description: 关键里程碑事件及其连锁影响，强调大学策源作用

### P14 内容 · 未来发展趋势
- type: content / role: hero / rhythm: peak
- layout: 左图右文全幅主视觉 + 右侧趋势要点
- visual: scene_future.png 占左 58%，奶娃戴 VR 主角
- density: 字数约 200 / 图片 1 / 留白约 20%
- title: 下一个千年，从这里出发
- 核心要点: AI 与大学深度融合；量子计算、合成生物、脑科学突破；跨学科与全球协作；大学从"传授知识"走向"创造未知"
- anti_pattern: 禁止 50:50 等分；禁止趋势要点无锚点
- description: 未来趋势页，奶娃戴VR做向导，描绘大学科技发展方向

### P15 封底 · 奶娃的告别
- type: ending / role: hero / rhythm: peak
- layout: 收束金句 + 落款
- visual: mascot_cover.png 复用 + 暖色渐变底
- density: 字数约 45 / 图片 1 / 留白约 50%
- title: 科技的火种，由好奇心点燃
- 核心要点: 一行总结金句；落款「大学科技发展史 · 奶娃陪你探索」；装饰时间线收尾
- anti_pattern: 禁止只写"谢谢"占整页；禁止堆联系方式
- description: 封底金句收束，奶娃挥手告别
