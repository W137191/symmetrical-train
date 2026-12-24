/* 启动与主循环：固定子步长保证数值稳定，倍速只改变每帧推进的推演秒数 */
(function () {
  'use strict';

  var canvas = document.getElementById('stage');
  var labels = document.getElementById('labels');
  var intro = document.getElementById('intro');

  var sim = new Simulation();
  var renderer = new Renderer3D(canvas, labels);
  var ui = new UI(sim, renderer);
  var game = new Game(sim, renderer, ui);

  ui.onReset = function () { game.restart(); };

  document.getElementById('intro-btn').addEventListener('click', function () {
    intro.classList.add('is-hidden');
    renderer.playIntro();
    game.startCampaign();
  });

  window.addEventListener('resize', function () { renderer.resize(); });

  var last = performance.now();
  var fpsFrames = 0, fpsLast = last, fps = 0, lastSteps = 0;
  function frame(now) {
    var dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    // fps 统计：每秒刷新一次
    fpsFrames++;
    if (now - fpsLast >= 1000) {
      fps = Math.round(fpsFrames * 1000 / (now - fpsLast));
      fpsFrames = 0;
      fpsLast = now;
    }
    var steps = 0;
    // 子弹时间：关键交战瞬间降速慢放（手动 B 键 / 自动迫近触发）
    var btScale = ui.bulletScale(sim);
    if (!ui.paused && !sim.finished) {
      var delta = dt * CONFIG.TIME_SCALE * ui.speed * btScale;
      steps = Math.max(1, Math.min(40, Math.ceil(delta / 0.5)));
      for (var i = 0; i < steps; i++) sim.step(delta / steps);
    }
    lastSteps = steps;
    renderer.render(sim, dt);
    ui.update(sim, now, fps, lastSteps);
    game.onStep(dt);
    if (window.LaserControl) window.LaserControl.update(dt);
    requestAnimationFrame(frame);
  }

  ui.renderUi();
  requestAnimationFrame(frame);

  // 调试入口：可在控制台直接查看或修改推演状态
  window.DEMO = { sim: sim, renderer: renderer, ui: ui, game: game };
})();
