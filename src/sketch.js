import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 uRtSize;
uniform vec2 uNormalSize;
uniform float uPixelRatio;
uniform float uNear;
uniform float uFar;
uniform float uMode; // 0 colored pencil, 1 graphite, 2 crisp line art, 3 raw color
uniform float uHatch;
uniform float uEdge;
uniform float uWobble;
uniform float uAsh;
uniform float uMarsh;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float linearDist(float depth) {
  float viewZ = (uNear * uFar) / ((uFar - uNear) * depth - uFar);
  return -viewZ;
}

vec3 softClip(vec3 x) {
  x = max(x, vec3(0.0));
  vec3 hi = 0.85 + 0.15 * (1.0 - exp(-max(x - vec3(0.85), vec3(0.0)) / 0.15));
  return mix(x, hi, step(vec3(0.85), x));
}

vec3 sampleSrgb(vec2 uv) {
  vec3 c = softClip(texture2D(tColor, clamp(uv, 0.001, 0.999)).rgb);
  return pow(c, vec3(1.0 / 2.2));
}

float lumaOf(vec3 s) {
  return dot(s, vec3(0.299, 0.587, 0.114));
}

float lumaAt(vec2 uv) {
  return lumaOf(sampleSrgb(uv));
}

vec3 normAt(vec2 uv) {
  return texture2D(tNormal, clamp(uv, 0.001, 0.999)).xyz * 2.0 - 1.0;
}

float hatchStroke(vec2 fragCss, float deg, float sp, float wd, float sd) {
  float a = radians(deg);
  float ca = cos(a), sa = sin(a);
  vec2 p = vec2(ca * fragCss.x - sa * fragCss.y, sa * fragCss.x + ca * fragCss.y);
  p += vec2(sd * 37.0, sd * 71.0);
  p.x += (vnoise(vec2(p.y * 0.016, sd * 5.0)) - 0.5) * 3.0;
  float u = fract(p.x / sp);
  float d = abs(u - 0.5) * sp;
  float w = wd * (0.78 + 0.44 * vnoise(vec2(p.y * 0.11, sd * 9.0)));
  float line = 1.0 - smoothstep(w * 0.42, w, d);
  float along = vnoise(vec2(p.y * 0.048 + sd * 11.0, sd * 2.3));
  line *= smoothstep(0.14, 0.52, along);
  return line;
}

