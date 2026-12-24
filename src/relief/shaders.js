// GLSL for the relief renderer (see renderer.js). Row 0 of every texture is
// the top of the picture, so y runs down as it does on the canvas.

export const VERT = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
`

// Seeds of the distance field: every pixel outside the shapes points at itself.
export const SEED = `${HEAD}
uniform sampler2D uMask;
out ivec2 seed;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  seed = texelFetch(uMask, p, 0).r < 0.5 ? p : ivec2(-1);
}`

// One jump-flooding step: keep the nearest seed known to nine neighbours.
export const JUMP = `${HEAD}
uniform isampler2D uSeed;
uniform int uStep;
uniform ivec2 uSize;
out ivec2 seed;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 best = ivec2(-1);
  float bestD = 1e20;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = p + ivec2(x, y) * uStep;
    if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, uSize))) continue;
    ivec2 s = texelFetch(uSeed, q, 0).xy;
    if (s.x < 0) continue;
    vec2 d = vec2(s - p);
    float dd = dot(d, d);
    if (dd < bestD) { bestD = dd; best = s; }
  }
  seed = best;
}`

// Lays one layer over the picture so far: height, colour, surface and glow.
export const LAYER = `${HEAD}
uniform sampler2D uMask, uHeight, uAlbedo, uProps, uGlow;
uniform isampler2D uSeed;
uniform vec4 uColor[8];     // sqrt of the linear colour, metalness
uniform vec4 uSurf[8];      // spec / 1.25, gloss / 64, stone, hammer
uniform float uH;           // height in pixels (negative cuts in)
uniform float uBevel;       // bevel width in pixels
uniform int uProfile;       // 0 flat, 1 chamfer, 2 round, 3 stepped, 4 gem
uniform float uSteps;
uniform float uTrim;        // trim width in pixels, 0 for none (its material is slot 7)
uniform vec4 uGlowCol;      // colour × amount, how bright the shape itself is
uniform bool uPaint;        // false: glow only, keep what is underneath
layout(location = 0) out vec4 oHeight;
layout(location = 1) out vec4 oAlbedo;
layout(location = 2) out vec4 oProps;
layout(location = 3) out vec4 oGlow;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 m = texelFetch(uMask, p, 0);
  vec4 h = texelFetch(uHeight, p, 0), a = texelFetch(uAlbedo, p, 0);
  vec4 s = texelFetch(uProps, p, 0), g = texelFetch(uGlow, p, 0);
  float cov = m.r;
  if (cov > 0.004) {
    ivec2 sd = texelFetch(uSeed, p, 0).xy;
    float d = 0.0;
    if (cov >= 0.5) {
      // Past the search range counts as far enough in. A seed pixel that is
      // partly covered puts the edge a little nearer.
      d = sd.x < 0 ? 1e4 : distance(vec2(sd), vec2(p)) - 0.5 + texelFetch(uMask, sd, 0).r;
    }
    float u = clamp(d / uBevel, 0.0, 1.0);
    if (uProfile == 0) u = cov;
    else if (uProfile == 2) u = sqrt(clamp(1.0 - (1.0 - u) * (1.0 - u), 0.0, 1.0));
    else if (uProfile == 3) {
      float q = u * uSteps, f = floor(q);
      u = (min(f, uSteps) + (f < uSteps ? clamp((q - f) * 5.0, 0.0, 1.0) : 0.0)) / uSteps;
    }
    else if (uProfile == 4) u = min(u * 1.5, 0.6 + u * 0.4);
    float k = clamp(m.g / cov, 0.0, 1.0);
    h.r += uH * k * u;
    if (uPaint) {
      int slot = clamp(int(floor(m.b / cov * 255.0 / 32.0 + 0.5)), 0, 6);
      if (uTrim > 0.0 && d < uTrim) slot = 7;
      a = mix(a, uColor[slot], cov);
      s = mix(s, uSurf[slot], cov);
      h.g = max(h.g, cov);
    }
    g = mix(g, uGlowCol, cov);
  }
  oHeight = h; oAlbedo = a; oProps = s; oGlow = g;
}`

// Separable Gaussian. The first pass also shrinks to a quarter.
export const BLUR = `${HEAD}
uniform sampler2D uTex;
uniform vec2 uDir;          // step in source texels
uniform vec2 uScale;        // output pixel → source texel
uniform float uSigma;       // in output pixels
out vec4 o;
void main() {
  vec2 size = vec2(textureSize(uTex, 0));
  ivec2 hi = ivec2(size) - 1;
  vec2 c = gl_FragCoord.xy * uScale;
  int r = int(min(ceil(uSigma * 2.5), 40.0));
  vec4 sum = vec4(0.0);
  float w = 0.0;
  for (int i = -r; i <= r; i++) {
    float k = exp(-0.5 * float(i * i) / (uSigma * uSigma));
    sum += k * texelFetch(uTex, clamp(ivec2(c + float(i) * uDir), ivec2(0), hi), 0);
    w += k;
  }
  o = sum / w;
}`

// Lights the finished height map once.
export const SHADE = `${HEAD}
uniform sampler2D uHeight, uAlbedo, uProps, uGlow, uSoft, uHalo, uHalo2;
uniform bool uHasGlow;
uniform vec3 uLight;
uniform float uExposure;
uniform vec4 uView;         // pixel → world: offset xy, 1 / pixels per unit, picture height
uniform float uRef;         // reference edge length in pixels
uniform bool uFlip;
out vec4 o;

