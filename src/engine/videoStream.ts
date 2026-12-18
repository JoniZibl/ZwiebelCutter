/**
 * Dekodierter Videostrom für einen Clip. Hält einen kleinen Vorausdekodier-Puffer
 * (sequenzielles Lesen ist um ein Vielfaches schneller als Einzelsprünge) und
 * schließt nicht mehr benötigte VideoFrames sofort, um GPU-/RAM-Speicher zu sparen.
 */
import { VideoSampleSink, type InputVideoTrack, type VideoSample } from 'mediabunny';

import { perf } from './perf';

/** Liegt die Zielzeit weiter als das voraus, wird neu positioniert statt vorgespult */
const MAX_FORWARD_SKIP = 2.5;

export class VideoStream {
  private sink: VideoSampleSink;
  private iter: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private buffer: VideoSample[] = [];
  private current: VideoSample | null = null;
  private ended = false;
  private gen = 0;
  private pumping: Promise<void> | null = null;
  private waiter: (() => void) | null = null;
  lastUsed = performance.now();
  disposed = false;

  constructor(track: InputVideoTrack) {
    this.sink = new VideoSampleSink(track);
  }

  private contains(s: VideoSample | null, t: number) {
    return !!s && t >= s.timestamp - 1e-4 && t < s.timestamp + Math.max(s.duration, 1e-3) - 1e-4;
  }

  private headTime() {
    return this.buffer.length ? this.buffer[this.buffer.length - 1].timestamp : this.current?.timestamp ?? -Infinity;
  }

  private reset(t: number) {
    this.gen++;
    this.iter?.return(undefined).catch(() => {});
    for (const s of this.buffer) s.close();
    this.buffer = [];
    this.current?.close();
    this.current = null;
    this.ended = false;
    this.iter = this.sink.samples(Math.max(0, t));
    this.pumping = null;
  }

  private pump() {
    if (this.pumping || this.ended || !this.iter || this.buffer.length >= perf.lookahead) return;
    const gen = this.gen;
    const iter = this.iter;
    let promise: Promise<void> | null = null;
    promise = (async () => {
      // erst nach der Zuweisung unten weiterlaufen (sonst würde `pumping` nie zurückgesetzt)
      await Promise.resolve();
      try {
        while (gen === this.gen && !this.ended && this.buffer.length < perf.lookahead) {
          const r = await iter.next();
          if (gen !== this.gen) {
            if (!r.done) r.value.close();
            return;
          }
          if (r.done) this.ended = true;
          else this.buffer.push(r.value);
          this.waiter?.();
        }
      } catch (e) {
        if (gen === this.gen) {
          this.ended = true;
          console.warn('Dekodierfehler', e);
        }
      } finally {
        if (gen === this.gen && this.pumping === promise) this.pumping = null;
        this.waiter?.();
      }
    })();
    this.pumping = promise;
  }

  private waitForData(): Promise<void> {
    return new Promise((r) => {
      this.waiter = () => {
        this.waiter = null;
        r();
      };
    });
  }

  /**
   * Liefert das Sample, das zur Quellzeit t sichtbar ist. Das Sample gehört dem
   * Stream – es darf nur bis zum nächsten Aufruf verwendet und nicht geschlossen werden.
   */
  async frameAt(t: number): Promise<VideoSample | null> {
    this.lastUsed = performance.now();
    if (this.disposed) return null;
    if (this.contains(this.current, t)) {
      this.pump();
      return this.current;
    }
    const cur = this.current;
    const forward = this.iter && cur && t >= cur.timestamp && t < this.headTime() + MAX_FORWARD_SKIP;
    if (!forward) this.reset(t);
    // vorspulen
    for (;;) {
      while (this.buffer.length && this.buffer[0].timestamp <= t + 1e-4) {
        this.current?.close();
        this.current = this.buffer.shift()!;
      }
      if (this.current && (this.contains(this.current, t) || this.buffer.length)) break;
      if (!this.current && this.buffer.length) {
        // Ziel liegt vor dem ersten verfügbaren Frame
        this.current = this.buffer.shift()!;
        break;
      }
      if (this.ended) break;
      this.pump();
      if (!this.pumping) break;
      await this.waitForData();
      if (this.disposed) return null;
    }
    this.pump();
    return this.current;
  }

  dispose() {
    this.disposed = true;
    this.gen++;
    this.iter?.return(undefined).catch(() => {});
    this.buffer.forEach((s) => s.close());
    this.buffer = [];
    this.current?.close();
    this.current = null;
    this.waiter?.();
  }
}
