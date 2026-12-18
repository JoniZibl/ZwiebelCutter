/** Übersicht und Aufräumen des lokalen Browser-Speichers (OPFS, IndexedDB) */
type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };

async function dirSize(d: Dir): Promise<{ bytes: number; files: number }> {
  let bytes = 0,
    files = 0;
  for await (const [, h] of d.entries()) {
    if (h.kind === 'file') {
      bytes += (await (h as FileSystemFileHandle).getFile()).size;
      files++;
    } else {
      const r = await dirSize(h as Dir);
      bytes += r.bytes;
      files += r.files;
    }
  }
  return { bytes, files };
}

export interface StorageInfo {
  usage: number | null;
  quota: number | null;
  persisted: boolean | null;
  proxies: number;
  converted: number;
  exports: number;
}

export async function storageInfo(): Promise<StorageInfo> {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = (await navigator.storage?.persisted?.().catch(() => null)) ?? null;
  const out: StorageInfo = { usage: est?.usage ?? null, quota: est?.quota ?? null, persisted, proxies: 0, converted: 0, exports: 0 };
  try {
    const root = (await navigator.storage.getDirectory()) as Dir;
    for await (const [name, h] of root.entries()) {
      if (h.kind === 'directory') {
        const s = await dirSize(h as Dir);
        if (name === 'converted') out.converted += s.bytes;
        else if (name === 'zc-proxies') out.proxies += s.bytes;
      } else if (name.startsWith('export-')) out.exports += (await (h as FileSystemFileHandle).getFile()).size;
    }
  } catch {
    /* OPFS nicht verfügbar */
  }
  return out;
}

/** Temporäre Exportdateien im OPFS löschen */
export async function clearExportTemp(): Promise<number> {
  let n = 0;
  try {
    const root = (await navigator.storage.getDirectory()) as Dir;
    const names: string[] = [];
    for await (const [name, h] of root.entries()) if (h.kind === 'file' && name.startsWith('export-')) names.push(name);
    for (const name of names) {
      await root.removeEntry(name).catch(() => {});
      n++;
    }
  } catch {
    /* ignorieren */
  }
  return n;
}

/** Browser bitten, den Speicher nicht automatisch zu räumen (wichtig für lange Projekte mit Proxies) */
export async function requestPersistent(): Promise<boolean> {
  return (await navigator.storage?.persist?.().catch(() => false)) ?? false;
}

/** Datei im OPFS ablegen (Ordner wird angelegt); ohne OPFS nur im Speicher */
export async function saveOpfsFile(dirName: string, name: string, data: BufferSource | Blob): Promise<{ file: File; handle: FileSystemFileHandle | null }> {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(dirName, { create: true });
    const h = await dir.getFileHandle(name, { create: true });
    const w = await h.createWritable();
    await w.write(data as FileSystemWriteChunkType);
    await w.close();
    return { file: await h.getFile(), handle: h };
  } catch {
    return { file: new File([data as BlobPart], name), handle: null };
  }
}
