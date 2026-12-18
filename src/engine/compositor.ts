/**
 * GPU-Compositor (WebGL2) mit Canvas2D-Fallback.
 *
 * Zeichnet eine Liste von Ebenen (Video-Frames, Bilder, Text) mit Transformation,
 * Crop, Deckkraft, Blend-Modi, Basis-Farbkorrektur und Effekten in ein Canvas.
 * Koordinaten werden in Projektpixeln gerechnet, daher ist das Ergebnis
 * unabhängig von der Canvas-Auflösung (Vorschauqualität) identisch zum Export.
 */
import { curveTable, curvesNeutral, decodeLutData, wheelChannels } from '../core/color';
import type { BlendMode, ChromaKey, ClipProps, ColorGrade, Lut, Mask } from '../core/types';
import type { LayerFx } from './renderGraph';

export interface DrawItem {
  source: TexImageSource;
  /** Anzeige-Größe der Quelle (nach Rotation) */
  width: number;
  height: number;
  /** Rotations-Metadaten der Quelle (z. B. Smartphone-Videos) */
  rotation: 0 | 90 | 180 | 270;
  props: ClipProps;
  fx: LayerFx;
  flipH: boolean;
  flipV: boolean;
  blend: BlendMode;
  /** true für Quellen, die sich zwischen Frames nicht ändern (Textur wird gecacht) */
  static: boolean;
  /** Quelle füllt das Projekt bereits (Text) – keine Einpassung */
  fullFrame?: boolean;
  grade?: ColorGrade | null;
  lut?: Lut;
  chroma?: ChromaKey | null;
  mask?: Mask | null;
  /** Zufallsstartwert (Filmkorn) – Timeline-Frame */
  seed?: number;
  /** gleiche Textur wie das vorherige Item (Bewegungsunschärfe-Teilbilder) */
  sameSource?: boolean;
}

export interface Compositor {
  readonly kind: 'webgl2' | 'canvas2d';
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  resize(w: number, h: number): void;
  render(items: DrawItem[], projectW: number, projectH: number, background: string): void;
  /** Vorher/Nachher: links von x (0..1) ohne Farbkorrektur; 0 = aus */
  setCompare(x: number): void;
  dispose(): void;
}

const VS = `#version 300 es
in vec2 aPos; in vec2 aUv; in vec2 aLocal;
out vec2 vUv; out vec2 vLocal;
void main(){ vUv=aUv; vLocal=aLocal; gl_Position=vec4(aPos,0.,1.); }`;

/*
 * Ein Shader für alle Ebenen. Effekte arbeiten im Ebenenraum (vLocal, 0..1 über
 * die ganze Quelle) und werden über eine affine Abbildung in Textur-UVs
 * umgerechnet – so stimmen Ergebnis und Größen unabhängig von Quellrotation und
 * Vorschauauflösung mit dem Export überein.
 */
const FS = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv; in vec2 vLocal;
uniform sampler2D uTex;
uniform sampler2D uCurve;
uniform sampler3D uLut;
uniform vec3 uL2U0, uL2U1;
uniform vec4 uCrop;
uniform vec2 uLayerSize;
uniform float uOpacity, uExposure, uContrast, uSaturation, uTemp, uTint;
uniform float uFade; uniform vec3 uFadeColor;
uniform float uWipe; uniform vec2 uViewport;
uniform vec2 uBlur; uniform float uVignette;
uniform float uSharpen, uGlow, uGrain, uPixelate, uAberration, uLens, uSeed;
uniform int uShadow; uniform float uShadowAlpha;
uniform int uGrade; uniform vec3 uLift, uGamma, uGain;
uniform int uCurves;
uniform int uLutOn; uniform float uLutMix, uLutSize; uniform vec3 uLutMin, uLutMax;
uniform int uKey; uniform vec3 uKeyColor; uniform float uKeySim, uKeySmooth, uKeySpill; uniform int uKeyCh;
uniform int uMask; uniform vec4 uMaskBox; uniform float uMaskRot, uMaskFeather; uniform int uMaskEllipse, uMaskInvert;
uniform float uSplit;
out vec4 outColor;

