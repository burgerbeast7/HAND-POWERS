export const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Screen space: uv in [0,1], y up. Corners ordered TL, TR, BR, BL.
export const fragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform sampler2D uVideo;
uniform vec2  uRes;
uniform float uVidAspect;
uniform vec2  uTexel;
uniform vec2  uCorners[4];
uniform float uTime;
uniform float uPhase;   // hue clock, keeps cycling
uniform float uFocus;
uniform float uExpand;
uniform float uEnergy;
uniform float uPresence;
uniform float uStyle;
uniform float uFilterEnabled;
uniform vec3  uPoint;   // xy screen uv, z strength
uniform float uHasCam;
uniform vec4  uHand0;   // xy screen uv, z radius, w strength
uniform vec4  uHand1;   // xy screen uv, z radius, w strength
uniform vec2  uHandAngles;
uniform vec2  uWebShoot;

float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }

// Inverse bilinear (iq). u runs a->b, v runs a->d.
vec2 invBilinear(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d) {
  vec2 e = b - a, f = d - a, g = a - b + c - d, h = p - a;
  float k2 = cross2(g, f);
  float k1 = cross2(e, f) + cross2(h, g);
  float k0 = cross2(h, e);
  if (abs(k2) < 0.0005) {
    float v = -k0 / (abs(k1) < 1e-6 ? 1e-6 : k1);
    float den = e.x + g.x * v;
    float u = abs(den) < 1e-6 ? (h.y - f.y * v) / (e.y + g.y * v + 1e-6) : (h.x - f.x * v) / den;
    return vec2(u, v);
  }
  float w = k1 * k1 - 4.0 * k0 * k2;
  if (w < 0.0) return vec2(-10.0);
  w = sqrt(w);
  float ik2 = 0.5 / k2;
  float v = (-k1 - w) * ik2;
  float den = e.x + g.x * v;
  float u = abs(den) < 1e-6 ? 0.0 : (h.x - f.x * v) / den;
  if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) {
    v = (-k1 + w) * ik2;
    den = e.x + g.x * v;
    u = abs(den) < 1e-6 ? 0.0 : (h.x - f.x * v) / den;
  }
  return vec2(u, v);
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec2 coverUv(vec2 uv) {
  float sa = uRes.x / uRes.y;
  vec2 s = sa > uVidAspect ? vec2(1.0, uVidAspect / sa) : vec2(sa / uVidAspect, 1.0);
  return (uv - 0.5) * s + 0.5;
}

vec3 cam(vec2 t) { return texture2D(uVideo, clamp(t, 0.001, 0.999)).rgb; }

vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

// Full neon wheel. Luminance walks around the hue circle several times, so
// iso-brightness contours become rainbow rings; uPhase rotates the whole wheel
// over time so the colours keep changing.
vec3 neon(float t, float band) {
  float hue = fract(t);
  float sat = 0.86 + 0.14 * band;
  float val = 0.88 + 0.12 * fract(band * 2.3 + t * 3.0);
  return hsv2rgb(vec3(hue, sat, val));
}

vec3 thermal(float t) {
  vec3 c = mix(vec3(0.015, 0.008, 0.08), vec3(0.12, 0.04, 0.62), smoothstep(0.0, 0.28, t));
  c = mix(c, vec3(0.95, 0.06, 0.24), smoothstep(0.28, 0.52, t));
  c = mix(c, vec3(1.0, 0.48, 0.04), smoothstep(0.52, 0.72, t));
  c = mix(c, vec3(1.0, 0.94, 0.48), smoothstep(0.72, 0.9, t));
  return mix(c, vec3(1.0), smoothstep(0.9, 1.0, t));
}

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdTri(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r;
  p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) * 0.5;
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}

float glowLine(float d, float w, float bloom) {
  float ad = abs(d);
  return smoothstep(w, 0.0, ad) + exp(-ad * bloom) * 0.55;
}

