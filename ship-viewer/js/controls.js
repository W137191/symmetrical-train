/* 轨道相机控制器：纯原生实现，不依赖 OrbitControls。
   左键拖拽旋转 / 滚轮缩放 / 右键拖拽平移，带阻尼平滑与预设视角。
   相机位置由球坐标（theta 方位角、phi 极角、radius 距离、target 目标点）推导。 */
(function (global) {
  'use strict';

  var T = global.THREE;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // 预设视角：theta 绕 Y 轴（0 = +X 舰艏方向，PI/2 = +Z 正侧），phi 自 +Y 轴起算
  var VIEWS = {
    free:   { label: '自由', theta: Math.PI * 0.24, phi: Math.PI * 0.38, radius: 760, target: [0, 0, 0] },
    side:   { label: '侧视', theta: Math.PI * 0.5,  phi: Math.PI * 0.5,  radius: 660, target: [0, 0, 0] },
    top:    { label: '俯视', theta: Math.PI * 0.25, phi: 0.10,           radius: 700, target: [0, 0, 0] },
    bow:    { label: '艏视', theta: 0,               phi: Math.PI * 0.49, radius: 470, target: [0, 0, 0] },
    stern:  { label: '艉视', theta: Math.PI,         phi: Math.PI * 0.49, radius: 520, target: [0, 0, 0] }
  };

  function createOrbitControls(camera, dom, opts) {
    opts = opts || {};

    // state 为当前值，goal 为目标值；每帧向 goal 阻尼插值
    var state = { theta: 0, phi: 0, radius: 0, target: new T.Vector3() };
    var goal  = { theta: 0, phi: 0, radius: 0, target: new T.Vector3() };

    var damping   = opts.damping   != null ? opts.damping   : 0.14;
    var minRadius = opts.minRadius != null ? opts.minRadius : 55;
    var maxRadius = opts.maxRadius != null ? opts.maxRadius : 620;
    var minPhi    = 0.04;
    var maxPhi    = Math.PI - 0.04;
    var rotateSpeed = opts.rotateSpeed || 0.006;
    var zoomSpeed   = opts.zoomSpeed   || 0.95;
    var panSpeed    = opts.panSpeed    || 0.0016;
    var autoSpeed   = opts.autoSpeed   || 0.10; // 弧度/秒

    var autoRotate = false;
    var dragging = null; // 'rotate' | 'pan' | null
    var lastX = 0, lastY = 0, activePointer = null;

    function setViewImmediate(v) {
      state.theta = goal.theta = v.theta;
      state.phi   = goal.phi   = v.phi;
      state.radius= goal.radius= v.radius;
      state.target.copy(goal.target.fromArray(v.target));
      apply();
    }

    function apply() {
      var sp = Math.sin(state.phi);
      camera.position.set(
        state.target.x + state.radius * sp * Math.cos(state.theta),
        state.target.y + state.radius * Math.cos(state.phi),
        state.target.z + state.radius * sp * Math.sin(state.theta)
      );
      camera.lookAt(state.target);
      camera.updateMatrixWorld(); // 供平移取相机右/上向量使用
    }

    // theta 长时间自转可能膨胀，成对回绕以免阻尼插值走远路
    function normalizeAngle() {
      var turns = Math.floor((goal.theta + Math.PI) / (Math.PI * 2));
      if (turns !== 0) {
        var d = turns * Math.PI * 2;
        goal.theta -= d;
        state.theta -= d;
      }
    }

    function onDown(e) {
      if (e.button !== 0 && e.button !== 2) return;
      dragging = e.button === 0 ? 'rotate' : 'pan';
      lastX = e.clientX; lastY = e.clientY;
      activePointer = e.pointerId;
      if (dom.setPointerCapture) { try { dom.setPointerCapture(e.pointerId); } catch (_) {} }
      dom.style.cursor = dragging === 'pan' ? 'move' : 'grabbing';
    }

    function onMove(e) {
      if (!dragging || (activePointer != null && e.pointerId !== activePointer)) return;
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      if (dragging === 'rotate') {
        goal.theta -= dx * rotateSpeed;
        goal.phi = clamp(goal.phi - dy * rotateSpeed, minPhi, maxPhi);
      } else {
        var scale = goal.radius * panSpeed;
        var right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        var up    = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        goal.target.addScaledVector(right, -dx * scale);
        goal.target.addScaledVector(up,     dy * scale);
      }
    }

    function onUp(e) {
      if (activePointer != null && e.pointerId !== activePointer) return;
      if (dom.releasePointerCapture && activePointer != null) {
        try { dom.releasePointerCapture(activePointer); } catch (_) {}
      }
      dragging = null;
      activePointer = null;
      dom.style.cursor = 'grab';
    }

    function onWheel(e) {
      e.preventDefault();
      var factor = Math.pow(zoomSpeed, -Math.sign(e.deltaY)); // 向上滚拉近
      goal.radius = clamp(goal.radius * factor, minRadius, maxRadius);
    }

    function onContext(e) { e.preventDefault(); }

    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointercancel', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContext);
    dom.style.cursor = 'grab';
    dom.style.touchAction = 'none';

    function update(dt) {
      dt = dt || 1 / 60;
      if (autoRotate && !dragging) goal.theta += autoSpeed * dt;
      normalizeAngle();
      // 与帧率无关的阻尼系数
      var k = 1 - Math.pow(1 - damping, dt * 60);
      state.theta  += (goal.theta  - state.theta)  * k;
      state.phi    += (goal.phi    - state.phi)    * k;
      state.radius += (goal.radius - state.radius) * k;
      state.target.lerp(goal.target, k);
      apply();
    }

    function setView(name) {
      var v = VIEWS[name];
      if (!v) return false;
      goal.theta = v.theta;
      goal.phi = v.phi;
      goal.radius = v.radius;
      goal.target.fromArray(v.target);
      normalizeAngle();
      return true;
    }

    function dispose() {
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContext);
    }

    setViewImmediate(VIEWS.free);

    return {
      update: update,
      setView: setView,
      reset: function () { return setView('free'); },
      setAutoRotate: function (v) { autoRotate = !!v; },
      isAutoRotate: function () { return autoRotate; },
      getState: function () {
        return { theta: state.theta, phi: state.phi, radius: state.radius };
      },
      dispose: dispose,
      VIEWS: VIEWS
    };
  }

  global.OrbitKit = { create: createOrbitControls, VIEWS: VIEWS };
})(window);