vec4 S(vec2 l){
  l = clamp(l, uCrop.xy, uCrop.zw);
  vec3 h = vec3(l, 1.0);
  return texture(uTex, vec2(dot(uL2U0, h), dot(uL2U1, h)));
}
float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec2 rgb2cbcr(vec3 c){ return vec2(-0.168736*c.r - 0.331264*c.g + 0.5*c.b, 0.5*c.r - 0.418688*c.g - 0.081312*c.b); }

void main(){
  if (uWipe < 1.0 && gl_FragCoord.x / uViewport.x > uWipe) discard;
  vec2 l = vLocal;
  // Linsenverzerrung
  if (uLens != 0.0) {
    vec2 d = (l - 0.5) * vec2(uLayerSize.x / uLayerSize.y, 1.0);
    float r2 = dot(d, d);
    d *= 1.0 + uLens * r2;
    l = d / vec2(uLayerSize.x / uLayerSize.y, 1.0) + 0.5;
    if (l.x < uCrop.x || l.y < uCrop.y || l.x > uCrop.z || l.y > uCrop.w) discard;
  }
  // Verpixeln
  if (uPixelate > 0.0) { vec2 bs = uPixelate / uLayerSize; l = (floor(l / bs) + 0.5) * bs; }
  vec4 c;
  if (uBlur.x > 0.0 || uBlur.y > 0.0) {
    vec4 acc = vec4(0.); float wsum = 0.;
    for (int i = 0; i < 32; i++) {
      float r = sqrt((float(i) + 0.5) / 32.0);
      float a = float(i) * 2.39996323;
      float w = exp(-r * r * 2.0);
      acc += S(l + vec2(cos(a), sin(a)) * r * uBlur) * w; wsum += w;
    }
    c = acc / wsum;
  } else c = S(l);
  if (uAberration > 0.0 && uShadow == 0) {
    vec2 off = (l - 0.5) * 2.0 * uAberration / uLayerSize;
    vec4 cr = S(l + off), cb = S(l - off);
    c = vec4(cr.r, c.g, cb.b, max(c.a, max(cr.a, cb.a)));
  }
  if (uSharpen > 0.0 && uShadow == 0) {
    vec2 px = 1.0 / uLayerSize;
    vec4 n = S(l + vec2(px.x, 0.)) + S(l - vec2(px.x, 0.)) + S(l + vec2(0., px.y)) + S(l - vec2(0., px.y));
    c = clamp(c + (c - n * 0.25) * uSharpen * 1.5, 0.0, 1.0);
    c.rgb = min(c.rgb, vec3(c.a));
  }
  vec3 rgb = c.a > 0.0 ? c.rgb / c.a : vec3(0.);
  float alpha = c.a;
  // Chromakey
  if (uKey == 1) {
    float d = distance(rgb2cbcr(rgb), rgb2cbcr(uKeyColor));
    float k = smoothstep(uKeySim * 0.4, uKeySim * 0.4 + uKeySmooth * 0.3 + 0.001, d);
    alpha *= k;
    if (uKeySpill > 0.0) {
      float lim = uKeyCh == 1 ? max(rgb.r, rgb.b) : uKeyCh == 2 ? max(rgb.r, rgb.g) : max(rgb.g, rgb.b);
      float v = uKeyCh == 1 ? rgb.g : uKeyCh == 2 ? rgb.b : rgb.r;
      float nv = mix(v, min(v, lim), uKeySpill);
      if (uKeyCh == 1) rgb.g = nv; else if (uKeyCh == 2) rgb.b = nv; else rgb.r = nv;
    }
  }
  // Maske
  if (uMask == 1) {
    vec2 p = (vLocal - uMaskBox.xy) * uLayerSize;
    float cs = cos(-uMaskRot), sn = sin(-uMaskRot);
    p = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
    vec2 hs = uMaskBox.zw * uLayerSize * 0.5;
    float d;
    if (uMaskEllipse == 1) d = (length(p / max(hs, vec2(1.0))) - 1.0) * min(hs.x, hs.y);
    else { vec2 q = abs(p) - hs; d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
    float m = 1.0 - smoothstep(-uMaskFeather * 0.5, uMaskFeather * 0.5 + 0.001, d);
    if (uMaskInvert == 1) m = 1.0 - m;
    alpha *= m;
  }
  if (uShadow == 1) {
    float a = alpha * uOpacity * uShadowAlpha;
    outColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  bool before = uSplit > 0.0 && gl_FragCoord.x < uSplit * uViewport.x;
  if (!before) {
    // Basiskorrektur
    rgb *= exp2(uExposure);
    rgb += vec3(uTemp * 0.1, 0.0, -uTemp * 0.1);
    rgb.g -= uTint * 0.1;
    rgb.r += uTint * 0.05; rgb.b += uTint * 0.05;
    rgb = (rgb - 0.5) * uContrast + 0.5;
    float lm = luma(rgb);
    rgb = mix(vec3(lm), rgb, uSaturation);
    // Lift / Gamma / Gain
    if (uGrade == 1) {
      rgb = rgb * uGain + uLift * (1.0 - rgb);
      rgb = pow(max(rgb, 0.0), uGamma);
    }
    if (uCurves == 1) {
      vec3 q = clamp(rgb, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0;
      rgb = vec3(texture(uCurve, vec2(q.r, 0.5)).r, texture(uCurve, vec2(q.g, 0.5)).g, texture(uCurve, vec2(q.b, 0.5)).b);
    }
    if (uLutOn == 1) {
      vec3 q = clamp((rgb - uLutMin) / (uLutMax - uLutMin), 0.0, 1.0);
      q = q * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize;
      rgb = mix(rgb, texture(uLut, q).rgb, uLutMix);
    }
  }
  // Glühen: helle Bereiche weich überlagern
  if (uGlow > 0.0) {
    vec3 acc = vec3(0.); float ws = 0.;
    vec2 rad = (18.0 + 30.0 * uGlow) / uLayerSize;
    for (int i = 0; i < 16; i++) {
      float r = sqrt((float(i) + 0.5) / 16.0);
      float a = float(i) * 2.39996323;
      vec4 s = S(l + vec2(cos(a), sin(a)) * r * rad);
      vec3 sc = s.a > 0.0 ? s.rgb / s.a : vec3(0.);
      acc += max(sc - 0.55, 0.0) * s.a; ws += 1.0;
    }
    rgb += acc / ws * uGlow * 2.5;
  }
  if (uVignette > 0.0) {
    float d = length(vLocal - 0.5) * 1.41421;
    rgb *= 1.0 - uVignette * smoothstep(0.35, 1.0, d);
  }
  if (uGrain > 0.0) {
    vec2 g = floor(vLocal * uLayerSize / 1.6);
    float n = hash(g + uSeed * 17.0) + hash(g * 1.7 + uSeed * 31.0) - 1.0;
    float lm2 = luma(rgb);
    rgb += n * uGrain * 0.22 * (0.35 + lm2 * (1.0 - lm2) * 2.6);
  }
  rgb = mix(rgb, uFadeColor, uFade);
  rgb = clamp(rgb, 0.0, 1.0);
  float a = alpha * uOpacity;
  outColor = vec4(rgb * a, a);
}`;

const UNIFORMS = [
  'uTex',
  'uCurve',
  'uLut',
  'uL2U0',
  'uL2U1',
  'uCrop',
  'uLayerSize',
  'uOpacity',
  'uExposure',
  'uContrast',
  'uSaturation',
  'uTemp',
  'uTint',
  'uFade',
  'uFadeColor',
  'uWipe',
  'uViewport',
  'uBlur',
  'uVignette',
  'uSharpen',
  'uGlow',
  'uGrain',
  'uPixelate',
  'uAberration',
  'uLens',
  'uSeed',
  'uShadow',
  'uShadowAlpha',
  'uGrade',
  'uLift',
  'uGamma',
  'uGain',
  'uCurves',
  'uLutOn',
  'uLutMix',
  'uLutSize',
  'uLutMin',
  'uLutMax',
  'uKey',
  'uKeyColor',
  'uKeySim',
  'uKeySmooth',
  'uKeySpill',
  'uKeyCh',
  'uMask',
  'uMaskBox',
  'uMaskRot',
  'uMaskFeather',
  'uMaskEllipse',
  'uMaskInvert',
  'uSplit',
];

/** Affine Abbildung Ebenenraum → Textur-UV aus drei Ecken */
function localToUv(local: [number, number][], uvs: [number, number][]): [number[], number[]] {
  const [l0, l1, l2] = [local[0], local[1], local[2]];
  const [u0, u1, u2] = [uvs[0], uvs[1], uvs[2]];
  // l1 - l0 ist rein horizontal, l2 - l0 rein vertikal (achsenparalleles Rechteck)
  const dx = l1[0] - l0[0] || 1e-6,
    dy = l2[1] - l0[1] || 1e-6;
  const ax = [(u1[0] - u0[0]) / dx, (u1[1] - u0[1]) / dx];
  const ay = [(u2[0] - u0[0]) / dy, (u2[1] - u0[1]) / dy];
  const row = (k: 0 | 1) => [ax[k], ay[k], u0[k] - ax[k] * l0[0] - ay[k] * l0[1]];
  return [row(0), row(1)];
}

function parseColor(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Berechnet die 4 Eckpunkte (Projektpixel, Mitte = 0) und UVs eines Items */
export function layerGeometry(it: DrawItem, W: number, H: number, box?: [number, number, number, number]) {
  const p = it.props;
  let baseW: number, baseH: number;
  if (it.fullFrame) {
    baseW = W;
    baseH = H;
  } else {
    const s = Math.min(W / it.width, H / it.height);
    baseW = it.width * s;
    baseH = it.height * s;
  }
  // box: optionaler Inhaltsbereich (z. B. Textblock/Form) statt der ganzen Fläche – nur für Overlays
  const x0 = box ? box[0] : -baseW / 2 + p.cropL * baseW;
  const x1 = box ? box[2] : baseW / 2 - p.cropR * baseW;
  const y0 = box ? box[1] : -baseH / 2 + p.cropT * baseH;
  const y1 = box ? box[3] : baseH / 2 - p.cropB * baseH;
  const sx = p.scaleX * it.fx.scaleMul;
  const sy = p.scaleY * it.fx.scaleMul;
  const rad = (p.rotation * Math.PI) / 180;
  const cos = Math.cos(rad),
    sin = Math.sin(rad);
  const ax = p.anchorX,
    ay = p.anchorY;
  const tx = p.x + it.fx.offsetX,
    ty = p.y;
  const tf = (x: number, y: number): [number, number] => {
    const lx = (x - ax) * sx,
      ly = (y - ay) * sy;
    return [lx * cos - ly * sin + ax + tx, lx * sin + ly * cos + ay + ty];
  };
  const corners = [tf(x0, y0), tf(x1, y0), tf(x0, y1), tf(x1, y1)];
  // UV in Anzeigeorientierung
  let u0 = p.cropL,
    u1 = 1 - p.cropR,
    v0 = p.cropT,
    v1 = 1 - p.cropB;
  if (it.flipH) [u0, u1] = [u1, u0];
  if (it.flipV) [v0, v1] = [v1, v0];
  const disp: [number, number][] = [
    [u0, v0],
    [u1, v0],
    [u0, v1],
    [u1, v1],
  ];
  // Quell-Rotation: Anzeige-UV → Textur-UV
  const rot = (uv: [number, number]): [number, number] => {
    const [u, v] = uv;
    switch (it.rotation) {
      case 90:
        return [v, 1 - u];
      case 180:
        return [1 - u, 1 - v];
      case 270:
        return [1 - v, u];
      default:
        return [u, v];
    }
  };
  const local: [number, number][] = [
    [p.cropL, p.cropT],
    [1 - p.cropR, p.cropT],
    [p.cropL, 1 - p.cropB],
    [1 - p.cropR, 1 - p.cropB],
  ];
  return { corners, uvs: disp.map(rot), local, baseW, baseH };
}

class WebGLCompositor implements Compositor {
  readonly kind = 'webgl2' as const;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private buf: WebGLBuffer;
  private vao: WebGLVertexArrayObject;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private frameTextures: WebGLTexture[] = [];
  private staticTextures = new Map<object, { tex: WebGLTexture; used: number }>();
  private curveTextures = new WeakMap<ColorGrade, WebGLTexture>();
  private curveList: WebGLTexture[] = [];
  private lutTextures = new Map<string, WebGLTexture>();
  private dummyLut: WebGLTexture;
  private dummyCurve: WebGLTexture;
  private data = new Float32Array(4 * 6);
  private split = 0;

  constructor(
    readonly canvas: HTMLCanvasElement | OffscreenCanvas,
    gl: WebGL2RenderingContext,
  ) {
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'Shader-Fehler');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'Link-Fehler');
    this.prog = prog;
    for (const u of UNIFORMS) this.loc[u] = gl.getUniformLocation(prog, u);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    const stride = 6 * 4;
    const attr = (name: string, off: number) => {
      const l = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, 2, gl.FLOAT, false, stride, off);
    };
    attr('aPos', 0);
    attr('aUv', 8);
    attr('aLocal', 16);
    // Platzhalter, damit alle Sampler gültig belegt sind
    this.dummyLut = this.makeLut(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]), 2);
    this.dummyCurve = this.makeCurve(new Float32Array([0, 0, 0, 1, 1, 1, 1, 1]), 2);
  }

  private newTexture() {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private makeCurve(table: Float32Array, size: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    const t = this.newTexture();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, size, 1, 0, gl.RGBA, gl.FLOAT, table);
    gl.activeTexture(gl.TEXTURE0);
    return t;
  }

  private makeLut(data: Float32Array, size: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, size, size, size, 0, gl.RGB, gl.FLOAT, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
    return t;
  }

  private curveFor(g: ColorGrade) {
    let t = this.curveTextures.get(g);
    if (!t) {
      t = this.makeCurve(curveTable(g), 256);
      this.curveTextures.set(g, t);
      this.curveList.push(t);
      // ältere Kurven freigeben (Bearbeitung erzeugt laufend neue Objekte)
      while (this.curveList.length > 64) this.gl.deleteTexture(this.curveList.shift()!);
    }
    return t;
  }

  private lutFor(lut: Lut) {
    let t = this.lutTextures.get(lut.id);
    if (!t) {
      t = this.makeLut(decodeLutData(lut), lut.size);
      this.lutTextures.set(lut.id, t);
    }
    return t;
  }

  setCompare(x: number) {
    this.split = x;
  }

  resize(w: number, h: number) {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private setGeometry(geo: ReturnType<typeof layerGeometry>, W: number, H: number, dx = 0, dy = 0) {
    const gl = this.gl;
    const d = this.data;
    for (let k = 0; k < 4; k++) {
      const [x, y] = geo.corners[k];
      d[k * 6] = (x + dx) / (W / 2);
      d[k * 6 + 1] = -(y + dy) / (H / 2);
      d[k * 6 + 2] = geo.uvs[k][0];
      d[k * 6 + 3] = geo.uvs[k][1];
      d[k * 6 + 4] = geo.local[k][0];
      d[k * 6 + 5] = geo.local[k][1];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
  }

  render(items: DrawItem[], W: number, H: number, background: string) {
    const gl = this.gl;
    const L = this.loc;
    const cw = this.canvas.width,
      ch = this.canvas.height;
    gl.viewport(0, 0, cw, ch);
    // 'transparent' für verschachtelte Sequenzen (werden darüber komponiert)
    if (background === 'transparent') gl.clearColor(0, 0, 0, 0);
    else {
      const [r, g, b] = parseColor(background);
      gl.clearColor(r, g, b, 1);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.uniform1i(L.uTex, 0);
    gl.uniform1i(L.uCurve, 1);
    gl.uniform1i(L.uLut, 2);
    gl.uniform2f(L.uViewport, cw, ch);
    gl.uniform1f(L.uSplit, this.split);
    gl.activeTexture(gl.TEXTURE0);
    const now = performance.now();
    let slot = 0;
    for (const it of items) {
      const opacity = it.props.opacity * it.fx.opacityMul;
      if (opacity <= 0.001) continue;
      // Textur
      gl.activeTexture(gl.TEXTURE0);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      if (it.sameSource) {
        // vorherige Textur ist noch gebunden
      } else if (it.static) {
        let e = this.staticTextures.get(it.source as object);
        if (!e) {
          e = { tex: this.newTexture(), used: now };
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, it.source);
          this.staticTextures.set(it.source as object, e);
        }
        e.used = now;
        gl.bindTexture(gl.TEXTURE_2D, e.tex);
      } else {
        const tex = this.frameTextures[slot] ?? (this.frameTextures[slot] = this.newTexture());
        slot++;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, it.source);
      }
      const p = it.props;
      const geo = layerGeometry(it, W, H);
      const [r0, r1] = localToUv(geo.local, geo.uvs);
      gl.uniform3f(L.uL2U0, r0[0], r0[1], r0[2]);
      gl.uniform3f(L.uL2U1, r1[0], r1[1], r1[2]);
      gl.uniform4f(L.uCrop, p.cropL, p.cropT, 1 - p.cropR, 1 - p.cropB);
      const lw = Math.max(1, geo.baseW),
        lh = Math.max(1, geo.baseH);
      gl.uniform2f(L.uLayerSize, lw, lh);
      gl.uniform1f(L.uOpacity, opacity);
      gl.uniform1f(L.uExposure, p.exposure);
      gl.uniform1f(L.uContrast, p.contrast);
      gl.uniform1f(L.uSaturation, p.saturation);
      gl.uniform1f(L.uTemp, p.temperature);
      gl.uniform1f(L.uTint, p.tint);
      gl.uniform1f(L.uFade, it.fx.fadeAmount);
      gl.uniform3f(L.uFadeColor, ...it.fx.fadeColor);
      gl.uniform1f(L.uWipe, it.fx.wipe);
      gl.uniform1f(L.uVignette, p.vignette);
      gl.uniform1f(L.uSharpen, p.sharpen || 0);
      gl.uniform1f(L.uGlow, p.glow || 0);
      gl.uniform1f(L.uGrain, p.grain || 0);
      gl.uniform1f(L.uPixelate, p.pixelate || 0);
      gl.uniform1f(L.uAberration, p.aberration || 0);
      gl.uniform1f(L.uLens, p.lens || 0);
      gl.uniform1f(L.uSeed, (it.seed ?? 0) % 997);
      // Farbkorrektur
      const g = it.grade;
      if (g) {
        const w = wheelChannels(g);
        gl.uniform1i(L.uGrade, 1);
        gl.uniform3f(L.uLift, w.lift[0], w.lift[1], w.lift[2]);
        gl.uniform3f(L.uGamma, w.gamma[0], w.gamma[1], w.gamma[2]);
        gl.uniform3f(L.uGain, w.gain[0], w.gain[1], w.gain[2]);
      } else gl.uniform1i(L.uGrade, 0);
      const useCurves = !!g && !curvesNeutral(g);
      gl.uniform1i(L.uCurves, useCurves ? 1 : 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, useCurves ? this.curveFor(g!) : this.dummyCurve);
      gl.activeTexture(gl.TEXTURE2);
      if (g?.lutId && it.lut) {
        gl.bindTexture(gl.TEXTURE_3D, this.lutFor(it.lut));
        gl.uniform1i(L.uLutOn, 1);
        gl.uniform1f(L.uLutMix, g.lutMix);
        gl.uniform1f(L.uLutSize, it.lut.size);
        gl.uniform3f(L.uLutMin, ...it.lut.domainMin);
        gl.uniform3f(L.uLutMax, ...it.lut.domainMax);
      } else {
        gl.bindTexture(gl.TEXTURE_3D, this.dummyLut);
        gl.uniform1i(L.uLutOn, 0);
      }
      gl.activeTexture(gl.TEXTURE0);
      // Chromakey
      const k = it.chroma;
      if (k?.enabled) {
        const kc = parseColor(k.color);
        gl.uniform1i(L.uKey, 1);
        gl.uniform3f(L.uKeyColor, kc[0], kc[1], kc[2]);
        gl.uniform1f(L.uKeySim, k.similarity);
        gl.uniform1f(L.uKeySmooth, k.smoothness);
        gl.uniform1f(L.uKeySpill, k.spill);
        gl.uniform1i(L.uKeyCh, kc[1] >= kc[0] && kc[1] >= kc[2] ? 1 : kc[2] >= kc[0] ? 2 : 0);
      } else gl.uniform1i(L.uKey, 0);
      // Maske
      const m = it.mask;
      if (m?.enabled) {
        gl.uniform1i(L.uMask, 1);
        gl.uniform4f(L.uMaskBox, m.cx, m.cy, m.w, m.h);
        gl.uniform1f(L.uMaskRot, (m.rotation * Math.PI) / 180);
        gl.uniform1f(L.uMaskFeather, m.feather);
        gl.uniform1i(L.uMaskEllipse, m.shape === 'ellipse' ? 1 : 0);
        gl.uniform1i(L.uMaskInvert, m.invert ? 1 : 0);
      } else gl.uniform1i(L.uMask, 0);
      // Schlagschatten: zuerst versetzt und weich in Schwarz
      if ((p.shadow || 0) > 0.001 && !it.sameSource) {
        const sb = Math.max(0, p.shadowBlur || 0);
        gl.uniform2f(L.uBlur, sb / lw, sb / lh);
        gl.uniform1i(L.uShadow, 1);
        gl.uniform1f(L.uShadowAlpha, p.shadow);
        const dist = p.shadowDist || 0;
        this.setGeometry(geo, W, H, dist * 0.7071, dist * 0.7071);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.uniform1i(L.uShadow, 0);
      // Weichzeichner-Radius in Projektpixeln → Ebenenraum
      const blur = p.blur + (it.fx.blurAdd || 0);
      gl.uniform2f(L.uBlur, blur > 0 ? blur / lw : 0, blur > 0 ? blur / lh : 0);
      this.setGeometry(geo, W, H);
      switch (it.blend) {
        case 'add':
          gl.blendFunc(gl.ONE, gl.ONE);
          break;
        case 'screen':
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
          break;
        case 'multiply':
          gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
          break;
        default:
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // ungenutzte statische Texturen freigeben
    for (const [k, e] of this.staticTextures) {
      if (now - e.used > 5000) {
        gl.deleteTexture(e.tex);
        this.staticTextures.delete(k);
      }
    }
  }

  dispose() {
    const gl = this.gl;
    this.frameTextures.forEach((t) => gl.deleteTexture(t));
    this.staticTextures.forEach((e) => gl.deleteTexture(e.tex));
    this.staticTextures.clear();
    this.curveList.forEach((t) => gl.deleteTexture(t));
    this.lutTextures.forEach((t) => gl.deleteTexture(t));
    gl.deleteTexture(this.dummyLut);
    gl.deleteTexture(this.dummyCurve);
    gl.deleteBuffer(this.buf);
    gl.deleteProgram(this.prog);
  }
}

/** Fallback ohne WebGL2: Canvas2D (ohne Farbräder, Kurven, LUTs und die meisten Effekte) */
class Canvas2DCompositor implements Compositor {
  readonly kind = 'canvas2d' as const;
  private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  }
  resize(w: number, h: number) {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }
  render(items: DrawItem[], W: number, H: number, background: string) {
    const ctx = this.ctx;
    const cw = this.canvas.width,
      ch = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (background === 'transparent') ctx.clearRect(0, 0, cw, ch);
    else {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, cw, ch);
    }
    const k = cw / W;
    for (const it of items) {
      const p = it.props;
      const opacity = p.opacity * it.fx.opacityMul;
      if (opacity <= 0.001) continue;
      const geo = layerGeometry({ ...it, rotation: 0 }, W, H);
      ctx.save();
      if (it.fx.wipe < 1) {
        ctx.beginPath();
        ctx.rect(0, 0, cw * it.fx.wipe, ch);
        ctx.clip();
      }
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = it.blend === 'add' ? 'lighter' : it.blend === 'normal' ? 'source-over' : it.blend;
      const f: string[] = [];
      if (p.exposure) f.push(`brightness(${Math.pow(2, p.exposure)})`);
      if (p.contrast !== 1) f.push(`contrast(${p.contrast})`);
      if (p.saturation !== 1) f.push(`saturate(${p.saturation})`);
      if (p.blur > 0) f.push(`blur(${p.blur * k}px)`);
      ctx.filter = f.length ? f.join(' ') : 'none';
      ctx.translate(cw / 2 + (p.x + it.fx.offsetX) * k, ch / 2 + p.y * k);
      ctx.translate(p.anchorX * k, p.anchorY * k);
      ctx.rotate((p.rotation * Math.PI) / 180);
      ctx.scale(p.scaleX * it.fx.scaleMul * (it.flipH ? -1 : 1), p.scaleY * it.fx.scaleMul * (it.flipV ? -1 : 1));
      ctx.translate(-p.anchorX * k, -p.anchorY * k);
      const bw = geo.baseW * k,
        bh = geo.baseH * k;
      const sw = (it.source as { width: number }).width ?? it.width;
      const sh = (it.source as { height: number }).height ?? it.height;
      const vf = it.source as VideoFrame;
      const srcW = vf.displayWidth ?? sw,
        srcH = vf.displayHeight ?? sh;
      ctx.drawImage(
        it.source as CanvasImageSource,
        p.cropL * srcW,
        p.cropT * srcH,
        srcW * (1 - p.cropL - p.cropR),
        srcH * (1 - p.cropT - p.cropB),
        -bw / 2 + p.cropL * bw,
        -bh / 2 + p.cropT * bh,
        bw * (1 - p.cropL - p.cropR),
        bh * (1 - p.cropT - p.cropB),
      );
      if (it.fx.fadeAmount > 0) {
        ctx.globalAlpha = opacity * it.fx.fadeAmount;
        ctx.filter = 'none';
        const [r, g, b] = it.fx.fadeColor;
        ctx.fillStyle = `rgb(${r * 255},${g * 255},${b * 255})`;
        ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
      }
      ctx.restore();
    }
  }
  setCompare() {}
  dispose() {}
}

export function createCompositor(canvas: HTMLCanvasElement | OffscreenCanvas, opts: { preserve?: boolean; forceCanvas2d?: boolean; alpha?: boolean } = {}): Compositor {
  if (!opts.forceCanvas2d) {
    try {
      const gl = canvas.getContext('webgl2', {
        alpha: !!opts.alpha,
        antialias: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: !!opts.preserve,
        powerPreference: 'high-performance',
      }) as WebGL2RenderingContext | null;
      if (gl) return new WebGLCompositor(canvas, gl);
    } catch (e) {
      console.warn('WebGL2 nicht verfügbar, verwende Canvas2D', e);
    }
  }
  return new Canvas2DCompositor(canvas);
}