vec3 eldritchMandala(vec2 uv, vec2 center, float radius, float baseAngle, float t, float energy) {
  float aspect = uRes.x / uRes.y;
  vec2 p = (uv - center) * vec2(aspect, 1.0) / max(radius, 0.005);
  if (dot(p, p) > 2.6) return vec3(0.0);

  float r = length(p);
  float a = atan(p.y, p.x + 1e-5);
  float spin = t * (0.65 + energy * 0.9);

  // Outer concentric magic rims & counter-rotating dashed corona
  float ringOuter = glowLine(r - 0.98, 0.018, 22.0);
  float ringMid   = glowLine(r - 0.88, 0.015, 28.0);
  float aOuter = a - spin * 0.55 + baseAngle;
  float dash = smoothstep(0.15, 0.28, sin(aOuter * 12.0));
  float arcOuter = glowLine(r - 1.06, 0.012, 30.0) * dash;

  // Segmented Eldritch rune band
  float aRune = a + spin * 0.85 + baseAngle;
  float sectorCoord = (aRune + 3.14159265) / 6.2831853 * 24.0;
  float sector = floor(sectorCoord);
  float localA = fract(sectorCoord) - 0.5;
  float spoke = smoothstep(0.08, 0.01, abs(localA)) * smoothstep(0.02, 0.0, abs(r - 0.77) - 0.09);
  float hasBar = step(0.35, hash(vec2(sector, 3.1)));
  float glyphR = 0.73 + 0.08 * hash(vec2(sector, 9.0));
  float glyph = hasBar * smoothstep(0.025, 0.005, abs(r - glyphR)) * smoothstep(0.32, 0.15, abs(localA));
  float runeGlow = (spoke * 0.75 + glyph * 1.1) * smoothstep(0.66, 0.70, r) * smoothstep(0.90, 0.86, r);

  // Iconic dual-square octagram & containment ring
  float ringSquare = glowLine(r - 0.66, 0.016, 28.0);
  float dSq1 = sdBox(rot2(baseAngle + spin * 0.5) * p, vec2(0.465));
  float dSq2 = sdBox(rot2(baseAngle + spin * 0.5 + 0.785398) * p, vec2(0.465));
  float octagram = glowLine(dSq1, 0.014, 34.0) + glowLine(dSq2, 0.014, 34.0);

  // Inner counter-rotating triangle & core rings
  float dTri = sdTri(rot2(baseAngle - spin * 0.9) * p, 0.36);
  float triGlow = glowLine(dTri, 0.014, 34.0);
  float ringInner = glowLine(r - 0.43, 0.013, 30.0) + glowLine(r - 0.21, 0.014, 28.0);
  float coreSpark = exp(-r * r * 38.0) * (0.45 + 0.35 * sin(t * 7.0 + energy * 4.0));

  // Orbiting Eldritch embers
  float sparks = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float sr = 0.96 + fi * 0.11 + 0.03 * sin(t * 3.0 + fi * 2.1);
    float sa = a - spin * (1.2 + fi * 0.45) + fi * 1.7;
    float seg = floor(sa * 4.0);
    float fsa = fract(sa * 4.0) - 0.5;
    float h = hash(vec2(seg, fi + floor(t * 2.0)));
    float d = length(vec2(r - sr, fsa * 0.25));
    sparks += step(0.62, h) * exp(-d * 34.0) * (0.8 + energy * 0.9);
  }

  float pattern = ringOuter + ringMid + arcOuter + runeGlow + ringSquare + octagram + triGlow + ringInner + sparks;
  float aura = exp(-abs(r - 0.72) * 3.5) * 0.28 + coreSpark * 0.6;

  vec3 ember = vec3(1.0, 0.28, 0.02);
  vec3 gold  = vec3(1.0, 0.66, 0.12);
  vec3 hot   = vec3(1.0, 0.95, 0.78);
  return ember * (aura + pattern * 0.65)
       + gold  * pow(clamp(pattern, 0.0, 2.5), 1.15) * 0.85
       + hot   * smoothstep(0.65, 1.55, pattern + coreSpark) * 0.9;
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

vec3 webSilkColor(float silk) {
  return vec3(0.96, 0.98, 1.0) * silk + vec3(0.24, 0.62, 1.0) * clamp(silk, 0.0, 1.5) * 0.35;
}

