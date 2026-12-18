/**
 * AudioWorklet-Prozessor der Vorschau: führt dieselbe FxChain aus wie der
 * Export und misst optional die Lautheit (LUFS) des Ausgangs.
 */
import { FxChain } from '../core/audioFx';
import { LoudnessMeter } from '../core/loudness';
import type { AudioFx } from '../core/types';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

type Msg = { type: 'params'; fx: AudioFx | null } | { type: 'meter'; on: boolean } | { type: 'resetLufs' };

class ZcFxProcessor extends AudioWorkletProcessor {
  private chain = new FxChain(sampleRate);
  private meter: LoudnessMeter | null = null;
  private l = new Float32Array(128);
  private r = new Float32Array(128);
  private n = 0;
  private compMax = 0;
  private limMax = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type === 'params') this.chain.setParams(m.fx);
      else if (m.type === 'meter') this.meter = m.on ? (this.meter ?? new LoudnessMeter(sampleRate)) : null;
      else if (m.type === 'resetLufs') this.meter?.reset();
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const inp = inputs[0];
    const out = outputs[0];
    const len = out[0].length;
    if (this.l.length < len) {
      this.l = new Float32Array(len);
      this.r = new Float32Array(len);
    }
    const l = this.l,
      r = this.r;
    if (inp && inp.length) {
      l.set(inp[0].subarray(0, len));
      r.set((inp[1] ?? inp[0]).subarray(0, len));
    } else {
      l.fill(0);
      r.fill(0);
    }
    this.chain.process(l, r, len);
    out[0].set(l.subarray(0, len));
    if (out[1]) out[1].set(r.subarray(0, len));
    this.meter?.push(l, r, len);
    this.compMax = Math.max(this.compMax, this.chain.meterComp);
    this.limMax = Math.max(this.limMax, this.chain.meterLimiter);
    // ~ alle 85 ms Anzeigewerte senden
    if (++this.n >= 32) {
      this.n = 0;
      const mt = this.meter;
      this.port.postMessage({
        comp: this.compMax,
        limiter: this.limMax,
        gateOpen: this.chain.meterGateOpen,
        lufs: mt
          ? {
              m: mt.momentary(),
              s: mt.shortTerm(),
              i: mt.integrated(),
              peak: mt.peak,
            }
          : null,
      });
      this.compMax = this.limMax = 0;
    }
    return true;
  }
}

registerProcessor('zc-fx', ZcFxProcessor);
