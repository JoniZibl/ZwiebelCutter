/**
 * Markenzeichen: eine aufgeschnittene rote Zwiebel. Die beiden Hälften
 * zeigen ihre Ringe – das Motiv, das sich durch die ganze Oberfläche zieht.
 */
export function BrandMark({ size = 26, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="-52 -66 104 122" width={size} height={size} className={className} aria-hidden>
      <g transform="translate(-4 0) rotate(-5 0 50)">
        <path d="M0 -38C-6 -28-46-10-46 18c0 22 20 34 46 34Z" fill="#a8417f" />
        <path d="M0-24c-5 7-32 19-32 41 0 15 14 26 32 26" fill="none" stroke="#e59bc4" strokeWidth="4" />
        <path d="M0-8c-4 5-18 13-18 27 0 9 8 17 18 17" fill="none" stroke="#e59bc4" strokeWidth="4" />
        <path d="M0-38c2-8-2-16-6-22" fill="none" stroke="#7fc08f" strokeWidth="6" strokeLinecap="round" />
      </g>
      <g transform="translate(4 0) rotate(5 0 50)">
        <path d="M0 -38C6 -28 46-10 46 18c0 22-20 34-46 34Z" fill="#8a3164" />
        <path d="M0-24c5 7 32 19 32 41 0 15-14 26-32 26" fill="none" stroke="#c97aa8" strokeWidth="4" />
        <path d="M0-8c4 5 18 13 18 27 0 9-8 17-18 17" fill="none" stroke="#c97aa8" strokeWidth="4" />
        <path d="M0-38c3-10 8-16 12-20" fill="none" stroke="#7fc08f" strokeWidth="6" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`zc-display font-[760] tracking-[-0.035em] ${className}`}>ZwiebelCutter</span>;
}

/**
 * Der Querschnitt als Bild für leere Flächen: Ringe, die sanft atmen.
 * Rein dekorativ.
 */
export function OnionRings({ size = 140, className = '' }: { size?: number; className?: string }) {
  const rings = [1, 0.8, 0.61, 0.43, 0.26];
  return (
    <svg viewBox="-60 -60 120 120" width={size} height={size} className={className} aria-hidden>
      <defs>
        <radialGradient id="zc-core" r="0.6">
          <stop offset="0" stopColor="#fbe6ef" />
          <stop offset="0.55" stopColor="#d66b9f" />
          <stop offset="1" stopColor="#7d2a5c" />
        </radialGradient>
      </defs>
      <g style={{ animation: 'zc-breathe 5.5s ease-in-out infinite', transformOrigin: '0 0' }}>
        <ellipse rx="56" ry="52" fill="url(#zc-core)" opacity="0.16" />
        {rings.map((r, i) => (
          <ellipse key={i} rx={54 * r} ry={50 * r} cy={(1 - r) * 4} fill="none" stroke="#e59bc4" strokeOpacity={0.18 + i * 0.12} strokeWidth={1.6} />
        ))}
        <ellipse rx="6" ry="5.5" cy="3.6" fill="#fbe6ef" opacity="0.85" />
      </g>
    </svg>
  );
}

/**
 * Fortschritt als Zwiebel: Schicht für Schicht wächst sie von innen nach außen.
 * Jeder Ring füllt sich als Bogen, sobald der Fortschritt ihn erreicht.
 */
export function OnionProgress({ p, size = 64, className = '' }: { p: number; size?: number; className?: string }) {
  const rings = [0.26, 0.43, 0.61, 0.8, 1];
  const n = rings.length;
  return (
    <svg viewBox="-60 -60 120 120" width={size} height={size} className={className} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}>
      {rings.map((r, i) => {
        const f = Math.max(0, Math.min(1, p * n - i));
        return (
          <g key={i} transform={`translate(0 ${(1 - r) * 4}) rotate(-90)`}>
            <ellipse rx={50 * r} ry={54 * r} fill="none" stroke="#e59bc4" strokeOpacity={0.14} strokeWidth={5} />
            {f > 0 && (
              <ellipse
                rx={50 * r}
                ry={54 * r}
                fill="none"
                stroke={f >= 1 ? '#ff9dcb' : '#d0437f'}
                strokeWidth={5}
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${f * 100} 100`}
                style={{ transition: 'stroke-dasharray .3s linear' }}
              />
            )}
          </g>
        );
      })}
      <ellipse rx="6" ry="5.5" cy="3.6" fill="#fbe6ef" opacity={0.4 + 0.6 * p} />
    </svg>
  );
}

const WAVE = 'M0 170 C 150 110, 450 110, 600 170 S 1050 230, 1200 170 S 1650 110, 1800 170 S 2250 230, 2400 170 V 300 H 0 Z';
const WAVE_LINE = 'M0 170 C 150 110, 450 110, 600 170 S 1050 230, 1200 170 S 1650 110, 1800 170 S 2250 230, 2400 170';

/**
 * Aurora: weiche Farbwolken und zwei langsame Wellen. Füllt den Elternbereich
 * (der `relative` sein muss). `still` hält die Bewegung an (z. B. während man schneidet).
 */
export function Aurora({ still = false, className = '' }: { still?: boolean; className?: string }) {
  return (
    <div className={`zc-aurora ${still ? 'zc-still' : ''} ${className}`} aria-hidden>
      <i />
      <i />
      <i />
      {[0, 1].map((k) => (
        <svg key={k} viewBox="0 0 2400 300" preserveAspectRatio="none">
          <defs>
            <linearGradient id={`zc-wave-${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={k ? 'rgb(150 70 170)' : 'rgb(var(--zc-glow))'} stopOpacity={k ? 0.12 : 0.15} />
              <stop offset="1" stopColor="rgb(var(--zc-glow))" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={WAVE} fill={`url(#zc-wave-${k})`} transform={k ? 'translate(0 25)' : undefined} />
          <path d={WAVE_LINE} fill="none" stroke="rgb(var(--zc-skin-hi))" strokeOpacity={k ? 0.05 : 0.09} strokeWidth="1.5" vectorEffect="non-scaling-stroke" transform={k ? 'translate(0 25)' : undefined} />
        </svg>
      ))}
    </div>
  );
}