vec3 webStrand(vec2 uv, vec2 a, vec2 b, float t, float width) {
  vec2 aspectScale = vec2(uRes.x / uRes.y, 1.0);
  vec2 pa = a * aspectScale, pb = b * aspectScale, p = uv * aspectScale;
  vec2 dir = normalize(pb - pa + vec2(1e-5));
  vec2 nrm = vec2(-dir.y, dir.x);
  float len = length(pb - pa);
  float proj = clamp(dot(p - pa, dir) / max(len, 1e-4), 0.0, 1.0);
  float sag = sin(proj * 3.14159265) * 0.018 * sin(t * 2.4 + len * 6.0);
  float dist = sdSegment(p - nrm * sag, pa, pb);
  float silk = glowLine(dist, width, 160.0);
  return webSilkColor(silk);
}

vec3 spiderWeb(vec2 uv, vec2 center, float radius, float baseAngle, float t, float shoot) {
  float aspect = uRes.x / uRes.y;
  vec2 p = (uv - center) * vec2(aspect, 1.0) / max(radius, 0.005);
  float r = length(p);
  if (r > 3.2 && shoot < 0.05) return vec3(0.0);

  float a = atan(p.y, p.x + 1e-5) - baseAngle;
  float spokeCount = 12.0;
  float sectorCoord = (a + 3.14159265) / 6.2831853 * spokeCount;
  float fSec = fract(sectorCoord) - 0.5;

  float dSpoke = abs(fSec) * 6.2831853 / spokeCount * max(r, 0.08);
  dSpoke += 0.004 * sin(r * 15.0 - t * 8.0) * (0.25 + shoot);
  float spokes = glowLine(dSpoke, 0.015, 42.0) * smoothstep(2.15, 1.45, r) * smoothstep(0.04, 0.14, r);

  float sag = 0.065 * (1.0 - pow(abs(fSec * 2.0), 1.6));
  float rWeb = r + sag * r;
  float ringSpacing = 0.25;
  float ringDist = abs(fract(rWeb / ringSpacing + 0.5) - 0.5) * ringSpacing;
  float rings = glowLine(ringDist, 0.014, 46.0) * smoothstep(0.14, 0.24, r) * smoothstep(1.9, 1.3, r);
  float centerHub = glowLine(r - 0.09, 0.016, 40.0) + exp(-r * r * 140.0) * 0.45;

  float shootStrands = 0.0;
  if (shoot > 0.02) {
    vec2 dir = vec2(cos(baseAngle), sin(baseAngle));
    float proj = dot(p, dir);
    float perp = dot(p, vec2(-dir.y, dir.x));
    float beamLen = 0.35 + shoot * 6.5;
    float inBeam = smoothstep(0.0, 0.14, proj) * smoothstep(beamLen, beamLen - 0.5, proj);
    float mainS = glowLine(perp - sin(proj * 9.0 - t * 20.0) * 0.02 * shoot, 0.02, 30.0);
    float braidA = glowLine(perp - sin(proj * 14.0 - t * 23.0) * 0.06, 0.012, 36.0);
    float braidB = glowLine(perp + sin(proj * 14.0 - t * 23.0) * 0.06, 0.012, 36.0);
    shootStrands = (mainS * 1.35 + braidA * 0.75 + braidB * 0.75) * inBeam * shoot;
  }

  float silk = spokes + rings + centerHub + shootStrands;
  return webSilkColor(silk);
}

