import { rem } from '../scale';
/** Eigene, minimalistische Strich-Icons (16×16, currentColor) */
import type { CSSProperties } from 'react';

const P: Record<string, string> = {
  play: 'M5 3.5v9l7-4.5z',
  cloud: 'M4.6 12.5h7a2.9 2.9 0 0 0 .5-5.75A4.1 4.1 0 0 0 4.3 6 3.25 3.25 0 0 0 4.6 12.5z',
  target: 'M8 3a5 5 0 1 1 0 10A5 5 0 0 1 8 3zM8 1v3M8 12v3M1 8h3M12 8h3M8 7.2a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6z',
  users: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM1.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4M10.5 2.7a2.5 2.5 0 0 1 0 4.6M12 9.8c1.5.5 2.5 1.8 2.5 3.7',
  pause: 'M5 3.5v9M11 3.5v9',
  stop: 'M4 4h8v8H4z',
  popout: 'M9.5 2.5h4v4M13.5 2.5 8 8M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3',
  popin: 'M8 8h-4M8 8v-4M8 8 2.5 2.5M6.5 13.5h6a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1h-3',
  screen2: 'M1.5 3h8v6h-8zM5.5 9v2.5M3.5 11.5h4M10 5.5h4.5v6H8v-1M11.25 11.5v2M9.5 13.5h3.5',
  prev: 'M4 3.5v9M12 3.5v9L6 8z',
  next: 'M12 3.5v9M4 3.5v9L10 8z',
  stepBack: 'M11 4 6 8l5 4',
  stepFwd: 'M5 4l5 4-5 4',
  rewind: 'M8 4 3 8l5 4zM14 4 9 8l5 4z',
  forward: 'M8 4l5 4-5 4zM2 4l5 4-5 4z',
  loop: 'M3 8a4 4 0 0 1 4-4h5M10 2l2 2-2 2M13 8a4 4 0 0 1-4 4H4M6 14l-2-2 2-2',
  cursor: 'M4 2.5 12 8l-3.5.8L10.6 13l-1.6.8-2-4.2L4 12z',
  blade: 'M3 13 13 3M9.5 3.5l3 3M3 13l2.5-.5',
  trim: 'M5 3v10M11 3v10M5 8h6M3 6l2 2-2 2M13 6l-2 2 2 2',
  magnet: 'M4 3v5a4 4 0 0 0 8 0V3M4 3h2.5v5M12 3H9.5v5M4 5.5h2.5M9.5 5.5H12',
  link: 'M6.5 9.5l3-3M5 7.5 3.8 8.7a2.3 2.3 0 0 0 3.3 3.3L8.3 10.8M11 8.5l1.2-1.2a2.3 2.3 0 0 0-3.3-3.3L7.7 5.2',
  marker: 'M4 2.5h8v8L8 13.5 4 10.5z',
  undo: 'M5 5H10a3 3 0 0 1 0 6H6M5 5l2.5-2.5M5 5l2.5 2.5',
  redo: 'M11 5H6a3 3 0 0 0 0 6h4M11 5 8.5 2.5M11 5 8.5 7.5',
  save: 'M3 3h8l2 2v8H3zM5.5 3v3h5V3M5 13V9.5h6V13',
  gear: 'M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4',
  export: 'M8 2v8M5 5l3-3 3 3M3 10v3.5h10V10',
  import: 'M8 10V2M5 7l3 3 3-3M3 10v3.5h10V10',
  folder: 'M2 4h4l1.5 1.5H14v7.5H2z',
  folderOpen: 'M2 4h4l1.5 1.5H13V7M2 13l1.5-5.5H15L13.5 13z',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8',
  magic: 'M2.5 13.5l7-7M8.5 5.5l2 2M11 1.5v3M9.5 3h3M13.5 6v2M12.5 7h2',
  layers: 'M8 2l6 3-6 3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3',
  script: 'M2.5 4h11M2.5 7h5M10.5 7h3M2.5 10h11M2.5 13h6M8.5 5.5v3',
  copy: 'M6 6h7.5v7.5H6zM3.5 10V2.5H10',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  search: 'M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 10l3.5 3.5',
  grid: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
  list: 'M5 4h8M5 8h8M5 12h8M3 4h.01M3 8h.01M3 12h.01',
  film: 'M2.5 3h11v10h-11zM5 3v10M11 3v10M2.5 5.5H5M2.5 8H5M2.5 10.5H5M11 5.5h2.5M11 8h2.5M11 10.5h2.5',
  audio: 'M3 6v4M5.5 4v8M8 2.5v11M10.5 5v6M13 7v2',
  image: 'M2.5 3h11v10h-11zM2.5 11l3.5-3.5 3 3 2-2 2.5 2.5M10.5 6a1 1 0 1 0 0-.01',
  text: 'M3 4V3h10v1M8 3v10M6 13h4',
  fx: 'M3 13l2-10h4M4 8h4M9 7l4 6M13 7l-4 6',
  transition: 'M2 3h6v10H2zM8 3l6 0v10H8',
  star: 'M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1L2 6.3l4.2-.5z',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  eyeOff: 'M2 2l12 12M6.5 6.6A2 2 0 0 0 9.4 9.5M4.2 4.6C2.5 5.8 1.5 8 1.5 8S4 12.5 8 12.5c1.3 0 2.4-.4 3.4-1M7 3.6c.3 0 .7-.1 1-.1 4 0 6.5 4.5 6.5 4.5s-.6 1.1-1.7 2.3',
  lock: 'M4 7h8v6.5H4zM5.5 7V5a2.5 2.5 0 0 1 5 0v2',
  unlock: 'M4 7h8v6.5H4zM5.5 7V5a2.5 2.5 0 0 1 4.8-1',
  speaker: 'M2.5 6h2.5L8.5 3v10L5 10H2.5zM11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4',
  mute: 'M2.5 6h2.5L8.5 3v10L5 10H2.5zM11 6l3.5 4M14.5 6 11 10',
  fullscreen: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
  zoomIn: 'M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 10l3.5 3.5M5 7h4M7 5v4',
  zoomOut: 'M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 10l3.5 3.5M5 7h4',
  fit: 'M2 8h12M2 5.5V10.5M14 5.5v5M4.5 6 2.5 8l2 2M11.5 6l2 2-2 2',
  diamond: 'M8 2.5 13.5 8 8 13.5 2.5 8z',
  chevronDown: 'M4 6l4 4 4-4',
  chevronRight: 'M6 4l4 4-4 4',
  chevronLeft: 'M10 4 6 8l4 4',
  reset: 'M3 8a5 5 0 1 0 1.5-3.5M3 2.5V5h2.5',
  trash: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9',
  media: 'M2.5 3.5h11v9h-11zM6.5 6v4l3.5-2z',
  cut: 'M4.5 11.5a2 2 0 1 0 0 .01M11.5 11.5a2 2 0 1 0 0 .01M5.8 10 12 2.5M10.2 10 4 2.5',
  edit: 'M2 4h12M2 8h12M2 12h12M5 2.5v3M10 6.5v3M7 10.5v3',
  color: 'M8 2.5a5.5 5.5 0 1 0 0 11c1 0 1.5-.6 1.5-1.3 0-1-.9-1.2-.9-2s.6-1.2 1.4-1.2H12a1.5 1.5 0 0 0 1.5-1.5A5.5 5.5 0 0 0 8 2.5zM5 7.5h.01M6.5 5h.01M10 5h.01',
  mixer: 'M4 2.5v11M8 2.5v11M12 2.5v11M2.5 10h3M6.5 5h3M10.5 8h3',
  deliver: 'M2 5l6-3 6 3-6 3zM2 5v6l6 3 6-3V5M8 8v6',
  menu: 'M3 4h10M3 8h10M3 12h10',
  help: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM6.5 6.3a1.6 1.6 0 1 1 2.2 1.5c-.5.2-.7.6-.7 1.1v.4M8 11.3h.01',
  keyboard: 'M1.5 4h13v8h-13zM4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M4.5 9.5h7',
  solo: 'M10.5 5.5C10 4.5 9 4 8 4c-1.5 0-2.5.8-2.5 2 0 2.5 5 1.5 5 4 0 1.2-1 2-2.5 2-1 0-2-.5-2.5-1.5',
  wave: 'M1.5 8h2l1.5-4 2 8 2-10 2 9 1.5-3h2',
  warning: 'M8 2 14.5 13.5h-13zM8 6.5v3.5M8 12h.01',
  relink: 'M6.5 9.5l3-3M5 7.5 3.8 8.7a2.3 2.3 0 0 0 3.3 3.3L8.3 10.8M11 8.5l1.2-1.2a2.3 2.3 0 0 0-3.3-3.3L7.7 5.2M11.5 11.5l2 2M13.5 11.5l-2 2',
  shape: 'M2.5 9.5h5v4h-5zM11 2.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM9 13.5l2.5-4.5 2.5 4.5z',
  safe: 'M2 3h12v10H2zM4 5h8v6H4z',
  check: 'M3 8.5l3.2 3L13 4.5',
  compare: 'M8 2v12M2.5 3.5h11v9h-11zM4.5 6.5l-1.5 1.5 1.5 1.5M11.5 6.5l1.5 1.5-1.5 1.5',
  upload: 'M8 11V3M5 6l3-3 3 3M3 11v2.5h10V11',
  tag: 'M2.5 2.5h5.5l6 6-5.5 5.5-6-6zM5.5 5h.01',
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 14, style, className, fill }: { name: IconName; size?: number; style?: CSSProperties; className?: string; fill?: boolean }) {
  const filled = fill || name === 'play' || name === 'marker' || name === 'diamond';
  return (
    <svg
      width={rem(size)}
      height={rem(size)}
      viewBox="0 0 16 16"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.3}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      className={className}
      aria-hidden
    >
      <path d={P[name]} />
    </svg>
  );
}
