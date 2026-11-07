import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { useGameStore } from './store/gameStore';
import './styles/theme.css';

// 开发环境调试钩子：Vite HMR 会给模块加 ?t= 参数，外部脚本单独 import 会拿到另一个 store 实例，
// 因而在 dev 下把当前实例挂到 window 便于自动化验证；生产构建由 import.meta.env.DEV 剔除。
if (import.meta.env.DEV) {
  (window as Window & { __GAME_STORE__?: typeof useGameStore }).__GAME_STORE__ = useGameStore;
}

// 应用入口：挂载 UI 驱动型主界面（操作系统面板式布局）
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
