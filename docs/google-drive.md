# Google-Drive-Synchronisierung einrichten (einmalig, kostenlos)

Damit sich Nutzer mit Google anmelden können, braucht die Seite eine **OAuth-Client-ID** von Google. Die ID ist öffentlich (sie steht später im Quelltext der Seite) und kein Geheimnis. Ein Client-Secret wird **nicht** gebraucht und darf auch nicht in die App.

Dauer: etwa 10 Minuten. Kosten: keine.

## 1. Google-Cloud-Projekt anlegen

1. <https://console.cloud.google.com/> öffnen und mit deinem Google-Konto anmelden.
2. Oben links auf die Projektauswahl → **Neues Projekt** → Name z. B. `ZwiebelCutter` → **Erstellen**.

## 2. Google Drive API einschalten

1. Menü → **APIs und Dienste → Bibliothek**.
2. Nach **Google Drive API** suchen → **Aktivieren**.

## 3. Zustimmungsbildschirm (OAuth consent screen)

1. Menü → **APIs und Dienste → OAuth-Zustimmungsbildschirm** (heißt teils „Google Auth Platform → Branding“).
2. Nutzertyp **Extern**.
3. App-Name `ZwiebelCutter`, Support-E-Mail und Kontakt-E-Mail eintragen.
4. Startseite: `https://jonizibl.github.io/ZwiebelCutter/`. Datenschutzerklärung: dieselbe Adresse (die Datenschutzerklärung ist in der App unten auf dem Startbildschirm).
5. **Bereiche (Scopes)** → **Bereich hinzufügen** → `https://www.googleapis.com/auth/drive.file` („Dateien in Google Drive, die mit dieser App verwendet werden“). Das ist ein *nicht sensibler* Bereich. Google verlangt dafür **keine** aufwendige Prüfung.
6. Unter **Zielgruppe / Testnutzer**: Solange die App im Modus „Test“ ist, können sich nur eingetragene Testnutzer anmelden (höchstens 100). Trag dich selbst ein. Für alle freigeben: **App veröffentlichen** („In Produktion“). Wegen des nicht sensiblen Bereichs geht das ohne Überprüfung. Google zeigt dann eventuell kurz den Hinweis „Google hat diese App nicht überprüft“, bis die Markenprüfung (Name/Logo) durch ist.

## 4. Client-ID erstellen

1. Menü → **APIs und Dienste → Anmeldedaten** → **Anmeldedaten erstellen → OAuth-Client-ID**.
2. Anwendungstyp: **Webanwendung**, Name z. B. `ZwiebelCutter Web`.
3. **Autorisierte JavaScript-Quellen:**
   - `https://jonizibl.github.io`
   - `http://localhost:5173` (nur für die Entwicklung)
4. **Autorisierte Weiterleitungs-URIs:**
   - `https://jonizibl.github.io/ZwiebelCutter/oauth.html`
   - `http://localhost:5173/oauth.html` (nur für die Entwicklung)
5. **Erstellen**. Kopiere die **Client-ID** (endet auf `.apps.googleusercontent.com`). Das Client-Secret brauchst du nicht.

## 5. Client-ID in die Seite bringen

**Auf GitHub (für jonizibl.github.io):**

1. Repository → **Settings → Secrets and variables → Actions → Variables** → **New repository variable**.
2. Name `GOOGLE_CLIENT_ID`, Wert: die Client-ID.
3. Unter **Actions** den Ablauf „Webseite (GitHub Pages)“ neu starten (oder einfach den nächsten Push abwarten).

**Lokal (Entwicklung):** Datei `.env.local` im Projektordner mit

```
VITE_GOOGLE_CLIENT_ID=123456789-abc.apps.googleusercontent.com
```

**Ohne Neubauen ausprobieren:** In ZwiebelCutter → Google Drive → „Eigene Google-Client-ID“ die ID eintragen. Sie gilt dann nur in diesem Browser.

## Wie es technisch funktioniert

- Anmeldung über Googles eigene Anmeldeseite im Popup (OAuth 2.0 für Browser-Apps). ZwiebelCutter bekommt nur einen etwa eine Stunde gültigen Zugangsschlüssel. Er wird im Browser gespeichert (localStorage), damit er Tabs und Neustarts übersteht, und kurz vor dem Ablauf beim nächsten Klick still erneuert (`prompt=none`: Googles Fenster schließt sich sofort, solange die Zustimmung besteht). Scheitert das, reicht ein Klick auf „Erneut verbinden“. Es gibt keinen Server und kein Client-Secret – deshalb gibt es auch keinen dauerhaften Zugang (Refresh-Token).
- Berechtigung nur `drive.file`: Die App sieht ausschließlich Dateien, die sie selbst angelegt hat.
- In Drive entsteht ein Ordner **ZwiebelCutter** mit je Projekt einer Datei `Name.zcproj` und je Medium einer Datei.
- Ob ein Projekt hoch- oder heruntergeladen wird, entscheidet ein Fingerabdruck des Projektinhalts, nicht die Uhrzeit. Ändern zwei Geräte dasselbe Projekt gleichzeitig, bleiben beide Fassungen erhalten („… (Drive-Fassung)“).
- Gelöschte Projekte landen im Drive-Papierkorb und sind dort 30 Tage wiederherstellbar.

## Grenzen

- Die **Android-App** kann sich nicht anmelden, weil Google Anmeldungen in eingebetteten Browsern blockiert. Im Handy-Browser (Chrome) funktioniert es.
- Im **Claude-Artefakt-Fenster** geht es nicht. Popups und fremde Seiten sind dort gesperrt.
- Große Videos brauchen beim Hochladen Zeit. Unterbrochene Uploads beginnen beim nächsten Abgleich für diese Datei von vorn.
- Arbeiten zwei Geräte gleichzeitig am selben Projekt, wird nicht zusammengeführt. Es entsteht eine zweite Fassung. Für echtes gemeinsames Arbeiten gibt es die Live-Zusammenarbeit.
