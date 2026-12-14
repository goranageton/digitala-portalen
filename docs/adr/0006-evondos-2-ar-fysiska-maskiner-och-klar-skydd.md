# ADR 0006: 3-årsbevakning, enbart fysiska maskiner i Alla maskiner och skydd vid statusbyte på Klar

- **Status:** Antagen
- **Datum:** 2026-12-11

## Kontext
1. Licensplaneringen för Evondos följer Crystal-rapportens **3 års avskrivning** (`Anskaffningsdatum + 3 år`).
2. Artikel `90526` (*Licensförlängning Evondos*) är inte en fysisk maskin utan en licensförlängning, och rader med skrotningskoden `Byte av artikelnummer` är historiska spår vars serienummer redan finns på en annan individ. Båda skapade missvisande totalsiffror i *Alla maskiner* och *Skrotad / Övriga*.
3. När användaren tidigare raderade `90526`-rader på en annan dator blockerade den sparade `raderad`-spärren att de kom tillbaka när en ny Crystal-fil importerades.
4. Användaren vill kunna ändra status på en klarmarkerad maskin, men alltid få en tydlig varning först samt en enkel väg att ta tillbaka en ändrad Klar-rad vid behov.

## Beslut
1. **3-årsgräns för fysiska maskiner & 1-årsförlängning för `90526`:** Fysiska maskiner (`83322`/`87613`) beräknas med `Anskaffningsdatum + 3 år`, medan licensförlängningsartikeln `90526` i kortet *Klar* beräknas med `Anskaffningsdatum + 1 år`.
2. **Fysiska maskiner vs icke-fysiska rader & `SER:`-skydd:**
   - Skrotningskoden `Byte av artikelnummer` rensas bort automatiskt redan vid Crystal-import och visas aldrig i *Skrotad / Övriga* eller *Alla maskiner*.
   - Artikel `90526` (både från Crystal och manuellt omvandlade `Klar (90526 + nytt ID)`) exkluderas alltid ur *Alla maskiner* (oavsett status) och bor enbart i kortet **Klar**. Därmed gäller alltid exakt: `Uthyrd` + `På lager` + `Skrotad / Övriga` + `Klar (behåll ID) Lager 87` = **`Alla maskiner`**.
   - Ogiltiga platshållar-serienummer (`-`, `–`, `0`, kortare än 3 tecken) får aldrig sparas eller slås upp under `SER:` i `tracking` (hindrar att maskiner utan serienummer ärver varandras status).
   - Strikt `<ÅÅ><Serienr>`-tolkning kräver 2-siffrigt år (`20`–`39`) följt av bokstavsbaserat serienummer (t.ex. `26PP018995`, `27TT105626`), så vanliga 7-siffriga individnummer aldrig misstas för år+serienr.
3. **Ny Crystal-fil med `90526` stämmer alltid mot `Klar`:**
   - När en ny Crystal-fil importeras rensas eventuell gammal `raderad`-spärr för de `90526`-individer som faktiskt finns med i den nya filen, så att alla `90526` i Crystal alltid flyttas över till **Klar** utan dubbletter.
4. **Varning + återställning (`Ändrade klara`):**
   - Statusbyte på en rad i **Klar** eller **Klar (behåll ID) Lager 87** kräver alltid bekräftelse via varningsdialog.
   - Alla bekräftade ändringar loggas i `klarHistory` (synkat till Supabase) och kan återställas med 1 klick via knappen **`↩️ Ändrade klara (X)`**.

## Konsekvenser
- Totalsiffrorna speglar nu exakt antalet verkliga fysiska maskiner.
- Klarmarkerade rader är skyddade mot oavsiktliga ändringar men går ändå både att ändra och att ta tillbaka.
