# ADR 0003: Google Stitch-inspirerad gränssnittsredesign i mörkt tema

- **Status:** Antagen (testas i drift – enkelt att backa via git vid behov)
- **Datum:** 2026-12-10

## Kontext
Portalen hade vuxit till 10 huvudflikar i en trång toppmeny plus en separat högerkolumn (*Mina genvägar*), vilket begränsade horisontellt utrymme för datatäta tabeller (Rekond, Garanti, Evondos Licens, Antal rekondade). Användaren delade en Google Stitch-redesign och önskade testa den över hela portalen med **bibehållet mörkt tema** samt **Digitala Hjälpmedel / Goran Ageton + profilbild**.

## Beslut
1. **Hopfällbar vänstermeny + fullbredds arbetsyta (`index.html`, `ui/stitch-theme.css`):**
   - Ersätter den tidigare toppfliksraden och högerpanelen med en `276px` hopfällbar vänstermeny (`#portal-sidebar`) som på mobil/surfplatta öppnas som sidodraglåda.
   - Visar **Digitala Hjälpmedel / Goran Ageton** med `profile.jpg` i tydlig `80×80px`-ram (+75 % större bild med bibehållen `14px`/`12px`-textstorlek) högst upp i sidomenyn.
   - Grupperar de 10 vyerna i *Översikt & Stöd*, *Drift & Lager*, *Verktyg* samt *Mina genvägar* (med bibehållen anpassningsfunktion).
   - Samlar *Backup*, *Importera*, *Accentfärg*, *Tema (Antigravity Svart / Mörkt Skiffer / Ljust)* och *Lås* i sidomenyns fot.
2. **Antigravity Svart + Stitch-designsystem (`ui/stitch-theme.css`, `lagerkontroll/lagerkontroll.css`):**
   - **Antigravity Svart** (`data-theme="antigravity"`) är nytt standardtema — ren obsidian-palett matchad mot Antigravity (`#070708` arbetsyta, `#111114` sidomeny/sidhuvud/tabellhuvuden, `#151519` kortytor, `#1f1f24` hover/aktiv piller, `#27272c`/`#36363b` skarpa `1px`-ramar, `#f4f4f6`/`#a1a1aa` neutral zinc-text).
   - 3-läges temaväxlare i sidofoten växlar i cykeln **Antigravity Svart → Mörkt (Skiffer `#0d1117`) → Ljust (Stitch `#f9faf2`)** och sparas i `localStorage` (`dh_theme`).
   - Typografi: **Manrope** (rubriker/nav), **Open Sans** (brödtext/tabeller) och **Spline Sans Mono** (individnr, serienr, artikelnr, URL:er med `tabular-nums`).
   - 3-läges accentväxlare (liten färgpunkt i sidofoten) växlar mellan **Antigravity Ren (Monokrom)** (standard: diskret `#1f1f24`-piller i meny/tabell-kortväxel och skarp ljus CTA-knapp `#e4e4e7` med svart text `#09090b`), **Skogsgrön (Stitch)** och **Indigo**, sparat i `localStorage` (`dh_stitch_accent`).
3. **Enhetlig Tabell- och Kortvy på alla tre flikar under *Översikt & Stöd*:**
   - **Länkar**, **Lathundar & Guider** och **Anteckningar & Larm** har samma raka verktygsrad med sök, filter, **`Tabell | Kort`**-växel (Tabell som standard, sparas i `localStorage`) och primärknapp.
   - Alla bilagor (PDF/Word/Excel/Bilder), stor läsvy, larmstatus, ljudtest och dra-och-släpp fungerar 100 % i båda visningslägena.
4. **100 % bevarad funktionalitet:**
   - All befintlig domänlogik (RMA-ordning, skannerfokus, Evondos Licens `90526` + `Exportera/Importera klara`, Reservdelar, Lagerkontroll, Konvertera, Backup/Supabase och Spel) behålls oförändrad.

## Konsekvenser
- Betydligt bredare och lugnare tabellarbetsytor på alla 10 flikar.
- Enkelt att återställa hela designändringen till commit `6766540` om användaren föredrar föregående gränssnitt.
