# ADR 0004: 90526-avstämning, mjuk radering, På lager-vy och klarmarkering i Rekondplanering

- **Status:** Antagen
- **Datum:** 2026-12-10

## Kontext
1. Den uppdaterade Crystal-rapporten för *Evondos Licens* innehåller nu även omregistrerade licensförlängningar på artikel `90526` (med individnummer på formen `<ÅÅ><Serienr>`, t.ex. `26PP018995`). Samtidigt kan den gamla `83322`/`87613`-raden fortfarande finnas kvar i samma rapport och felaktigt larma under *Passerat 3 år* eller *Snart dags*.
2. Användaren behöver kunna ta bort enskilda rader direkt via `Licensstatus` utan att de återuppstår vid nästa Crystal-import, samt snabbt överblicka maskiner som står på lager (`Individen finns på lager`) via vykort 3.
3. I *Rekondplanering* behöver användaren kunna klarmarkera enskilda artiklar eller hela planerade datum när rekonden är utförd, så att de försvinner ur arbetslistan och KPI-summorna.

## Beslut
1. **Automatisk `90526` → `Klar (behåll ID)`:**
   - Rader från Crystal med `Artikel === '90526'` klassas automatiskt som `klar_behall` (`Klar (behåll ID)`) om användaren inte uttryckligen sparat en annan status (t.ex. `raderad`). De behåller sitt exakta `Individ`, `Artikel` och `Serienr` och märks diskret med `Crystal` i gränssnittet.
2. **Strikt 100 % avstämning mot äldre rader vid Crystal-import:**
   - Vid import samlas alla serienummer som bevisligen finns som `90526`: dels genom strikt matchning av `^(\d{2})(.+)$` på `90526`-radens `Individ` (2-siffrigt år + icke-tomt serienummer), dels via eventuell direkt `Serienr`-kolumn på `90526`-raden.
   - Äldre rader (`Artikel !== '90526'`) vars icke-tomma `Serienr` matchar 100 % (skiftlägesokänsligt, trimmat) filtreras bort automatiskt redan vid import (oavsett om de ligger i *Passerat 3 år*, *Snart dags* eller *OK*). Antalet bortrensade rader redovisas i import-toasten.
3. **Mjuk radering (`raderad`) i `Licensstatus`:**
   - Ny status `raderad` (`Radera` / `Raderad`) sparas i `tracking` (per `Individ` och `SER:<Serienr>`).
   - Rader med status `raderad` exkluderas helt från alla 5 vykort, alla räknare, månadsprognosen och alla Excel-exporter (även efter nya Crystal-importer).
   - Som skydd mot felklick kan raderade maskiner visas och återställas om användaren aktivt väljer `Licensstatus: Raderad` i filter-dropdownen.
4. **Vykort 3 byts från `Pågår / Planerad` till `På lager`:**
   - Vykort 3 visar alla aktiva (ej raderade) maskiner där `Individstatus === 'Individen finns på lager'` (oavsett 3-årsdatum eller `Klar`-status).
   - Statusarna `Planerad` och `Påbörjad` behålls i `Licensstatus`-menyn och filtret.
5. **Klarmarkering i *Rekondplanering*:**
   - Varje enskild artikelrad under ett planerat datum samt varje datumrad får en ✅-knapp för klarmarkering.
   - Klarmarkeringar sparas i `state.inventory.rekondActivityDone` (nycklat på `<date>|||<groupKey>`) och synkas till Supabase tillsammans med `rekondActivities`.
   - Klarmarkerade rader döljs direkt från tabellen och KPI-korten (och stannar borta vid ny Excel-import/inklistring tills användaren klickar *Rensa*), med en diskret `Klara (X)`-växlingsknapp för att visa och återställa vid felklick.

## Konsekvenser
- Redan förlängda maskiner med `90526` skräpar inte längre ner *Passerat 3 år*, utan att vi riskerar felaktig radering via suddig matchning.
- Både *Evondos Licens* och *Rekondplanering* har ångringsbara klarmarkeringar/raderingar som överlever nästa Excel-import.
