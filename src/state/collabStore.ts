/** Zustand der Live-Zusammenarbeit (für die Oberfläche) */
import { create } from 'zustand';

/** Position des Mauszeigers, bezogen auf einen Bereich der Oberfläche */
export interface CursorPos {
  /** Bereich: 'tl' = Timeline (Bild + Spur), sonst data-collab-Name eines Panels, 'win' = Fenster */
  a: string;
  x: number;
  y: number;
  /** Timeline: Spur-ID */
  t?: string;
}

export interface Presence {
  name: string;
  color: string;
  /** Arbeitsbereich */
  ws: string;
  /** geöffnete Timeline */
  tl: string;
  sel: string[];
  frame: number;
  cur: CursorPos | null;
  /** Medien, deren Datei dieser Teilnehmer hat */
  have: string[];
  /** eigene Schriften dieses Teilnehmers („ZCU-…“ je Schnitt, „ZCF-…“ je Familie) */
  fonts?: string[];
}

export interface Transfer {
  name: string;
  pct: number;
  dir: 'in' | 'out';
  peer: string;
}

export type CollabStatus = 'off' | 'connecting' | 'waiting' | 'live';

interface CollabState {
  status: CollabStatus;
  link: string;
  /** eigene Sitzung gestartet (Gastgeber) */
  host: boolean;
  peers: Record<string, Presence>;
  transfers: Record<string, Transfer>;
  undo: { canUndo: boolean; canRedo: boolean; undoLabel?: string; redoLabel?: string };
  set: (p: Partial<CollabState>) => void;
}

export const useCollabStore = create<CollabState>((set) => ({
  status: 'off',
  link: '',
  host: false,
  peers: {},
  transfers: {},
  undo: { canUndo: false, canRedo: false },
  set: (p) => set(p),
}));

export const collab = () => useCollabStore.getState();

export const PEER_COLORS = ['#3e90f0', '#30a46c', '#f5a524', '#c467d8', '#12a594', '#e5484d', '#8e7cf8', '#ff8b3e'];

const NAME_KEY = 'zc.collab.name';
const COLOR_KEY = 'zc.collab.color';
export function myName(): string {
  return localStorage.getItem(NAME_KEY) || '';
}
export function setMyName(n: string) {
  localStorage.setItem(NAME_KEY, n.trim().slice(0, 32));
}
export function myColor(): string {
  let c = localStorage.getItem(COLOR_KEY);
  if (!c) {
    c = PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)];
    localStorage.setItem(COLOR_KEY, c);
  }
  return c;
}
export function setMyColor(c: string) {
  localStorage.setItem(COLOR_KEY, c);
}
