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
