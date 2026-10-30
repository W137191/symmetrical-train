import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// React + TS + Vite：UI 驱动型 Web 应用，非 Canvas 游戏
export default defineConfig({
  plugins: [react()],
});