float hash(ivec2 p, uint k) {
  uvec2 q = uvec2(p) * uvec2(1597334677u, 3812015801u);
  uint n = (q.x ^ q.y ^ (k * 2654435769u)) * 1597334677u;
  n ^= n >> 15;
  return float(n >> 8) / 16777216.0;
}
float vnoise(vec2 x, uint k) {
  ivec2 i = ivec2(floor(x));
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i, k), hash(i + ivec2(1, 0), k), f.x),
             mix(hash(i + ivec2(0, 1), k), hash(i + ivec2(1, 1), k), f.x), f.y) - 0.5;
}
// Grain at four sizes; the ones finer than a few pixels fade out.
float grain(vec2 w) {
  float sum = 0.0;
  sum += 0.5 * vnoise(w * 60.0, 1u) * smoothstep(1.5, 4.0, uRef / 60.0);
  sum += 0.7 * vnoise(w * 30.0, 2u) * smoothstep(1.5, 4.0, uRef / 30.0);
  sum += 0.6 * vnoise(w * 8.5, 3u);
  sum += 0.6 * vnoise(w * 1.3, 4u);
  return sum / 1.2;
}
float dimples(vec2 w) {
  vec2 x = w * 12.0;
  ivec2 i = ivec2(floor(x));
  float best = 4.0;
  for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
    ivec2 c = i + ivec2(a, b);
    vec2 q = vec2(c) + vec2(hash(c, 5u), hash(c, 6u));
    vec2 d = q - x;
    best = min(best, dot(d, d));
  }
  return min(best, 1.0);
}
float bump(vec2 w, vec2 k) {
  float b = 0.0;
  if (k.x > 0.003) b += grain(w) * k.x * 0.0075;
  if (k.y > 0.02) b += dimples(w) * k.y * 0.022;
  return b * uRef;
}
float hAt(ivec2 p, ivec2 hi) { return texelFetch(uHeight, clamp(p, ivec2(0), hi), 0).r; }

void main() {
  vec2 fp = gl_FragCoord.xy;
  if (uFlip) fp.y = uView.w - fp.y;
  ivec2 p = ivec2(fp), hi = textureSize(uHeight, 0) - 1;
  vec2 h0 = texelFetch(uHeight, p, 0).rg;
  vec4 alb = texelFetch(uAlbedo, p, 0), s = texelFetch(uProps, p, 0), g = texelFetch(uGlow, p, 0);
  vec2 uv = fp / vec2(hi + 1);
  float alpha = h0.g;

  // World position in reference lengths, so the grain stays put when the
  // view moves.
  vec2 w = (fp - uView.xy) * uView.z;
  float e = 1.0 / uRef;
  vec2 k = s.ba;
  float b0 = bump(w, k);
  float tl = hAt(p + ivec2(-1, -1), hi), tc = hAt(p + ivec2(0, -1), hi), tr = hAt(p + ivec2(1, -1), hi);
  float ml = hAt(p + ivec2(-1, 0), hi), mr = hAt(p + ivec2(1, 0), hi);
  float bl = hAt(p + ivec2(-1, 1), hi), bc = hAt(p + ivec2(0, 1), hi), br = hAt(p + ivec2(1, 1), hi);
  vec2 grad = vec2(tr + 2.0 * mr + br - tl - 2.0 * ml - bl, bl + 2.0 * bc + br - tl - 2.0 * tc - tr) / 8.0;
  if (k.x > 0.003 || k.y > 0.02) grad += vec2(bump(w + vec2(e, 0.0), k) - b0, bump(w + vec2(0.0, e), k) - b0);
  vec3 n = normalize(vec3(-grad, 1.0));

  float metal = alb.a;
  vec3 base = alb.rgb * alb.rgb;
  if (k.x > 0.003) base *= max(0.0, 1.0 + k.x * 0.9 * grain(w));

  vec3 L = uLight, H = normalize(L + vec3(0.0, 0.0, 1.0));
  float ndl = max(dot(n, L), 0.0), ndh = max(dot(n, H), 0.0);
  // Hollows sit below the blurred surface and get less light.
  float soft = texture(uSoft, uv).r;
  float ao = clamp(1.0 + (h0.r + b0 - soft) / (0.047 * uRef) * 0.55, 0.45, 1.25);

  vec2 far = w * 0.1;
  float sheen = 0.5 + 0.5 * sin((far.x * 1.1 + far.y * 0.9) * 9.0 + n.x * 4.0 + n.y * 3.0);
  float env = 0.35 + 0.65 * clamp(0.5 - 0.9 * n.y - 0.35 * n.x, 0.0, 1.0) + 0.22 * (sheen - 0.5);
  float dif = (0.30 + 1.15 * ndl) * ao;
  vec3 body = base * mix(dif, (0.25 + 1.25 * ndl) * env * 1.35 * ao, metal);
  float hl = s.r * 1.25 * pow(ndh, max(1.0, s.g * 64.0)) * ao;
  vec3 tint = base / max(max(base.r, max(base.g, base.b)), 1e-3);
  vec3 c = body + mix(vec3(1.0), tint, metal) * hl * 0.62;

  if (uHasGlow) {
    float peak = max(g.r, max(g.g, g.b));
    if (peak > 0.0) c = max(c, g.rgb * g.rgb / (peak * peak) * g.a * 1.5);
    vec3 halo = texture(uHalo, uv).rgb * 1.7 + texture(uHalo2, uv).rgb * 1.0;
    c += halo;
    alpha = max(alpha, clamp(max(halo.r, max(halo.g, halo.b)), 0.0, 1.0));
  }
  c *= uExposure;
  c = pow(clamp(c / (1.0 + c * 0.18), 0.0, 1.0), vec3(1.0 / 2.2));
  o = vec4(c * alpha, alpha);
}`