void main() {
  vec2 px = 1.0 / uRtSize;
  vec2 fragCss = vUv * uRtSize / uPixelRatio;

  vec2 wob = vec2(vnoise(fragCss * 0.55), vnoise(fragCss * 0.55 + 19.3)) - 0.5;
  vec2 uv = vUv + wob * px * (1.7 * uWobble * uPixelRatio);

  if (uMode > 2.5) {
    vec3 c = sampleSrgb(vUv);
    float dC = linearDist(texture2D(tDepth, uv).x);
    float dE = linearDist(texture2D(tDepth, uv + vec2(px.x, 0.0)).x);
    float dN = linearDist(texture2D(tDepth, uv + vec2(0.0, px.y)).x);
    float e = smoothstep(0.012, 0.04, (abs(dE - dC) + abs(dN - dC)) / max(dC, 1.0));
    gl_FragColor = vec4(mix(c, c * 0.4, e * 0.45), 1.0);
    return;
  }

  vec3 baseCol = sampleSrgb(uv);
  float dC = linearDist(texture2D(tDepth, uv).x);
  float dW = linearDist(texture2D(tDepth, uv - vec2(px.x, 0.0)).x);
  float dE = linearDist(texture2D(tDepth, uv + vec2(px.x, 0.0)).x);
  float dS = linearDist(texture2D(tDepth, uv - vec2(0.0, px.y)).x);
  float dN = linearDist(texture2D(tDepth, uv + vec2(0.0, px.y)).x);
  float dLap = abs(dW + dE + dS + dN - 4.0 * dC) / max(dC, 1.0);
  float depthEdge = smoothstep(0.010, 0.032, dLap);

  vec2 npx = 1.0 / uNormalSize;
  float nd = length(normAt(uv + vec2(npx.x, 0.0)) - normAt(uv - vec2(npx.x, 0.0)))
           + length(normAt(uv + vec2(0.0, npx.y)) - normAt(uv - vec2(0.0, npx.y)))
           + 0.5 * length(normAt(uv + npx) - normAt(uv - npx));
  float normalEdge = smoothstep(1.08, 1.95, nd);

  float cL = lumaOf(baseCol);
  float lL = lumaAt(uv - vec2(px.x * 2.2, 0.0));
  float rL = lumaAt(uv + vec2(px.x * 2.2, 0.0));
  float dL = lumaAt(uv - vec2(0.0, px.y * 2.2));
  float uL = lumaAt(uv + vec2(0.0, px.y * 2.2));
  float softL = (cL * 2.0 + lL + rL + dL + uL) / 6.0;
  float ringL = (lumaAt(uv - vec2(px.x * 4.0, 0.0)) + lumaAt(uv + vec2(px.x * 4.0, 0.0))
               + lumaAt(uv - vec2(0.0, px.y * 4.0)) + lumaAt(uv + vec2(0.0, px.y * 4.0))) * 0.25;

  float drop = max(softL - cL, (ringL - cL) * 0.82);
  float detailInk = smoothstep(0.075, 0.28, drop);
  float toneL = mix(cL, softL, 0.6);

  float paperTooth = vnoise(fragCss * 0.9) * 0.6 + vnoise(fragCss * 2.3) * 0.4;
  float pulp = vnoise(fragCss * 0.022);

  float fog = smoothstep(200.0, 1900.0, dC);
  float distAtten = mix(1.0, 0.68, clamp(dC / 1800.0, 0.0, 1.0));

  vec3 col;

  if (uMode < 0.5) {
    // ============ COLORED PENCIL (彩铅) ============
    vec3 sceneCol = baseCol;
    float uPaper = clamp(max(uAsh, uMarsh * 0.55), 0.0, 1.0);
    // Medium cool-grey toned drawing paper: charcoal pigments draw darker, ember/ochre pencils glow brighter, outlines crisp.
    vec3 ashPaper = mix(vec3(0.56, 0.54, 0.56), vec3(0.56, 0.62, 0.61), clamp(uMarsh, 0.0, 1.0) * (1.0 - uAsh));
    vec3 paperBase = mix(vec3(0.97, 0.952, 0.915), ashPaper, uPaper);
    vec3 paperCol = paperBase * (0.975 + 0.03 * pulp + 0.016 * (paperTooth - 0.5));

    float scumble = hatchStroke(fragCss, -34.0, 4.6, 1.05, 7.0);
    float toothFactor = mix(0.76 + 0.38 * paperTooth, 0.88 + 0.24 * paperTooth, uPaper);

    float pigmentAlpha = clamp(0.92 - (toneL - 0.32) * 0.58, mix(0.38, 0.56, uPaper), 0.95) * toothFactor;
    pigmentAlpha *= (0.88 + 0.2 * scumble * (0.6 + 0.6 * (1.0 - toneL)));
    float lScene = lumaOf(sceneCol);
    vec3 vivid = clamp(mix(vec3(lScene), sceneCol, mix(1.32, 1.56, uAsh)), 0.0, 1.0);

    col = mix(paperCol, vivid, clamp(pigmentAlpha, 0.0, 0.95));
    // Hot emissive lava/Eye highlights retain luminous colour on dark toned paper
    col = mix(col, vivid, uAsh * smoothstep(0.58, 0.95, lScene) * 0.8);

    float h1 = hatchStroke(fragCss, -32.0, 6.2, 1.15, 1.0) * smoothstep(0.68, 0.50, toneL);
    float h2 = hatchStroke(fragCss, 39.0, 5.8, 1.25, 2.0) * smoothstep(0.50, 0.34, toneL);
    float h3 = hatchStroke(fragCss, -76.0, 5.0, 1.35, 3.0) * smoothstep(0.33, 0.19, toneL);
    float hatch = 1.0 - (1.0 - h1) * (1.0 - h2) * (1.0 - h3);
    hatch *= uHatch * (0.72 + 0.4 * paperTooth);

    vec3 hueInk = mix(vivid * 0.42, mix(vec3(0.18, 0.15, 0.12), vec3(0.13, 0.06, 0.05), uAsh), 0.38);
    col = mix(col, hueInk, clamp(hatch * 0.58, 0.0, 0.85));

    vec3 outlineCol = mix(vec3(0.20, 0.155, 0.115), vivid * 0.28, 0.45);
    outlineCol = mix(outlineCol, mix(vec3(0.10, 0.05, 0.04), vivid * 0.25, 0.4), uAsh);
    float edge = max(depthEdge, normalEdge) * uEdge * distAtten;
    edge = clamp(pow(edge, 0.85), 0.0, 1.0);
    float det = detailInk * uEdge * mix(1.0, 0.55, clamp(dC / 1000.0, 0.0, 1.0));

    col = mix(col, outlineCol, clamp(det * 0.88, 0.0, 0.9));
    col = mix(col, mix(outlineCol, vec3(0.14, 0.11, 0.09), 0.35), clamp(edge * 0.94, 0.0, 0.95));

    vec3 hazeCol = mix(vec3(0.82, 0.86, 0.83), vec3(0.52, 0.36, 0.38), uAsh);
    hazeCol = mix(hazeCol, vec3(0.48, 0.58, 0.57), clamp(uMarsh, 0.0, 1.0) * 0.6);
    col = mix(col, hazeCol, fog * mix(0.24, 0.20, uPaper));
  } else if (uMode < 1.5) {
    // ============ GRAPHITE PENCIL (黑白铅笔) ============
    vec3 s = baseCol;
    float gl = lumaOf(s);
    float uPaper = clamp(max(uAsh, uMarsh * 0.6), 0.0, 1.0);
    vec3 paperCol = mix(vec3(0.97, 0.952, 0.915), mix(vec3(0.42, 0.39, 0.37), vec3(0.45, 0.50, 0.50), uMarsh * 0.5), uPaper)
                  * (0.975 + 0.025 * pulp + 0.016 * (paperTooth - 0.5));
    float gTone = mix(gl, toneL, 0.4);
    float h1 = hatchStroke(fragCss, -32.0, 6.4, 1.22, 1.0) * smoothstep(0.67, 0.49, gTone);
    float h2 = hatchStroke(fragCss, 39.0, 5.9, 1.32, 2.0) * smoothstep(0.50, 0.33, gTone);
    float h3 = hatchStroke(fragCss, -76.0, 5.1, 1.45, 3.0) * smoothstep(0.33, 0.19, gTone);
    float h4 = hatchStroke(fragCss, 9.0, 4.4, 1.6, 4.0) * smoothstep(0.20, 0.07, gTone);
    float hatch = 1.0 - (1.0 - h1) * (1.0 - h2) * (1.0 - h3) * (1.0 - h4);
    hatch *= uHatch * (0.7 + 0.48 * paperTooth);
    float wash = clamp((0.62 - gTone) * 0.36, 0.0, 0.24) * uHatch * (0.7 + 0.5 * paperTooth);
    float shadeInk = clamp(wash + hatch * 0.78, 0.0, 0.9) + clamp((0.85 - gTone) * 0.32, 0.0, 0.28);
    float edge = clamp(max(depthEdge, normalEdge) * uEdge * distAtten, 0.0, 1.0);
    float det = detailInk * uEdge * mix(1.0, 0.3, clamp(dC / 220.0, 0.0, 1.0));
    float density = 1.0 - (1.0 - clamp(shadeInk, 0.0, 0.9)) * (1.0 - det * 0.88) * (1.0 - edge * 0.96);
    density = mix(density * (0.88 + 0.18 * paperTooth), density * 0.3, fog);
    col = mix(paperCol, vec3(0.12, 0.11, 0.10), clamp(density, 0.0, 0.95));
    // Chalk highlight strokes on toned paper so graphite mode stays legible in Mordor
    float chalk = (h1 * 0.6 + h2 * 0.4) * smoothstep(0.42, 0.82, gTone) * uPaper * uHatch;
    col = mix(col, vec3(0.72, 0.69, 0.64), clamp(chalk * 0.55 + smoothstep(0.62, 0.95, gTone) * uPaper * 0.22, 0.0, 0.6));
  } else {
    // ============ CRISP LINE ART (清晰线稿) ============
    float uPaper = clamp(max(uAsh, uMarsh * 0.5), 0.0, 1.0);
    float h1 = hatchStroke(fragCss, -30.0, 6.0, 1.0, 1.0) * smoothstep(0.45, 0.2, toneL) * 0.4 * uHatch;
    float edge = max(depthEdge, normalEdge * 0.95) * uEdge * mix(1.0, 0.4, clamp(dC / 340.0, 0.0, 1.0));
    float density = 1.0 - (1.0 - h1) * (1.0 - detailInk * 0.92 * uEdge) * (1.0 - clamp(edge, 0.0, 1.0));
    density = mix(density, density * 0.35, fog * (1.0 - uPaper * 0.5));
    vec3 linePaper = mix(vec3(0.985, 0.978, 0.96), mix(vec3(0.44, 0.39, 0.36), vec3(0.50, 0.56, 0.55), uMarsh * 0.5), uPaper);
    col = mix(linePaper, vec3(0.09, 0.07, 0.06), clamp(density, 0.0, 0.97));
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export class SketchRenderer {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    this.mode = 0; // 0 colored pencil, 1 graphite, 2 line art, 3 raw color
    this.ss = 1.4;
    this.normalScale = 0.58;
    this.maxPixels = 10000000;

    const halfFloatOK = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    this.rtColor = new THREE.WebGLRenderTarget(16, 16, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: halfFloatOK ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
    });
    this.rtColor.depthTexture = new THREE.DepthTexture(16, 16, THREE.UnsignedIntType);
    this.rtColor.depthTexture.minFilter = THREE.NearestFilter;
    this.rtColor.depthTexture.magFilter = THREE.NearestFilter;
    this.rtColor.samples = 4;

    this.rtNormal = new THREE.WebGLRenderTarget(16, 16, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
    });

    this.normalMat = new THREE.MeshNormalMaterial({
      side: THREE.DoubleSide,
      blending: THREE.NoBlending,
    });

    this.uniforms = {
      tColor: { value: this.rtColor.texture },
      tNormal: { value: this.rtNormal.texture },
      tDepth: { value: this.rtColor.depthTexture },
      uRtSize: { value: new THREE.Vector2(16, 16) },
      uNormalSize: { value: new THREE.Vector2(16, 16) },
      uPixelRatio: { value: 1.25 },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uMode: { value: 0 },
      uHatch: { value: 0.85 },
      uEdge: { value: 1.0 },
      uWobble: { value: 0.18 },
      uAsh: { value: 0.0 },
      uMarsh: { value: 0.0 },
    };

    this.quadMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.quadMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    this.clearNormal = new THREE.Color(0.5, 0.5, 1.0);
  }

  setSize(w, h) {
    let ss = this.ss;
    while (w * h * ss * ss > this.maxPixels && ss > 0.75) ss -= 0.05;
    const rw = Math.max(2, Math.round(w * ss));
    const rh = Math.max(2, Math.round(h * ss));
    this.rtColor.setSize(rw, rh);
    const nrw = Math.max(2, Math.round(rw * this.normalScale));
    const nrh = Math.max(2, Math.round(rh * this.normalScale));
    this.rtNormal.setSize(nrw, nrh);
    this.uniforms.uRtSize.value.set(rw, rh);
    this.uniforms.uNormalSize.value.set(nrw, nrh);
    this.uniforms.uPixelRatio.value = rw / Math.max(1, w);
  }

  render() {
    const r = this.renderer;
    const scene = this.scene;
    const cam = this.camera;
    this.uniforms.uNear.value = cam.near;
    this.uniforms.uFar.value = cam.far;
    this.uniforms.uMode.value = this.mode;

    cam.layers.enable(2);
    cam.layers.enable(3);
    r.setRenderTarget(this.rtColor);
    r.clear();
    r.render(scene, cam);
    this.lastStats = { triangles: r.info.render.triangles, calls: r.info.render.calls };

    if (this.mode < 2.5) {
      const bg = scene.background;
      const prevClear = new THREE.Color();
      r.getClearColor(prevClear);
      const prevAlpha = r.getClearAlpha();
      const prevShadowAuto = r.shadowMap.autoUpdate;
      try {
        // Normal override pass is unlit: never render shadow maps a second time per frame.
        r.shadowMap.autoUpdate = false;
        scene.background = null;
        scene.overrideMaterial = this.normalMat;
        cam.layers.disable(2);
        cam.layers.disable(3);
        r.setClearColor(this.clearNormal, 1);
        r.setRenderTarget(this.rtNormal);
        r.clear();
        r.render(scene, cam);
        this.lastStats.normalCalls = r.info.render.calls;
        this.lastStats.normalTriangles = r.info.render.triangles;
        this.lastStats.normalScale = this.normalScale;
      } finally {
        r.shadowMap.autoUpdate = prevShadowAuto;
        r.setClearColor(prevClear, prevAlpha);
        scene.overrideMaterial = null;
        scene.background = bg;
        cam.layers.enable(2);
        cam.layers.enable(3);
      }
    }

    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }

  captureDataURL() {
    this.render();
    return this.renderer.domElement.toDataURL('image/png');
  }
}