vec3 effect(vec2 t, float amt) {
  vec3 base = cam(t);
  float lb = lum(base);

  // Local-contrast ("unsharp") field: keeps every facial detail (eyes, brows, lips,
  // glasses, stubble) instead of blurring them away.
  vec2 rs = uTexel * 1.7;   // tiny smoothing, kills sensor noise only
  float fine = lb * 0.4
    + (lum(cam(t + vec2(rs.x, 0.0))) + lum(cam(t - vec2(rs.x, 0.0)))
     + lum(cam(t + vec2(0.0, rs.y))) + lum(cam(t - vec2(0.0, rs.y)))) * 0.15;
  vec2 rl = uTexel * 9.0;   // wide neighbourhood mean
  float mean = (lum(cam(t + vec2(rl.x, 0.0))) + lum(cam(t - vec2(rl.x, 0.0)))
              + lum(cam(t + vec2(0.0, rl.y))) + lum(cam(t - vec2(0.0, rl.y)))
              + lum(cam(t + rl * 0.7)) + lum(cam(t - rl * 0.7))
              + lum(cam(t + vec2(rl.x, -rl.y) * 0.7)) + lum(cam(t + vec2(-rl.x, rl.y) * 0.7))) * 0.125;
  float field = fine + (fine - mean) * 1.1;

  // tiny drip, only on motion, so detail stays crisp
  float colId = floor(t.x * 60.0);
  float h = hash(vec2(colId, floor(uTime * 0.5)));
  float len = (0.002 + 0.02 * h) * (uExpand * 0.8 + uFocus * 0.6 + uEnergy * 1.4) * amt;
  float fb = field;
  for (int i = 1; i < 5; i++) {
    float l = lum(cam(t + vec2(0.0, float(i) / 4.0 * len)));
    if (l > lb + 0.1) fb = mix(fb, l, 0.5);
  }
  field = mix(field, fb, 0.5);

  // crisp black contours (1px Sobel) + hue steered by edge direction
  vec2 px = uTexel * 1.6;
  float l1 = lum(cam(t + vec2(px.x, 0.0))), l2 = lum(cam(t - vec2(px.x, 0.0)));
  float l3 = lum(cam(t + vec2(0.0, px.y))), l4 = lum(cam(t - vec2(0.0, px.y)));
  vec2 g = vec2(l1 - l2, l3 - l4);
  float edge = length(g) * 3.4;
  float ang = atan(g.y, g.x);

  // many hue cycles per face + fast spatial/temporal wobble
  float wob = sin(t.y * 11.0 + uTime * 1.7) * 0.05 + sin(t.x * 9.0 - uTime * 1.3) * 0.05;
  float phase = field * 2.2 + ang * 0.05 * smoothstep(0.2, 0.8, edge) + wob + uPhase;
  float band = fract(phase * 3.0);
  vec3 col;

  if (uStyle < 0.5) {
    float glitch = step(0.985, hash(vec2(floor(t.y * 90.0), floor(uTime * 12.0))));
    vec2 shift = vec2(glitch * (hash(vec2(floor(t.y * 90.0), uTime)) - 0.5) * 0.035, 0.0);
    vec3 split = vec3(cam(t + shift + vec2(0.003, 0.0)).r, base.g, cam(t + shift - vec2(0.003, 0.0)).b);
    float signal = lum(split);
    col = mix(vec3(0.015, 0.025, 0.12), vec3(0.05, 0.95, 1.0), smoothstep(0.2, 0.72, signal));
    col = mix(col, vec3(1.0, 0.04, 0.48), smoothstep(0.45, 0.85, signal) * 0.72);
    col += split * vec3(0.12, 0.04, 0.14) + glitch * vec3(0.8, 0.1, 0.5);
    col *= 0.88 + 0.12 * step(0.5, fract(t.y * uRes.y * 0.5));
  } else if (uStyle < 1.5) {
    float p = mix(phase, floor(phase * 7.0) / 7.0, 0.25);
    col = mix(vec3(0.12, 0.08, 0.32), vec3(1.0, 0.42, 0.72), smoothstep(0.05, 0.55, p));
    col = mix(col, vec3(0.35, 0.9, 1.0), smoothstep(0.45, 0.95, p));
    col += vec3(0.18, 0.12, 0.25) * band;
  } else if (uStyle < 2.5) {
    col = thermal(clamp(field + (fine - mean) * 0.25, 0.0, 1.0));
  } else if (uStyle < 3.5) {
    float chrome = clamp((field - 0.35) * 2.2, 0.0, 1.0);
    float highlight = pow(max(0.0, sin(field * 34.0 + uTime * 0.35 + wob * 8.0)), 18.0);
    col = vec3(0.08, 0.11, 0.16) + vec3(0.62, 0.72, 0.82) * chrome;
    col += vec3(0.75, 0.9, 1.0) * highlight * (0.25 + edge * 0.2);
  } else if (uStyle < 4.5) {
    float levels = floor(clamp(field * 1.25, 0.0, 1.0) * 5.0) / 5.0;
    col = vec3(levels * 0.82);
    col += vec3(smoothstep(0.32, 0.85, edge) * 0.8);
  } else if (uStyle < 5.5) {
    float tone = clamp(field * 1.3, 0.0, 1.0);
    vec3 ink = mix(vec3(0.035, 0.045, 0.18), vec3(0.9, 0.12, 0.2), smoothstep(0.18, 0.48, tone));
    ink = mix(ink, vec3(1.0, 0.76, 0.12), smoothstep(0.48, 0.72, tone));
    ink = mix(ink, vec3(1.0, 0.94, 0.72), smoothstep(0.72, 0.94, tone));
    float dotRadius = 0.09 + 0.28 * (1.0 - tone);
    float halftone = step(length(fract(t / (uTexel * 6.0)) - 0.5), dotRadius);
    float outline = smoothstep(0.14, 0.5, edge);
    col = mix(ink * mix(0.38, 1.0, halftone), vec3(0.025, 0.02, 0.06), outline * 0.85);
  } else if (uStyle < 6.5) {
    vec2 block = uTexel * 7.0;
    vec3 pixel = cam(floor(t / block) * block);
    col = floor(pixel * 4.0) / 3.0;
  } else if (uStyle < 7.5) {
    float glitch = step(0.965, hash(vec2(floor(t.y * 150.0), floor(uTime * 15.0))));
    float shift = 0.004 + glitch * (0.018 + hash(vec2(floor(t.y * 80.0), uTime)) * 0.045);
    vec3 split = vec3(cam(t + vec2(shift, 0.0)).r, base.g, cam(t - vec2(shift, 0.0)).b);
    float scanline = 0.82 + 0.18 * step(0.5, fract(t.y / (uTexel.y * 2.0)));
    col = split * scanline + glitch * vec3(0.32, 0.08, 0.28);
  } else if (uStyle < 8.5) {
    float green = pow(clamp(lum(base), 0.0, 1.0), 0.85);
    float scanline = 0.88 + 0.12 * step(0.5, fract(t.y / (uTexel.y * 2.0)));
    float noise = (hash(floor(t / uTexel) + floor(uTime * 12.0)) - 0.5) * 0.05;
    col = (vec3(0.012, 0.055, 0.018) + vec3(0.08, 0.92, 0.22) * green + vec3(0.0, noise, 0.0)) * scanline;
  } else if (uStyle < 9.5) {
    vec3 sepia = vec3(
      dot(base, vec3(0.393, 0.769, 0.189)),
      dot(base, vec3(0.349, 0.686, 0.168)),
      dot(base, vec3(0.272, 0.534, 0.131))
    );
    float vignette = 1.0 - smoothstep(0.3, 0.8, length(t - 0.5)) * 0.45;
    float grain = (hash(floor(t / uTexel) + fract(uTime)) - 0.5) * 0.09;
    float scratch = step(0.997, hash(vec2(floor(t.x / uTexel.x), floor(uTime * 2.0)))) * 0.12;
    col = clamp(sepia * vignette + grain + scratch, 0.0, 1.0);
  } else if (uStyle < 10.5) {
    float tone = clamp(field * 1.15, 0.0, 1.0);
    vec3 mystic = mix(vec3(0.05, 0.02, 0.01), base * vec3(1.15, 0.82, 0.52), 0.78);
    mystic += vec3(1.0, 0.46, 0.08) * smoothstep(0.28, 0.9, edge) * 0.65;
    col = mix(mystic, vec3(1.0, 0.76, 0.28), smoothstep(0.75, 1.0, tone) * 0.18);
  } else {
    float tone = clamp(field * 1.25, 0.0, 1.0);
    vec3 spidey = mix(vec3(0.03, 0.06, 0.18), vec3(0.88, 0.10, 0.18), smoothstep(0.22, 0.78, tone));
    vec3 splitR = cam(t + vec2(0.004, 0.0));
    vec3 splitB = cam(t - vec2(0.004, 0.0));
    float comicDots = step(length(fract(t / (uTexel * 6.0)) - 0.5), 0.14 + 0.22 * (1.0 - tone));
    col = mix(base, spidey, 0.45) * mix(0.62, 1.0, comicDots);
    col += vec3(0.95, 0.12, 0.24) * smoothstep(0.32, 0.85, edge) * 0.55;
    col += vec3(0.18, 0.58, 1.0) * smoothstep(0.25, 0.8, abs(lum(splitR) - lum(splitB)) * 3.0) * 0.45;
  }

  float edgeShade = uStyle > 9.5 ? 0.0 : (uStyle > 4.5 && uStyle < 5.5 ? 0.85 : (uStyle > 3.5 ? 0.25 : 0.48));
  float edgeGlow = uStyle > 9.5 ? 0.0 : (uStyle > 4.5 && uStyle < 5.5 ? 0.0 : (uStyle > 3.5 ? 0.35 : 0.12));
  col *= 1.0 - smoothstep(0.75, 1.2, edge) * edgeShade;
  col += vec3(1.0) * smoothstep(1.6, 2.6, edge) * edgeGlow;
  col = mix(col, col * 1.12, uFocus * 0.5);
  return col;
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;

  // Clean live camera: mirrored, cover-fit, untouched brightness.
  vec2 cu = coverUv(uv);
  vec3 col;
  if (uHasCam > 0.5) {
    col = cam(vec2(1.0 - cu.x, cu.y));
  } else {
    float n = 0.5 + 0.5 * sin(uv.x * 3.0 + uTime * 0.2) * cos(uv.y * 2.4 - uTime * 0.17);
    col = mix(vec3(0.02, 0.02, 0.035), vec3(0.07, 0.04, 0.10), n);
  }

  vec2 A = uCorners[0], B = uCorners[1], C = uCorners[2], D = uCorners[3];
  vec2 q = invBilinear(uv, A, B, C, D);
  float pxLenU = length((B - A) * uRes) * 0.5 + length((C - D) * uRes) * 0.5;
  float pxLenV = length((D - A) * uRes) * 0.5 + length((C - B) * uRes) * 0.5;
  float dIn = min(min(q.x, 1.0 - q.x) * pxLenU, min(q.y, 1.0 - q.y) * pxLenV);
  float valid = step(-5.0, q.x);

  if (valid > 0.5 && dIn > -1.0) {
    // The quad is a WINDOW: same camera pixels as the background, same position,
    // only the area inside the fingers' shape gets the neon treatment.
    vec2 tq = vec2(1.0 - cu.x, cu.y);

    // pointing: liquid ripple around the fingertip
    vec2 pd = (uv - uPoint.xy) * vec2(aspect, 1.0);
    float pr = length(pd);
    float ripple = uPoint.z * exp(-pr * 7.0);
    tq += normalize(pd + 1e-5) * sin(pr * 40.0 - uTime * 6.0) * 0.012 * ripple;

    vec3 fx = effect(tq, 1.0 + ripple * 1.5);
    fx += vec3(1.0, 0.6, 1.0) * ripple * 0.2;
    float m = smoothstep(-0.5, 1.2, dIn) * uPresence * uFilterEnabled;
    col = mix(col, fx, m);
  }

  if (uStyle > 9.5 && uStyle < 10.5 && uFilterEnabled > 0.5) {
    vec3 magic = vec3(0.0);
    if (uHand0.w > 0.01) {
      magic += eldritchMandala(uv, uHand0.xy, uHand0.z, uHandAngles.x, uTime, uEnergy + uExpand * 0.6) * uHand0.w;
    }
    if (uHand1.w > 0.01) {
      magic += eldritchMandala(uv, uHand1.xy, uHand1.z, uHandAngles.y + 1.047, -uTime * 0.95, uEnergy + uExpand * 0.6) * uHand1.w;
    }
    if (uHand0.w > 0.25 && uHand1.w > 0.25) {
      vec2 mid = (uHand0.xy + uHand1.xy) * 0.5;
      float span = length((uHand1.xy - uHand0.xy) * vec2(aspect, 1.0));
      float portalR = clamp(span * 0.44, 0.08, 0.42);
      float portalAlpha = min(uHand0.w, uHand1.w) * (0.42 + 0.45 * uExpand + 0.25 * uFocus);
      magic += eldritchMandala(uv, mid, portalR, uTime * 0.15, uTime * 0.85, uEnergy + uFocus) * portalAlpha;
    }
    if (uPoint.z > 0.05) {
      magic += eldritchMandala(uv, uPoint.xy, 0.055, uTime * 1.2, uTime * 1.8, 1.0) * uPoint.z * 0.9;
    }
    float anyHand = max(uHand0.w, uHand1.w);
    if (anyHand < 0.95) {
      float idleR = 0.24 + 0.02 * sin(uTime * 1.4);
      magic += eldritchMandala(uv, vec2(0.5, 0.5), idleR, 0.0, uTime * 0.8, 0.35) * (1.0 - anyHand) * 0.92;
    }
    col += magic * uPresence;
  } else if (uStyle > 10.5 && uFilterEnabled > 0.5) {
    vec3 webs = vec3(0.0);
    // Corner anchor webs
    webs += spiderWeb(uv, vec2(0.0, 1.0), 0.22, -0.78, uTime, 0.0) * 0.55;
    webs += spiderWeb(uv, vec2(1.0, 1.0), 0.22, -2.35, uTime, 0.0) * 0.55;

    if (uHand0.w > 0.01) {
      webs += spiderWeb(uv, uHand0.xy, uHand0.z * 1.15, uHandAngles.x, uTime, max(uWebShoot.x, uPoint.z * 0.5)) * uHand0.w;
      webs += webStrand(uv, uHand0.xy, vec2(uHand0.x < 0.5 ? 0.0 : 1.0, 1.0), uTime, 0.0025) * uHand0.w * 0.75;
    }
    if (uHand1.w > 0.01) {
      webs += spiderWeb(uv, uHand1.xy, uHand1.z * 1.15, uHandAngles.y, uTime, max(uWebShoot.y, uPoint.z * 0.5)) * uHand1.w;
      webs += webStrand(uv, uHand1.xy, vec2(uHand1.x < 0.5 ? 0.0 : 1.0, 1.0), uTime + 1.1, 0.0025) * uHand1.w * 0.75;
    }
    if (uHand0.w > 0.2 && uHand1.w > 0.2) {
      float bridgeAlpha = min(uHand0.w, uHand1.w);
      webs += webStrand(uv, uHand0.xy, uHand1.xy, uTime, 0.0035) * bridgeAlpha;
      webs += webStrand(uv, uHand0.xy + vec2(0.0, 0.04), uHand1.xy - vec2(0.0, 0.04), uTime * 1.3, 0.002) * bridgeAlpha * 0.7;
      webs += webStrand(uv, uHand0.xy - vec2(0.0, 0.04), uHand1.xy + vec2(0.0, 0.04), uTime * 1.5, 0.002) * bridgeAlpha * 0.7;
    }
    if (uPoint.z > 0.05) {
      webs += spiderWeb(uv, uPoint.xy, 0.09, uTime * 0.5, uTime, 0.85) * uPoint.z * 0.85;
    }
    float anyHand = max(uHand0.w, uHand1.w);
    if (anyHand < 0.95) {
      float idleW = 1.0 - anyHand;
      webs += spiderWeb(uv, vec2(0.5, 0.5), 0.26 + 0.02 * sin(uTime * 1.2), 0.1 * sin(uTime * 0.4), uTime, 0.0) * idleW * 0.85;
      webs += webStrand(uv, vec2(0.0, 1.0), vec2(0.5, 0.5), uTime, 0.0022) * idleW * 0.5;
      webs += webStrand(uv, vec2(1.0, 1.0), vec2(0.5, 0.5), uTime + 0.8, 0.0022) * idleW * 0.5;
    }
    col += webs * uPresence;
  }

  col += (hash(uv * uRes + fract(uTime)) - 0.5) * 0.012 * uFilterEnabled;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
