import { useState, type ComponentType } from 'react';
import { useGameStore } from '../store/gameStore';
import { TimeNode } from '../store/types';
import { ActivityCenter } from './ActivityCenter';
import { NpcPanel } from './NpcPanel';
import { SpacePanel } from './SpacePanel';
import { CommitteePanel } from './CommitteePanel';
import { RoutinePanel } from './RoutinePanel';
import { AssignmentPanel } from './AssignmentPanel';
import { SubjectPanel } from './SubjectPanel';
import { LogPanel } from './LogPanel';
import { FantasyOverlay } from './FantasyOverlay';
import { NpcDeskPanel } from './NpcDeskPanel';
import { DeskSystemPanel } from './DeskSystemPanel';
import { BlackboardCountdown } from './TimeUI';

// 主视图分页签：避免所有面板纵向堆叠成一屏"信息墙"，一次只展开一类操作
type TabId = 'overview' | 'activity' | 'social' | 'committee' | 'space' | 'desksys' | 'routine' | 'subject' | 'assignment' | 'desk';
const TABS: { id: TabId; label: string; Comp: ComponentType }[] = [
  { id: 'activity', label: '行动', Comp: ActivityCenter },
  { id: 'social', label: '社交', Comp: NpcPanel },
  { id: 'committee', label: '班委', Comp: CommitteePanel },
  { id: 'space', label: '空间', Comp: SpacePanel },
  { id: 'desksys', label: '书桌', Comp: DeskSystemPanel },
  { id: 'routine', label: '托管', Comp: RoutinePanel },
  { id: 'subject', label: '学科', Comp: SubjectPanel },
  { id: 'assignment', label: '作业', Comp: AssignmentPanel },
  { id: 'desk', label: '课桌', Comp: NpcDeskPanel },
];

// 场景占位文案：不同时间节点展示不同占位描述（后续接入真实场景/事件）
const SCENE_TEXT: Partial<Record<TimeNode, string>> = {
  [TimeNode.WAKE_UP]: '闹钟在六点二十炸响，宿舍还没亮灯。',
  [TimeNode.MORNING_READ]: '晨光里的朗读声。课桌还留着昨夜的余温。',
  [TimeNode.CLASS_MORNING]: '粉笔灰在光柱里浮沉，黑板写满公式。',
  [TimeNode.LUNCH]: '食堂排起长队，饭卡机嘀嘀作响。',
  [TimeNode.NOON_BREAK]: '趴在桌上，世界压低了音量。',
  [TimeNode.CLASS_AFTERNOON]: '下午的困意像潮水，一波接一波。',
  [TimeNode.SUBJECT_STUDY]: '某科老师背着手在过道里踱步。',
  [TimeNode.EVENING_EXERCISE]: '一张小测卷拍在桌上，倒计时开始。',
  [TimeNode.EVENING_STUDY]: '晚修的日光灯惨白，笔尖沙沙。',
  [TimeNode.LIGHTS_OUT]: '灯灭了。八张床，没有人拉床帘。',
  [TimeNode.WEEKEND]: '难得的放风，空气里有自由的味道。',
};

// 中间主视图：顶部常驻"当前场景"锚点 + 分页签操作区（一次只展开一类面板）
export function MainView() {
  const time = useGameStore((s) => s.timeState);
  const meditation = useGameStore((s) => s.meditation);
  const fantasyText = useGameStore((s) => s.fantasyText);
  const text = SCENE_TEXT[time.node] ?? '场景占位图（待接入）。';
  const [tab, setTab] = useState<TabId>('overview');

  const ActiveComp = TABS.find((t) => t.id === tab)?.Comp;

  return (
    <main className="main-view">
      {/* 黑板上的死亡宣告：距期末考 / 高考的粉笔字倒计时，按年级动态变化 */}
      <BlackboardCountdown />
      {/* 当前场景：常驻锚点，随时提示"现在在哪、几点" */}
      <section className={`scene${fantasyText ? ' scene--fantasy' : ''}`}>
        <div className="scene__title">{time.label}</div>
        <div className="scene__art" aria-hidden>
          {/* 占位插画：草稿纸上的简笔教室（内联 SVG，不引图标库） */}
          <svg viewBox="0 0 200 120" className="scene__svg">
            <rect x="10" y="20" width="180" height="80" fill="none" stroke="var(--ink-soft)" strokeWidth="1.5" />
            <line x1="10" y1="70" x2="190" y2="70" stroke="var(--ink-soft)" strokeWidth="1" />
            <rect x="30" y="40" width="40" height="25" fill="none" stroke="var(--ink-soft)" />
            <rect x="130" y="40" width="40" height="25" fill="none" stroke="var(--ink-soft)" />
          </svg>
        </div>
        <p className="scene__text">{text}</p>
        {meditation && (
          <p className="scene__meditation">
            【睡前冥想 · {meditation.type}】{meditation.text}
          </p>
        )}
      </section>

      {/* 分页签：收窄信息面，避免一屏全是框 */}
      <nav className="tabs" aria-label="主视图分页">
        <button
          className={`tab${tab === 'overview' ? ' tab--on' : ''}`}
          onClick={() => setTab('overview')}
        >
          概览
        </button>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab${tab === t.id ? ' tab--on' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="tab-body">
        {tab === 'overview' ? <LogPanel /> : ActiveComp ? <ActiveComp /> : null}
      </div>

      <FantasyOverlay />
    </main>
  );
}
