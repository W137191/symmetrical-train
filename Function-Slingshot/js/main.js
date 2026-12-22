/* 入口：DOM 就绪后启动游戏；实例挂到 window 便于调试与自动化验证 */
window.addEventListener('DOMContentLoaded', () => {
  window.game = new Game();
});
