# Ordlista – Digitala Hjälpmedel Portalen

Denna ordlista definierar domänbegrepp för portalen, med särskilt fokus på **Evondos Licens (Licensplanering)** och **Rekondplanering**.

---

## Evondos Licens

- **Individ**  
  Unikt individnummer för en läkemedelsautomat i verksamhetssystemet (t.ex. `2120990`). Primär nyckel för att bevara licensstatus och noteringar mellan nya Crystal-importer.

- **Serienr**  
  Tillverkarens serienummer på automaten (t.ex. `PP018971`). Används som reservnyckel om individnummer saknas samt vid avstämning mot andra system.

- **Artikel (`83322` / `87613` / `90526`)**  
  Artikelnummer i Crystal-rapporten och vid licensförlängning.  
  - `83322`: Läkemedelsautomat Evondos E300 med administrationstjänst (fysisk maskin).  
  - `87613`: Läkemedelsautomat Evondos Anna med administrationstjänst (fysisk maskin).  
  - `90526`: **Licensförlängning Evondos** – *ej en fysisk maskin* utan en **1-årig** licensförlängning (`Anskaffningsdatum + 1 år`). Räknas **inte** in i *Alla maskiner*, utan bor enbart i kortet **Klar**. Rader med `90526` i en ny Crystal-fil flyttas alltid automatiskt till **Klar** med status `Klar (90526 + nytt ID)` och bibehållet `<ÅÅ><Serienr>` (även om de tidigare råkat raderas).

- **90526-avstämning (100 % serienr-matchning)**  
  Automatisk dubblettrensning vid import av Crystal-rapport: om filen innehåller en `90526`-rad vars individnummer består av exakt 2-siffrigt år följt av en äldre `83322`/`87613`-rads exakta serienummer (t.ex. `26PP018995` ↔ `PP018995`), eller har identiskt serienummer, rensas den äldre raden automatiskt bort så att redan förlängda maskiner inte ligger kvar under *Passerat 3 år* eller *Snart dags*.

- **Byte av artikelnummer (exkluderas)**  
  Skrotningskod i Crystal som endast anger att maskinens serienummer flyttats till ett annat individnummer. Dessa rader räknas inte som fysiska maskiner och filtreras bort automatiskt vid import (syns varken i *Skrotad / Övriga* eller *Alla maskiner*).

- **Förlängt individnummer (`<ÅÅ><Serienr>`)**  
  När en maskin klarmarkeras (`Klar`) ändras individnumret automatiskt till det 2-siffriga klarmarkeringsåret följt av serienumret (t.ex. `2195194` + `PP018995` → `26PP018995` år 2026, `27PP018995` år 2027) och fältet `Serienr` töms. Originalvärdena sparas i bakgrunden och återställs automatiskt om status ändras tillbaka från `Klar`.

- **Anskaffningsdatum**  
  Datum då automaten anskaffades enligt Crystal-rapporten. Utgör basen för 3-årsberäkningen.

- **3-årsdatum / 1-årsdatum**  
  För fysiska maskiner (`83322` / `87613`) gäller exakt tre år efter anskaffningsdatumet (`Anskaffningsdatum + 3 år`). För licensförlängningsartikeln `90526` i kortet *Klar* gäller **1 år** (`Anskaffningsdatum + 1 år`).

- **Framförhållning**  
  Valbart antal dagar före 3-årsdatumet (t.ex. `14`, `30`, `60`, `90`, `180` dagar eller eget dagtal) då en maskin klassas som **Snart dags** så att förlängning kan planeras i god tid.

- **Licensstatus (Arbetsstatus)**  
  Manuell handläggningsstatus per maskin som kan ändras fritt när som helst och sparas mellan importer:  
  - **Ej påbörjad** – standardstatus.  
  - **Planerad** – inplanerad för licensförlängning (ligger kvar under bevakning).  
  - **Påbörjad** – licensförlängning pågår (ligger kvar under bevakning).  
  - **Klar (90526 + nytt ID)** – licensförlängning klar med omregistrering till artikel `90526` (`Licensförlängning Evondos`), nytt individnummer `<ÅÅ><Serienr>` och tomt serienummer. Kan sättas manuellt eller automatiskt via **Importera Klar (90526)** (additiv Excel/CSV-import på `Individ` / `Serienr` / `Serial/Lot Number` som hoppar över redan klara maskiner i *Klar* och *Lager 87* utan dubbletter). Hamnar permanent i vyn *Klar*.  
  - **Klar (behåll ID) Lager 87** – licensförlängning klar utan att ändra `Individ`, `Artikel` eller `Serienr`. Kan sättas manuellt eller automatiskt via **Importera Lager 87** (additiv Excel/CSV-import av `83322` och `87613` från annat system). Manuellt/Lager 87-importerade `83322`/`87613` hamnar permanent i sitt eget vykort **Klar (behåll ID) Lager 87**, medan rader som redan har artikel `90526` i Crystal-filen automatiskt hamnar permanent i vyn **Klar**.  
  - **Raderad** – maskin som manuellt tagits bort ur bevakningen. Döljs omedelbart från alla aktiva vyer, räknare och Excel-exporter (och stannar borta vid framtida Crystal-importer), men kan visas och återställas via filtret *Licensstatus: Raderad*.  
  Båda Klar-vyerna är **permanenta** (raderas aldrig av papperskorgen, synkas till molnet och dubblettkontrolleras automatiskt mot varje ny Crystal-fil), kräver alltid en bekräftelsevarning innan status ändras och kan återställas via **Ändrade klara** vid behov. Båda kommer med som egna flikar i *Exportera alla*.

