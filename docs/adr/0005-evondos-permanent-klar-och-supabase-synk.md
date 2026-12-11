# ADR 0005: Permanenta Klar-kort, 100 % dubblettskydd och Supabase-synk för Evondos Licens

- **Status:** Antagen
- **Datum:** 2026-12-11

## Kontext
Användaren vill att rader i korten **`Klar`** (`90526`) och **`Klar (behåll ID) Lager 87`** aldrig ska försvinna när man klickar på papperskorgen (*Rensa*) eller laddar in en ny Crystal-fil, att samma maskin **aldrig** ska kunna finnas dubbelt efter ny import, samt att den permanenta Klar-listan och statusarna ska molnsynkas via Supabase.

## Beslut
1. **Papperskorgen bevarar alltid `Klar` och `Klar (behåll ID) Lager 87`:**
   - `clearImport()` rensar endast icke-klarmarkerade rader (*Passerat 3 år*, *Snart dags*, *Uthyrd*, *På lager*). Alla rader i `Klar` och `Klar (behåll ID) Lager 87` stannar kvar i `state.records`.
   - Enda sättet att ta bort en enskild rad ur Klar-korten är att manuellt ändra radens `Licensstatus` (t.ex. till `Radera` eller `Ej påbörjad`).
2. **100 % dubblettfri sammanslagning vid varje ny Crystal-import (`mergeAndDeduplicateRecords`):**
   - Nya rader från Crystal-filen slås ihop med befintliga permanenta Klar-rader i tre steg:
     1. Samla alla `90526`-serienummer från både nya och sparade rader (direkt `Serienr` + strikt `^(\d{2})(.+)$` på `Individ`).
     2. Rensa bort alla äldre icke-`90526`-rader vars serienummer finns bland `90526`-serienumren.
     3. Deduplicera återstående rader enbart på normaliserat `Individ` (kasta aldrig bort två olika `Individ` i Crystal bara för att de delar `Serienr` eller platshållare som `-`/`0`). Nya Crystal-raden uppdaterar maskinens data medan befintlig `tracking`-status bevaras; sparade Klar-rader som saknas i nya filen bevaras oförändrade.
3. **Molnsynk via befintlig `inventory_state`-tabell i Supabase:**
   - Endast de permanenta `klarRecords` (samt `tracking` och `leadDays`) synkas som `state.inventory.evondosLicens` i `inventory_state.payload` (inte hela 1 800-raders Crystal-filen), vilket håller synken blixtsnabb och kräver ingen ny databastabell.
   - Vid inläsning eller realtidsuppdatering från Supabase slås molndatan ihop med lokal data via samma 100 % dubblettfria merge-funktion.

## Konsekvenser
- Klarmarkerad historik tappas aldrig vid rensning, filbyte eller byte av dator/webbläsare.
- Samma individ eller serienummer kan aldrig dyka upp dubbelt efter en ny Crystal-import.
