// First Due: drawing. A small WebGL2 renderer: the whole town is boxes, roofs, cylinders and cones,
// textured by the shader, drawn at low resolution (2x supersampled) and scaled up in hard pixels.
// The camera rides behind and above the engine. At the fire it stands in the street and looks at the building.

const Render = (() => {
  'use strict';
  const M = City.M, TAU = Math.PI * 2;
  const BOX = 0, GABLE = 1, CYL = 2, CONE = 3, QUAD = 4, MESHES = 5;
  const STRIDE = 40, CHUNK = 300, FAR = 1180;
  const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let gl, canvas, prog = {}, mesh = [], dyn = [], chunks = [], lights = [], fbo = {}, SS = 2, W = 0, H = 0, world = null, look = null, sway = 0;
  const view = { x: 0, y: 0, r: 700, w: 400, h: 800, vp: new Float32Array(16), eye: [0, 0, 100], f: [1, 0, 0], r_: [0, 1, 0], u: [0, 0, 1], sx: 1, sy: 1, yaw: 0 };

  // ── Shaders ────────────────────────────────────────────────────
  const INST = `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
layout(location=2) in vec3 iPos; layout(location=3) in vec3 iSize; layout(location=4) in vec2 iRot;
layout(location=5) in vec4 iCol; layout(location=6) in uvec4 iMat;
vec3 place(){ vec3 l = aP * iSize; return iPos + vec3(l.x*iRot.x - l.y*iRot.y, l.x*iRot.y + l.y*iRot.x, l.z); }`;
  const VS = `#version 300 es
precision highp float;${INST}
uniform mat4 uVP;
out vec3 vW; out vec3 vL; out vec3 vN; flat out vec3 vS; flat out vec3 vC; flat out ivec4 vM;
void main(){
  vec3 w = place(); vec3 n = normalize(aN / max(iSize, vec3(0.01)));
  vN = vec3(n.x*iRot.x - n.y*iRot.y, n.x*iRot.y + n.y*iRot.x, n.z);
  vW = w; vL = aP * iSize; vS = iSize; vC = iCol.rgb; vM = ivec4(iMat);
  gl_Position = uVP * vec4(w, 1.0);
}`;
  const FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
in vec3 vW; in vec3 vL; in vec3 vN; flat in vec3 vS; flat in vec3 vC; flat in ivec4 vM;
uniform float uT, uNight, uLit, uSnow, uSnowRoad, uWet, uShade; uniform vec3 uAmb, uSun, uDir, uGrass, uFogC, uSky; uniform float uFog;
uniform sampler2DShadow uShadow; uniform mat4 uSM; uniform sampler2D uLM; uniform vec3 uLMc; uniform vec4 uFade; uniform vec2 uEye, uFogR; uniform vec4 uCut;
out vec4 o;
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }
float bayer(vec2 p){ ivec2 i = ivec2(p) & 3; int m[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return (float(m[i.x + i.y*4]) + 0.5) / 16.0; }
void main(){
  int m = vM.x; float seed = float(vM.y), pp = float(vM.z) / 255.0; bool top = vN.z > 0.55;
  if (m == ${M.SMOKE} && pp < bayer(gl_FragCoord.xy + vec2(seed, seed*0.37))) discard;
  if (uFade.w > 0.0 && vW.z > 5.0 && gl_FragCoord.z < uFade.z && length((gl_FragCoord.xy - uFade.xy)) < uFade.w && bayer(gl_FragCoord.xy) > 0.22) discard;
  if (uCut.w > 0.5 && vM.w == 0 && vW.z > 2.4 && dot(vW.xy, uCut.xy) > uCut.z) discard;
  vec2 q = floor(vW.xy); float n = h2(q), n3 = h2(floor(q / 3.0) + 7.0), n9 = h2(floor(q / 11.0) + 31.0);
  vec3 c = vC, em = vec3(0.0); float snowy = 1.0, gloss = 0.0;
  bool wall = !top; float along = abs(vN.x) > 0.5 ? vL.y + vS.y * 0.5 : vL.x + vS.x * 0.5, wide = abs(vN.x) > 0.5 ? vS.y : vS.x, v = vL.z;

  if (m == ${M.ASPHALT}) {
    c = vec3(0.335, 0.345, 0.375) * (0.95 + 0.07 * n + 0.05 * n9); snowy = 0.0; gloss = uWet;
    c = mix(c, vec3(0.80, 0.84, 0.89), uSnowRoad * smoothstep(0.25, 0.75, vn(q / 17.0) * 0.6 + vn(q / 4.0) * 0.3 + n * 0.12));
    c *= 1.0 - 0.32 * uWet;
  } else if (m == ${M.GRASS}) { c = uGrass * (0.9 + 0.1 * n + 0.12 * n3 + 0.07 * n9); if (n > 0.965) c *= 1.16; }
  else if (m == ${M.WALK}) { vec2 g = mod(q, seed > 0.5 ? 12.0 : 9.0); c = (seed > 0.5 ? c : vec3(0.69, 0.675, 0.64)) * (0.95 + 0.07 * n); if (g.x < 1.0 || g.y < 1.0) c *= 0.88; if (seed > 0.5 && mod(floor(q.x/12.0) + floor(q.y/12.0), 2.0) < 1.0) c *= 0.94; snowy = 0.62; gloss = uWet * 0.5; }
  else if (m == ${M.DIRT}) { c *= 0.9 + 0.14 * n + 0.08 * n3; snowy = 0.75; }
  else if (m == ${M.FIELD}) { c = uGrass * vec3(1.02, 1.1, 0.95) * (0.95 + 0.07 * n); if (mod(floor((seed > 0.5 ? q.x : q.y) / 14.0), 2.0) < 1.0) c *= 1.1; }
  else if (m == ${M.WATER}) {
    float w = sin(q.x * 0.10 + uT * 0.8) + sin(q.y * 0.16 - uT * 0.6 + q.x * 0.045) + sin((q.x + q.y) * 0.055 + uT * 0.45);
    c *= 0.80 + 0.055 * floor(w * 1.5 + 0.5); float s = h2(floor(q * vec2(0.34, 0.6)) + floor(uT * 1.6)); if (s > 0.988) c += 0.22 * (1.0 - uNight * 0.6); snowy = 0.0; gloss = 0.7;
  }
  else if (m == ${M.TAR}) { c *= 0.92 + 0.12 * n; if (n9 > 0.8) c *= 0.94; }
  else if (m == ${M.DASHX} || m == ${M.DASHY}) {
    float a = m == ${M.DASHX} ? vW.x : vW.y; float per = seed < 0.5 ? 26.0 : seed < 1.5 ? 7.0 : 6.0, duty = seed < 0.5 ? 12.0 : seed < 1.5 ? 4.0 : 2.4;
    if (mod(a, per) > duty) discard; c *= 0.93 + 0.1 * n; snowy = 0.0; c = mix(c, vec3(0.80, 0.84, 0.89), uSnowRoad * 0.75 * n3);
  }
  else if (m == ${M.EMIT}) { float k = 1.0; if (vM.z == 1) k = fract(uT * 0.9 + seed / 255.0) < 0.5 ? 1.0 : 0.25; if (vM.z == 2) k = 0.55 + 0.45 * sin(uT * 2.2 + seed); em = c * k; c *= 0.4; snowy = 0.0; }
  else if (m == ${M.LAMP}) {
    if (wall && vS.z < 6.0 && wide > 12.0) { vec2 g = vec2(floor(along / 1.5), floor(v / 1.4)); if (v > 0.8 && v < vS.z - 0.8 && along > 4.0 && along < wide - 4.0 && h2(g + seed) > 0.52) c *= 0.35; }
    em = c * uNight * 0.95; snowy = 0.4; }
  else if (m == ${M.LEAF}) { float k = h2(floor(vL.xy * 0.42) + floor(vL.z * 0.42) * 3.7 + seed); c *= 0.80 + 0.36 * k; snowy = 0.8; }
  else if (m == ${M.SHINGLE}) { c *= mod(vL.z + 0.3 * n, 3.2) < 0.9 ? 0.84 : 1.0; c *= 0.95 + 0.08 * h2(floor(vec2(vW.x + vW.y, vL.z) * 0.5)); }
  else if (m == ${M.BRICK} && wall) { float r = floor(v / 2.6); if (mod(v, 2.6) < 0.7 || mod(along + mod(r, 2.0) * 2.6, 5.2) < 0.7) c *= 0.84; }
  else if (m == ${M.METAL}) { float a = top ? vW.x : along; c *= mod(a, 5.0) < 1.6 ? 0.87 : 1.0; }
  else if (m == ${M.PLAIN}) c *= 0.97 + 0.05 * n;

  if (wall && (m == ${M.WALL} || m == ${M.SHOP} || m == ${M.GLASS} || m == ${M.HOUSE} || m == ${M.METAL})) {
    float fl = floor(v / 14.0), fv = v - fl * 14.0, floors = floor(vS.z / 14.0);
    if (m == ${M.HOUSE}) c *= mod(v, 2.4) < 0.7 ? 0.92 : 1.0; else if (m != ${M.GLASS} && m != ${M.METAL}) c *= 0.96 + 0.06 * h2(floor(vec2(along * 0.4, v * 0.8)) + seed);
    float gap = m == ${M.GLASS} ? 8.0 : m == ${M.HOUSE} ? 15.0 : 11.0, cnt = floor((wide - 5.0) / gap), mar = (wide - cnt * gap) * 0.5;
    float iu = floor((along - mar) / gap), fu = along - mar - iu * gap; bool in_ = iu >= 0.0 && iu < cnt && fl < floors;
    vec4 r = m == ${M.GLASS} ? vec4(0.7, 7.3, 1.2, 13.0) : m == ${M.HOUSE} ? vec4(4.0, 11.0, 4.5, 11.0) : vec4(2.6, 8.4, 4.0, 11.4);
    if (m == ${M.METAL}) in_ = false;
    bool shop = m == ${M.SHOP} && fl < 0.5;
    if (shop) { in_ = along > 4.0 && along < wide - 4.0; iu = 0.0; fu = mod(along - 4.0, 13.0); r = vec4(0.9, 12.4, 1.8, 9.4); }
    if (in_ && fu > r.x && fu < r.y && fv > r.z && fv < r.w) {
      float k = h2(vec2(iu * 7.0 + seed, fl * 13.0 + seed * 0.31 + floor(vN.x * 2.0) * 5.0 + floor(vN.y * 2.0) * 3.0));
      bool lit = k < (shop ? 0.72 : uLit); vec3 g = mix(vec3(0.24, 0.33, 0.41), uSky * 0.72, 0.35 + 0.35 * step(r.w - 2.4, fv));
      if (m == ${M.GLASS}) g = mix(c * 0.62, uSky, 0.30 + 0.2 * h2(vec2(fl, seed)));
      c = g * (1.0 - 0.45 * uNight); snowy = 0.0;
      if (lit) { vec3 w = k < uLit * 0.16 ? vec3(0.70, 0.88, 1.0) : k < uLit * 0.6 ? vec3(1.0, 0.80, 0.46) : vec3(1.0, 0.90, 0.64); em = w * (0.82 + 0.18 * h2(vec2(floor(fu), iu))) * uNight; if (shop) em *= 0.75 + 0.25 * h2(floor(vec2(along, v) * 0.6)); }
    } else if (m == ${M.HOUSE} && in_ && fu > 3.0 && fu < 12.0 && fv > 3.5 && fv < 12.0) c = vec3(0.96, 0.95, 0.91);
    else if (in_ && !shop && m != ${M.GLASS} && fv > 2.8 && fv < 4.0 && fu > 2.0 && fu < 9.0) c = min(c * 1.22, vec3(1.0));
    if (m != ${M.HOUSE} && v > vS.z - 3.0) c *= 1.12;
  }
  bool dynamicObj = vM.w == 1;
  if (vN.z > (m == ${M.LEAF} ? 0.3 : 0.55) && snowy > 0.0 && uSnow > 0.0 && !dynamicObj && vW.z > 0.3) {
    // Drifts: smooth blobs, thinner on roofs so the town keeps its colours
    float k = snowy * (m == ${M.LEAF} ? 0.62 : vW.z > 12.0 ? 0.66 : 1.0), f = vn(q / 13.0) * 0.62 + vn(q / 5.0 + 40.0) * 0.30 + n * 0.08;
    vec3 sn = vec3(0.86, 0.90, 0.95) * (0.97 + 0.04 * n3); c = mix(c, sn, f < k ? 0.94 : f < k + 0.05 ? 0.5 : 0.0);
  }

  float sh = 1.0;
  if (uShade > 0.0) { vec4 sp = uSM * vec4(vW + vN * 1.3, 1.0); vec3 s = sp.xyz * 0.5 + 0.5; if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0) sh = texture(uShadow, vec3(s.xy, s.z - 0.0012)); }
  vec3 L = uAmb * (0.74 + 0.26 * max(vN.z, 0.0) + 0.10 * max(vN.y, 0.0)) + uSun * max(dot(vN, uDir), 0.0) * mix(1.0, sh, uShade);
  vec2 lu = (vW.xy + vN.xy * 5.0 - uLMc.xy) / uLMc.z + 0.5; vec3 lm = lu.x > 0.0 && lu.x < 1.0 && lu.y > 0.0 && lu.y < 1.0 ? texture(uLM, lu).rgb * 2.0 : vec3(0.0);
  lm *= exp(-max(vW.z - 5.0, 0.0) / 34.0) * (top ? 1.0 : 0.8);
  lm *= 1.0 - 0.5 * smoothstep(0.55, 0.95, dot(c, vec3(0.33)));
  vec3 col = c * (L + lm) + em + lm * gloss * 0.22;
  if (vM.w != 2) { float k = clamp((length(vW.xy - uEye) - uFogR.x) / (uFogR.y - uFogR.x), 0.0, 1.0); k *= 2.0 - k; col = mix(col, uFogC, k * (1.0 - 0.45 * (1.0 - k * k) * clamp(dot(em, vec3(0.33)), 0.0, 1.0))); }
  o = vec4(col, 1.0);
}`;
  // The sky: a gradient from the haze on the horizon, with stars or a low sun
  const KFS = `#version 300 es
precision highp float; in vec2 vU; uniform vec3 uFogC, uSky, uGlow; uniform vec2 uRes; uniform float uHor, uStars, uYaw, uSun; out vec4 o;
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){ float y = (vU.y * 2.0 - 1.0 - uHor); vec3 c = mix(uFogC, uSky, smoothstep(0.0, 0.75, y)); vec2 px = floor(vec2(vU.x * uRes.x + uYaw * uRes.x * 0.9, vU.y * uRes.y) / 2.0);
  float dx = (vU.x - 0.5) - uSun; c += uGlow * exp(-dx * dx * 5.0 - y * y * 9.0) * 0.5; if (uStars > 0.0 && y > 0.06 && h2(px) > 0.9965) c += uStars * (0.3 + 0.6 * h2(px + 9.0)); o = vec4(c, 1.0); }`;
  const SVS = `#version 300 es
