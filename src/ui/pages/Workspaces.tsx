/** Arbeitsbereiche. Alle teilen denselben Projekt-/Wiedergabezustand. */
import type { ReactNode } from 'react';
import { formatBytes, formatDuration } from '../../core/time';
import { useT } from '../../i18n';
import { useProjectStore } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Inspector } from '../inspector/Inspector';
import { LeftPanel } from '../layout/LeftPanel';
import { Splitter } from '../layout/Splitter';
import { TimelinePanel } from '../timeline/TimelinePanel';
import { SourceMonitor } from '../viewer/SourceMonitor';
import { Viewer } from '../viewer/Viewer';
import { ColorTools } from '../color/ColorTools';
import { rem, uiScale } from '../scale';
import { ExportPage } from './ExportPage';
import { Mixer } from './Mixer';
import { Scopes } from './Scopes';

function PanelHeader({ title }: { title: string }) {
  return <div className="zc-display flex h-9 shrink-0 items-center gap-2 px-3.5 pt-1 text-[0.92rem] font-semibold text-fg3">{title}</div>;
}

/** Standard-Layout: links | Mitte | rechts, darunter Timeline – alle Größen veränderbar */
function Layout({ left, center, right, timeline = true }: { left?: ReactNode; center: ReactNode; right?: ReactNode; timeline?: boolean }) {
  const panels = useUiStore((s) => s.panels);
  const sizes = useUiStore((s) => s.sizes);
  const focus = useUiStore((s) => s.focusMode);
  // Fokus-Modus: Seitenleisten gleiten weg (bleiben aber montiert, Zustand bleibt erhalten)
  const side = (w: number) => ({ width: focus ? 0 : rem(w), opacity: focus ? 0 : 1, borderWidth: focus ? 0 : undefined, transition: 'width .28s var(--zc-ease), opacity .2s var(--zc-ease)' });
  const resize = (k: keyof typeof sizes, d: number, min: number, max: number) => ui().set({ sizes: { ...ui().sizes, [k]: Math.max(min, Math.min(max, ui().sizes[k] + d / uiScale())) } });
  return (
    <div className="flex h-full min-h-0 flex-col px-2 pb-1">
      <div className="flex min-h-0 flex-1">
        {left && panels.left && (
          <>
            <div data-collab="left" data-testid="panel-left" style={side(sizes.left)} className="zc-card min-w-0 shrink-0 overflow-hidden" inert={focus || undefined}>
              <div className="h-full" style={{ width: rem(sizes.left) }}>{left}</div>
            </div>
            {!focus && <Splitter dir="h" onDrag={(d) => resize('left', d, 200, 700)} />}
          </>
        )}
        <div data-collab="center" className="zc-card min-w-0 flex-1">
          {center}
        </div>
        {right && panels.right && (
          <>
            {!focus && <Splitter dir="h" onDrag={(d) => resize('right', -d, 240, 600)} />}
            <div data-collab="right" data-testid="panel-right" style={side(sizes.right)} className="zc-card min-w-0 shrink-0 overflow-hidden" inert={focus || undefined}>
              <div className="flex h-full flex-col" style={{ width: rem(sizes.right) }}>{right}</div>
            </div>
          </>
        )}
      </div>
      {timeline && panels.timeline && (
        <>
          <Splitter dir="v" onDrag={(d) => resize('timeline', -d, 140, window.innerHeight / uiScale() - 260)} />
          <div data-collab="timeline" style={{ height: rem(sizes.timeline) }} className="zc-card shrink-0">
            <TimelinePanel />
          </div>
        </>
      )}
    </div>
  );
}

function Center() {
  const src = useUiStore((s) => s.showSourceMonitor);
  if (!src) return <Viewer />;
  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 border-r border-line">
        <SourceMonitor />
      </div>
      <div className="min-w-0 flex-1">
        <Viewer compact />
      </div>
    </div>
  );
}

function InspectorPanel() {
  const t = useT();
  return (
    <>
      <PanelHeader title={t('panel.inspector')} />
      <div className="min-h-0 flex-1">
        <Inspector />
      </div>
    </>
  );
}

function MediaInfo() {
  const t = useT();
  const media = useProjectStore((s) => s.project.media);
  const id = useUiStore((s) => s.sourceMediaId);
  const m = id ? media[id] : undefined;
  return (
    <>
      <PanelHeader title={t('panel.metadata')} />
      <div className="space-y-1 overflow-y-auto p-2 text-fg2">
        {!m && <div className="text-fg3">{t('media.infoEmpty')}</div>}
        {m &&
          (
            [
              [t('media.name'), m.name],
              [t('media.type'), m.kind],
              [t('media.duration'), m.kind === 'image' ? '–' : formatDuration(m.duration)],
              [t('media.resolution'), m.width ? `${m.width}×${m.height}` : '–'],
              ['FPS', m.fps || '–'],
              [t('media.videoCodec'), m.videoCodec ?? '–'],
              [t('media.audioCodec'), m.audioCodec ? `${m.audioCodec} · ${m.sampleRate} Hz · ${m.channels} ch` : '–'],
              [t('media.size'), formatBytes(m.size)],
              [t('media.status'), m.status === 'unsupported' ? m.error ?? '' : m.error ?? 'OK'],
            ] as [string, string | number][]
          ).map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <span className="w-24 shrink-0 text-fg3">{k}</span>
              <span className="break-all text-fg">{v}</span>
            </div>
          ))}
      </div>
    </>
  );
}

function ColorPanel() {
  const t = useT();
  return (
    <>
      <PanelHeader title={t('page.color')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ColorTools />
      </div>
    </>
  );
}

export function PageContent() {
  const page = useUiStore((s) => s.page);
  const t = useT();
  switch (page) {
    case 'media':
      return (
        <Layout
          timeline={false}
          left={<LeftPanel only="media" />}
          center={<SourceMonitor />}
          right={<MediaInfo />}
        />
      );
    case 'cut':
      return <Layout left={<LeftPanel only="media" />} center={<Center />} />;
    case 'edit':
      return <Layout left={<LeftPanel />} center={<Center />} right={<InspectorPanel />} />;
    case 'effects':
      return <Layout left={<LeftPanel only="effects" />} center={<Viewer />} right={<InspectorPanel />} />;
    case 'color':
      return (
        <Layout
          center={
            <div className="flex h-full min-h-0">
              <div className="min-w-0 flex-[3]">
                <Viewer />
              </div>
              <div className="min-w-0 flex-[2] border-l border-line">
                <Scopes />
              </div>
            </div>
          }
          right={<ColorPanel />}
        />
      );
    case 'audio':
      return (
        <Layout
          left={<LeftPanel only="audio" />}
          center={<Viewer compact />}
          right={
            <>
              <PanelHeader title={t('panel.mixer')} />
              <div className="min-h-0 flex-1">
                <Mixer />
              </div>
            </>
          }
        />
      );
    case 'export':
      return <ExportPage />;
  }
}
