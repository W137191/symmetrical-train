/* 后处理管线：照参考作品的 Three.js 渲染栈实现
 * HDR 半浮点 RT → RenderPass → 自研 TAA（Halton 抖动 + 邻域钳制 + 重投影）
 * → UnrealBloom(5 级) → 镜头耀斑/鬼影 → FXAA → ACES + sRGB 输出
 * 只依赖项目自带的 three.min.js，不引入任何外部模块。 */
(function (global) {
  'use strict';

  var V2 = global.THREE.Vector2;
  var M4 = global.THREE.Matrix4;

  var VS_QUAD = [
    'varying vec2 vUv;',
    'void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
  ].join('\n');

  var FS_COPY = [
    'uniform sampler2D tDiffuse;',
    'varying vec2 vUv;',
    'void main() { gl_FragColor = texture2D(tDiffuse, vUv); }'
  ].join('\n');

  // TAA：3×3 邻域钳制历史帧，按相机矩阵重投影，抑制镜头运动时的拖影
  var FS_TAA = [
    'uniform sampler2D tCurrent;',
    'uniform sampler2D tHistory;',
    'uniform sampler2D tDepth;',
    'uniform mat4 uCamWorld;',
    'uniform mat4 uPrevViewProj;',
    'uniform mat4 uInvProj;',
    'uniform vec2 uTexel;',
    'uniform vec2 uJitter;',
    'uniform float uBlend;',
    'uniform float uHasHistory;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec3 c = texture2D(tCurrent, vUv).rgb;',
    '  if (uHasHistory < 0.5) { gl_FragColor = vec4(c, 1.0); return; }',
    '  vec3 mn = c, mx = c;',
    '  for (int i = -1; i <= 1; i++) {',
    '    for (int j = -1; j <= 1; j++) {',
    '      vec3 s = texture2D(tCurrent, vUv + vec2(float(i), float(j)) * uTexel).rgb;',
    '      mn = min(mn, s); mx = max(mx, s);',
    '    }',
    '  }',
    '  float d = texture2D(tDepth, vUv).x * 2.0 - 1.0;',
    '  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;',
    '  vec4 vp = uInvProj * vec4(ndc, d, 1.0);',
    '  vec3 viewPos = vp.xyz / max(abs(vp.w), 1.0e-6);',
    '  vec4 worldPos = uCamWorld * vec4(viewPos, 1.0);',
    '  vec4 prev = uPrevViewProj * worldPos;',
    '  vec2 prevUv = prev.xy / max(prev.w, 1.0e-6) * 0.5 + 0.5;',
    '  vec3 hist = texture2D(tHistory, clamp(prevUv, 0.0, 1.0)).rgb;',
    '  hist = clamp(hist, mn, mx);',
    '  gl_FragColor = vec4(mix(hist, c, uBlend), 1.0);',
    '}'
  ].join('\n');

  var FS_HIGH_PASS = [
    'uniform sampler2D tDiffuse;',
    'uniform float luminosityThreshold;',
    'uniform float smoothWidth;',
    'varying vec2 vUv;',
    'float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
    'void main() {',
    '  vec4 texel = texture2D(tDiffuse, vUv);',
    '  float a = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, lum(texel.xyz));',
    '  gl_FragColor = texel * a;',
    '}'
  ].join('\n');

  var FS_BLUR = [
    '#include <common>',
    'varying vec2 vUv;',
    'uniform sampler2D colorTexture;',
    'uniform vec2 invSize;',
    'uniform vec2 direction;',
    'uniform float centerWeight;',
    'uniform float gaussianOffsets[KERNEL_PAIRS];',
    'uniform float gaussianWeights[KERNEL_PAIRS];',
    'void main() {',
    '  vec3 sum = texture2D(colorTexture, vUv).rgb * centerWeight;',
    '  for (int i = 0; i < KERNEL_PAIRS; i++) {',
    '    vec2 o = direction * invSize * gaussianOffsets[i];',
    '    sum += (texture2D(colorTexture, vUv + o).rgb + texture2D(colorTexture, vUv - o).rgb) * gaussianWeights[i];',
    '  }',
    '  gl_FragColor = vec4(sum, 1.0);',
    '}'
  ].join('\n');

  var FS_BLOOM_COMPOSITE = [
    'varying vec2 vUv;',
    'uniform sampler2D tBase;',
    'uniform sampler2D blurTexture1;',
    'uniform sampler2D blurTexture2;',
    'uniform sampler2D blurTexture3;',
    'uniform sampler2D blurTexture4;',
    'uniform sampler2D blurTexture5;',
    'uniform float bloomStrength;',
    'uniform float bloomRadius;',
    'uniform float bloomFactors[NUM_MIPS];',
    'uniform vec3 bloomTintColors[NUM_MIPS];',
    'float lerpBloomFactor(const in float f) { return mix(f, 1.2 - f, bloomRadius); }',
    'void main() {',
    '  vec3 bloom = 3.0 * bloomStrength * (',
    '    lerpBloomFactor(bloomFactors[0]) * bloomTintColors[0] * texture2D(blurTexture1, vUv).rgb +',
    '    lerpBloomFactor(bloomFactors[1]) * bloomTintColors[1] * texture2D(blurTexture2, vUv).rgb +',
    '    lerpBloomFactor(bloomFactors[2]) * bloomTintColors[2] * texture2D(blurTexture3, vUv).rgb +',
    '    lerpBloomFactor(bloomFactors[3]) * bloomTintColors[3] * texture2D(blurTexture4, vUv).rgb +',
    '    lerpBloomFactor(bloomFactors[4]) * bloomTintColors[4] * texture2D(blurTexture5, vUv).rgb',
    '  );',
    '  vec3 base = texture2D(tBase, vUv).rgb;',
    '  gl_FragColor = vec4(base + bloom, 1.0);',
    '}'
  ].join('\n');

  // 参考作品的镜头耀斑：光晕环 + 横向拉丝 + 沿太阳—画面中心轴的鬼影
  var FS_FLARE = [
    'precision highp float;',
    'uniform sampler2D tDiffuse;',
    'uniform float uVis;',
    'uniform float uAspect;',
    'uniform vec2 uSun;',
    'uniform float uIntensity;',
    'varying vec2 vUv;',
    'vec3 ghost(vec2 p, vec2 g, float rad, vec3 col) {',
    '  float d = length(p - g);',
    '  float a = smoothstep(rad, rad * 0.55, d);',
    '  float ring = exp(-pow((d - rad * 0.8) / (rad * 0.12), 2.0)) * 0.6;',
    '  return col * (a * 0.55 + ring);',
    '}',
    'void main() {',
    '  vec4 base = texture2D(tDiffuse, vUv);',
    '  vec3 col = base.rgb;',
    '  if (uVis > 0.002) {',
    '    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);',
    '    vec2 s = (uSun - 0.5) * vec2(uAspect, 1.0);',
    '    vec2 d = p - s;',
    '    float r = length(d);',
    '    vec3 f = vec3(0.0);',
    '    f += vec3(0.55, 0.75, 1.0) * exp(-pow((r - 0.30) / 0.045, 2.0)) * 0.045;',
    '    f += vec3(1.0, 0.75, 0.5) * exp(-pow((r - 0.52) / 0.09, 2.0)) * 0.02;',
    '    f += vec3(0.45, 0.65, 1.0) * exp(-abs(d.y) * 120.0) * exp(-abs(d.x) * 2.6) * 0.35;',
    '    f += ghost(p, s * 0.42, 0.035, vec3(0.35, 0.6, 1.0)) * 0.05;',
    '    f += ghost(p, s * 0.10, 0.060, vec3(1.0, 0.6, 0.3)) * 0.035;',
    '    f += ghost(p, -s * 0.35, 0.090, vec3(0.5, 1.0, 0.7)) * 0.03;',
    '    f += ghost(p, -s * 0.75, 0.050, vec3(1.0, 0.5, 0.8)) * 0.04;',
    '    f += ghost(p, -s * 1.25, 0.150, vec3(0.4, 0.6, 1.0)) * 0.025;',
    '    col += f * uVis * uIntensity;',
    '  }',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  // SMAA 失败时的兜底：单 pass FXAA
  var FS_FXAA = [
    'uniform sampler2D tDiffuse;',
    'uniform vec2 uTexel;',
    'varying vec2 vUv;',
    'float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }',
    'void main() {',
    '  vec3 rgbNW = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * uTexel).rgb;',
    '  vec3 rgbNE = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * uTexel).rgb;',
    '  vec3 rgbSW = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * uTexel).rgb;',
    '  vec3 rgbSE = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * uTexel).rgb;',
    '  vec3 rgbM  = texture2D(tDiffuse, vUv).rgb;',
    '  float lNW = lum(rgbNW), lNE = lum(rgbNE), lSW = lum(rgbSW), lSE = lum(rgbSE), lM = lum(rgbM);',
    '  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));',
    '  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));',
    '  if (lMax - lMin < max(0.0312, lMax * 0.125)) { gl_FragColor = vec4(rgbM, 1.0); return; }',
    '  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));',
    '  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 1.0 / 128.0);',
    '  float rcpDir = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);',
    '  dir = clamp(dir * rcpDir, -8.0, 8.0) * uTexel;',
    '  vec3 rgbA = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +',
    '                     texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);',
    '  vec3 rgbB = rgbA * 0.5 + 0.25 * (texture2D(tDiffuse, vUv + dir * -0.5).rgb +',
    '                                    texture2D(tDiffuse, vUv + dir *  0.5).rgb);',
    '  float lB = lum(rgbB);',
    '  gl_FragColor = vec4((lB < lMin || lB > lMax) ? rgbA : rgbB, 1.0);',
    '}'
  ].join('\n');

  // ACES Filmic + sRGB，矩阵与 Three.js OutputPass 一致
  var FS_OUTPUT = [
    'uniform sampler2D tDiffuse;',
    'uniform float uExposure;',
    'varying vec2 vUv;',
    'vec3 aces(vec3 color) {',
    '  const mat3 IN = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));',
    '  const mat3 OUT = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));',
    '  color = IN * (color * (uExposure / 0.6));',
    '  color = (color * (color + 0.0245786) - 0.000090537) / (color * (0.983729 * color + 0.4329510) + 0.238081);',
    '  return clamp(OUT * color, 0.0, 1.0);',
    '}',
    'vec3 toSrgb(vec3 c) {',
    '  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));',
    '}',
    'void main() { gl_FragColor = vec4(toSrgb(aces(texture2D(tDiffuse, vUv).rgb)), 1.0); }'
  ].join('\n');

  function halton(index, base) {
    var f = 1, r = 0, i = index;
    while (i > 0) { f /= base; r += (i % base) * f; i = Math.floor(i / base); }
    return r;
  }

  function PostFX(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = true;
    this.taaEnabled = true;
    this.bloomEnabled = true;
    this.flareEnabled = true;
    this.exposure = 1.1;

    this.quadScene = new global.THREE.Scene();
    this.quadCam = new global.THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new global.THREE.Mesh(new global.THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    this.hdrType = renderer.capabilities.isWebGL2 ? global.THREE.HalfFloatType : global.THREE.UnsignedByteType;
    this.width = 1; this.height = 1;
    this.frame = 0;
    this.jitter = new V2();
    this.hasHistory = false;
    this.prevViewProj = new M4();
    this.projNoJitter = new M4();
    this.curViewProj = new M4();
    this.invProj = new M4();
    this.sunUv = new V2(0.5, 0.5);
    this.sunVisible = false;
    this._savedP00 = 0; this._savedP11 = 0;
    this._jitterApplied = false;

    this.matCopy = this._material(FS_COPY, { tDiffuse: { value: null } });

    this.matTaa = this._material(FS_TAA, {
      tCurrent: { value: null }, tHistory: { value: null }, tDepth: { value: null },
      uCamWorld: { value: new M4() }, uPrevViewProj: { value: new M4() }, uInvProj: { value: new M4() },
      uTexel: { value: new V2(1, 1) }, uJitter: { value: new V2() },
      uBlend: { value: 0.12 }, uHasHistory: { value: 0 }
    });

    this.matHighPass = this._material(FS_HIGH_PASS, {
      tDiffuse: { value: null }, luminosityThreshold: { value: 1.2 }, smoothWidth: { value: 0.01 }
    });

    this.nMips = 5;
    this.blurMaterials = [];
    var kernels = [6, 10, 14, 18, 22];
    for (var k = 0; k < this.nMips; k++) this.blurMaterials.push(this._blurMaterial(kernels[k]));

    this.matBloom = this._material(FS_BLOOM_COMPOSITE, {
      tBase: { value: null },
      blurTexture1: { value: null }, blurTexture2: { value: null }, blurTexture3: { value: null },
      blurTexture4: { value: null }, blurTexture5: { value: null },
      bloomStrength: { value: 0.34 }, bloomRadius: { value: 0.5 },
      // 注意：本版本 three 的 uniform 数组必须用 Float32Array；
      // 传普通数组会上传失败，合成读到 NaN 后整帧变黑。
      bloomFactors: { value: new Float32Array([1, 0.8, 0.6, 0.4, 0.2]) },
      bloomTintColors: { value: new Float32Array([
        1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1
      ]) }
    });
    this.matBloom.defines = { NUM_MIPS: this.nMips };

    this.matFlare = this._material(FS_FLARE, {
      tDiffuse: { value: null }, uSun: { value: this.sunUv }, uAspect: { value: 1 },
      uVis: { value: 0 }, uIntensity: { value: 1 }
    });
    this.matFxaa = this._material(FS_FXAA, { tDiffuse: { value: null }, uTexel: { value: new V2(1, 1) } });
    this.matOutput = this._material(FS_OUTPUT, { tDiffuse: { value: null }, uExposure: { value: this.exposure } });

    // SMAA：边缘检测 → 权重计算（查表）→ 邻域混合，三段 shader 与两张查找表均本地化
    var SH = global.SMAA_SHADERS;
    this.smaa = null;
    if (SH) {
      var area = this._dataTexture(SH.area, global.THREE.LinearFilter, global.THREE.LinearFilter);
      var search = this._dataTexture(SH.search, global.THREE.NearestFilter, global.THREE.NearestFilter);
      var edgeDefs = Object.assign({}, SH.edges.defines);
      var weightDefs = Object.assign({}, SH.weights.defines);
      this.smaa = {
        edges: new global.THREE.ShaderMaterial({
          defines: edgeDefs, uniforms: Object.assign({}, SH.edges.uniforms),
          vertexShader: SH.edges.vertexShader, fragmentShader: SH.edges.fragmentShader,
          depthTest: false, depthWrite: false
        }),
        weights: new global.THREE.ShaderMaterial({
          defines: weightDefs, uniforms: Object.assign({}, SH.weights.uniforms),
          vertexShader: SH.weights.vertexShader, fragmentShader: SH.weights.fragmentShader,
          depthTest: false, depthWrite: false
        }),
        blend: new global.THREE.ShaderMaterial({
          uniforms: Object.assign({}, SH.blend.uniforms),
          vertexShader: SH.blend.vertexShader, fragmentShader: SH.blend.fragmentShader,
          depthTest: false, depthWrite: false
        }),
        area: area, search: search
      };
      this.smaa.weights.uniforms.tArea.value = area;
      this.smaa.weights.uniforms.tSearch.value = search;
    }

    this._allocate(1, 1);
  }

  PostFX.prototype._material = function (fragmentShader, uniforms) {
    return new global.THREE.ShaderMaterial({
      vertexShader: VS_QUAD, fragmentShader: fragmentShader, uniforms: uniforms,
      depthTest: false, depthWrite: false
    });
  };

  PostFX.prototype._blurMaterial = function (kernelSize) {
    var kernel = [], sigma = kernelSize / 3;
    for (var i = 0; i < kernelSize; i++) kernel.push(0.39894 * Math.exp(-0.5 * i * i / (sigma * sigma)) / sigma);
    var offsets = [], weights = [];
    for (var j = 1; j < kernelSize; j += 2) {
      var a = kernel[j], b = j + 1 < kernelSize ? kernel[j + 1] : 0;
      var sum = a + b || 1;
      offsets.push((j * a + (j + 1) * b) / sum);
      weights.push(sum);
    }
    var m = this._material(FS_BLUR, {
      colorTexture: { value: null }, invSize: { value: new V2(0.5, 0.5) },
      direction: { value: new V2(1, 0) }, centerWeight: { value: kernel[0] },
      gaussianOffsets: { value: new Float32Array(offsets) },
      gaussianWeights: { value: new Float32Array(weights) }
    });
    m.defines = { KERNEL_PAIRS: offsets.length };
    return m;
  };

  PostFX.prototype._dataTexture = function (uri, minFilter, magFilter) {
    var img = new Image();
    var tex = new global.THREE.Texture(img);
    tex.minFilter = minFilter;
    tex.magFilter = magFilter;
    tex.generateMipmaps = false;
    tex.flipY = false;
    img.onload = function () { tex.needsUpdate = true; };
    img.src = uri;
    return tex;
  };

  PostFX.prototype._rt = function (w, h, withDepth) {
    var opt = {
      type: this.hdrType, depthBuffer: !!withDepth, stencilBuffer: false,
      minFilter: global.THREE.LinearFilter, magFilter: global.THREE.LinearFilter
    };
    if (withDepth) {
      var dt = new global.THREE.DepthTexture(w, h);
      dt.type = global.THREE.UnsignedIntType;
      opt.depthTexture = dt;
    }
    return new global.THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), opt);
  };

  PostFX.prototype._allocate = function (w, h) {
    var self = this;
    ['rtScene', 'histA', 'histB', 'rtBloomComposite', 'rtCombined', 'rtAA', 'rtEdges', 'rtWeights'].forEach(function (k) {
      if (self[k]) self[k].dispose();
    });
    this.rtScene = this._rt(w, h, true);
    this.histA = this._rt(w, h, false);
    this.histB = this._rt(w, h, false);
    this.rtBloomComposite = this._rt(w, h, false);
    this.rtCombined = this._rt(w, h, false);
    this.rtAA = this._rt(w, h, false);
    this.rtEdges = this._rt(w, h, false);
    this.rtWeights = this._rt(w, h, false);
    if (this.smaa) {
      this.smaa.weights.uniforms.tDiffuse.value = this.rtEdges.texture;
      this.smaa.blend.uniforms.tDiffuse.value = this.rtWeights.texture;
      this.smaa.blend.uniforms.tColor.value = this.rtCombined.texture;
      this.smaa.edges.uniforms.resolution.value.set(1 / w, 1 / h);
      this.smaa.weights.uniforms.resolution.value.set(1 / w, 1 / h);
      this.smaa.blend.uniforms.resolution.value.set(1 / w, 1 / h);
    }

    if (this.rtBright) this.rtBright.dispose();
    if (this.rtH) this.rtH.forEach(function (r) { r.dispose(); });
    if (this.rtV) this.rtV.forEach(function (r) { r.dispose(); });
    this.rtBright = this._rt(Math.round(w / 2), Math.round(h / 2), false);
    this.rtH = []; this.rtV = [];
    var bw = Math.round(w / 2), bh = Math.round(h / 2);
    for (var i = 0; i < this.nMips; i++) {
      this.rtH.push(this._rt(bw, bh, false));
      this.rtV.push(this._rt(bw, bh, false));
      this.blurMaterials[i].uniforms.invSize.value.set(1 / bw, 1 / bh);
      bw = Math.round(bw / 2); bh = Math.round(bh / 2);
    }
    this.matTaa.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.matFxaa.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.matFlare.uniforms.uAspect.value = w / h;
    this.reset();
  };

  PostFX.prototype.resize = function () {
    var v = this.renderer.getDrawingBufferSize(new V2());
    var w = Math.max(1, Math.round(v.x)), h = Math.max(1, Math.round(v.y));
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this._allocate(w, h);
  };

  PostFX.prototype.reset = function () { this.hasHistory = false; this.frame = 0; };

  PostFX.prototype._quad = function (mat, target, clear) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target || null);
    if (clear) this.renderer.clear(true, true, true);
    this.renderer.render(this.quadScene, this.quadCam);
  };

  // 在场景渲染前注入 8 帧 Halton 抖动；只在本对象内部保存/恢复原始投影
  PostFX.prototype.beginFrame = function () {
    if (!this.enabled || !this.taaEnabled) return;
    var p = this.camera.projectionMatrix.elements;
    this._savedP00 = p[0]; this._savedP11 = p[5];
    this.projNoJitter.copy(this.camera.projectionMatrix);
    var idx = this.frame++ % 8;
    this.jitter.set((halton(idx + 1, 2) - 0.5) * 2 / this.width, (halton(idx + 1, 3) - 0.5) * 2 / this.height);
    p[8] = this.jitter.x; p[9] = this.jitter.y;
    this._jitterApplied = true;
  };

  PostFX.prototype.endScene = function () {
    if (!this._jitterApplied) return;
    this.camera.projectionMatrix.elements[8] = 0;
    this.camera.projectionMatrix.elements[9] = 0;
    this._jitterApplied = false;
    this.projNoJitter.copy(this.camera.projectionMatrix);
    this.invProj.copy(this.camera.projectionMatrixInverse);
    this.camera.updateMatrixWorld(true);
    this.curViewProj.multiplyMatrices(this.projNoJitter, this.camera.matrixWorldInverse);
  };

  PostFX.prototype.setSun = function (uv, visible) {
    this.sunUv.copy(uv);
    this.sunVisible = !!visible;
  };

  PostFX.prototype.render = function () {
    var r = this.renderer;
    if (!this.enabled) return;
    this.resize();
    var prevAutoClear = r.autoClear;

    // 主场景 → HDR RT（抖动仍留在投影矩阵上）
    r.autoClear = true;
    r.setRenderTarget(this.rtScene);
    r.clear(true, true, true);
    r.render(this.scene, this.camera);
    r.autoClear = false;

    var current = this.rtScene.texture;

    // TAA
    if (this.taaEnabled) {
      this.endScene();
      var u = this.matTaa.uniforms;
      u.tCurrent.value = current;
      u.tDepth.value = this.rtScene.depthTexture;
      u.tHistory.value = this.histA.texture;
      u.uCamWorld.value.copy(this.camera.matrixWorld);
      u.uPrevViewProj.value.copy(this.hasHistory ? this.prevViewProj : this.curViewProj);
      u.uInvProj.value.copy(this.invProj);
      u.uJitter.value.copy(this.jitter);
      u.uHasHistory.value = this.hasHistory ? 1 : 0;
      this._quad(this.matTaa, this.histB, true);
      current = this.histB.texture;
      var tmp = this.histA; this.histA = this.histB; this.histB = tmp;
      this.prevViewProj.copy(this.curViewProj);
      this.hasHistory = true;
    }

    // 不开 Bloom 时直接拷贝当前颜色；开 Bloom 时由合成 shader 一次写出「底色 + 泛光」
    if (!this.bloomEnabled) {
      this.matCopy.uniforms.tDiffuse.value = current;
      this._quad(this.matCopy, this.rtCombined, true);
    }

    // UnrealBloom：高亮提取 → 5 级横竖模糊 → 加权合成（含底色，单次写入）
    if (this.bloomEnabled) {
      this.matHighPass.uniforms.tDiffuse.value = current;
      this._quad(this.matHighPass, this.rtBright, true);
      var src = this.rtBright;
      for (var i = 0; i < this.nMips; i++) {
        var m = this.blurMaterials[i];
        m.uniforms.colorTexture.value = src.texture;
        m.uniforms.direction.value.set(1, 0);
        this._quad(m, this.rtH[i], true);
        m.uniforms.colorTexture.value = this.rtH[i].texture;
        m.uniforms.direction.value.set(0, 1);
        this._quad(m, this.rtV[i], true);
        src = this.rtV[i];
      }
      var bc = this.matBloom.uniforms;
      bc.blurTexture1.value = this.rtV[0].texture;
      bc.blurTexture2.value = this.rtV[1].texture;
      bc.blurTexture3.value = this.rtV[2].texture;
      bc.blurTexture4.value = this.rtV[3].texture;
      bc.blurTexture5.value = this.rtV[4].texture;
      bc.tBase.value = current;
      this._quad(this.matBloom, this.rtCombined, true);
    }

    // 屏幕空间耀斑（太阳在画面内才生效）
    if (this.flareEnabled && this.sunVisible) {
      this.matFlare.uniforms.tDiffuse.value = this.rtCombined.texture;
      this.matFlare.uniforms.uVis.value = 1;
      this._quad(this.matFlare, this.rtAA, true);
      this.matCopy.uniforms.tDiffuse.value = this.rtAA.texture;
      this._quad(this.matCopy, this.rtCombined, true);
    }

    // 抗锯齿 → ACES + sRGB → 屏幕。优先 SMAA（三段），缺数据时退回 FXAA
    if (this.smaa) {
      this.smaa.edges.uniforms.tDiffuse.value = this.rtCombined.texture;
      this._quad(this.smaa.edges, this.rtEdges, true);
      this.smaa.blend.uniforms.tColor.value = this.rtCombined.texture;
      this._quad(this.smaa.weights, this.rtWeights, true);
      this._quad(this.smaa.blend, this.rtAA, true);
    } else {
      this.matFxaa.uniforms.tDiffuse.value = this.rtCombined.texture;
      this._quad(this.matFxaa, this.rtAA, true);
    }
    this.matOutput.uniforms.tDiffuse.value = this.rtAA.texture;
    this.matOutput.uniforms.uExposure.value = this.exposure;
    this._quad(this.matOutput, null, true);

    r.setRenderTarget(null);
    r.autoClear = prevAutoClear;
  };

  global.PostFX = PostFX;
})(window);
