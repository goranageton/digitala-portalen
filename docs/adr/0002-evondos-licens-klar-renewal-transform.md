# ADR 0002: Automatisk omvandling vid licensstatus Klar (90526 & ÅÅ+Serienr)

- **Status:** Antagen
- **Datum:** 2026-12-09

## Kontext
När en Evondos-automat (artikel `83322` eller `87613`) licensförlängs efter 3 år i verksamhetssystemet registreras den om på ett nytt licensförlängnings-artikelnummer (`90526`), får ett nytt individnummer sammansatt av det 2-siffriga förlängningsåret + maskinens serienummer (t.ex. `26PP018995` år 2026 och `27PP018995` år 2027), och har inte längre ett separat serienummer.

## Beslut
1. **Omvandling vid `Licensstatus = Klar`:**
   - Gäller både artikel `83322` (Evondos E300) och `87613` (Evondos Anna).
   - **Artikel** ändras till `90526` med benämning **`Licensförlängning Evondos`**.
   - **Individ** ändras till `<ÅÅ><Serienr>` där `<ÅÅ>` är det 2-siffriga året då maskinen klarmarkerades (sparas i `tracking.klarYear` så det inte ändras vid framtida årsskiften).
   - **Serienr** töms (`""`), eftersom serienumret nu ingår i individnumret.
   - Om serienummer saknas på raden behålls ursprungligt individnummer och användaren varnas.
2. **Bevarade originalvärden & återställning:**
   - Ursprungligt individnummer, artikelnummer, benämning och serienummer sparas alltid oförändrade i importdatan.
   - Vid statusbyte tillbaka från `Klar` till `Planerad`, `Påbörjad` eller `Ej påbörjad` återställs originalvärdena automatiskt.
   - Sökning matchar både nya (`26PP018995`, `90526`) och gamla (`2195194`, `83322`, `PP018995`) värden, och raden visar diskret `f.d. <individ>` / `f.d. <artikel>`.
3. **Excel-export:**
   - En egen flik **`Klar (Förlängda)`** inkluderas i Excel-exporten med de nya värdena samt en spårningskolumn **`F.d. individnr`**.

## Konsekvenser
- Användaren kan direkt kopiera färdigt individnummer (`26PP018995`) och exportera en komplett omregistreringslista för verksamhetssystemet.
- Ångrar man en klarmarkering tappas ingen ursprunglig data.
