/** Mehrkamera: Dialog zum Erstellen, Inspector-Bereich, Rasteransicht im Viewer */
import { useEffect, useState } from 'react';
import { gridOf } from '../../core/multicam';
import type { Clip } from '../../core/types';
import { useT } from '../../i18n';
import { createMulticam, multicamClipAt, setAudioAngle, switchAngle, type SyncMode } from '../../state/multicam';
import { usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore, useTimeline } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Button, Row, Section, Select } from '../common/controls';
import { Icon } from '../common/Icon';

export function MulticamDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const ids = useUiStore((s) => s.mcMedia);
  const media = useProjectStore((s) => s.project.media);
  const [mode, setMode] = useState<SyncMode>('audio');
  const [busy, setBusy] = useState(false);
  const items = ids.map((id) => media[id]).filter(Boolean);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, busy]);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 backdrop-blur-[2px]" onPointerDown={() => !busy && onClose()}>
      <div className="w-[min(32rem,94vw)] rounded-2xl border border-white/5 bg-bg1 p-4 shadow-2xl shadow-black/70" onPointerDown={(e) => e.stopPropagation()}>
        <div className="mb-2 text-[1.12rem] font-semibold">{t('mc.title')}</div>
        <p className="mb-3 leading-relaxed text-fg2">{t('mc.intro')}</p>
        <div className="mb-1 text-fg2">{t('mc.angles')}</div>
        <ol className="mb-4 flex flex-col gap-1">
          {items.map((m, i) => (
            <li key={m.id} className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-bg3 font-mono font-semibold">{i + 1}</span>
              <span className="flex-1 truncate">{m.name}</span>
              {!m.hasAudio && <span className="text-[0.88rem] text-fg3">{t('mc.noAudio')}</span>}
            </li>
          ))}
        </ol>
        <div className="mb-1 text-fg2">{t('mc.sync')}</div>
        <div className="mb-4 flex flex-col gap-1.5">
          {(['audio', 'start'] as SyncMode[]).map((k) => (
            <label key={k} className="flex items-start gap-2">
              <input type="radio" className="mt-1" checked={mode === k} onChange={() => setMode(k)} />
              <span>
                {t(k === 'audio' ? 'mc.syncAudio' : 'mc.syncStart')}
                <span className="block text-[0.88rem] text-fg3">{t(k === 'audio' ? 'mc.syncAudioTip' : 'mc.syncStartTip')}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            primary
            disabled={busy || items.length < 2}
            onClick={async () => {
              setBusy(true);
              const id = await createMulticam(ids, mode).finally(() => setBusy(false));
              if (id) {
                ui().set({ multicamView: true });
                onClose();
              }
            }}
          >
            {busy ? t('mc.syncing') : t('mc.create')}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function MulticamSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const mc = useProjectStore((s) => (clip.timelineId ? s.project.timelines[clip.timelineId]?.multicam : undefined));
  if (!mc) return null;
  const opts = mc.angles.map((a, i) => ({ value: i, label: `${i + 1} · ${a.name}` }));
  return (
    <Section title={t('mc.section')}>
      <Row label={t('mc.angle')}>
        <Select
          className="flex-1"
          value={clip.angle ?? 0}
          options={opts}
          onChange={(v) => {
            // ganzer Clip (mit verknüpftem Ton) ohne Schnitt
            const st = useProjectStore.getState();
            const clips0 = st.project.timelines[st.project.activeTimelineId].clips;
            const linked = Object.values(clips0).filter((x) => x.id === clip.id || (clip.linkId && x.linkId === clip.linkId));
            st.commitTimeline(t('undo.angle', { n: v + 1 }), (tl0) => {
              const clips = { ...tl0.clips };
              for (const c of linked) if (clips[c.id]) clips[c.id] = { ...clips[c.id], angle: v };
              return { ...tl0, clips };
            });
          }}
        />
      </Row>
      <Row label={t('mc.audio')}>
        <Select className="flex-1" value={clip.audioAngle ?? 0} options={[{ value: -1, label: t('mc.followVideo') }, ...opts.filter((o) => mc.angles[o.value].audio)]} onChange={(v) => setAudioAngle(ids, v)} />
      </Row>
      <p className="px-1 text-[0.88rem] text-fg3">{t('mc.hint')}</p>
    </Section>
  );
}

/** Mehrkamera-Clip unter der Abspielposition (reaktiv) */
export function useMulticamHere(): Clip | null {
  const frame = usePlaybackStore((s) => Math.round(s.frame));
  useTimeline();
  useUiStore((s) => s.selection);
  return multicamClipAt(frame);
}

/** Knopf im Viewer (nur sichtbar, wenn unter der Abspielposition ein Mehrkamera-Clip liegt) */
export function MulticamToggle() {
  const t = useT();
  const on = useUiStore((s) => s.multicamView);
  const here = useMulticamHere();
  if (!here && !on) return null;
  return (
    <button
      className={`flex h-6 items-center gap-1 rounded-md px-2 ${on ? 'bg-accent text-white' : 'text-fg2 hover:bg-bg3 hover:text-fg'}`}
      onClick={() => ui().set({ multicamView: !on })}
      title={t('mc.viewTip')}
      data-testid="mc-toggle"
    >
      <Icon name="grid" size={13} /> {t('mc.view')}
    </button>
  );
}

/** Beschriftung und Klickflächen über der Rasteransicht */
export function MulticamOverlay() {
  const on = useUiStore((s) => s.multicamView);
  const clip = useMulticamHere();
  const mc = useProjectStore((s) => (clip?.timelineId ? s.project.timelines[clip.timelineId]?.multicam : undefined));
  if (!on || !clip || !mc) return null;
  const { cols, rows } = gridOf(mc.angles.length);
  const active = clip.angle ?? 0;
  return (
    <div className="absolute inset-0 z-[5]" data-testid="mc-overlay">
      {mc.angles.map((a, i) => {
        const col = i % cols,
          row = Math.floor(i / cols);
        return (
          <button
            key={i}
            className={`absolute flex items-end justify-start p-1.5 text-left ${i === active ? 'outline outline-[3px] -outline-offset-[3px] outline-accent' : 'hover:outline hover:outline-2 hover:-outline-offset-2 hover:outline-white/50'}`}
            style={{ left: `${(col / cols) * 100}%`, top: `${(row / rows) * 100}%`, width: `${100 / cols}%`, height: `${100 / rows}%` }}
            onClick={(e) => {
              e.stopPropagation();
              switchAngle(i);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            data-angle={i}
          >
            <span className={`rounded px-1.5 py-0.5 text-[0.85rem] font-semibold ${i === active ? 'bg-accent text-white' : 'bg-black/65 text-white'}`}>
              {i + 1} · {a.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
