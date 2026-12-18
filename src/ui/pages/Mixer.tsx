/** Audiomixer: Kanalzüge pro Audiospur + Master, Pegelanzeigen in dBFS (echte Analyser-Werte) */
import { GROUP_COLORS } from '../../core/trackGroups';
import { useEffect, useRef, useState } from 'react';
import { dbToGain, gainToDb } from '../../core/time';
import { AudioEngine } from '../../engine/audioEngine';
import { engine } from '../../engine/playbackEngine';
import { useT } from '../../i18n';
import { updateTrack } from '../../state/actions';
import { useProjectStore, useTimeline } from '../../state/projectStore';
import { fxActive } from '../../core/audioFx';
import type { ID } from '../../core/types';
import { AudioFxPanel } from '../audio/AudioFxPanel';

function Meter({ get }: { get: () => number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const peaks = [-100, -100];
    const draw = () => {
      const c = ref.current;
      if (c) {
        const ctx = c.getContext('2d')!;
        const vals = get();
        ctx.fillStyle = '#0b0c0e';
        ctx.fillRect(0, 0, c.width, c.height);
        const n = vals.length;
        const bw = c.width / n - 1;
        vals.forEach((db, i) => {
          peaks[i] = Math.max(db, peaks[i] - 0.6);
          const norm = (v: number) => Math.max(0, Math.min(1, (v + 60) / 60));
          const h = norm(db) * c.height;
          const g = ctx.createLinearGradient(0, c.height, 0, 0);
          g.addColorStop(0, '#30a46c');
          g.addColorStop(0.75, '#30a46c');
          g.addColorStop(0.9, '#f5a524');
          g.addColorStop(1, '#e5484d');
          ctx.fillStyle = g;
          ctx.fillRect(i * (bw + 1), c.height - h, bw, h);
          ctx.fillStyle = '#fff';
          ctx.fillRect(i * (bw + 1), c.height - norm(peaks[i]) * c.height, bw, 1);
        });
        // Skala
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        for (const db of [-6, -12, -24, -48]) ctx.fillRect(0, c.height - ((db + 60) / 60) * c.height, c.width, 1);
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [get]);
  return <canvas ref={ref} width={14} height={180} className="h-full w-3.5" />;
}

export function Mixer() {
  const t = useT();
  const tl = useTimeline();
  const [master, setMaster] = useState(engine.masterVolume);
  const buf = useRef(new Float32Array(1024));
  const tracks = tl.tracks.filter((x) => x.kind === 'audio');
  useProjectStore((s) => s.revision);
  const audio = engine.audioEngine;
  const masterFx = useProjectStore((s) => s.project.masterFx);
  const [sel, setSel] = useState<ID | 'master'>('master');
  const [view, setView] = useState<'mixer' | 'fx'>('mixer');
  const target = sel === 'master' || tracks.some((x) => x.id === sel) ? sel : 'master';
  const targetName = target === 'master' ? 'Master' : tracks.find((x) => x.id === target)!.name;
  const tab = (v: 'mixer' | 'fx', label: string) => (
    <button className={`rounded-md px-2.5 py-1 font-semibold ${view === v ? 'bg-bg3 text-fg' : 'text-fg3 hover:text-fg'}`} onClick={() => setView(v)}>
      {label}
    </button>
  );
  const fxBtn = (id: ID | 'master', on: boolean) => (
    <button
      className={`h-5 w-full rounded-md text-[0.8rem] font-semibold ${target === id ? 'bg-accent text-white' : on ? 'bg-accent/25 text-accenthi' : 'bg-bg3 text-fg3 hover:text-fg'}`}
      onClick={() => {
        setSel(id);
        setView('fx');
      }}
      title={t('afx.edit')}
    >
      FX{on ? ' ●' : ''}
    </button>
  );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 gap-1 border-b border-line px-2 py-1">
        {tab('mixer', t('panel.mixer'))}
        {tab('fx', `${t('afx.title')}: ${targetName}`)}
      </div>
      {view === 'fx' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-wrap gap-1 px-2 pt-2">
            {[...tracks.map((x) => ({ id: x.id as ID | 'master', name: x.name, on: fxActive(x.fx) })), { id: 'master' as const, name: 'Master', on: fxActive(masterFx) }].map((x) => (
              <button
                key={x.id}
                className={`rounded-md px-2 py-0.5 text-[0.85rem] font-semibold ${target === x.id ? 'bg-accent text-white' : 'bg-bg3 text-fg2 hover:text-fg'}`}
                onClick={() => setSel(x.id)}
              >
                {x.name}
                {x.on ? ' ●' : ''}
              </button>
            ))}
          </div>
          <AudioFxPanel target={target} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-1 overflow-x-auto p-2">
          {tracks.map((tr) => (
            <div key={tr.id} className="flex w-[5.92rem] shrink-0 flex-col items-center gap-1 rounded-md border border-line bg-bg2 p-1.5" style={tr.group ? { borderTop: `3px solid ${GROUP_COLORS[(tr.group - 1) % GROUP_COLORS.length]}` } : undefined}>
              <span className="font-semibold text-ok" title={tr.group ? t('track.groupTip', { n: tr.group }) : undefined}>
                {tr.name}
              </span>
              {fxBtn(tr.id, fxActive(tr.fx))}
              <input
                type="range"
                className="zc-range w-full"
                min={-1}
                max={1}
                step={0.01}
                value={tr.pan}
                title={`${t('prop.pan')}: ${tr.pan.toFixed(2)}`}
                onChange={(e) => updateTrack(tr.id, { pan: parseFloat(e.target.value) }, true)}
                onDoubleClick={() => updateTrack(tr.id, { pan: 0 })}
              />
              <div className="flex min-h-0 flex-1 items-stretch gap-1.5">
                <input
                  type="range"
                  className="zc-range zc-vert"
                  min={-60}
                  max={12}
                  step={0.1}
                  value={gainToDb(tr.volume)}
                  onPointerDown={() => useProjectStore.getState().beginGesture()}
                  onPointerUp={() => useProjectStore.getState().endGesture(t('undo.track'))}
                  onChange={(e) =>
                    updateTrack(
                      tr.id,
                      {
                        volume: parseFloat(e.target.value) <= -60 ? 0 : dbToGain(parseFloat(e.target.value)),
                      },
                      true,
                    )
                  }
                  onDoubleClick={() => updateTrack(tr.id, { volume: 1 })}
                />
                <Meter get={() => [audio.trackAnalyser(tr.id) ? AudioEngine.peakDb(audio.trackAnalyser(tr.id)!, buf.current) : -100]} />
              </div>
              <span className="tc text-[0.8rem] text-fg2">{gainToDb(tr.volume) <= -60 ? '-∞' : gainToDb(tr.volume).toFixed(1)} dB</span>
              <div className="flex gap-0.5">
                <button
                  className={`h-5 w-6 rounded-md text-[0.8rem] font-bold ${tr.muted ? 'bg-danger/30 text-danger' : 'bg-bg3 text-fg3'}`}
                  onClick={() => updateTrack(tr.id, { muted: !tr.muted })}
                  title={t('track.mute')}
                >
                  M
                </button>
                <button
                  className={`h-5 w-6 rounded-md text-[0.8rem] font-bold ${tr.solo ? 'bg-warn/30 text-warn' : 'bg-bg3 text-fg3'}`}
                  onClick={() => updateTrack(tr.id, { solo: !tr.solo })}
                  title={t('track.solo')}
                >
                  S
                </button>
              </div>
            </div>
          ))}
          <div className="flex w-[6.72rem] shrink-0 flex-col items-center gap-1 rounded-md border border-accent/40 bg-bg2 p-1.5">
            <span className="font-semibold text-accenthi">Master</span>
            {fxBtn('master', fxActive(masterFx))}
            <div className="h-[1.76rem]" />
            <div className="flex min-h-0 flex-1 items-stretch gap-1.5">
              <input
                type="range"
                className="zc-range zc-vert"
                min={-60}
                max={12}
                step={0.1}
                value={gainToDb(master)}
                onChange={(e) => {
                  const v = parseFloat(e.target.value) <= -60 ? 0 : dbToGain(parseFloat(e.target.value));
                  setMaster(v);
                  engine.setMasterVolume(v);
                }}
              />
              <Meter get={() => audio.masterAnalysers.map((a) => AudioEngine.peakDb(a, buf.current))} />
            </div>
            <span className="tc text-[0.8rem] text-fg2">{gainToDb(master) <= -60 ? '-∞' : gainToDb(master).toFixed(1)} dB</span>
          </div>
        </div>
      )}
    </div>
  );
}