- **Individstatus**  
  Maskinens driftstatus i Crystal-rapporten (t.ex. `Uthyrd`, `Individen finns på lager`, `Skrotad`).

- **Skrotningskod**  
  Orsakskod för skrotning/avvikelse i Crystal-rapporten (t.ex. `Ej skrotad`, `Byte av artikelnummer`, `Borttappad/förkommen av HMC`, `Svinn via svinnrapport`, `Tekniskt skrot, försliten`, `Utrangerat men funktionellt`).

- **Halvskrotad avvikelse (`⚠️ Kontrollera`)**  
  En maskin som har en angiven skrotningskod (`Skrotningskod ≠ Ej skrotad`) men samtidigt inte har individstatus `Skrotad` eller fortfarande har ett `Restvärde > 0 kr`. Flaggar rader som bör kontrolleras i annat system.

- **Crystal-gap**  
  De överflödiga titelrader (rad 1–6), tomrader och upprepade sidbrytningsrubriker som Crystal Reports lägger in ungefär var 30:e rad i Excel-exporten. Rensas bort automatiskt vid import och export.

- **Vykort (huvudvyer)**  
  Den översta menyraden i *Evondos Licens* med 8 tydliga kort (2×4) som både visar antal och väljer arbetsvy (*Passerat 3 år*, *Snart dags*, *Uthyrd*, *På lager*, *Skrotad / Övriga*, *Klar*, *Klar (behåll ID) Lager 87*, *Alla maskiner*). *Alla maskiner* visar enbart fysiska maskiner (exkl. `90526` och `Byte av artikelnummer`), så summan `Uthyrd` + `På lager` + `Skrotad / Övriga` + `Klar (behåll ID) Lager 87` alltid blir exakt lika med *Alla maskiner*. Att byta vykort rensar automatiskt krockande delfilter.

- **Aktiva filter**  
  Synlig rad med avtagbara filterbrickor samt **Rensa alla filter**-knapp som visas så fort något filter (artikel, individstatus, licensstatus, skrotningskod/avvikelser, 3-årsmånad eller sökning) begränsar tabellen.

---

## Rekondplanering

- **Planerat datum**  
  Datum i Rekondplanering under vilket inkommande eller planerade artiklar grupperas per artikelnummer och summeras.

- **Klarmarkerad rekondrad**  
  En enskild artikelrad eller ett helt planerat datum som markerats som färdigrekondat. Klarmarkerade rader försvinner direkt ur den aktiva pivottabellen och dess KPI-summor, men sparas per datum och artikelnummer (så de stannar borta vid nya Excel-importer) och kan visas eller återställas via knappen *Klara*.

## Lagerkontroll & Excel-jämförelse (`lagerkontroll/lagerkontroll.js`)
- **Jämför två Excel-filer (`COMPARE`-läge)**  
  Läge i Lagerkontroll som låter användaren läsa in två oberoende Excel-filer (**Fil A** och **Fil B**) med olika antal rader och olika kolumnordning, och matcha dem mot varandra via `Auto (Individnr → Serienummer)`, `Endast Individnummer` eller `Endast Serienummer`.
- **Jämförelseutfall (`MATCH`, `ONLY_A`, `ONLY_B`, `FIELD_DIFF`)**  
  - `Matchar` (`MATCH`): Posten finns i båda filerna och stämmer överens i jämförda fält.  
  - `Endast i Fil A` (`ONLY_A`): Posten finns i Fil A men saknas i Fil B.  
  - `Endast i Fil B` (`ONLY_B`): Posten finns i Fil B men saknas i Fil A.  
  - `Fältavvikelse` (`FIELD_DIFF`): Posten finns i båda filerna men `Artikel`, `Serienr` eller `Status` skiljer sig åt, eller så finns dubbletter i någon av filerna.