precision highp float;${INST}
uniform mat4 uSM; void main(){ gl_Position = uSM * vec4(place(), 1.0); }`;
  const SFS = `#version 300 es
precision lowp float; void main(){}`;
  // Lights are splats on a top-down map of the ground around the camera
  const LVS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB; uniform vec3 uLMc;
out vec2 vQ; flat out vec4 vB;
void main(){ vQ = aQ; vB = iB; vec2 p = iB.w > 0.5 ? vec2((aQ.x * 0.5 + 0.5) * iA.z, aQ.y * iA.z * (iB.w - 1.0)) : aQ * iA.z; float c = cos(iA.w), s = sin(iA.w);
  vec2 w = iA.xy + vec2(p.x*c - p.y*s, p.x*s + p.y*c); gl_Position = vec4((w - uLMc.xy) / uLMc.z * 2.0, 0.0, 1.0); }`;
  const LFS = `#version 300 es
precision highp float; in vec2 vQ; flat in vec4 vB; out vec4 o;
void main(){ float a; if (vB.w > 0.5) { float u = vQ.x * 0.5 + 0.5, wd = 0.10 + 0.90 * u; a = smoothstep(wd, wd * 0.35, abs(vQ.y)) * (1.0 - u) * (1.0 - u * 0.4) * smoothstep(0.0, 0.05, u); } else { float r = length(vQ); a = max(0.0, 1.0 - r); a *= a; } o = vec4(vB.rgb * a, 1.0); }`;
  const PVS = `#version 300 es
in vec2 aQ; out vec2 vU; void main(){ vU = aQ * 0.5 + 0.5; gl_Position = vec4(aQ, 0.0, 1.0); }`;
  const PFS = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uTex; uniform vec2 uRes, uCam; uniform float uT, uRain, uFlake, uDim, uFlash; uniform vec3 uTint; out vec4 o;
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 c = texture(uTex, vU).rgb; vec2 px = floor(vU * uRes); vec2 sp = vec2(px.x, uRes.y - px.y);
  if (uFlake > 0.0) for (int i = 0; i < 4; i++) { float f = float(i), s = 30.0 + f * 15.0, par = 1.12 + f * 0.13;
    vec2 p = sp + uCam * par - vec2((10.0 + f * 9.0) * uT + 7.0 * sin(uT * 0.9 + f), (26.0 + f * 17.0) * uT); vec2 id = floor(p / s), fr = p - id * s;
    vec2 at = vec2(h2(id + f * 17.0), h2(id + 91.0 + f * 5.0)) * (s - 4.0); float z = f < 2.0 ? 1.0 : 2.0; vec2 d = fr - at; if (d.x >= 0.0 && d.y >= 0.0 && d.x < z && d.y < z) c = mix(c, vec3(0.97, 0.98, 1.0), 0.85); }
  if (uRain > 0.0) for (int i = 0; i < 3; i++) { float f = float(i); vec2 s = vec2(17.0 + f * 9.0, 58.0 + f * 22.0); vec2 p = sp + uCam * (1.1 + f * 0.12) - vec2(60.0, 520.0 + f * 160.0) * uT; p.x -= p.y * 0.12;
    vec2 id = floor(p / s), fr = p - id * s; float x = floor(h2(id + f * 13.0) * (s.x - 1.0)), y = h2(id + 37.0) * (s.y - 13.0); if (floor(fr.x) == x && fr.y > y && fr.y < y + 8.0 + f * 2.0) c = mix(c, vec3(0.74, 0.83, 0.94), 0.30); }
  c *= uTint; vec2 e = vU - 0.5; c *= 1.0 - dot(e, e) * 0.42; c = mix(c, vec3(0.05, 0.06, 0.09), uDim); c += vec3(1.0, 0.93, 0.85) * uFlash;
  c = c / (1.0 + max(max(c.r, max(c.g, c.b)) - 0.92, 0.0) * 0.55);
  int b[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); ivec2 i = ivec2(px) & 3; float d = (float(b[i.x + i.y * 4]) - 7.5) / 16.0;
  o = vec4(floor(c * 30.0 + d * 0.8 + 0.5) / 30.0, 1.0);
}`;

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader');
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }

  // ── Meshes: unit shapes, x and y from -0.5 to 0.5, z from 0 to 1 ──
  function buildMeshes() {
    const quad = (out, a, b, c, d, n) => { for (const p of [a, b, c, a, c, d]) out.push(...p, ...n); };
    const h = 0.5, box = [], gable = [], cyl = [], cone = [], flat = [];
    quad(flat, [-h, -h, 0], [h, -h, 0], [h, h, 0], [-h, h, 0], [0, 0, 1]);
    quad(box, [-h, -h, 1], [h, -h, 1], [h, h, 1], [-h, h, 1], [0, 0, 1]);
    quad(box, [h, -h, 0], [h, h, 0], [h, h, 1], [h, -h, 1], [1, 0, 0]); quad(box, [-h, h, 0], [-h, -h, 0], [-h, -h, 1], [-h, h, 1], [-1, 0, 0]);
    quad(box, [h, h, 0], [-h, h, 0], [-h, h, 1], [h, h, 1], [0, 1, 0]); quad(box, [-h, -h, 0], [h, -h, 0], [h, -h, 1], [-h, -h, 1], [0, -1, 0]);
    quad(gable, [h, h, 0], [-h, h, 0], [-h, 0, 1], [h, 0, 1], [0, 2, 1]); quad(gable, [-h, -h, 0], [h, -h, 0], [h, 0, 1], [-h, 0, 1], [0, -2, 1]);
    for (const [p, n] of [[[[h, -h, 0], [h, h, 0], [h, 0, 1]], [1, 0, 0]], [[[-h, h, 0], [-h, -h, 0], [-h, 0, 1]], [-1, 0, 0]]]) for (const v of p) gable.push(...v, ...n);
    for (let k = 0; k < 8; k++) {
      const a = (k - 0.5) * TAU / 8, b = (k + 0.5) * TAU / 8, m = k * TAU / 8, r = 0.541, A = [Math.cos(a) * r, Math.sin(a) * r], B = [Math.cos(b) * r, Math.sin(b) * r], n = [Math.cos(m), Math.sin(m)];
      quad(cyl, [...A, 0], [...B, 0], [...B, 1], [...A, 1], [...n, 0]);
      for (const p of [[0, 0, 1], [...A, 1], [...B, 1]]) cyl.push(...p, 0, 0, 1);
      for (const p of [[...A, 0], [...B, 0], [0, 0, 1]]) cone.push(...p, ...n, 0.5);
    }
    mesh = [box, gable, cyl, cone, flat].map(d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); return { b, n: d.length / 6 }; });
  }

  // ── Instance batches ───────────────────────────────────────────
  const hexes = new Map();
  const rgb = h => { let v = hexes.get(h); if (v === undefined) { v = h ? parseInt(h.slice(1), 16) : 0x888888; hexes.set(h, v); } return v; };
  class Batch {
    constructor(k, cap = 64) { this.k = k; this.n = 0; this.cap = cap; this.alloc(); }
    alloc() { const old = this.u8, b = new ArrayBuffer(this.cap * STRIDE); this.f = new Float32Array(b); this.u8 = new Uint8Array(b); if (old) this.u8.set(old); }
    add(x, y, z, sx, sy, sz, c, s, col, mat, seed, p, flag) {
      if (this.n === this.cap) { this.cap *= 2; this.alloc(); }
      const i = this.n++ * 10, f = this.f, u = this.u8, o = i * 4 + 32; f[i] = x; f[i + 1] = y; f[i + 2] = z; f[i + 3] = sx; f[i + 4] = sy; f[i + 5] = sz; f[i + 6] = c; f[i + 7] = s;
      u[o] = col >> 16; u[o + 1] = col >> 8 & 255; u[o + 2] = col & 255; u[o + 3] = 255; u[o + 4] = mat; u[o + 5] = seed; u[o + 6] = p; u[o + 7] = flag;
    }
    upload(usage) {
      if (!this.vao) {
        this.vao = gl.createVertexArray(); this.buf = gl.createBuffer(); gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh[this.k].b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
        for (const [l, n, o] of [[2, 3, 0], [3, 3, 12], [4, 2, 24]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, STRIDE, o); gl.vertexAttribDivisor(l, 1); }
        gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, STRIDE, 32); gl.vertexAttribDivisor(5, 1);
        gl.enableVertexAttribArray(6); gl.vertexAttribIPointer(6, 4, gl.UNSIGNED_BYTE, STRIDE, 36); gl.vertexAttribDivisor(6, 1);
        gl.bindVertexArray(null);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, this.u8.subarray(0, this.n * STRIDE), usage);
    }
    draw() { if (!this.n) return; gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh[this.k].n, this.n); }
    free() { if (this.vao) { gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.buf); } }
  }

  // ── Setup ──────────────────────────────────────────────────────
  function init(cv) {
    canvas = cv;
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) return false;
    setup();
    cv.addEventListener('webglcontextlost', e => e.preventDefault());
    cv.addEventListener('webglcontextrestored', () => { fbo = {}; setup(); W = 0; resize(); if (world) load(world); });
    return true;
  }
  function setup() {
    prog = { main: program(VS, FS), shadow: program(SVS, SFS), light: program(LVS, LFS), post: program(PVS, PFS), sky: program(PVS, KFS) };
    buildMeshes();
    dyn = Array.from({ length: MESHES }, (_, k) => new Batch(k, 1024)); chunks = [];
    const q = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    fbo.qv = gl.createVertexArray(); gl.bindVertexArray(fbo.qv); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    fbo.lv = gl.createVertexArray(); gl.bindVertexArray(fbo.lv); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    fbo.lb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fbo.lb); for (const l of [1, 2]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 32, (l - 1) * 16); gl.vertexAttribDivisor(l, 1); }
    gl.bindVertexArray(null);
    // Shadow map
    fbo.sz = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE)); fbo.st = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, fbo.st);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, fbo.sz, fbo.sz);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    fbo.sf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.sf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, fbo.st, 0);
    // Light map
    fbo.lt = color(512, 512); fbo.lf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.lf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbo.lt, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function color(w, h) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return t; }

  // Phones draw about 400 low-res pixels across, wide screens about 800.
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 4), cw = canvas.parentElement.clientWidth, ch = canvas.parentElement.clientHeight, a = cw / ch;
    view.w = Math.max(400, Math.sqrt(360000 * a)); view.h = view.w / a;
    const ps = Math.max(1, Math.round(cw * dpr / view.w)), w = Math.ceil(cw * dpr / ps), h = Math.ceil(ch * dpr / ps);
    canvas.style.width = w * ps / dpr + 'px'; canvas.style.height = h * ps / dpr + 'px';
    if (w === W && h === H && fbo.ss === SS) return;
    W = w; H = h; canvas.width = W; canvas.height = H; fbo.ss = SS;
    for (const k of ['ct', 'cd', 'cf']) if (fbo[k]) (k === 'ct' ? gl.deleteTexture(fbo[k]) : k === 'cd' ? gl.deleteRenderbuffer(fbo[k]) : gl.deleteFramebuffer(fbo[k]));
    fbo.ct = color(W * SS, H * SS); fbo.cd = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, fbo.cd); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W * SS, H * SS);
    fbo.cf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.cf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbo.ct, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fbo.cd);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function setQuality(ss) { if (ss !== SS) { SS = ss; resize(); } }

  // ── The town, once ─────────────────────────────────────────────
  function lookOf(c) {
    const T = { day: { amb: [0.60, 0.64, 0.72], sun: [0.62, 0.58, 0.47], dir: [-0.42, 0.40, 0.81], night: 0, lit: 0.05, sky: [0.66, 0.80, 0.92], tint: [1.03, 1.01, 0.97] },
      dusk: { amb: [0.40, 0.42, 0.58], sun: [0.84, 0.55, 0.31], dir: [-0.76, 0.34, 0.55], night: 0.62, lit: 0.42, sky: [0.95, 0.62, 0.48], tint: [1.02, 0.99, 0.99] },
      dawn: { amb: [0.50, 0.48, 0.60], sun: [0.86, 0.60, 0.48], dir: [0.76, 0.34, 0.55], night: 0.4, lit: 0.25, sky: [0.93, 0.74, 0.70], tint: [1.03, 0.99, 1.0] },
      night: { amb: [0.20, 0.23, 0.37], sun: [0.11, 0.14, 0.24], dir: [0.36, 0.42, 0.83], night: 1, lit: 0.44, sky: [0.10, 0.14, 0.26], tint: [1, 1, 1.04] } }[c.time];
    const L = { ...T, sun: T.sun.slice(), amb: T.amb.slice(), shade: c.time === 'night' ? 0.8 : 1, snow: c.cover ? 1 : 0, snowRoad: c.sky === 'snow' ? 0.62 : c.cover ? 0.13 : 0, wet: c.sky === 'rain' ? 1 : 0, rain: c.sky === 'rain' ? 1 : 0, flake: c.sky === 'snow' ? 1 : 0, fog: 0, fogC: [0.78, 0.81, 0.85] };
    if (c.sky !== 'clear') { const k = c.time === 'night' ? 0.4 : 0.22; L.sun = L.sun.map(v => v * k); L.amb = L.amb.map((v, i) => v * [1.12, 1.12, 1.1][i] + (c.time === 'night' ? 0 : 0.05)); L.shade *= 0.8; L.night = Math.max(L.night, 0.3); L.lit = Math.max(L.lit, 0.2); }
    if (c.sky === 'fog') { L.fog = 0.88; if (c.time === 'night') L.fogC = [0.17, 0.20, 0.28]; if (c.time === 'dusk') L.fogC = [0.62, 0.52, 0.55]; if (c.time === 'dawn') L.fogC = [0.72, 0.66, 0.70]; }
    if (c.sky === 'rain' || c.sky === 'snow') { L.fog = 0.25; L.fogC = L.amb.map(v => v * 0.9); }
    const HAZE = { day: [0.76, 0.83, 0.89], dusk: [0.86, 0.60, 0.52], dawn: [0.88, 0.74, 0.70], night: [0.10, 0.13, 0.22] }[c.time], grey = { day: [0.74, 0.77, 0.81], dusk: [0.52, 0.46, 0.52], dawn: [0.62, 0.60, 0.65], night: [0.11, 0.13, 0.19] }[c.time];
    L.fogR = c.sky === 'fog' ? [150, 760] : c.sky === 'clear' ? [480, FAR - 60] : [230, 980]; L.fogC = c.sky === 'clear' ? HAZE : c.sky === 'fog' ? L.fogC : grey;
    L.high = c.sky === 'clear' ? { day: [0.40, 0.62, 0.86], dusk: [0.34, 0.32, 0.55], dawn: [0.50, 0.58, 0.78], night: [0.03, 0.05, 0.12] }[c.time] : L.fogC.map(v => v * 0.86);
    L.glow = c.sky === 'clear' ? { day: [0, 0, 0], dusk: [0.9, 0.42, 0.12], dawn: [0.8, 0.45, 0.25], night: [0, 0, 0] }[c.time] : [0, 0, 0]; L.stars = c.sky === 'clear' && c.time === 'night' ? 1 : 0;
    L.grass = { winter: [0.47, 0.50, 0.33], spring: [0.46, 0.63, 0.31], summer: [0.42, 0.59, 0.29], autumn: [0.55, 0.55, 0.29] }[c.season];
    return L;
  }

  function load(w) {
    world = w; const { city } = w; look = lookOf(city.cond);
    for (const c of chunks) for (const b of [...c.flat, ...c.tall]) if (b) b.free();
    const map = new Map(); lights = [];
    const at = (x, y, big) => { const k = big ? 'big' : Math.floor(x / CHUNK) + ',' + Math.floor(y / CHUNK); let c = map.get(k); if (!c) map.set(k, c = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, flat: [], tall: [], lights: [], big: !!big }); return c; };
    const put = (group, k, x, y, z, sx, sy, sz, col, mat, seed = 0, p = 0, yaw = 0) => {
      const c = at(x, y, Math.max(sx, sy) > 640), b = c[group][k] || (c[group][k] = new Batch(k)), r = Math.max(sx, sy) / 2 + sz * 0.35 + 6;
      c.x0 = Math.min(c.x0, x - (yaw ? r : sx / 2 + sz * 0.35)); c.x1 = Math.max(c.x1, x + (yaw ? r : sx / 2 + sz * 0.35)); c.y0 = Math.min(c.y0, y - (yaw ? r : sy / 2 + sz * 0.6)); c.y1 = Math.max(c.y1, y + (yaw ? r : sy / 2 + sz * 0.6));
      b.add(x, y, z, sx, sy, sz, yaw ? Math.cos(yaw) : 1, yaw ? Math.sin(yaw) : 0, typeof col === 'number' ? col : rgb(col), mat, seed, p, 0);
    };
    const flat = (x0, y0, x1, y1, z, col, mat, seed = 0) => { if (x1 > x0 && y1 > y0) put('flat', QUAD, (x0 + x1) / 2, (y0 + y1) / 2, z, x1 - x0, y1 - y0, 0, col, mat, seed); };
    const tiles = (x0, y0, x1, y1, z, col, mat, seed) => { for (let x = x0; x < x1; x += 600) for (let y = y0; y < y1; y += 600) flat(x, y, Math.min(x1, x + 600), Math.min(y1, y + 600), z, col, mat, seed); };
    const tall = (...a) => put('tall', ...a);

    const B = city.bounds; tiles(B.x0, B.y0, B.x1, B.y1, 0, '', M.ASPHALT);
    for (const g of city.ground) tiles(g.x0, g.y0, g.x1, g.y1, g.z, g.col, g.mat, g.seed);
    for (const b of city.blocks) tall(BOX, (b.cx0 + b.cx1) / 2, (b.cy0 + b.cy1) / 2, 0, b.cx1 - b.cx0, b.cy1 - b.cy0, 1.7, '#b0aca3', M.WALK);
    for (const s of city.slabs) tall(BOX, (s[0] + s[2]) / 2, (s[1] + s[3]) / 2, 0, s[2] - s[0], s[3] - s[1], 1.75, '#b0aca3', M.WALK);
    // The rim round the outside of town
    flat(B.x0, B.y0, B.x1, B.y0 + City.WALK, 1.6, '', M.WALK); flat(B.x0, B.y1 - City.WALK, B.x1, B.y1, 1.6, '', M.WALK); flat(B.x0, B.y0, B.x0 + City.WALK, B.y1, 1.6, '', M.WALK); flat(B.x1 - City.WALK, B.y0, B.x1, B.y1, 1.6, '', M.WALK);

    // Road paint
    const Y = '#d9a92e', WH = '#d9dad6';
    for (const s of city.segs) {
      if (!s.on) continue;
      const h = s.axis === 1, c = s.road.c, r = (u0, u1, v0, v1, z, col, mat, seed) => h ? flat(s.lo + u0, c + v0, s.lo + u1, c + v1, z, col, mat, seed) : flat(c + v0, s.lo + u0, c + v1, s.lo + u1, z, col, mat, seed);
      const na = city.nodes[s.a], nb = city.nodes[s.b], a = na.sig ? 20 : 4, b = s.len - (nb.sig ? 20 : 4), dash = h ? M.DASHX : M.DASHY, zeb = h ? M.DASHY : M.DASHX, dh = City.LANE;
      // Three lanes, the same on every street: dashes between them, a solid line down each side
      for (const q of [-1, 1]) { for (let u = a + 6; u < b - 14; u += 34) r(u, u + 20, q * 12 - 1.1, q * 12 + 1.1, 0.1, '#f1f0ea', M.PLAIN); r(a, b, q * 36.4 - 0.7, q * 36.4 + 0.7, 0.1, WH, M.PLAIN); }
      if (na.sig) r(3, 14, -s.half + 2, s.half - 2, 0.12, WH, zeb, 1); if (nb.sig) r(s.len - 14, s.len - 3, -s.half + 2, s.half - 2, 0.12, WH, zeb, 1);
      // Stop lines, across the lanes that arrive at that end
      const m = w.mid[s.id], arrive = (u, dir) => { const out = dir * (h ? 1 : -1), v0 = out > 0 ? (m === dir ? -11 : 13) : -35, v1 = out > 0 ? 35 : (m === dir ? 11 : -13); r(u, u + 2, v0, v1, 0.12, WH, M.PLAIN); };
      if (na.sig) arrive(17, -1); if (nb.sig) arrive(s.len - 19, 1);
      if (s.bridge) {                               // railings and lamps over the water
        const w = city.blocks.find(q => q.kind === 'river').water, lo = (h ? w.x0 : w.y0) - s.lo, hi = (h ? w.x1 : w.y1) - s.lo;
        for (const q of [-1, 1]) { const v = c + q * (s.half + 1.5), u = s.lo + (lo + hi) / 2; h ? tall(BOX, u, v, 0, hi - lo + 8, 4, 7, '#a9a294', M.PLAIN) : tall(BOX, v, u, 0, 4, hi - lo + 8, 7, '#a9a294', M.PLAIN); for (let k = 0; k <= 4; k++) { const x = s.lo + lo + (hi - lo) * k / 4; tall(BOX, h ? x : v, h ? v : x, 0, 6, 6, 11, '#beb7a8', M.PLAIN); } }
      }
      if (city.station.front.seg === s) { const u = city.station.front.s; r(u - 26, u + 26, -s.half + 2, s.half - 2, 0.11, Y, h ? M.DASHX : M.DASHY, 1); }
    }
    // Water walls, and boats
    if (city.river) for (const b of city.blocks) if (b.water) {
      const w = b.water; flat(w.x0, w.y0, w.x1, w.y1, 2.3, '#3f8fb3', M.WATER);
      if (city.river.axis === 0) for (const x of [w.x0, w.x1]) tall(BOX, x, (w.y0 + w.y1) / 2, 0, 3, w.y1 - w.y0, 5, '#b3ab9c', M.PLAIN); else for (const y of [w.y0, w.y1]) tall(BOX, (w.x0 + w.x1) / 2, y, 0, w.x1 - w.x0, 3, 5, '#b3ab9c', M.PLAIN);
    }
    // Railway
    if (city.rail) {
      const { axis, c, t0, t1 } = city.rail, v = axis === 0, along = roads => roads.map(r => [r.c - r.half, r.c + r.half]), cross = along(v ? city.H : city.V);
      const strip = (a, b, z, road) => {
        const f = (o0, o1, zz, col, mat, seed) => v ? flat(c + o0, a, c + o1, b, zz, col, mat, seed) : flat(a, c + o0, b, c + o1, zz, col, mat, seed);
        if (!road) f(-15, 15, z, '#8f867a', M.DIRT); f(-9, 9, z + 0.1, road ? '#6b5a4a' : '#5f4a3a', road ? M.PLAIN : v ? M.DASHY : M.DASHX, 2);
        for (const o of [-6, 6]) f(o - 0.8, o + 0.8, z + 0.2, '#b9bfc4', M.PLAIN);
      };
      let p = t0; for (const [a, b] of cross) { for (let q = p; q < a; q += 300) strip(q, Math.min(a, q + 300), 2.45, false); strip(a, b, 0.2, true); p = b; } for (let q = p; q < t1; q += 300) strip(q, Math.min(t1, q + 300), 2.45, false);
    }
    for (const g of city.buildings) {
      const w = g.x1 - g.x0, d = g.y1 - g.y0, x = (g.x0 + g.x1) / 2, y = (g.y0 + g.y1) / 2;
      tall(BOX, x, y, 0, w, d, g.h, g.col, g.mat, g.seed);
      if (g.gable) { const L = g.gable === 'x'; tall(GABLE, x, y, g.h, (L ? w : d) + 5, (L ? d : w) + 5, 13, g.roof, M.SHINGLE, g.seed, 0, L ? 0 : Math.PI / 2); }
      else tall(BOX, x, y, g.h, w - 4, d - 4, 0.2, g.roof, g.mat === M.METAL ? M.METAL : M.TAR, g.seed);
      if (g.side !== undefined && g.front && (g.kind === 'shops' || g.kind === 'down') && look.night > 0) {
        const s = g.side, lx = s === 0 ? g.x1 + 12 : s === 2 ? g.x0 - 12 : x, ly = s === 1 ? g.y1 + 12 : s === 3 ? g.y0 - 12 : y;
        at(lx, ly).lights.push([lx, ly, 42, 0, 0.46 * look.night, 0.34 * look.night, 0.17 * look.night, 0]);
      }
    }
    for (const d of city.deco) tall(d.mesh, d.x, d.y, d.z, d.sx, d.sy, d.sz, d.col, d.mat, d.seed & 255, d.p, d.yaw);
    for (const t of city.trees) {
      const s = t.s, z0 = 1.6;
      if (t.pine) { tall(BOX, t.x, t.y, z0, 3, 3, 6, '#5b4433', M.PLAIN); for (let q = 0; q < 3; q++) tall(CONE, t.x, t.y, z0 + (4 + q * 8) * s, (21 - q * 5) * s, (21 - q * 5) * s, 14 * s, t.col, M.LEAF, t.seed); }
      else if (t.bare) { tall(BOX, t.x, t.y, z0, 2.6, 2.6, 13 * s, '#6b5443', M.PLAIN); for (let q = 0; q < 5; q++) { const a = t.seed + q * 1.26, l = (9 + (t.seed * (q + 3)) % 5) * s; tall(BOX, t.x + Math.cos(a) * l / 2, t.y + Math.sin(a) * l / 2, z0 + (9 + q * 2) * s, l, 1.3, 1.3, q % 2 ? '#7a6250' : '#6b5443', M.PLAIN, 0, 0, a); tall(BOX, t.x + Math.cos(a) * l, t.y + Math.sin(a) * l, z0 + (10 + q * 2) * s, 1.2, 1.2, 4 * s, '#7a6250', M.PLAIN); } }
      else { tall(BOX, t.x, t.y, z0, 3, 3, 10 * s, '#6b4f3a', M.PLAIN); tall(CYL, t.x, t.y, z0 + 8 * s, 21 * s, 21 * s, 9 * s, t.col, M.LEAF, t.seed); tall(CYL, t.x + 1, t.y - 1, z0 + 17 * s, 14 * s, 14 * s, 5 * s, t.col, M.LEAF, t.seed + 9 & 255); }
    }
    for (const p of city.props) if (p.kind === 'lamp') at(p.x, p.y).lights.push(p);
    chunks = [...map.values()];
    for (const c of chunks) for (const b of [...c.flat, ...c.tall]) if (b) { b.upload(gl.STATIC_DRAW); b.u8 = b.f = null; }
    marks.length = 0; bits.length = 0; hoses.length = 0;
  }

  // Same town, new run: keep the buildings, forget the wreckage
  function reset(w) { world = w; marks.length = 0; bits.length = 0; hoses.length = 0; }

  // ── Moving things ──────────────────────────────────────────────
  const P = (o, ca, sa, lx, ly, z, sx, sy, sz, col, mat = 0, p = 0, seed = 0, k = BOX) => dyn[k].add(o.x + lx * ca - ly * sa, o.y + lx * sa + ly * ca, z, sx, sy, sz, ca, sa, rgb(col), mat, seed, p, 1);
  const GLASS = '#26323d', TYRE = '#1f2023';
  const wheels = (o, ca, sa, W, xs) => { for (const x of xs) P(o, ca, sa, x, 0, 0.4, 5, W + 0.8, 4.4, TYRE); };
  const flash = (hz, ph = 0) => ((performance.now() / 1000 * hz + ph) % 1) < 0.5;

  function car(c, night) {
    if (THING[c.kind]) return THING[c.kind](c);
    const ca = Math.cos(c.a), sa = Math.sin(c.a), { L, W, H, col, kind } = c, f = L / 2, on = !c.parked;
    wheels(c, ca, sa, W, [-f * 0.58, f * 0.58]);
    if (kind === 'truck' || kind === 'garbage') {
      P(c, ca, sa, f - 5, 0, 2, 10, W - 1, 11, kind === 'garbage' ? '#e9e4d8' : col); P(c, ca, sa, f - 1.4, 0, 8, 3.4, W - 3, 4, GLASS);
      P(c, ca, sa, -5.5, 0, 2.6, L - 12, W, H - 3, kind === 'garbage' ? col : '#e6e3da', kind === 'garbage' ? M.METAL : 0); if (kind === 'garbage') P(c, ca, sa, -f + 2, 0, 3, 5, W - 1, 11, '#3f5f3a');
    } else if (kind === 'bus') {
      P(c, ca, sa, 0, 0, 2, L, W, H - 3, col); P(c, ca, sa, 0, 0, 9, L - 3, W + 0.4, 4.6, GLASS); P(c, ca, sa, f - 0.4, 0, 6, 1.2, W - 2, 8, GLASS); P(c, ca, sa, 0, 0, H - 1, L - 2, W - 1, 1.2, '#eceae2'); P(c, ca, sa, -12, 0, H, 11, 8, 1.8, '#c9c6bc'); P(c, ca, sa, 13, 0, H, 7, 7, 1.4, '#c9c6bc');
    } else if (kind === 'van') { P(c, ca, sa, 0, 0, 2, L, W, 6, col); P(c, ca, sa, -2.5, 0, 8, L - 6, W - 0.6, H - 8, col); P(c, ca, sa, f - 6, 0, 8, 4, W - 1.4, 4.4, GLASS); P(c, ca, sa, 4.5, 0, 8.6, 5, W - 0.2, 3, GLASS); }
    else if (kind === 'pickup') { P(c, ca, sa, 0, 0, 2, L, W, 4.6, col); P(c, ca, sa, 2, 0, 6.6, 9, W - 1.2, 4, GLASS); P(c, ca, sa, 1.6, 0, 10, 7, W - 1.6, 0.9, col); P(c, ca, sa, -7.6, 0, 6.4, 8.6, W - 2.6, 0.4, '#2b2d31'); }
    else {
      const cl = kind === 'suv' ? L * 0.62 : L * 0.52, cx = kind === 'hatch' || kind === 'suv' ? -2.2 : -1.2;
      P(c, ca, sa, 0, 0, 1.8, L, W, 4.4, col); P(c, ca, sa, cx, 0, 6.2, cl, W - 1.4, H - 6.6, GLASS); P(c, ca, sa, cx - 0.3, 0, H - 0.6, cl - 4, W - 2, 0.9, col);
      if (kind === 'taxi') P(c, ca, sa, cx, 0, H, 2.6, 6, 2, '#fff3c4', M.LAMP);
      if (kind === 'police') { P(c, ca, sa, 0, 0, 3, 9, W + 0.4, 2.6, '#20242b'); P(c, ca, sa, cx, -2.4, H, 2.4, 4, 1.6, '#d8443c'); P(c, ca, sa, cx, 2.4, H, 2.4, 4, 1.6, '#3f7fe0'); }
    }
    const hz = (c.free || c.parked2) && flash(1.2) || c.blast > 0 && flash(3);
    for (const s of [-1, 1]) {
      P(c, ca, sa, f - 0.2, s * (W / 2 - 2), 3.4, 1.2, 2.6, 1.8, hz ? '#ffae2a' : '#fff4d0', on && night > 0.2 || hz ? M.EMIT : 0);
      P(c, ca, sa, -f + 0.2, s * (W / 2 - 2), 3.6, 1.2, 2.8, 1.8, hz ? '#ffae2a' : c.brake || c.v < 3 ? '#ff4030' : '#a02a22', hz || on && (c.brake || night > 0.2) ? M.EMIT : 0);
    }
  }

  // A sign that always faces the camera, made of flat boxes: [across, up, width, height, colour, glows]
  function board(x, y, z, parts, s = 1) { const c = Math.cos(view.yaw), n = Math.sin(view.yaw), o = { x, y }; parts.forEach(([a, b, w, h, col, em], i) => P(o, c, n, -i * 0.5, a * s, z + b * s, 0.4, w * s, h * s, col, em ? M.EMIT : 0)); }
  const NOENTRY = [[0, 0, 13, 18, '#f4f0e6'], [0, 1, 11, 16, '#e0362b', 1], [0, 2.5, 16, 13, '#f4f0e6'], [0, 3.5, 14, 11, '#e0362b', 1], [0, 7.2, 10, 3.6, '#ffffff', 1]];
  // The turn sign on the far corner: blue, and green once you're in the lane for it
  const TURNSIGN = (t, ok) => [[0, 0, 3, 14, '#9aa0a6'], [0, 12, 34, 22, '#ffffff'], [0, 13.2, 31.6, 19.6, ok ? '#1fae5a' : '#1478e6', 1], [-t * 3, 20.6, 15, 4.8, '#ffffff', 1], [t * 5, 16.4, 2.6, 13.2, '#ffffff', 1], [t * 7.4, 18.4, 2.6, 9.2, '#ffffff', 1], [t * 9.8, 20.4, 2.6, 5.2, '#ffffff', 1]];

  // Roadworks: one lane shut, end to end. Striped barriers across it, cones down the sides, a hole and someone in it.
  function dig(c) {
    const ca = Math.cos(c.a), sa = Math.sin(c.a), f = c.L / 2, on = flash(1.6, c.id % 3 / 3);
    P(c, ca, sa, 0, 0, 0.15, c.L - 6, 18, 0.3, '#5a4632', M.DIRT); P(c, ca, sa, -9, 3, 0.4, 13, 10, 4, '#7a5d3f', M.DIRT); P(c, ca, sa, -9, 3, 4, 8, 6, 2.4, '#8a6b49', M.DIRT); P(c, ca, sa, 9, -2, 0.4, 14, 11, 0.4, '#221b15');
    person(c.x + ca * 9 + sa * 2, c.y + sa * 9 - ca * 2, c.a + now % 6 * 0.2, 1, 0.4, 5 + c.id % 7, { coat: '#ee6a2c', stripe: true, helmet: '#f2d02c' });
    for (const e of [-1, 1]) {
      for (const q of [-8.5, 8.5]) P(c, ca, sa, e * f, q, 0.2, 5, 1.6, 6, '#3c4147');
      for (const z of [4.4, 10]) for (let q = 0; q < 6; q++) P(c, ca, sa, e * f, -9.2 + q * 3.68, z, 1.6, 3.7, 4.2, (q + (z > 5 ? 1 : 0)) % 2 ? '#ffffff' : '#ff6a1f', on ? M.EMIT : 0);
      for (const q of [-8.5, 8.5]) P(c, ca, sa, e * f, q, 14.2, 2.4, 2.4, 2.6, on ? '#ffb52a' : '#8a5a14', on ? M.EMIT : 0);
    }
    for (const e of [-1, 1]) for (let q = -1; q <= 1; q++) PROP.cone(null, c.x + ca * q * 14 - sa * e * 10.4, c.y + sa * q * 14 + ca * e * 10.4, 0.2);
  }

  // Slower things. Each is drawn across the road: q runs left to right, whichever way it's walking.
  const across = c => { const a = c.a - c.da, r = [-Math.sin(a), Math.cos(a)], d = c.dir || 1; return { a, d, at: (q, f = 0) => ({ x: c.x + r[0] * q + Math.cos(a) * f, y: c.y + r[1] * q + Math.sin(a) * f }), ca: Math.cos(a), sa: Math.sin(a), walk: a + d * Math.PI / 2 }; };
  const pair = (c, o, w, look) => { for (const q of [-1, 1]) { const p = o.at(q * w); person(p.x, p.y, o.walk, 1.12, 0.2, c.seed + 2 + q, { walk: world.live, ...look }); } };
  const FRUIT = ['#e8472c', '#f5a31c', '#ffd23c', '#7fb53c', '#c0398a'];
  const THING = {
    dig,
    glass(c) { const o = across(c), p = o.at(0); P(p, o.ca, o.sa, 0, 0, 3, 0.9, 25, 14, '#aee4fa', M.SMOKE, 120, 9); for (const z of [2.4, 16.6]) P(p, o.ca, o.sa, 0, 0, z, 1.5, 26, 1.1, '#f4fbff'); for (const q of [-12.6, 12.6]) P(p, o.ca, o.sa, 0, q, 2.4, 1.5, 1.1, 15, '#f4fbff'); for (let i = 0; i < 6; i++) P(p, o.ca, o.sa, -0.7, -5 + i * 1.7, 5 + i * 1.7, 0.5, 2.6, 1.6, '#ffffff', M.EMIT); pair(c, o, 15.5, { coat: '#2f64a8', legs: '#e9e4d8' }); },
    sofa(c) { const o = across(c), p = o.at(0), col = ['#d9546a', '#3f8f8a', '#d98a2c'][c.seed % 3]; P(p, o.ca, o.sa, 0, 0, 4, 9, 22, 4, col); P(p, o.ca, o.sa, 3.6, 0, 8, 2.6, 22, 5.4, col); for (const q of [-10.4, 10.4]) P(p, o.ca, o.sa, 0, q, 7.6, 9, 2.4, 2.8, col); for (const q of [-4.6, 4.6]) P(p, o.ca, o.sa, -1, q, 8, 6.4, 8.4, 1.4, '#f3ead6'); pair(c, o, 15, { coat: '#e0a02c', legs: '#4a4238' }); },
    ducks(c) { const o = across(c); for (let i = 0; i < 6; i++) { const big = i === 0, s = big ? 2.3 : 1.45, p = o.at(o.d * (12 - i * 5.2 - (big ? 0 : 2.2)), Math.sin(i * 2.2) * 1.2), hop = Math.abs(Math.sin(now * 9 + i * 1.3)) * (world.live ? 1 : 0), wa = o.walk, ca = Math.cos(wa), sa = Math.sin(wa), col = big ? '#ffffff' : '#ffd83a'; P(p, ca, sa, 0, 0, 0.6 + hop, 4 * s, 2.8 * s, 2.4 * s, col); P(p, ca, sa, 1.6 * s, 0, 2.6 * s + hop, 1.9 * s, 1.9 * s, 2 * s, col); P(p, ca, sa, 3 * s, 0, 2.9 * s + hop, 1.3 * s, 1.1 * s, 0.6 * s, '#f08a1c'); } },
    cart(c) { const ca = Math.cos(c.a), sa = Math.sin(c.a), W = c.W, top = COAT[c.seed % 5]; for (const q of [-1, 1]) P(c, ca, sa, 0, q * (W / 2 - 1), 0.2, 6, 1.4, 6, '#4a3626', 0, 0, 0, CYL); P(c, ca, sa, 0, 0, 4, c.L, W, 3.4, '#a06a3a'); for (let i = 0; i < 12; i++) P(c, ca, sa, -6 + (i % 4) * 4, -4.6 + (i / 4 | 0) * 4.6, 7.4, 3.6, 4, 2.6 + (i * 7 % 3) * 0.6, FRUIT[(i / 4 | 0) + c.seed % 3]); for (const x of [-7, 7]) for (const q of [-6.4, 6.4]) P(c, ca, sa, x, q, 7, 0.9, 0.9, 9, '#e9e4d8'); for (let i = 0; i < 5; i++) P(c, ca, sa, 0, -6.4 + i * 3.2, 16, c.L + 3, 3.2, 1.6, i % 2 ? '#f6f1e4' : top); },
    crates(c) { const ca = Math.cos(c.a), sa = Math.sin(c.a); for (const [x, y, z, k] of [[-3.4, -3.4, 0.2, 0], [3.4, -3.2, 0.2, 1], [-3.2, 3.4, 0.2, 2], [3.4, 3.4, 0.2, 3], [0, -0.6, 5.6, 4]]) { P(c, ca, sa, x, y, z, 6.2, 6.2, 5, k % 2 ? '#b98146' : '#a8723c'); P(c, ca, sa, x, y, z + 5, 5, 5, 1.3, FRUIT[(k + c.seed) % 5]); } },
  };
  // Whatever was grabbed by mistake at the station rides on the roof
  const ROOF = {
    duck(b) { b(5, 0, 18, 7.4, 6, 4.6, '#ffd83a'); b(8, 0, 22, 4, 4, 4, '#ffd83a'); b(10.6, 0, 23, 2.4, 2.6, 1.2, '#f08a1c'); b(8.8, 2.1, 24, 0.9, 0.5, 0.9, '#1d1f24'); b(8.8, -2.1, 24, 0.9, 0.5, 0.9, '#1d1f24'); },
    bear(b) { b(5, 0, 18, 5, 6, 6, '#a0683a'); b(5, 0, 24, 4.6, 5, 4.4, '#a0683a'); for (const q of [-2.2, 2.2]) b(5, q, 28, 1.6, 1.8, 1.6, '#8a5530'); b(7.6, 0, 25, 1, 2.4, 1.6, '#e0b98a'); },
    cake(b) { b(5, 0, 18, 9, 9, 4, '#f6d9e0', 0, 0, 0, CYL); b(5, 0, 22, 6, 6, 3, '#fff4f6', 0, 0, 0, CYL); b(5, 0, 25, 0.9, 0.9, 3, '#4c9fd8'); b(5, 0, 28, 1.2, 1.2, 1.4, '#ffcf4a', M.EMIT); },
    cactus(b) { b(5, 0, 18, 5, 5, 3, '#b0582f'); b(5, 0, 21, 3.4, 3.4, 9, '#3f8f4a'); b(5, 3, 24, 2, 3.4, 2, '#3f8f4a'); b(5, 4.2, 24, 2, 2, 4.4, '#3f8f4a'); b(5, -3, 22.6, 2, 3.4, 2, '#3f8f4a'); b(5, -4.2, 22.6, 2, 2, 4, '#3f8f4a'); },
    guitar(b) { b(2, 0, 18, 8, 7, 2, '#c9772c'); b(7.6, 0, 18, 5, 5.4, 2, '#c9772c'); b(15, 0, 18.6, 12, 1.4, 1, '#5b3a26'); b(21, 0, 18.4, 3, 2.6, 1.4, '#2c2320'); b(4, 0, 20, 2.4, 2.4, 0.3, '#2c2320'); },
    toaster(b) { b(5, 0, 18, 6, 8, 5, '#c9ced4'); for (const q of [-1.8, 1.8]) b(5, q, 22, 4.4, 1.2, 4, '#c98a4a'); },
  };

  // The engine itself
  function engine(t, o = {}) {
    const ca = Math.cos(t.a), sa = Math.sin(t.a), g = o.ghost, R = g ? '#9fd4ff' : '#c4261d', m = g ? M.SMOKE : 0, p = g ? 105 : 0, w = 17;
    const b = (x, y, z, sx, sy, sz, col, mat = 0, pp = 0, seed = 0, k) => P(t, ca, sa, x, y, z, sx, sy, sz, g ? '#9fd4ff' : col, g ? M.SMOKE : mat, g ? 105 : pp, seed, k);
    if (!g) wheels(t, ca, sa, w, [16, -11, -17.5]);
    b(-1, 0, 2.6, 47, 15.6, 2.6, '#2a2c30'); b(-8.5, 0, 4.6, 33, w, 10.4, R, m, p); b(17, 0, 4.6, 16, w, 12.6, R, m, p);
    if (g) return;
    b(-8.5, 0, 7.2, 33.1, w + 0.5, 1.7, '#f4efe2'); b(17, 0, 7.2, 16.3, w + 0.5, 1.7, '#f4efe2'); b(-8.5, 0, 9.3, 33.1, w + 0.4, 0.6, '#e3b23c');
    b(17.2, 0, 11.4, 9, w + 0.4, 4.2, GLASS); b(24.6, 0, 11, 1.2, w - 2.4, 4.8, '#33495a'); b(16.4, 0, 17.2, 14.6, w - 0.6, 0.8, '#f4efe2');
    b(25.4, 0, 3, 2.6, w + 0.6, 3.2, '#d9dcdf'); b(25.2, 0, 6.6, 0.8, 9, 3, '#c9ccd0');
    b(6.4, 0, 5, 3.4, w + 0.6, 8.6, '#b9bec3'); for (const x of [-20, -13, -6, 1]) for (const s of [-1, 1]) b(x, s * 8.6, 9.9, 5.6, 0.4, 4.2, '#d9dcdf');
    b(-10, 0, 15, 27, 11, 0.5, '#4a2320'); for (const s of [-1, 1]) b(-9, s * 3, 17, 32, 1.1, 1.3, '#e6e8ea'); for (let q = 0; q < 8; q++) b(-23 + q * 4, 0, 17.2, 0.9, 5.6, 0.8, '#d0d3d6'); b(-22, 0, 15, 1.4, 8, 2, '#8d9195'); b(4, 0, 15, 1.4, 8, 2, '#8d9195');
    for (const s of [-1, 1]) for (let q = 0; q < 3; q++) b(-14 + q * 6, s * 6.4, 15.2, 4.4, 1.8, 1.2, ['#e3b23c', '#d8d2c2', '#3f6fb0'][q]);
    for (let q = 0; q < 6; q++) b(-25.2, -7 + q * 2.8, 5, 0.7, 2.8, 9.6, q % 2 ? '#f2d02c' : '#c4261d');
    b(18.6, 0, 18.05, 1.5, 6.6, 0.3, '#c4261d'); b(16.9, 2.4, 18.05, 2, 1.7, 0.3, '#c4261d'); b(15, 1.2, 18.05, 2, 1.7, 0.3, '#c4261d'); b(12.4, 0.2, 18.05, 3.4, 1.7, 0.3, '#c4261d');     // a 7 on the roof
    const on = o.lights, hz = CALM ? 0.8 : 2.2, A = on && flash(hz), B = on && flash(hz, 0.5);
    b(21.4, 0, 18, 3, 14.6, 1.1, '#2a2c30');
    b(21.4, -5, 19, 2.6, 4.6, 2, A ? '#ff3b30' : '#8e2019', A ? M.EMIT : 0); b(21.4, 5, 19, 2.6, 4.6, 2, B ? '#ff3b30' : '#8e2019', B ? M.EMIT : 0); b(21.4, 0, 19, 2.4, 3.6, 1.8, B ? '#ffffff' : '#c9d3da', B ? M.EMIT : 0);
    for (const s of [-1, 1]) { const k = s < 0 ? A : B; b(-24, s * 7, 15, 2.2, 2.4, 2, k ? '#ff3b30' : '#8e2019', k ? M.EMIT : 0); b(25.6, s * 6.4, 4.4, 0.8, 2.6, 2, '#fff7dc', M.EMIT); b(-25.5, s * 6.6, 3.2, 0.8, 2.4, 1.6, t.braking ? '#ff4030' : '#8e2019', t.braking ? M.EMIT : 0); }
    b(23, 0, 16.4, 0.6, 5, 0.6, '#c9ccd0'); (o.roof || []).forEach((k, i) => { if (ROOF[k]) ROOF[k]((x, y, z, sx, sy, sz, col, mat, pp, seed, m) => b(x - 4 - i * 12, y, z - 1.4 * (i > 0), sx, sy, sz, col, mat, pp, seed, m)); });
  }

  const SKIN = ['#f0c6a0', '#c98d6a', '#8a5a40', '#e3ae88', '#a87050'], HAIR = ['#2c2320', '#5b3a26', '#b98a4a', '#8d8d90', '#1d1a1e'], COAT = ['#c43b34', '#2f64a8', '#2f7d63', '#d59a2c', '#7d4a90', '#4c5560', '#e0dccf', '#c06a8a', '#3a3f47'];
  function person(x, y, a, s, z, seed, o = {}) {
    const ca = Math.cos(a), sa = Math.sin(a), t = { x, y }, st = o.walk ? Math.sin(world.time * 9 + seed) * 1.1 : 0, col = o.coat || COAT[seed % 9];
    P(t, ca, sa, st, -1, z, 1.8 * s, 1.6 * s, 3.4 * s, o.legs || ['#2d3440', '#4a4238', '#33405c'][seed % 3]); P(t, ca, sa, -st, 1, z, 1.8 * s, 1.6 * s, 3.4 * s, o.legs || ['#2d3440', '#4a4238', '#33405c'][seed % 3]);
    P(t, ca, sa, 0, 0, z + 3.2 * s, 2.8 * s, 4.8 * s, 4 * s, col); if (o.stripe) P(t, ca, sa, 0, 0, z + 4.6 * s, 3.1 * s, 5.1 * s, 0.9 * s, '#e9f24a');
    P(t, ca, sa, 0, 0, z + 7.2 * s, 2.7 * s, 2.7 * s, 2.6 * s, SKIN[seed % 5]);
    if (o.helmet) { P(t, ca, sa, -0.3, 0, z + 9.3 * s, 4.4 * s, 3.8 * s, 0.7 * s, o.helmet); P(t, ca, sa, 0, 0, z + 9.8 * s, 3 * s, 2.9 * s, 1.4 * s, o.helmet); }
    else P(t, ca, sa, -0.3, 0, z + 9.3 * s, 2.9 * s, 2.9 * s, 1.1 * s, look.snow && seed % 3 ? COAT[(seed >> 3) % 9] : HAIR[(seed >> 2) % 5]);
    if (o.wave) { const k = Math.sin(world.time * 11 + seed) > 0 ? 1 : 0; P(t, ca, sa, k, 2.8 * s, z + 6 * s, 1.3 * s, 1.3 * s, 4.6 * s, col); if (o.wave === 2) P(t, ca, sa, k, -2.8 * s, z + 6 * s, 1.3 * s, 1.3 * s, 4.6 * s, col); }
    if (o.brolly) { P(t, ca, sa, 0.6, 0, z + 7 * s, 0.6, 0.6, 6 * s, '#33363a'); P(t, ca, sa, 0.6, 0, z + 12 * s, 11 * s, 11 * s, 3 * s, COAT[(seed >> 2) % 9], 0, 0, 0, CONE); }
  }

  const PROP = {
    lamp(p, x, y, z) { const a = (p.a || 0) * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a); P({ x, y }, ca, sa, 0, 0, z, 1.6, 1.6, 27, '#4a5057'); P({ x, y }, ca, sa, -4, 0, z + 26, 9, 1.4, 1.2, '#4a5057'); P({ x, y }, ca, sa, -8, 0, z + 25, 4, 2.6, 1.2, '#ffe9b8', look.night > 0.25 ? M.EMIT : 0); },
    signal(p, x, y, z) {
      const [fx, fy] = City.DIRS[p.a], ax = p.a % 2, a = p.a * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);     // on its post at the kerb: an arm over the road hides what's coming
      const node = world.city.nodes[p.node], s = world.signal(node, 1 - ax), t = { x, y };
      P(t, ca, sa, 0, 0, z, 1.9, 1.9, 15, '#3c4147');
      P(t, ca, sa, 0, 0, z + 14, 4, 4, 10.4, '#1f2226');
      ['r', 'a', 'g'].forEach((k, i) => { const on = s === k; P(t, ca, sa, 0, 0, z + 20.8 - i * 3.1, 4.8, 4.8, 2.5, on ? { r: '#ff4030', a: '#ffb52a', g: '#3ff07c' }[k] : '#30353a', on ? M.EMIT : 0); });
    },
    hydrant(p, x, y, z) { P({ x, y }, 1, 0, 0, 0, z, 3, 3, 4.6, '#d8443c', 0, 0, 0, CYL); P({ x, y }, 1, 0, 0, 0, z + 2.6, 5, 1.6, 1.4, '#e8b52c'); P({ x, y }, 1, 0, 0, 0, z + 4.6, 2, 2, 1, '#e8b52c'); },
    bin(p, x, y, z) { P({ x, y }, 1, 0, 0, 0, z, 4, 4, 6, '#3f5a4a', 0, 0, 0, CYL); P({ x, y }, 1, 0, 0, 0, z + 6, 4.4, 4.4, 0.8, '#26332c', 0, 0, 0, CYL); },
    mail(p, x, y, z) { P({ x, y }, 1, 0, 0, 0, z, 4.4, 4.4, 6.4, '#2f64a8'); P({ x, y }, 1, 0, 0, 0, z + 6.4, 4.4, 3, 1.4, '#3f77c0'); },
    bench(p, x, y, z) { const v = p.a === 1; P({ x, y }, v ? 0 : 1, v ? 1 : 0, 0, 0, z + 2, 11, 3.4, 0.8, '#8a6242'); P({ x, y }, v ? 0 : 1, v ? 1 : 0, 0, 0, z, 9, 2, 2, '#3c4147'); },
    meter(p, x, y, z) { P({ x, y }, 1, 0, 0, 0, z, 0.9, 0.9, 7, '#6a7077'); P({ x, y }, 1, 0, 0, 0, z + 7, 2, 2, 2.4, '#4a5057'); },
    sign(p, x, y, z) { P({ x, y }, 1, 0, 0, 0, z, 1, 1, 13, '#8c9299'); P({ x, y }, 1, 0, 0, 0, z + 12, p.a === 1 ? 1 : 9, p.a === 1 ? 9 : 1, 3, '#2f7d4f'); },
    cone(p, x, y, z) { P({ x, y }, 1, 0, 0, 0, z, 4.4, 4.4, 0.8, '#d9581f'); P({ x, y }, 1, 0, 0, 0, z + 0.6, 3.2, 3.2, 6, '#ee6a2c', 0, 0, 0, CONE); },
  };

  // ── Particles, skid marks, knocked-over things ─────────────────
  let now = 0;                                   // seconds, for everything that flickers
  const bits = [], marks = [], hoses = [];
  const puff = (x, y, z, vx, vy, vz, s, grow, life, col, kind = 'smoke', a = 0.8, g = 0) => { if (bits.length < 900) bits.push({ x, y, z, vx, vy, vz, s, grow, life, t: 0, col, kind, a, g, seed: Math.random() * 255 | 0 }); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  function event(e) {
    if (e.type === 'crash') {
      for (let q = 0; q < 26; q++) { const a = rnd(0, TAU), v = rnd(30, 170); puff(e.x, e.y, 6, Math.cos(a) * v, Math.sin(a) * v, rnd(30, 110), rnd(1.2, 3), 0, rnd(0.5, 1.1), ['#c4261d', '#3a3f47', '#d9dcdf', '#ffcf5a'][q % 4], 'chip', 1, 260); }
      for (let q = 0; q < 12; q++) puff(e.x, e.y, 6, rnd(-34, 34), rnd(-34, 34), rnd(8, 30), rnd(5, 9), 9, rnd(0.6, 1.2), '#b9b3a8', 'smoke', 0.7);
      sway = CALM ? 2 : Math.min(13, 5 + e.impact * 0.045);
    } else if (e.type === 'scrape') { for (let q = 0; q < 5; q++) puff(e.x, e.y, rnd(3, 9), rnd(-70, 70), rnd(-70, 70), rnd(10, 60), 1.3, 0, rnd(0.18, 0.4), '#ffd35a', 'spark', 1, 200); }
    else if (e.type === 'gate') { for (let q = 0; q < 14; q++) puff(e.x, e.y, 8, rnd(-90, 90), rnd(-90, 90), rnd(20, 90), rnd(1.5, 4), 0, rnd(0.5, 1), q % 2 ? '#d8443c' : '#f4f0e6', 'chip', 1, 260); }
    else if (e.type === 'smash') {
      const cols = { dig: ['#ff6a1f', '#ffffff', '#ff6a1f', '#7a5d3f'], glass: ['#dff6ff', '#aee4fa', '#ffffff', '#c6ecfb'], sofa: ['#f3ead6', '#d9546a', '#f3ead6', '#ffffff'], cart: ['#e8472c', '#f5a31c', '#ffd23c', '#7fb53c'], crates: ['#e8472c', '#f5a31c', '#b98146', '#7fb53c'], ducks: ['#ffffff', '#ffd83a', '#ffffff', '#f4f0e6'] }[e.what] || ['#ffffff'], n = e.what === 'glass' ? 70 : 46, tiny = e.what === 'glass';
      for (let q = 0; q < n; q++) { const a = rnd(0, TAU), v = rnd(30, 160), r = rnd(-15, 15); puff(e.x - Math.sin(e.a) * r, e.y + Math.cos(e.a) * r, rnd(3, 15), Math.cos(a) * v + e.vx * 0.4, Math.sin(a) * v + e.vy * 0.4, rnd(50, 160), tiny ? rnd(1, 2.6) : rnd(2, 4), 0, rnd(0.8, 1.6), cols[q % 4], 'chip', 1, 260); }
    } else if (e.type === 'fly') { for (let q = 0; q < 6; q++) bits.push({ kind: 'bird', x: e.x - Math.sin(e.a) * (q * 5 - 12), y: e.y + Math.cos(e.a) * (q * 5 - 12), z: 3, vx: rnd(-60, 60), vy: rnd(-60, 60), vz: rnd(70, 110), t: 0, life: 2.4, col: q ? '#ffd83a' : '#ffffff', s: q ? 1 : 1.7, seed: q, a: 1, grow: 0, g: 0 }); }
    else if (e.type === 'prop') {
      const o = e.prop, k = Math.min(1.3, e.speed / 170);
      bits.push({ kind: 'prop', prop: o, x: o.x, y: o.y, z: 2, vx: e.vx * 1.05 + rnd(-26, 26), vy: e.vy * 1.05 + rnd(-26, 26), vz: 40 + 60 * k, a: Math.atan2(e.vy, e.vx), w: rnd(-7, 7), t: 0, life: 6, g: 240, long: ['lamp', 'signal', 'sign', 'meter'].includes(o.kind) });
      for (let q = 0; q < 7; q++) puff(o.x, o.y, 4, rnd(-60, 60) + e.vx * 0.3, rnd(-60, 60) + e.vy * 0.3, rnd(20, 70), rnd(1, 2.2), 0, rnd(0.3, 0.7), '#c9ccd0', 'chip', 1, 240);
      if (o.kind === 'hydrant') hoses.push({ x: o.x, y: o.y, t: 0 });
      sway = Math.max(sway, CALM ? 0.5 : 2.2);
    }
  }

  function effects(dt, f) {
    const t = world.truck, c = Math.cos(t.a), s = Math.sin(t.a), speed = Math.hypot(t.vx, t.vy), { cond, fire } = world.city, wx = Math.cos(cond.wind) * 15, wy = Math.sin(cond.wind) * 15;
    // Skids, and tracks in the snow
    const skid = t.slip > 34 || t.braking && speed > 110, track = look.snowRoad > 0.4 && speed > 15;
    if ((skid || track || world.here && world.here.soft && speed > 20) && f.running) for (const o of [-6.5, 6.5]) for (const l of [16, -15]) if (l < 0 || !track) {
      const x = t.x + c * l - s * o, y = t.y + s * l + c * o; marks.push({ x, y, a: Math.atan2(t.vy, t.vx), l: Math.max(2, speed * dt + 1.2), soft: world.here && !world.here.road, k: skid ? 1 : 0.5 }); }
    if (marks.length > 1100) marks.splice(0, marks.length - 1100);
    if (skid && Math.random() < 0.5 && f.running) puff(t.x - c * 18, t.y - s * 18, 1, rnd(-9, 9), rnd(-9, 9), 7, 4, 10, 0.6, look.snowRoad > 0.4 ? '#f2f6fa' : '#a9a9ad', 'smoke', 0.42);
    if (world.crashes >= 2 && !world.done && Math.random() < 0.12) puff(t.x + c * 20, t.y + s * 20, 14, wx, wy, 16, 3, 7, 1.1, '#8b8d92', 'smoke', 0.55);
    for (const h of hoses) { h.t += dt; if (h.t < 14 && Math.abs(h.x - view.x) < view.r && Math.abs(h.y - view.y) < view.r) for (let q = 0; q < 2; q++) puff(h.x + rnd(-1, 1), h.y + rnd(-1, 1), 3, rnd(-16, 16), rnd(-16, 16), rnd(95, 135) * Math.max(0.3, 1 - h.t / 16), 2.4, 1, 1.1, Math.random() < 0.5 ? '#bfe6f5' : '#8fcfe8', 'water', 0.9, 190); }
    // The fire
    const g = fire.g, near = Math.hypot(fire.x - view.x, fire.y - view.y) < view.r + 200;
    if (near) {
      const k = f.flame, roof = g.h + (g.gable ? 6 : 1), hosing = !!f.hose;
      if (k > 0.03 && !hosing) for (let q = 0; q < 2; q++) puff(rnd(g.x0 + 4, g.x1 - 4), rnd(g.y0 + 4, g.y1 - 4), roof + 8, wx * 0.8 + rnd(-9, 9), wy * 0.8 + rnd(-9, 9), rnd(40, 80), rnd(2.5, 5) * (0.6 + k * 0.6), -4, rnd(0.4, 0.9), ['#ff7a1f', '#ffb02e', '#ff4d12', '#ffe27a'][Math.random() * 4 | 0], 'flame', 0.95);
      if (k > 0.1 && !hosing && Math.random() < 0.6) puff(rnd(g.x0, g.x1), rnd(g.y0, g.y1), roof + 14, wx * 1.6 + rnd(-26, 26), wy * 1.6 + rnd(-26, 26), rnd(30, 90), 1.4, 0, rnd(0.8, 1.8), '#ffcf5a', 'spark', 1);
      // Smoke leaves from the downwind side, lit from below while it's young
      const wl = Math.hypot(wx, wy) || 1; if (Math.random() < 0.25 + k * 0.45) puff(fire.x + wx / wl * 14 + rnd(-13, 13), fire.y + wy / wl * 14 + rnd(-13, 13), roof + 26, wx * 1.3 + rnd(-4, 4), wy * 1.3 + rnd(-4, 4), rnd(16, 26), rnd(6, 10), 9, rnd(2.2, 3.4), f.out > 0.5 ? '#c3c7cc' : Math.random() < 0.4 ? '#a3623a' : Math.random() < 0.5 ? '#6d6664' : '#857d78', 'smoke', 0.28 + k * 0.24);
    }
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i]; b.t += dt; if (b.t > b.life) { bits[i] = bits[bits.length - 1]; bits.pop(); continue; }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.g) b.vz -= b.g * dt;
      if (b.kind === 'prop') { b.a += b.w * dt; if (b.z < 1) { b.z = 1; b.vz = b.vz < -30 ? -b.vz * 0.35 : 0; const k = Math.exp(-5 * dt); b.vx *= k; b.vy *= k; b.w *= k; } }
      else if (b.z < 0.5 && b.g) { if (b.kind === 'water') b.t = b.life; b.z = 0.5; b.vz = 0; b.vx *= 0.8; b.vy *= 0.8; }
      else if (b.kind === 'smoke') { b.vx += (wx - b.vx) * dt * 0.6; b.vy += (wy - b.vy) * dt * 0.6; }
    }
  }
  function drawBits() {
    for (const m of marks) dyn[QUAD].add(m.x, m.y, m.soft ? 2.6 : 0.14, m.l, 2.4, 0, Math.cos(m.a), Math.sin(m.a), m.soft ? (look.snow ? 0xa9a08e : 0x7a6a48) : look.snowRoad > 0.4 ? 0x7d858e : 0x25272b, M.SMOKE, 0, m.k * (look.snowRoad > 0.4 ? 175 : 150), 1);
    for (const b of bits) {
      if (b.kind === 'bird') { const a = Math.atan2(b.vy, b.vx), ca = Math.cos(a), sa = Math.sin(a), f = Math.sin(now * 26 + b.seed) * 1.6; P(b, ca, sa, 0, 0, b.z, 4 * b.s, 2 * b.s, 2 * b.s, b.col); for (const q of [-1, 1]) P(b, ca, sa, 0, q * 2.6 * b.s, b.z + 1 + f * 0.6, 2 * b.s, 3.4 * b.s, 0.7, b.col); continue; }
      if (b.kind === 'prop') { if (b.t > 5 && flash(6)) continue; if (b.long && b.t > 0.12) P(b, Math.cos(b.a), Math.sin(b.a), 0, 0, b.z, b.prop.kind === 'meter' ? 9 : b.prop.kind === 'sign' ? 14 : 27, 1.6, 1.6, '#4a5057'); else PROP[b.prop.kind](b.prop, b.x, b.y, b.z); continue; }
      const k = b.t / b.life, s = Math.max(0.6, b.s + b.grow * b.t), a = b.kind === 'smoke' ? b.a * (1 - k) * Math.min(1, b.t * 8) : b.kind === 'flame' ? 1 - k * 0.6 : 1;
      if (b.kind === 'flame' || b.kind === 'spark') P(b, 1, 0, 0, 0, b.z, s, s, s, b.col, M.EMIT);
      else P(b, 1, 0, 0, 0, b.z, s, s, s, b.col, a >= 0.99 ? 0 : M.SMOKE, a * 255, b.seed);
    }
  }

  // Tongues of flame standing on the roof and leaning out of the front windows
  function blaze(k) {
    const g = world.city.fire.g, gw = g.x1 - g.x0, gd = g.y1 - g.y0, roof = g.h + (g.gable ? 6 : 1), n = Math.round(Math.min(34, gw * gd / 90) * Math.min(1, k * 1.2)), COL = ['#e8380c', '#ff6a14', '#ffa024', '#ffe07a'], big = City.clamp(Math.sqrt(gw * gd) / 62, 0.85, 1.75);
    const tongue = (x, y, z, q, big, lx, ly) => { const fl = 0.62 + 0.38 * Math.sin(now * (9 + q % 5) + q * 2.1) * Math.sin(now * 5.3 + q), w = big * (0.75 + 0.25 * fl); for (let l = 0; l < 4; l++) { const v = l / 3, r = w * (1 - v * 0.62), sway = Math.sin(now * 7 + q + l) * v * 2.4; P({ x: x + sway + lx * v, y: y + ly * v + sway * 0.5 }, 1, 0, 0, 0, z + v * big * 2.6 * fl, r, r, big * 0.7, COL[l], M.EMIT); } };
    for (let q = 0; q < n; q++) { const a = (q * 0.7549 + 0.3) % 1, b = (q * 0.5698 + 0.4) % 1, c = 1 - Math.hypot(a - 0.5, b - 0.5); const pull = (v) => 0.5 + (v - 0.5) * (0.62 + 0.38 * Math.abs(v - 0.5) * 2); tongue(g.x0 + 5 + pull(a) * (gw - 10), g.y0 + 5 + pull(b) * (gd - 10), roof, q, (4 + 9 * c) * (0.5 + 0.6 * k) * big, 0, 0); }
    const sd = g.side, [ox, oy] = City.DIRS[sd], wide = sd % 2 ? gw : gd, m = Math.round(k * 7), fx = sd === 0 ? g.x1 : sd === 2 ? g.x0 : world.city.fire.x, fy = sd === 1 ? g.y1 : sd === 3 ? g.y0 : world.city.fire.y;
    for (let q = 0; q < m; q++) { const o = ((q * 0.618 + 0.2) % 1 - 0.5) * wide * 0.82; tongue(fx + ox * 2 - oy * o, fy + oy * 2 + ox * o, 5 + (q * 13) % Math.max(8, g.h - 8), q + 40, 5 + 2 * k, ox * 4, oy * 4); }
  }

  // ── At the fire ────────────────────────────────────────────────
  // The windows, what's burning in them, and the water. h is a Hose.Fire.
  const at3 = (w, t, out) => ({ x: w.x + w.tx * t + w.ox * out, y: w.y + w.ty * t + w.oy * out });
  const trail = [];
  function hoseScene(f) {
    const h = f.hose, w = h.wall, ca = w.ox, sa = w.oy, COL = ['#d92f08', '#ff5a10', '#ff9420', '#ffd050', '#fff3b8'];
    for (const c of h.cells) {
      const o = at3(w, c.x, 0), a = c.heat, fl = 0.8 + 0.2 * Math.sin(now * 13 + c.seed) * Math.sin(now * 7.3 + c.seed * 2);
      if (c.char > 0.02) P(o, ca, sa, 0.5, 0, c.z + c.h * 0.7, 0.8, c.w * 1.25, c.h * (0.8 + c.char), '#1d1817', M.SMOKE, Math.min(235, 80 + c.char * 230), c.seed % 250);
      P(o, ca, sa, 0.6, 0, c.z, 1.6, c.w, c.h, a > 0 ? '#ff7a1c' : c.char > 0.05 ? '#15110f' : '#2a3540', a > 0 ? M.EMIT : 0);
      if (a <= 0) { if (c.char > 0.05 && c.wet > 0 && c.wet < 50 && Math.random() < 0.25) puff(o.x + w.ox * 3 + w.tx * rnd(-4, 4), o.y + w.oy * 3 + w.ty * rnd(-4, 4), c.z + 3, rnd(-3, 3) + w.ox * 4, rnd(-3, 3) + w.oy * 4, rnd(12, 22), 3, 6, rnd(0.8, 1.6), '#c9ced3', 'smoke', 0.5); continue; }
      // The seat, on the sill, then the flames standing on it
      P(o, ca, sa, 2.2, 0, c.z - 0.6, 3, c.w * (0.5 + 0.4 * a), 2.6, '#fff6cf', M.EMIT);
      const H = (5 + 15 * a) * fl, n = 4;
      for (const [off, k, q] of [[0, 1, 0], [-0.32, 0.66, 1], [0.32, 0.72, 2]]) for (let l = 0; l < n; l++) { const v = l / n, sway = Math.sin(now * 8 + c.seed + l * 0.9 + q * 2) * v * 3, r = c.w * 0.5 * (1 - v * 0.72) * (0.55 + 0.45 * a) * (q ? 0.7 : 1); P(o, ca, sa, 2.6 + v * 4 + q * 0.4, off * c.w * (1 - v * 0.4) + sway, c.z + v * H * k, r * 0.7 + 1, r, H * k / n + 1.4, COL[Math.min(4, 3 - l + (q ? 0 : 1))], M.EMIT); }
      if (Math.random() < 0.10 + 0.16 * a) puff(o.x + w.ox * 5 + w.tx * rnd(-3, 3), o.y + w.oy * 5 + w.ty * rnd(-3, 3), c.z + H, w.ox * 4 + rnd(-4, 4), w.oy * 4 + rnd(-4, 4), rnd(26, 44), rnd(3, 5), 9, rnd(1, 1.8), Math.random() < 0.4 ? '#6d4a38' : '#4a4644', 'smoke', 0.5);
      if (Math.random() < 0.05) puff(o.x + w.ox * 5, o.y + w.oy * 5, c.z + H * 0.7, rnd(-12, 12) + w.ox * 8, rnd(-12, 12) + w.oy * 8, rnd(30, 60), 1.2, 0, rnd(0.5, 1.1), '#ffcf5a', 'spark', 1);
      light(o.x + w.ox * 12, o.y + w.oy * 12, 70 + 40 * a, 0, 0.30 * a * fl, 0.105 * a * fl, 0.02 * a);
    }
    // Water: from the nozzle in your hands to the wall
    const E = view.eye, F = view.f, r = view.r_, u = view.u, N = [0, 1, 2].map(i => E[i] + F[i] * 40 + r[i] * 5 - u[i] * 17), aim = at3(w, h.aim.x, 1);
    if (!h.done && h.blobs.length) {                   // the solid part of the stream, trailing behind the aim
      trail.push({ x: h.aim.x, z: h.aim.z, t: now }); while (trail.length > 2 && now - trail[0].t > 0.5) trail.shift();
      for (let j = 1; j < 84; j++) { const k = j / 84, back = now - k * 0.34; let q = trail[trail.length - 1]; for (let i = trail.length - 1; i >= 0; i--) { q = trail[i]; if (q.t <= back) break; } const e = at3(w, q.x, 2), sz = 0.9 + k * 2.3, wob = Math.sin(j * 1.9 - now * 30) * 0.25 * (1 + k * 2); P({ x: N[0] + (e.x - N[0]) * k, y: N[1] + (e.y - N[1]) * k }, ca, sa, 0, wob, N[2] + (q.z - N[2]) * k + 26 * k * (1 - k) - sz / 2, sz * 1.7, sz, sz, ['#a9dcf0', '#c9ecf8', '#e9f8fd', '#bfe6f5'][(j * 7 + (now * 40 | 0)) % 4], M.EMIT); }
    } else trail.length = 0;
    for (const b of h.blobs) { const q = at3(w, b.x, 2), k = b.t, sz = 1 + k * 2.6; P({ x: N[0] + (q.x - N[0]) * k, y: N[1] + (q.y - N[1]) * k }, 1, 0, 0, 0, N[2] + (b.z - N[2]) * k + 26 * k * (1 - k), sz, sz, sz, b.q > 0.5 ? '#e8f8fd' : '#a4dcf0', b.q > 0.25 ? 0 : M.SMOKE, 200, b.q * 250 | 0); }
    for (const l of h.landed || []) { const q = at3(w, l.x, 3); if (l.good > 0.25) { if (Math.random() < 0.55) puff(q.x, q.y, l.z, w.ox * rnd(4, 16) + rnd(-10, 10), w.oy * rnd(4, 16) + rnd(-10, 10), rnd(14, 34), 3, 11, rnd(0.4, 0.8), '#f4f7f9', 'smoke', 0.75); } else if (Math.random() < 0.5) puff(q.x, q.y, l.z, w.ox * rnd(10, 40) + w.tx * rnd(-30, 30), w.oy * rnd(10, 40) + w.ty * rnd(-30, 30), rnd(0, 30), 1.4, 0, rnd(0.25, 0.5), '#bfe6f5', 'water', 0.9, 160); }
    const dir = [aim.x - N[0], aim.y - N[1], h.aim.z + 12 - N[2]], dl = Math.hypot(...dir), ya = Math.atan2(dir[1], dir[0]), yc = Math.cos(ya), ys = Math.sin(ya);
    for (let j = 0; j < 40; j++) { const k = j / 4.4, d = (k - 7) * 1.5, wd = k > 6 ? 1.7 : k > 4 ? 2.3 : k > 2 ? 2 : 3.1; P({ x: N[0] + dir[0] / dl * d, y: N[1] + dir[1] / dl * d }, yc, ys, 0, 0, N[2] + dir[2] / dl * d - wd / 2, wd, wd, wd, k > 6 ? '#d9a92e' : k > 4 ? '#c4261d' : k > 2 ? '#e3b23c' : '#c9a24a'); }
    // Where the water's going: green when it's on the seat of a fire
    if (!h.done) { const on = h.on, col = on ? '#7dff9a' : '#ffffff', o = at3(w, h.aim.x, 9), g = 6 + (on ? Math.sin(now * 16) * 0.8 : 0); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { P(o, ca, sa, 0, a * g, h.aim.z + b * g - 0.5, 0.6, 3.6, 1.1, col, M.EMIT); P(o, ca, sa, 0, a * (g + 1.3), h.aim.z + b * (g - 1.3) - 1.3, 0.6, 1.1, 3.6, col, M.EMIT); } }
    // Two more of the crew
    for (const q of [-1, 1]) { const c = at3(w, q * (h.halfW + 2), 30 + q * 3); person(c.x, c.y, Math.atan2(-w.oy, -w.ox), 1.12, 1.8, 11 + q, { coat: '#c9a24a', legs: '#a8863a', stripe: true, helmet: q > 0 ? '#e8c02c' : '#f4f2ec', wave: h.done ? 2 : 0 }); }
  }

  // ── One frame ──────────────────────────────────────────────────
  // f: { dt, cam: { eye, at, fov }, tx, ty, ta, siren, running, flame 0-1, hose, path, turn, lane, dim }
  const lm = new Float32Array(8 * 700); let ln = 0, travel = 0;
  const light = (x, y, r, a, cr, cg, cb, w = 0) => { if (ln < 700) { lm.set([x, y, r, a, cr, cg, cb, w ? 1 + w : 0], ln++ * 8); } };

  function frame(w, f) {
    if (!gl || gl.isContextLost()) return;
    resize();
    now = performance.now() / 1000; const { city } = w, t = w.truck, night = look.night;
    sway *= Math.exp(-7 * f.dt); const jy = sway * Math.sin(now * 83 + 1) * 0.35, jx = sway * Math.sin(now * 71) * 0.35;
    aimCamera([f.cam.eye[0] + jx, f.cam.eye[1] + jy, f.cam.eye[2] + jy * 0.4], f.cam.at, f.cam.fov);
    const E = view.eye, fl = Math.hypot(view.f[0], view.f[1]) || 1, fh = [view.f[0] / fl, view.f[1] / fl], ahead = f.hose ? 150 : 290; view.x = E[0] + fh[0] * ahead; view.y = E[1] + fh[1] * ahead; view.r = f.hose ? 420 : 620; travel += (t.v || 0) * f.dt;
    const inV = (x, y, p = 40, far = FAR) => { const dx = x - E[0], dy = y - E[1], d = dx * fh[0] + dy * fh[1]; return d > -p - 60 && d < far + p && Math.abs(-dx * fh[1] + dy * fh[0]) < (Math.max(0, d) * fl + E[2] * -view.f[2]) / view.sx + p + 16; };
    // Nothing parked or planted between the hose and the wall
    const W0 = f.hose ? f.hose.wall : null, clear = (x, y) => { if (!W0) return false; const dx = x - W0.x, dy = y - W0.y, out = dx * W0.ox + dy * W0.oy; return out > 2 && out < 330 && Math.abs(dx * W0.tx + dy * W0.ty) < W0.wide / 2 + 46; };

    effects(f.dt, f);
    for (const b of dyn) b.n = 0; ln = 0;

    // Which way the fire is: its smoke, standing over the rooftops however far off it is
    const F = city.fire, fg = F.g;
    if (!f.hose && f.flame > 0) { const dx = F.x - E[0], dy = F.y - E[1], d = Math.hypot(dx, dy), k = Math.min(1, 820 / d), x = E[0] + dx * k, y = E[1] + dy * k, wx = Math.cos(city.cond.wind), wy = Math.sin(city.cond.wind), base = fg.h * k + E[2] * (1 - k) + 8, thick = look.fogR[1] < 800 ? 95 : 190;
      for (let q = 0; q < 13; q++) { const u = (q + (now * 0.35) % 1) / 13, z = base + u * 250, s = (17 + u * 62) * (0.75 + 0.35 * f.flame), a = thick * Math.min(1, u * 7) * (1 - u) + (u < 0.4 ? 30 : 0); dyn[BOX].add(x + wx * u * u * 120 + Math.sin(q * 2.4) * 9 * u, y + wy * u * u * 120, z, s, s, s * 0.8, 1, 0, u < 0.10 ? 0xd9602a : u < 0.22 ? 0x7a4a38 : u < 0.5 ? 0x4c4846 : 0x6a6664, M.SMOKE, q * 19 & 255, Math.max(0, Math.min(255, a)), 2); } }

    for (const c of w.cars) if (inV(c.x, c.y, 40, 1000) && !clear(c.x, c.y)) { car(c, night); const near = Math.hypot(c.x - t.x, c.y - t.y); if (c.kind === 'dig') { if (!f.hose && c.gap > 10 && w.legs.some(g => g.s0 - 50 < t.s && c.m < g.s1 && c.m > g.s0)) board(c.x, c.y, 17, NOENTRY, 0.8 + near / 620); if (night > 0.2) light(c.x, c.y, 70, 0, 0.5 * night, 0.3 * night, 0.08 * night); } else if (c.still) { if (night > 0.2) light(c.x, c.y, 60, 0, 0.42 * night, 0.4 * night, 0.32 * night); } else if (night > 0.2 && near < 620) light(c.x + Math.cos(c.a) * c.L / 2, c.y + Math.sin(c.a) * c.L / 2, 92, c.a, 0.42 * night, 0.38 * night, 0.27 * night, 0.36); }
    for (const c of w.parkedGrid.near(view.x, view.y, view.r, [])) if (!c.free && inV(c.x, c.y, 40, 760) && !clear(c.x, c.y)) car(c, night);
    for (const c of w.free) if (inV(c.x, c.y) && !clear(c.x, c.y)) { car(c, night); if (flash(1.2)) light(c.x, c.y, 44, 0, 0.4, 0.25, 0.04); if (!c.parked && Math.hypot(c.vx, c.vy) < 6) person(c.x - Math.sin(c.a) * 12, c.y + Math.cos(c.a) * 12, Math.atan2(t.y - c.y, t.x - c.x), 1, 0.2, c.seed, { wave: 2 }); }
    for (const p of w.upset) if (inV(p.x, p.y)) person(p.x, p.y, Math.atan2(t.y - p.y, t.x - p.x), 1.12, 0.2, p.seed, { wave: 2, coat: p.kind === 'glass' ? '#2f64a8' : '#e0a02c' });
    const wet = look.rain;
    for (const p of w.people) { const x = p.x + p.dx, y = p.y + p.dy; if (!inV(x, y, 12, 520) || clear(x, y)) continue; const fast = p.leap > 0, face = p.still && !fast ? Math.atan2(t.y - y, t.x - x) : p.a; person(x, y, face, p.kid ? 0.76 : 1, (p.cross && !p.cross.waiting ? 0.2 : 1.8) + (fast ? 4 * Math.sin(p.leap / 0.4 * Math.PI) : 0), p.seed, { walk: !p.still && !(p.cross && p.cross.waiting), wave: fast ? 2 : p.still && p.wave ? 1 : 0, brolly: wet && p.seed % 3 && !fast }); }
    for (const p of w.props.near(view.x, view.y, view.r, [])) if (!p.hit && inV(p.x, p.y, 30, p.kind === 'signal' || p.kind === 'lamp' ? 820 : 520) && !clear(p.x, p.y)) { PROP[p.kind](p, p.x, p.y, 1.7 * (p.kind === 'cone' ? 0 : 1)); if (p.kind === 'signal' && night > 0.2) { const s = w.signal(city.nodes[p.node], 1 - p.a % 2), [dx, dy] = City.DIRS[p.a]; light(p.x + dx * 5, p.y + dy * 5, 30, 0, s === 'g' ? 0.03 : 0.26, s === 'r' ? 0.03 : 0.22, s === 'g' ? 0.12 : 0.02); } }

    // Trains and gates
    if (city.rail) {
      const { axis, c, train } = city.rail, v = axis === 0, base = 2.6;
      for (const tr of w.trains) for (let k = 0, n = Math.round(tr.len / train.unit); k < n; k++) {
        const u = tr.head - tr.dir * (k + 0.5) * train.unit, x = v ? c : u, y = v ? u : c; if (!inV(x, y, 70)) continue;
        const a = (v ? Math.PI / 2 : 0) + (tr.dir < 0 ? Math.PI : 0), ca = Math.cos(a), sa = Math.sin(a), o = { x, y }, L = train.unit - 3; P(o, ca, sa, 0, 0, base - 1.6, L - 6, 13, 4, '#2a2c30');
        if (train.freight) {
          if (k === 0) { P(o, ca, sa, 0, 0, base + 1, L, 15, 13, '#2f5d7a'); P(o, ca, sa, L / 2 - 11, 0, base + 14, 11, 14, 5, '#f0b93a'); P(o, ca, sa, L / 2 - 5, 0, base + 10, 2, 12, 5, GLASS); P(o, ca, sa, -8, 0, base + 14, 24, 9, 3, '#274c64'); }
          else { const col = ['#a8482f', '#4c7a5a', '#8c8f94', '#c08a3a', '#3f6fa0', '#7a4a4a'][(k * 7 + tr.n * 3) % 6]; k % 3 === 2 ? P(o, ca, sa, 0, 0, base + 3, L - 4, 15, 13, '#b9bec3', 0, 0, 0, BOX) : P(o, ca, sa, 0, 0, base + 1.5, L, 15.5, 15, col, M.METAL); if (k % 3 === 1) P(o, ca, sa, 0, 0, base + 16, L - 4, 11, 2, '#3a3430', M.DIRT); }
        } else { P(o, ca, sa, 0, 0, base + 1, L, 16, 14, '#d9dde0'); P(o, ca, sa, 0, 0, base + 8, L - 5, 16.4, 4.4, night > 0.3 ? '#ffe2a0' : GLASS, night > 0.3 ? M.EMIT : 0); P(o, ca, sa, 0, 0, base + 3, L, 16.4, 2.4, '#2f7d63'); P(o, ca, sa, 0, 0, base + 15, L - 8, 8, 1.6, '#aeb5ba'); if (k === 0) P(o, ca, sa, L / 2, 0, base + 7, 1.4, 12, 6, GLASS); }
        if (k === 0) light(x + ca * L / 2, y + sa * L / 2, 170, a, 0.7, 0.66, 0.5, 0.3);
      }
      for (const g of w.gates) { const s = g.seg, h = s.axis === 1, x = h ? s.lo + s.railAt : s.road.c, y = h ? s.road.c : s.lo + s.railAt; if (!inV(x, y, 90)) continue;
        for (const e of [-1, 1]) {                     // a post and arm on each approach, lights flashing while a train is due
          const along = e * 28, across = (h ? -e : e) * (s.half + 4) * -1, o = h ? { x: x + along, y: y + across } : { x: x + across, y: y + along }, a = h ? (across > 0 ? -Math.PI / 2 : Math.PI / 2) : (across > 0 ? Math.PI : 0), ca = Math.cos(a), sa = Math.sin(a), len = s.half + 2, on = g.down > 0.02;
          P(o, 1, 0, 0, 0, 1.6, 2.4, 2.4, 15, '#d9d9d9'); for (const q of [-1, 1]) { const lit = on && flash(1.4, q > 0 ? 0.5 : 0); P(o, ca, sa, 0, q * 3.4, 13, 2.4, 3, 3, lit ? '#ff3b30' : '#5a1f1b', lit ? M.EMIT : 0); }
          if (on) light(o.x, o.y, 46, 0, 0.4, 0.04, 0.03);
          const span = g.broken ? 7 : len * g.down, up = g.broken ? 0 : len * (1 - g.down); for (let q = 0; q < 6; q++) { const m = span / 6; if (m > 0.4) P(o, ca, sa, 2 + (q + 0.5) * m, 0, 8, m, 1.7, 1.7, q % 2 ? '#d8443c' : '#f4f0e6'); } if (up > 2) for (let q = 0; q < 4; q++) P(o, ca, sa, 1, 0, 9 + q * up / 4, 1.6, 1.6, up / 4, q % 2 ? '#d8443c' : '#f4f0e6');
        } }
    }
    // Boats, pigeons
    if (city.water) { const { axis, v0, v1 } = city.water, span = (axis === 0 ? city.HH : city.W) + 700; for (let k = 0; k < 9; k++) { const dir = k % 2 ? 1 : -1, u = ((k * 617 + dir * w.time * (9 + k)) % span + span) % span - 350, v = v0 + (v1 - v0) * (dir > 0 ? 0.3 : 0.68), x = axis === 0 ? v : u, y = axis === 0 ? u : v; if (!inV(x, y, 50)) continue;
      const a = (axis === 0 ? Math.PI / 2 : 0) + (dir < 0 ? Math.PI : 0), ca = Math.cos(a), sa = Math.sin(a), o = { x, y }, big = k % 3 === 0; P(o, ca, sa, 0, 0, 2.4, big ? 52 : 24, big ? 18 : 9, big ? 6 : 4, big ? '#7a3b32' : '#eceae2'); P(o, ca, sa, big ? 28 : 13, 0, 2.4, 5, big ? 12 : 5, big ? 6 : 4, big ? '#7a3b32' : '#eceae2'); P(o, ca, sa, big ? -18 : -3, 0, big ? 8 : 6, big ? 11 : 8, big ? 12 : 6, big ? 10 : 4, '#f4f2ec'); if (big) for (let q = 0; q < 3; q++) P(o, ca, sa, -5 + q * 11, 0, 8, 9, 13, 6, ['#b9473a', '#2f6f9e', '#d08a2f'][(q + k) % 3], M.METAL); P(o, ca, sa, big ? -30 : -15, 0, 2.35, 10, big ? 12 : 7, 0.2, '#dff1f7', M.SMOKE, 120); } }
    for (const [k, fl] of w.scatter.entries()) if (inV(fl.x, fl.y, 160)) for (let q = 0; q < 11; q++) { const a = q * 2.4 + k, up = fl.up, r = 5 + q * 2.4 + up * 90, wing = up > 0.03 ? Math.sin(now * 22 + q) * 2 : 0, o = { x: fl.x + Math.cos(a + up * 2) * r, y: fl.y + Math.sin(a + up * 2) * r }; if (up > 0.97) continue; P(o, Math.cos(a), Math.sin(a), 0, 0, 2.4 + up * 85, 2.6, 1.6 + Math.abs(wing) * 2, 1.5, q % 3 ? '#8d95a0' : '#e6e6e4'); }

    // The fire scene: flares, onlookers, the glow
    if (inV(F.x, F.y, 220)) {
      const zc = F.zone, h = F.front.seg.axis === 1, pulse = 0.5 + 0.5 * Math.sin(now * 4), edge = (x, y, sx, sy) => dyn[BOX].add(x, y, 0.4, sx, sy, 0.8, 1, 0, pulse > 0.4 ? 0xffc23a : 0xff8a1f, M.EMIT, 0, 0, 1), cheer = f.hose && f.hose.done;
      if (!f.hose) for (const e of [0, 1]) { const u = h ? (e ? zc.x1 : zc.x0) : (e ? zc.y1 : zc.y0), hf = F.front.seg.half; for (let q = 0; q < 6; q++) { const vv = F.front.seg.road.c - hf + (q + 0.5) * hf / 3; h ? edge(u, vv, 3, hf / 4.6) : edge(vv, u, hf / 4.6, 3); } }
      const op = (fg.side + 2) % 4, [ox, oy] = City.DIRS[op], hw = F.front.seg.half + 8;
      for (let q = 0; q < 13; q++) { const o = f.hose ? (q % 2 ? 1 : -1) * (f.hose.halfW + 13 + (q >> 1) * 8.4 + q * 37 % 4) : (q - 6) * 8.4 + (q * 37 % 5), cx = h ? (zc.x0 + zc.x1) / 2 + o : F.front.seg.road.c + ox * (hw + q % 2 * 4), cy = h ? F.front.seg.road.c + oy * (hw + q % 2 * 4) : (zc.y0 + zc.y1) / 2 + o; person(cx, cy, Math.atan2(-oy, -ox), q % 5 === 3 ? 0.76 : 1, 1.8 + (cheer ? Math.abs(Math.sin(now * 7 + q)) * 3 : 0), q * 31 + 3, { wave: cheer ? 2 : q % 4 === 0 ? 1 : 0, brolly: wet && q % 2 }); }
      const k = f.flame, fk = 0.8 + 0.2 * Math.sin(now * 17) * Math.sin(now * 11 + 2); if (k > 0) { const kl = k * fk * (0.4 + 0.6 * night) * (f.hose ? 0.32 * (0.3 + 0.7 * f.hose.burning / f.hose.start) : 1); light(F.x, F.y, 320, 0, 0.95 * kl, 0.42 * kl, 0.09 * kl); const [sx, sy] = City.DIRS[fg.side]; light(F.x + sx * 60, F.y + sy * 60, 130, 0, 0.6 * kl, 0.27 * kl, 0.05 * kl); }
      if (f.hose) hoseScene(f); else if (k > 0.02) blaze(k);
    }

    engine({ ...t, x: f.tx, y: f.ty, a: f.ta }, { lights: f.siren || f.hose, roof: f.roof });
    const tr = { x: f.tx, y: f.ty }, ca = Math.cos(f.ta), sa = Math.sin(f.ta), nk = 0.35 + 0.65 * night;
    light(tr.x + ca * 25, tr.y + sa * 25, 230, f.ta, 0.85 * nk, 0.80 * nk, 0.60 * nk, 0.34);
    if (f.siren || f.hose) { const spin = now * (CALM ? 1.6 : 4.4), k = (0.3 + 0.6 * night) * (f.hose ? 0.5 : 1); light(tr.x, tr.y, 190, spin, 0.95 * k, 0.05 * k, 0.03 * k, 0.4); light(tr.x, tr.y, 190, spin + Math.PI, 0.95 * k, 0.05 * k, 0.03 * k, 0.4); light(tr.x, tr.y, 150, -spin * 0.8 + 1, 0.5 * k, 0.5 * k, 0.55 * k, 0.3); light(tr.x, tr.y, 85, 0, 0.25 * k, 0.04 * k, 0.03 * k); }
    // Paint on the road: the strip the engine is about to drive over, red when something's in it, and blue arrows round the next turn
    const chev = (x, y, a, col, al, big) => { const c = Math.cos(a), s = Math.sin(a), o = { x, y }; for (const q of [-1, 1]) { const b = a + q * 2.45, bc = Math.cos(b), bs = Math.sin(b); dyn[BOX].add(x + bc * big * 0.5 + c * big * 0.4, y + bs * big * 0.5 + s * big * 0.4, 0.5, big * 1.2, big * 0.5, 0.4, bc, bs, col, M.SMOKE, 3, al, 2); } };
    if (f.path) for (const [x, y, a, al, hit] of f.path) dyn[QUAD].add(x, y, 0.3, 16.5, 17, 0, Math.cos(a), Math.sin(a), hit ? 0xff3a2a : 0xffffff, M.SMOKE, 0, al, 1);
    // The lane to be in for the next turn, arrows round the corner, and a sign on the far side
    if (f.turn) { const col = f.turn.ok ? 0x25c267 : 0x1478e6; for (const [x, y, a, al] of f.turn.band) dyn[QUAD].add(x, y, 0.25, 17.4, 21, 0, Math.cos(a), Math.sin(a), col, M.SMOKE, 0, al, 1); for (const [x, y, a, al] of f.turn.tip) chev(x, y, a, f.turn.ok ? 0x25c267 : 0x3a9bff, al, 17); const d = Math.hypot(f.turn.x - t.x, f.turn.y - t.y); if (d > 46) board(f.turn.x, f.turn.y, 2, TURNSIGN(f.turn.t, f.turn.ok), 0.75 + d / 640); }
    if (f.lane) for (let q = 0; q < 6; q++) { const u = (now * 2.2 + q / 6) % 1, i = 1 + u * (f.lane.length - 2), k = Math.floor(i), p = f.lane[k]; dyn[BOX].add(p[0], p[1], 7, 3 + u * 3, 21 + u * 40, 3.4, Math.cos(p[2]), Math.sin(p[2]), 0xffc52e, M.SMOKE, q * 31, 255 * (1 - u * 0.7), 2); }      // the horn, rolling down the street
    drawBits();

    // The town, in view
    const vis = chunks.filter(c => c.big || inV((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, Math.hypot(c.x1 - c.x0, c.y1 - c.y0) / 2 + 20));
    if (night > 0.2) for (const c of vis) for (const l of c.lights) { if (l.kind) { if (!l.hit && Math.hypot(l.x - view.x, l.y - view.y) < 560) { const [dx, dy] = City.DIRS[l.a]; light(l.x - dx * 8, l.y - dy * 8, 74, 0, 0.55 * night, 0.42 * night, 0.23 * night); } } else light(...l); }

    for (const b of dyn) if (b.n) b.upload(gl.DYNAMIC_DRAW);
    paint(vis, f, now);
  }

  const mat = new Float32Array(16), sm = new Float32Array(16);
  function project(x, y, zz) { const m = view.vp, w = m[3] * x + m[7] * y + m[11] * zz + m[15]; return [(m[0] * x + m[4] * y + m[8] * zz + m[12]) / w, (m[1] * x + m[5] * y + m[9] * zz + m[13]) / w, (m[2] * x + m[6] * y + m[10] * zz + m[14]) / w, w]; }
  // eye and at are [x, y, z]; fov is the height of the view in radians. The world is left-handed: x east, y south, z up.
  function aimCamera(eye, at, fov) {
    const d = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], l = Math.hypot(...d), f = d.map(v => v / l), rl = Math.hypot(f[0], f[1]) || 1, r = [-f[1] / rl, f[0] / rl, 0], u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    const N = 9, Z = FAR + 500, sy = 1 / Math.tan(fov / 2), sx = sy / (W / H), A = (Z + N) / (Z - N), B = -2 * Z * N / (Z - N), row = (v, k) => [v[0] * k, v[1] * k, v[2] * k, -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2]) * k], X = row(r, sx), Y = row(u, sy), D = row(f, 1);
    for (let i = 0; i < 4; i++) { mat[i * 4] = X[i]; mat[i * 4 + 1] = Y[i]; mat[i * 4 + 2] = D[i] * A + (i === 3 ? B : 0); mat[i * 4 + 3] = D[i]; }
    Object.assign(view, { vp: mat, eye, f, r_: r, u, sx, sy, yaw: Math.atan2(f[1], f[0]) });
  }
  // Where a point on the screen (0-1 across and down) lands on the burning wall: { x: along it, z: up it }
  function pick(px, py, w) {
    const a = (px * 2 - 1) / view.sx, b = (1 - py * 2) / view.sy, d = [0, 1, 2].map(i => view.f[i] + view.r_[i] * a + view.u[i] * b), k = d[0] * w.ox + d[1] * w.oy; if (k > -0.01) return null;
    const s = ((w.x - view.eye[0]) * w.ox + (w.y - view.eye[1]) * w.oy) / k, x = view.eye[0] + d[0] * s - w.x, y = view.eye[1] + d[1] * s - w.y; return { x: x * w.tx + y * w.ty, z: view.eye[2] + d[2] * s };
  }

  function paint(vis, f, now) {
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.frontFace(gl.CW); gl.disable(gl.BLEND);
    // Shadows
    const s = look.dir, l = Math.hypot(...s), S = s.map(v => v / l), rl = Math.hypot(S[0], S[1]), r = [-S[1] / rl, S[0] / rl, 0], u = [S[1] * r[2] - S[2] * r[1], S[2] * r[0] - S[0] * r[2], S[0] * r[1] - S[1] * r[0]];
    const ext = f.hose ? 260 : 430, tx = 2 * ext / fbo.sz, snap = v => Math.round(v / tx) * tx, cx = snap(r[0] * view.x + r[1] * view.y), cy = snap(u[0] * view.x + u[1] * view.y), cz = S[0] * view.x + S[1] * view.y;
    for (let i = 0; i < 3; i++) { sm[i * 4] = r[i] / ext; sm[i * 4 + 1] = u[i] / ext; sm[i * 4 + 2] = -S[i] / 900; sm[i * 4 + 3] = 0; } sm[12] = -cx / ext; sm[13] = -cy / ext; sm[14] = cz / 900; sm[15] = 1;
    if (look.shade > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.sf); gl.viewport(0, 0, fbo.sz, fbo.sz); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE); gl.useProgram(prog.shadow.p); gl.uniformMatrix4fv(prog.shadow.u.uSM, false, sm);
      for (const c of chunks) if (!c.big && c.x1 > view.x - ext * 1.35 && c.x0 < view.x + ext * 1.35 && c.y1 > view.y - ext * 1.35 && c.y0 < view.y + ext * 1.35) for (const b of c.tall) if (b) b.draw(); for (const k of [BOX, GABLE, CYL, CONE]) dyn[k].draw();
      gl.enable(gl.CULL_FACE);
    }
    // Lights
    const span = f.hose ? 640 : 960; gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.lf); gl.viewport(0, 0, 512, 512); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(prog.light.p); gl.uniform3f(prog.light.u.uLMc, view.x, view.y, span);
    gl.bindVertexArray(fbo.lv); gl.bindBuffer(gl.ARRAY_BUFFER, fbo.lb); gl.bufferData(gl.ARRAY_BUFFER, lm.subarray(0, ln * 8), gl.DYNAMIC_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ln);
    gl.disable(gl.BLEND);
    // The sky
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.cf); gl.viewport(0, 0, W * SS, H * SS); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const K = prog.sky, fl = Math.hypot(view.f[0], view.f[1]), hor = view.sy * (view.u[0] * view.f[0] + view.u[1] * view.f[1]) / fl / fl, sunA = Engine.wrap(Math.atan2(S[1], S[0]) - view.yaw);
    gl.useProgram(K.p); gl.uniform3fv(K.u.uFogC, look.fogC); gl.uniform3fv(K.u.uSky, look.high); gl.uniform3fv(K.u.uGlow, Math.abs(sunA) < 1.5 ? look.glow : [0, 0, 0]); gl.uniform2f(K.u.uRes, W, H); gl.uniform1f(K.u.uHor, hor); gl.uniform1f(K.u.uStars, look.stars); gl.uniform1f(K.u.uYaw, view.yaw); gl.uniform1f(K.u.uSun, Math.tan(Math.max(-1.4, Math.min(1.4, sunA))) * view.sx * 0.5);
    gl.bindVertexArray(fbo.qv); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    // The scene
    const { p, u: U } = prog.main; gl.useProgram(p); gl.uniformMatrix4fv(U.uVP, false, view.vp); gl.uniformMatrix4fv(U.uSM, false, sm);
    gl.uniform1f(U.uT, now % 1000); gl.uniform1f(U.uNight, look.night); gl.uniform1f(U.uLit, look.lit); gl.uniform1f(U.uSnow, look.snow); gl.uniform1f(U.uSnowRoad, look.snowRoad); gl.uniform1f(U.uWet, look.wet); gl.uniform1f(U.uShade, look.shade);
    gl.uniform3fv(U.uAmb, look.amb); gl.uniform3fv(U.uSun, look.sun); gl.uniform3fv(U.uDir, S); gl.uniform3fv(U.uGrass, look.grass); gl.uniform3fv(U.uFogC, look.fogC); gl.uniform3fv(U.uSky, look.sky); gl.uniform2f(U.uEye, view.eye[0], view.eye[1]); gl.uniform2f(U.uFogR, f.hose ? 420 : look.fogR[0], f.hose ? 1300 : look.fogR[1]); gl.uniform3f(U.uLMc, view.x, view.y, span);
    if (f.hose) { const w = f.hose.wall; gl.uniform4f(U.uCut, w.ox, w.oy, w.x * w.ox + w.y * w.oy + 7, 1); } else gl.uniform4f(U.uCut, 0, 0, 0, 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fbo.st); gl.uniform1i(U.uShadow, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fbo.lt); gl.uniform1i(U.uLM, 1);
    const q = project(f.tx, f.ty, 14); gl.uniform4f(U.uFade, (q[0] * 0.5 + 0.5) * W * SS, (q[1] * 0.5 + 0.5) * H * SS, q[2] * 0.5 + 0.5 - 0.0002, f.hose ? 0 : 0.21 * W * SS);
    for (const c of vis) for (const b of c.tall) if (b) b.draw();
    for (const c of vis) for (const b of c.flat) if (b) b.draw();
    gl.uniform4f(U.uFade, 0, 0, 0, 0); for (const b of dyn) b.draw();
    // Down to the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); const Q = prog.post; gl.useProgram(Q.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fbo.ct);
    gl.uniform1i(Q.u.uTex, 0); gl.uniform2f(Q.u.uRes, W, H); gl.uniform2f(Q.u.uCam, view.yaw * W * 0.9, -travel * 0.9 % 100000); gl.uniform1f(Q.u.uT, now % 1000); gl.uniform1f(Q.u.uRain, look.rain); gl.uniform1f(Q.u.uFlake, look.flake); gl.uniform1f(Q.u.uDim, f.dim || 0); gl.uniform1f(Q.u.uFlash, 0); gl.uniform3fv(Q.u.uTint, look.tint);
    gl.bindVertexArray(fbo.qv); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null);
  }

  return { init, load, reset, frame, event, resize, setQuality, view, pick, project, get size() { return [W, H]; }, get quality() { return SS; } };
})();
