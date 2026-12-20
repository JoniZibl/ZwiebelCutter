/**
 * Datenschutz, Lizenzen und Impressum in einem Dialog. Die Texte beschreiben,
 * was ZwiebelCutter tatsächlich tut: alles läuft lokal, nur einzelne
 * Funktionen sprechen fremde Server an – und das steht hier offen.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useUiStore, ui } from '../../state/uiStore';
import { IMPRINT, imprintComplete, ISSUES_URL, SOURCE_URL } from '../../legal';
import { useT } from '../../i18n';

export type LegalTab = 'privacy' | 'licenses' | 'imprint';

type Section = { h: string; p: ReactNode[] };

const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="text-accenthi underline decoration-accent/40 underline-offset-2 hover:decoration-accenthi" href={href} target="_blank" rel="noopener">
    {children}
  </a>
);

const privacyDe: Section[] = [
  {
    h: 'Kurz gesagt',
    p: [
      'ZwiebelCutter arbeitet vollständig in deinem Browser. Deine Videos, Bilder, Töne und Projekte werden nicht hochgeladen – weder zu mir noch zu sonst jemandem. Einzige Ausnahme: Du schaltest selbst die Google-Drive-Synchronisierung ein, dann landen sie in deinem eigenen Google Drive. Es gibt keine eigenen Konten, keine Cookies, kein Tracking, keine Werbung und keine Statistik-Dienste.',
    ],
  },
  {
    h: 'Speicher auf deinem Gerät',
    p: [
      'Projekte, Einstellungen, Vorschaubilder und Medienkopien liegen im Speicher deines Browsers (localStorage, IndexedDB, Origin Private File System). Nur du kommst daran. Löschen kannst du sie in der App (Projekt löschen) oder über die Browser-Einstellungen („Website-Daten löschen“) – dann sind sie aber endgültig weg.',
    ],
  },
  {
    h: 'Aufruf der Seite (Hosting)',
    p: [
      <>
        Die Seite liegt bei GitHub Pages (GitHub, Inc., USA). Beim Aufruf verarbeitet GitHub technisch notwendige Daten wie IP-Adresse, Zeitpunkt und Browserkennung, um die Seite auszuliefern und vor Angriffen zu schützen. Details: <A href="https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement">Datenschutzerklärung von GitHub</A>. Danach funktioniert ZwiebelCutter auch offline.
      </>,
    ],
  },
  {
    h: 'KI-Funktionen (nur wenn du sie nutzt)',
    p: [
      'Für automatische Untertitel lädt der Browser beim ersten Mal ein Sprachmodell von huggingface.co (Hugging Face, Inc., USA), für „Hintergrund entfernen“ und Gesichtserkennung Modelle von storage.googleapis.com (Google LLC, USA). Diese Anbieter sehen dabei deine IP-Adresse wie bei jedem Download. Die Analyse selbst passiert ausschließlich auf deinem Gerät – deine Medien verlassen es nicht.',
    ],
  },
  {
    h: 'Live-Zusammenarbeit (nur wenn du eine Sitzung startest oder beitrittst)',
    p: [
      'Damit sich zwei Browser finden, tauschen sie verschlüsselte Verbindungsangebote über öffentliche Nostr-Relays aus; Server von Google und Cloudflare (STUN) helfen, die Netzwerkadresse zu ermitteln. Anschließend sind die Geräte direkt miteinander verbunden (WebRTC, verschlüsselt). Projekt und Medien gehen nur direkt zwischen den Teilnehmenden hin und her. Technisch bedingt sehen sich die Teilnehmenden gegenseitig ihre IP-Adressen; die Relays sehen IP-Adressen und einen zufälligen Raum-Code, aber keine Inhalte.',
    ],
  },
  {
    h: 'Google Drive (nur wenn du dich anmeldest)',
    p: [
      <>
        Mit „Mit Google anmelden“ meldest du dich direkt bei Google an (Google Ireland Limited bzw. Google LLC, USA). ZwiebelCutter erhält dabei nur einen etwa eine Stunde gültigen Zugangsschlüssel, der in deinem Browser bleibt – und zwar nur für Dateien, die ZwiebelCutter selbst in deinem Drive anlegt, nicht für den Rest. Projekte und, wenn eingeschaltet, Medien überträgt dein Browser direkt in den Ordner „ZwiebelCutter“ in deinem Google Drive; dafür gilt die <A href="https://policies.google.com/privacy?hl=de">Datenschutzerklärung von Google</A>. Ich selbst erhalte nichts davon. Nach dem Abmelden bleiben die Dateien in deinem Drive, bis du sie dort löschst. Den Zugriff entziehen kannst du jederzeit unter <A href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</A>.
      </>,
    ],
  },
  {
    h: 'Claude-Steuerung (nur wenn du sie einschaltest)',
    p: [
      'Die App verbindet sich dann ausschließlich mit dem Helfer auf deinem eigenen Rechner (127.0.0.1). Was Claude von deinem Projekt sieht (z. B. Transkript oder Vorschaubild), schickt dein Claude-Programm an Anthropic – dafür gelten die Datenschutzbestimmungen von Anthropic.',
    ],
  },
  {
    h: 'Fehler melden (nur wenn du es tust)',
    p: [
      '„Fehler melden“ öffnet eine vorausgefüllte Meldung auf GitHub. Abgeschickt wird sie nur, wenn du das dort selbst tust; sie ist dann öffentlich sichtbar. Enthalten sind dein Text und – wenn du das Häkchen setzt – technische Angaben (Version, Browser, Bildschirm, Grafikkarte, Codecs, Speicher, Projektgröße, letzte Fehlermeldungen), aber keine Dateinamen oder Inhalte. Es gelten die Datenschutzbestimmungen von GitHub.',
    ],
  },
  {
    h: 'Android-App',
    p: ['Die App ist dieselbe Webseite in einer Hülle und hält sich an dieselben Regeln. Exporte landen im Ordner Dokumente/ZwiebelCutter.'],
  },
  {
    h: 'Verantwortlich und deine Rechte',
    p: [
      <>
        Verantwortlich ist Jonathan Zibler{imprintComplete() ? ' (Kontakt siehe Impressum)' : ''}. Da ich selbst keine personenbezogenen Daten von dir erhalte oder speichere, gibt es bei mir nichts auszukunften oder zu löschen. Für die genannten Dienste wende dich an den jeweiligen Anbieter. Du hast außerdem das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren. Fragen gern über <A href={ISSUES_URL}>GitHub</A>.
      </>,
    ],
  },
];

const privacyEn: Section[] = [
  {
    h: 'In short',
    p: ['ZwiebelCutter runs entirely in your browser. Your videos, images, sounds and projects are never uploaded – not to me, not to anyone. The only exception: if you turn on Google Drive sync yourself, they go to your own Google Drive. No accounts of my own, no cookies, no tracking, no ads, no analytics.'],
  },
  {
    h: 'Storage on your device',
    p: ['Projects, settings, thumbnails and media copies live in your browser storage (localStorage, IndexedDB, Origin Private File System). Only you can access them. Delete them in the app or via your browser settings (“clear site data”) – that is permanent.'],
  },
  {
    h: 'Visiting the site (hosting)',
    p: [
      <>
        The site is hosted on GitHub Pages (GitHub, Inc., USA), which processes technically necessary data such as IP address, time and user agent to deliver the site and protect it. See the <A href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub privacy statement</A>. Afterwards ZwiebelCutter also works offline.
      </>,
    ],
  },
  {
    h: 'AI features (only when you use them)',
    p: ['Auto subtitles download a speech model from huggingface.co (Hugging Face, Inc., USA) on first use; background removal and face detection download models from storage.googleapis.com (Google LLC, USA). These providers see your IP address like with any download. The analysis itself runs only on your device – your media never leaves it.'],
  },
  {
    h: 'Live collaboration (only when you start or join a session)',
    p: ['To find each other, browsers exchange encrypted connection offers via public Nostr relays; STUN servers by Google and Cloudflare help determine network addresses. Then the devices connect directly (WebRTC, encrypted). Project and media only travel between participants. Participants necessarily see each other’s IP addresses; relays see IP addresses and a random room code, but no content.'],
  },
  {
    h: 'Google Drive (only when you sign in)',
    p: [
      <>
        “Sign in with Google” signs you in directly with Google (Google Ireland Limited / Google LLC, USA). ZwiebelCutter only receives an access key valid for about an hour, which stays in your browser – and only for files ZwiebelCutter itself creates in your Drive, not the rest. Your browser transfers projects and, if enabled, media directly to the “ZwiebelCutter” folder in your Google Drive; the <A href="https://policies.google.com/privacy">Google privacy policy</A> applies. I receive none of it. After signing out, the files stay in your Drive until you delete them there. You can revoke access any time at <A href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</A>.
      </>,
    ],
  },
  {
    h: 'Claude control (only when you turn it on)',
    p: ['The app then connects only to the helper on your own computer (127.0.0.1). Whatever Claude sees of your project (e.g. transcript or preview image) is sent to Anthropic by your Claude app – Anthropic’s privacy policy applies.'],
  },
  {
    h: 'Reporting problems (only when you do it)',
    p: [
      '“Report a problem” opens a pre-filled report on GitHub. It is only submitted if you do so there yourself, and it is then publicly visible. It contains your text and – if you tick the box – technical details (version, browser, screen, graphics card, codecs, storage, project size, recent error messages), but no file names or contents. GitHub’s privacy policy applies.',
    ],
  },
  {
    h: 'Responsible person and your rights',
    p: [
      <>
        Responsible: Jonathan Zibler. As I receive or store no personal data about you, there is nothing to disclose or delete on my side. For the services above, contact the respective provider. You may also lodge a complaint with a data protection authority. Questions welcome on <A href={ISSUES_URL}>GitHub</A>.
      </>,
    ],
  },
];

function Sections({ list }: { list: Section[] }) {
  return (
    <div className="flex flex-col gap-4 leading-relaxed">
      {list.map((s) => (
        <section key={s.h}>
          <h3 className="zc-display mb-1 text-[1.05rem] font-bold text-fg">{s.h}</h3>
          {s.p.map((p, i) => (
            <p key={i} className="text-fg2">
              {p}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}

function Licenses() {
  const t = useT();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`${import.meta.env.BASE_URL}licenses.txt`)
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((s) => live && setText(s))
      .catch(() => live && setText(''));
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="flex flex-col gap-3">
      <p className="leading-relaxed text-fg2">
        {t('legal.licIntro')} <A href={SOURCE_URL}>{t('legal.source')}</A>
      </p>
      <pre data-testid="licenses-text" className="zc-well max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-xl p-3 font-mono text-[0.72rem] leading-snug text-fg2">
        {text === null ? '…' : text || t('legal.licMissing')}
      </pre>
    </div>
  );
}

function Imprint() {
  const t = useT();
  if (!imprintComplete())
    return (
      <p className="leading-relaxed text-fg2" data-testid="imprint-missing">
        {t('legal.imprintMissing')} <A href={ISSUES_URL}>GitHub</A>
      </p>
    );
  return (
    <div className="flex flex-col gap-3 leading-relaxed text-fg2" data-testid="imprint">
      <p className="text-fg3">{t('legal.imprintLaw')}</p>
      <p>
        <span className="font-semibold text-fg">{IMPRINT.name}</span>
        <br />
        {IMPRINT.street}
        <br />
        {IMPRINT.city}
        <br />
        {IMPRINT.country}
      </p>
      <p>
        {t('legal.contact')}: <A href={`mailto:${IMPRINT.email}`}>{IMPRINT.email}</A>
        {IMPRINT.phone && (
          <>
            <br />
            {t('legal.phone')}: {IMPRINT.phone}
          </>
        )}
      </p>
      <p className="text-fg3">{t('legal.imprintNote')}</p>
    </div>
  );
}

export function LegalBody() {
  const t = useT();
  const tab = useUiStore((s) => s.legalTab);
  const lang = useUiStore((s) => s.lang);
  const tabs: [LegalTab, string][] = [
    ['privacy', t('legal.privacy')],
    ['licenses', t('legal.licenses')],
    ['imprint', t('legal.imprint')],
  ];
  return (
    <div>
      <div className="mb-4 flex gap-1 rounded-full bg-bg1/60 p-1">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            data-testid={`legal-tab-${k}`}
            className={`zc-display h-8 flex-1 rounded-full text-[0.92rem] font-semibold ${tab === k ? 'zc-raised text-fg' : 'text-fg3 hover:text-fg'}`}
            onClick={() => ui().set({ legalTab: k })}
          >
            {l}
          </button>
        ))}
      </div>
      {tab === 'privacy' && <Sections list={lang === 'en' ? privacyEn : privacyDe} />}
      {tab === 'licenses' && <Licenses />}
      {tab === 'imprint' && <Imprint />}
    </div>
  );
}

/** Öffnet den Dialog auf einem bestimmten Reiter */
export const openLegal = (tab: LegalTab) => ui().set({ dialog: 'legal', legalTab: tab });
