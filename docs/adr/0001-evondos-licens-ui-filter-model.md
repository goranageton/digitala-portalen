# ADR 0001: Förenklad 3-lagersvy och krockfria filter i Evondos Licens

- **Status:** Antagen
- **Datum:** 2026-12-09

## Kontext
I första versionen av *Evondos Licens* fanns dubbla navigationsrader (6 KPI-kort + 6 flikar med nästan identiska namn) samt en alltid-utfälld 18-månaderspanel ovanför tabellen. Dessutom kunde vyer och delfilter krocka i tysthet (t.ex. fliken *Snart dags* kombinerat med en passerad månad `2026-11` och status *Planerad*), vilket gav 0 rader trots att siffrorna i gränssnittet visade aktiva maskiner.

## Beslut
1. **Endast en vy-rad (Lager 1):** 7 klickbara översiktskort ersätter den dubbla flikraden helt: *Passerat 3 år*, *Snart dags*, *Pågår / Planerad*, *Klar*, *Skrotningskoder*, *Avvikelser* och *Alla maskiner*.
2. **Krockfri filterlogik (Lager 2):**
   - Klick på ett huvudkort rensar automatiskt krockande månads- och licensstatusfilter så kortets siffra alltid motsvarar vad som visas direkt.
   - Val av specifik 3-årsmånad (via dropdown eller den fällbara månadsprognosen) växlar automatiskt till *Alla maskiner* så månaden aldrig krockar med *Snart dags* eller *Passerat 3 år*.
   - Val av Licensstatus i dropdown växlar automatiskt till *Alla maskiner* om aktuell vy utesluter den valda statusen (t.ex. `Klar` på *Snart dags*).
   - När minst ett filter är aktivt visas en tydlig **Aktiva filter**-rad med avtagbara brickor samt knappen **Rensa alla filter** (även vid tom tabell).
3. **Fällbar Månadsprognos + Månads-dropdown:** Månadsprognosen är hopfälld som standard för att hålla tabellen direkt i fokus, medan en *3-årsmånad*-dropdown alltid finns tillgänglig i filterraden.

## Konsekvenser
- Arbetsytan ovanför tabellen minskar kraftigt och blir lätt att läsa uppifrån och ner.
- Användaren kan aldrig råka hamna i ett oförklarligt "0 rader"-läge på grund av osynliga filterkrockar.
