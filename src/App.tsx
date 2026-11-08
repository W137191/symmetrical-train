import { StatusBar } from './components/StatusBar';
import { MainView } from './components/MainView';
import { ActionBar } from './components/ActionBar';
import { Questionnaire } from './components/Questionnaire';
import { NpcDialoguePanel } from './components/NpcDialoguePanel';
import { FloatingEvent } from './components/FloatingEvent';
import { RecessPanel } from './components/RecessPanel';
import { useGameStore } from './store/gameStore';
import { hasSave, loadGame, clearSave, installAutoSave } from './store/saveLoad';
import { QtePanel } from './components/QtePanel';
import { useTimeFlow, TimeProgressBar, TimeFlowOverlay } from './components/TimeUI';
import { StageSettlementPanel } from './components/StageSettlementPanel';
import { InterruptModal } from './components/InterruptModal';
import { AutoSkipOverlay } from './components/AutoSkipOverlay';
import { useEffect } from 'react';

// 主界面骨架：顶部状态栏 + 中间主视图 + 底部操作栏（类操作系统面板）
// 未完成开局问卷时，整屏覆盖问卷浮层
// 全局 QTE 浮层：统一在此渲染，避免课间/活动中心重复出现，且切换分页签时始终可见
export default function App() {
  const started = useGameStore((s) => s.started);
  const qte = useGameStore((s) => s.qte);
  const resolveQte = useGameStore((s) => s.resolveQte);
  // 统一在这里检测 timeLeft 消耗，把「时间正在流逝」状态分给挂钟与全局遮罩，避免各组件各自计时
  const flow = useTimeFlow();

  // 启动即尝试续档：若存在有效存档，自动恢复到上次进度（started 置真，问卷不再出现）。
  // 损坏存档直接清除，避免下次启动卡在无效档。随后安装自动存档订阅。
  useEffect(() => {
    if (hasSave()) {
      if (!loadGame()) clearSave();
    }
    installAutoSave();
  }, []);

  return (
    <div className="app-shell">
      <StatusBar flow={flow} />
      <MainView />
      <TimeProgressBar />
      <ActionBar />
      {!started && <Questionnaire />}
      <FloatingEvent />
      <NpcDialoguePanel />
      <RecessPanel />
      {qte && (
        <div className="qte-overlay">
          <QtePanel qte={qte} onResolve={resolveQte} />
        </div>
      )}
      <TimeFlowOverlay flow={flow} />
      {/* 动作驱动时间引擎：托管遮罩 / 强制打断 Modal / 阶段结算面板（后者会锁死时间直到确认） */}
      <AutoSkipOverlay />
      <InterruptModal />
      <StageSettlementPanel />
    </div>
  );
}
