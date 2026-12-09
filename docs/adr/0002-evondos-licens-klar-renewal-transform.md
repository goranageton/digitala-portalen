# ADR 0002: Automatisk omvandling vid licensstatus Klar (90526 & ÅÅ+Serienr)

- **Status:** Antagen
- **Datum:** 2026-12-09

## Kontext
När en Evondos-automat (artikel `83322` eller `87613`) licensförlängs efter 3 år i verksamhetssystemet registreras den om på ett nytt licensförlängnings-artikelnummer (`90526`), får ett nytt individnummer sammansatt av det 2-siffriga förlängningsåret + maskinens serienummer (t.ex. `26PP018995` år 2026 och `27PP018995` år 2027), och har inte längre ett separat serienummer.

## Beslut
1. **Två tydliga Klar-val i radens Licensstatus-meny:**
   - **`Klar (90526 + nytt ID)`:** Gäller både artikel `83322` (Evondos E300) och `87613` (Evondos Anna). Ändrar **Artikel** till `90526` (`Licensförlängning Evondos`), **Individ** till `<ÅÅ><Serienr>` (låst 2-siffrigt klarmarkeringsår i `tracking.klarYear`) och tömmer **Serienr**. Om serienummer saknas behålls ursprungligt individnummer och användaren varnas.
   - **`Klar (behåll ID)`:** Markerar maskinen som `Klar` medan `Individ`, `Artikel` och `Serienr` förblir helt oförändrade.
2. **Bevarade originalvärden & återställning:**
   - Ursprungligt individnummer, artikelnummer, benämning och serienummer sparas alltid oförändrade i importdatan.
   - Vid statusbyte från `Klar (90526 + nytt ID)` till `Klar (behåll ID)`, `Planerad`, `Påbörjad` eller `Ej påbörjad` återställs originalvärdena automatiskt.
   - Sökning matchar både nya (`26PP018995`, `90526`) och gamla (`2195194`, `83322`, `PP018995`) värden, och raden visar diskret `f.d. <individ>` / `f.d. <artikel>`.
3. **Separat export & återimport av enbart klarmarkerade rader:**
   - Knappen **`Exportera klara (X)`** exporterar enbart de klarmarkerade raderna till en egen Excel-fil (`Evondos_Klara_YYYY-MM-DD.xlsx`) med både `Klar (90526 + nytt ID)` och `Klar (behåll ID)` samt spårningskolumnen **`F.d. individnr`**.
   - Knappen **`Importera klara`** läser in den exporterade Excel-filen (före eller efter en ny Crystal-import) och matchar automatiskt in varje rad via `F.d. individnr`, `Serienr` och eventuellt nytt individnummer (utan att dubbel-prefixa om nya Crystal-filen redan har `26PP...` / `90526`).
   - Även den fullständiga Excel-exporten (**Exportera alla**) inkluderar fliken **`Klar (Förlängda)`**.

## Konsekvenser
- Användaren kan direkt kopiera färdigt individnummer (`26PP018995`) och exportera en komplett omregistreringslista för verksamhetssystemet.
- Ångrar man en klarmarkering tappas ingen ursprunglig data.
