/**
 * Zugriff auf Medienquellen (Demuxer, Tracks, Bilder). Wird im Hauptthread
 * (Vorschau) und im Export-Worker identisch verwendet. Dateien werden über
 * BlobSource gestreamt gelesen – sie werden nie vollständig in den Speicher geladen.
 */
import { ALL_FORMATS, BlobSource, Input, type InputAudioTrack, type InputVideoTrack } from 'mediabunny';
import type { ID } from '../core/types';

export class MediaSources {
  private blobs = new Map<ID, Blob>();
  private inputs = new Map<ID, Input>();
  private videoTracks = new Map<ID, Promise<InputVideoTrack | null>>();
  private audioTracks = new Map<ID, Promise<InputAudioTrack | null>>();
  private images = new Map<ID, Promise<ImageBitmap | null>>();
  /** Proxy-Dateien (nur Vorschau) */
  private proxies = new Map<ID, Blob>();
  private proxyTracks = new Map<ID, Promise<InputVideoTrack | null>>();
  private proxyInputs = new Map<ID, Input>();
  /** Vorschau liest Proxies, wenn vorhanden */
  proxyMode = false;

  setBlob(id: ID, blob: Blob) {
    this.dispose(id);
    this.blobs.set(id, blob);
  }

  getBlob(id: ID): Blob | undefined {
    return this.blobs.get(id);
  }

  has(id: ID) {
    return this.blobs.has(id);
  }

  ids() {
    return [...this.blobs.keys()];
  }

  getInput(id: ID): Input | null {
    let inp = this.inputs.get(id);
    if (inp) return inp;
    const blob = this.blobs.get(id);
    if (!blob) return null;
    inp = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    this.inputs.set(id, inp);
    return inp;
  }

  videoTrack(id: ID): Promise<InputVideoTrack | null> {
    let p = this.videoTracks.get(id);
    if (!p) {
      const inp = this.getInput(id);
      p = inp ? inp.getPrimaryVideoTrack().catch(() => null) : Promise.resolve(null);
      this.videoTracks.set(id, p);
    }
    return p;
  }

  audioTrack(id: ID): Promise<InputAudioTrack | null> {
    let p = this.audioTracks.get(id);
    if (!p) {
      const inp = this.getInput(id);
      p = inp ? inp.getPrimaryAudioTrack().catch(() => null) : Promise.resolve(null);
      this.audioTracks.set(id, p);
    }
    return p;
  }

  image(id: ID): Promise<ImageBitmap | null> {
    let p = this.images.get(id);
    if (!p) {
      const blob = this.blobs.get(id);
      p = blob ? createImageBitmap(blob).catch(() => null) : Promise.resolve(null);
      this.images.set(id, p);
    }
    return p;
  }

  setProxy(id: ID, blob: Blob | null) {
    this.proxyInputs.get(id)?.dispose();
    this.proxyInputs.delete(id);
    this.proxyTracks.delete(id);
    if (blob) this.proxies.set(id, blob);
    else this.proxies.delete(id);
  }

  hasProxy(id: ID) {
    return this.proxies.has(id);
  }

  /** Videospur für die Vorschau: Proxy (falls aktiv und vorhanden), sonst Original */
  previewVideoTrack(id: ID): Promise<InputVideoTrack | null> {
    const blob = this.proxyMode ? this.proxies.get(id) : undefined;
    if (!blob || !this.blobs.has(id)) return this.videoTrack(id);
    let p = this.proxyTracks.get(id);
    if (!p) {
      const inp = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      this.proxyInputs.set(id, inp);
      p = inp.getPrimaryVideoTrack().catch(() => null);
      this.proxyTracks.set(id, p);
    }
    return p;
  }

  dispose(id: ID) {
    this.setProxy(id, null);
    this.inputs.get(id)?.dispose();
    this.inputs.delete(id);
    this.videoTracks.delete(id);
    this.audioTracks.delete(id);
    this.images.get(id)?.then((b) => b?.close());
    this.images.delete(id);
    this.blobs.delete(id);
  }
}
