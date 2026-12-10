# ADR 0003: Google Stitch-inspirerad gränssnittsredesign i mörkt tema

- **Status:** Antagen (testas i drift – enkelt att backa via git vid behov)
- **Datum:** 2026-12-10

## Kontext
Portalen hade vuxit till 10 huvudflikar i en trång toppmeny plus en separat högerkolumn (*Mina genvägar*), vilket begränsade horisontellt utrymme för datatäta tabeller (Rekond, Garanti, Evondos Licens, Antal rekondade). Användaren delade en Google Stitch-redesign och önskade testa den över hela portalen med **bibehållet mörkt tema** samt **Digitala Hjälpmedel / Goran Ageton + profilbild**.

## Beslut
1. **Hopfällbar vänstermeny + fullbredds arbetsyta (`index.html`, `ui/stitch-theme.css`):**
   - Ersätter den tidigare toppfliksraden och högerpanelen med en `264px` hopfällbar vänstermeny (`#portal-sidebar`) som på mobil/surfplatta öppnas som sidodraglåda.
   - Visar **Digitala Hjälpmedel / Goran Ageton** med `profile.jpg` högst upp i sidomenyn.
   - Grupperar de 10 vyerna i *Översikt & Stöd*, *Drift & Lager*, *Verktyg* samt *Mina genvägar* (med bibehållen anpassningsfunktion).
   - Samlar *Backup*, *Importera*, *Accentfärg*, *Tema (Mörkt/Ljust)* och *Lås* i sidomenyns fot.
2. **Stitch-designsystem i mörkt tema + valbar accent (`ui/stitch-theme.css`):**
   - Mörkt tema är standard (`#0d1117` bas, `#121720` sidomeny/tabellhuvuden, `#161d27` ytor, `#253041` skarpa `1px`-ramar, noll tunga skuggor).
   - Ljust läge (☀️) använder Google Stitchs nordiska varma stenton (`#f9faf2`).
   - Typografi: **Manrope** (rubriker/nav), **Open Sans** (brödtext/tabeller) och **Spline Sans Mono** (individnr, serienr, artikelnr, URL:er med `tabular-nums`).
   - Enkel 1-klicksväxel mellan **Skogsgrön (Stitch)** (standard) och **Indigo (tidigare accent)** sparad i `localStorage`.
3. **Länkar-fliken med Tabell- och Kortvy:**
   - Stödjer både Stitchs rena tabellvy (standard) och den klassiska kortvyn, båda med dra-och-släpp-sortering och `localStorage`-minne.
4. **100 % bevarad funktionalitet:**
   - All befintlig domänlogik (RMA-ordning, skannerfokus, Evondos Licens `90526` + `Exportera/Importera klara`, Reservdelar, Lagerkontroll, Konvertera, Backup/Supabase och Spel) behålls oförändrad.

## Konsekvenser
- Betydligt bredare och lugnare tabellarbetsytor på alla 10 flikar.
- Enkelt att återställa hela designändringen till commit `6766540` om användaren föredrar föregående gränssnitt.
