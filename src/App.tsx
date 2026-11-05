import { StatusBar } from './components/StatusBar';
import { MainView } from './components/MainView';
import { ActionBar } from './components/ActionBar';
import { Questionnaire } from './components/Questionnaire';
import { NpcDialoguePanel } from './components/NpcDialoguePanel';
import { FloatingEvent } from './components/FloatingEvent';
import { RecessPanel } from './components/RecessPanel';
import { useGameStore } from './store/gameStore';

// 主界面骨架：顶部状态栏 + 中间主视图 + 底部操作栏（类操作系统面板）
// 未完成开局问卷时，整屏覆盖问卷浮层
export default function App() {
  const started = useGameStore((s) => s.started);
  return (
    <div className="app-shell">
      <StatusBar />
      <MainView />
      <ActionBar />
      {!started && <Questionnaire />}
      <FloatingEvent />
      <NpcDialoguePanel />
      <RecessPanel />
    </div>
  );
}
