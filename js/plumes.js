/* 引擎喷流场：照参考作品的 hf 类，用 InstancedMesh + 自定义 shader 画
 * 等离子喷锥、轴向流动扰动和近喷口白炽核心；远景按最小像素尺寸放大并降亮。
 * 只依赖项目自带的 three.min.js。 */
(function (global) {
  'use strict';

  var THREE = global.THREE;

  function PlumeField(scene, renderer, capacity) {
    this.cap = capacity || 1024;
    this.n = 0;
    this.time = 0;

    // 沿 -X 的 11 圈 × 21 段锥壳，x 从 0 到 -1
    var rings = [0, 0.015, 0.04, 0.08, 0.15, 0.25, 0.38, 0.52, 0.68, 0.84, 1];
    var pos = [], idx = [];
    for (var r = 0; r < rings.length; r++) {
      for (var s = 0; s <= 20; s++) {
        var a = s / 20 * Math.PI * 2;
        pos.push(-rings[r], Math.cos(a), Math.sin(a));
      }
    }
    for (var k = 0; k < rings.length - 1; k++) {
      for (var j = 0; j < 20; j++) {
        var p = k * 21 + j, q = p + 21;
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);

    this.params = new Float32Array(this.cap * 4);
    var attr = new THREE.InstancedBufferAttribute(this.params, 4);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aParams', attr);

    var SH = global.PLUME_SHADERS;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SH.vertex, fragmentShader: SH.fragment,
      uniforms: {
        uTime: { value: 0 }, uGain: { value: 1.2 },
        uViewport: { value: new THREE.Vector2(1, 1) }, uMinRad: { value: 1.3 }
      },
      transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.FrontSide
    });

    this.mesh = new THREE.InstancedMesh(geo, this.mat, this.cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.arr = this.mesh.instanceMatrix.array;

    this._axis = new THREE.Vector3(1, 0, 0);
    this._q = new THREE.Quaternion();
    this._scale = new THREE.Vector3();
    this._mat = new THREE.Matrix4();
  }

  PlumeField.prototype.setViewport = function (w, h, time) {
    this.mat.uniforms.uViewport.value.set(w, h);
    this.time = time || 0;
    this.mat.uniforms.uTime.value = this.time;
  };

  PlumeField.prototype.begin = function () { this.n = 0; };

  // heading 为舰艏方向；喷流沿反方向喷出。side: 0 蓝 / 1 红
  PlumeField.prototype.add = function (p, heading, length, radius, throttle, seed, side, minPx) {
    if (this.n >= this.cap) return;
    this._q.setFromUnitVectors(this._axis, heading);
    this._scale.set(length, radius, radius);
    this._mat.compose(p, this._q, this._scale);
    this._mat.toArray(this.arr, this.n * 16);
    var d = this.n * 4;
    this.params[d] = throttle;
    this.params[d + 1] = seed;
    this.params[d + 2] = side || 0;
    this.params[d + 3] = minPx || 18;
    this.n++;
  };

  PlumeField.prototype.end = function () {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.geometry.attributes.aParams.needsUpdate = true;
  };

  global.PlumeField = PlumeField;
})(window);
