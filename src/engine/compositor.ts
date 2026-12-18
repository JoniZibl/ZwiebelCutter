/**
 * GPU-Compositor (WebGL2) mit Canvas2D-Fallback.
 *
 * Zeichnet eine Liste von Ebenen (Video-Frames, Bilder, Text) mit Transformation,
 * Crop, Deckkraft, Blend-Modi, Basis-Farbkorrektur und Effekten in ein Canvas.
 * Koordinaten werden in Projektpixeln gerechnet, daher ist das Ergebnis
 * unabhängig von der Canvas-Auflösung (Vorschauqualität) identisch zum Export.
 */
import type { BlendMode, ClipProps } from '../core/types';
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
}

export interface Compositor {
  readonly kind: 'webgl2' | 'canvas2d';
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  resize(w: number, h: number): void;
  render(items: DrawItem[], projectW: number, projectH: number, background: string): void;
  dispose(): void;
}

const VS = `#version 300 es
in vec2 aPos; in vec2 aUv; in vec2 aLocal;
out vec2 vUv; out vec2 vLocal;
void main(){ vUv=aUv; vLocal=aLocal; gl_Position=vec4(aPos,0.,1.); }`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec2 vLocal;
uniform sampler2D uTex;
uniform float uOpacity, uExposure, uContrast, uSaturation, uTemp, uTint;
uniform float uFade; uniform vec3 uFadeColor;
uniform float uWipe; uniform vec2 uViewport;
uniform vec2 uBlur; uniform float uVignette;
out vec4 outColor;
vec4 samp(vec2 uv){ return texture(uTex, uv); }
void main(){
  if (uWipe < 1.0 && gl_FragCoord.x / uViewport.x > uWipe) discard;
  vec4 c;
  if (uBlur.x > 0.0 || uBlur.y > 0.0) {
    // Gauß-ähnliche Scheibenabtastung (Golden-Angle-Spirale, 32 Taps)
    vec4 acc = vec4(0.); float wsum = 0.;
    for (int i = 0; i < 32; i++) {
      float r = sqrt((float(i) + 0.5) / 32.0);
      float a = float(i) * 2.39996323;
      vec2 o = vec2(cos(a), sin(a)) * r * uBlur;
      float w = exp(-r * r * 2.0);
      acc += samp(clamp(vUv + o, 0.0, 1.0)) * w; wsum += w;
    }
    c = acc / wsum;
  } else c = samp(vUv);
  // Farboperationen auf nicht-vormultipliziertem RGB
  vec3 rgb = c.a > 0.0 ? c.rgb / c.a : vec3(0.);
  rgb *= exp2(uExposure);
  rgb += vec3(uTemp * 0.1, uTint * -0.1 + uTemp * 0.0, -uTemp * 0.1);
  rgb.r += uTint * 0.05; rgb.b += uTint * 0.05;
  rgb = (rgb - 0.5) * uContrast + 0.5;
  float l = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  rgb = mix(vec3(l), rgb, uSaturation);
  if (uVignette > 0.0) {
    float d = length(vLocal - 0.5) * 1.41421;
    rgb *= 1.0 - uVignette * smoothstep(0.35, 1.0, d);
  }
  rgb = mix(rgb, uFadeColor, uFade);
  rgb = clamp(rgb, 0.0, 1.0);
  float a = c.a * uOpacity;
  outColor = vec4(rgb * a, a);
}`;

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
  private data = new Float32Array(4 * 6);

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, gl: WebGL2RenderingContext) {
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
    for (const u of ['uTex', 'uOpacity', 'uExposure', 'uContrast', 'uSaturation', 'uTemp', 'uTint', 'uFade', 'uFadeColor', 'uWipe', 'uViewport', 'uBlur', 'uVignette'])
      this.loc[u] = gl.getUniformLocation(prog, u);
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
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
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

  resize(w: number, h: number) {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(items: DrawItem[], W: number, H: number, background: string) {
    const gl = this.gl;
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
    gl.uniform1i(this.loc.uTex, 0);
    gl.uniform2f(this.loc.uViewport, cw, ch);
    gl.activeTexture(gl.TEXTURE0);
    const now = performance.now();
    let slot = 0;
    for (const it of items) {
      const opacity = it.props.opacity * it.fx.opacityMul;
      if (opacity <= 0.001) continue;
      // Textur
      let tex: WebGLTexture;
      if (it.static) {
        let e = this.staticTextures.get(it.source as object);
        if (!e) {
          e = { tex: this.newTexture(), used: now };
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, it.source);
          this.staticTextures.set(it.source as object, e);
        }
        e.used = now;
        tex = e.tex;
        gl.bindTexture(gl.TEXTURE_2D, tex);
      } else {
        tex = this.frameTextures[slot] ?? (this.frameTextures[slot] = this.newTexture());
        slot++;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, it.source);
      }
      const geo = layerGeometry(it, W, H);
      const d = this.data;
      const order = [0, 1, 2, 3];
      order.forEach((i, k) => {
        const [x, y] = geo.corners[i];
        d[k * 6] = x / (W / 2);
        d[k * 6 + 1] = -y / (H / 2);
        d[k * 6 + 2] = geo.uvs[i][0];
        d[k * 6 + 3] = geo.uvs[i][1];
        d[k * 6 + 4] = geo.local[i][0];
        d[k * 6 + 5] = geo.local[i][1];
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
      const p = it.props;
      gl.uniform1f(this.loc.uOpacity, opacity);
      gl.uniform1f(this.loc.uExposure, p.exposure);
      gl.uniform1f(this.loc.uContrast, p.contrast);
      gl.uniform1f(this.loc.uSaturation, p.saturation);
      gl.uniform1f(this.loc.uTemp, p.temperature);
      gl.uniform1f(this.loc.uTint, p.tint);
      gl.uniform1f(this.loc.uFade, it.fx.fadeAmount);
      gl.uniform3f(this.loc.uFadeColor, ...it.fx.fadeColor);
      gl.uniform1f(this.loc.uWipe, it.fx.wipe);
      // Blur-Radius in Projektpixeln → Textur-UV
      const bx = p.blur > 0 ? p.blur / Math.max(1, geo.baseW) : 0;
      const by = p.blur > 0 ? p.blur / Math.max(1, geo.baseH) : 0;
      gl.uniform2f(this.loc.uBlur, bx, by);
      gl.uniform1f(this.loc.uVignette, p.vignette);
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
    gl.deleteBuffer(this.buf);
    gl.deleteProgram(this.prog);
  }
}

/** Fallback ohne WebGL2: Canvas2D (keine Temperatur/Tint/Vignette/Wipe-Genauigkeit) */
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
