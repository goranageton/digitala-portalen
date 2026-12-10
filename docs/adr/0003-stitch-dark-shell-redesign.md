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
   - Samlar *Backup*, *Importera*, *Accentfärg*, *Tema (Mörkt/Ljust)* och *Lås* i sidomenyns fot.
2. **Stitch-designsystem i mörkt tema + valbar accent (`ui/stitch-theme.css`):**
   - Mörkt tema är standard (`#0d1117` bas, `#121720` sidomeny/tabellhuvuden, `#161d27` ytor, `#253041` skarpa `1px`-ramar, noll tunga skuggor).
   - Ljust läge (☀️) använder Google Stitchs nordiska varma stenton (`#f9faf2`).
   - Typografi: **Manrope** (rubriker/nav), **Open Sans** (brödtext/tabeller) och **Spline Sans Mono** (individnr, serienr, artikelnr, URL:er med `tabular-nums`).
   - Enkel 1-klicksväxel mellan **Skogsgrön (Stitch)** (standard) och **Indigo (tidigare accent)** sparad i `localStorage`.
3. **Enhetlig Tabell- och Kortvy på alla tre flikar under *Översikt & Stöd*:**
   - **Länkar**, **Lathundar & Guider** och **Anteckningar & Larm** har samma raka verktygsrad med sök, filter, **`Tabell | Kort`**-växel (Tabell som standard, sparas i `localStorage`) och primärknapp.
   - Alla bilagor (PDF/Word/Excel/Bilder), stor läsvy, larmstatus, ljudtest och dra-och-släpp fungerar 100 % i båda visningslägena.
4. **100 % bevarad funktionalitet:**
   - All befintlig domänlogik (RMA-ordning, skannerfokus, Evondos Licens `90526` + `Exportera/Importera klara`, Reservdelar, Lagerkontroll, Konvertera, Backup/Supabase och Spel) behålls oförändrad.

## Konsekvenser
- Betydligt bredare och lugnare tabellarbetsytor på alla 10 flikar.
- Enkelt att återställa hela designändringen till commit `6766540` om användaren föredrar föregående gränssnitt.
