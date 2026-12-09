# Ordlista – Digitala Hjälpmedel Portalen

Denna ordlista definierar domänbegrepp för portalen, med särskilt fokus på **Evondos Licens (3-årsbevakning)**.

---

## Evondos Licens

- **Individ**  
  Unikt individnummer för en läkemedelsautomat i verksamhetssystemet (t.ex. `2120990`). Primär nyckel för att bevara licensstatus och noteringar mellan nya Crystal-importer.

- **Serienr**  
  Tillverkarens serienummer på automaten (t.ex. `PP018971`). Används som reservnyckel om individnummer saknas samt vid avstämning mot andra system.

- **Artikel (`83322` / `87613` / `90526`)**  
  Artikelnummer i Crystal-rapporten och vid licensförlängning.  
  - `83322`: Läkemedelsautomat Evondos E300 med administrationstjänst.  
  - `87613`: Läkemedelsautomat Evondos Anna med administrationstjänst.  
  - `90526`: **Licensförlängning Evondos** – nytt artikelnummer som automatiskt sätts på både `83322` och `87613` när `Licensstatus` ändras till **Klar**.

- **Förlängt individnummer (`<ÅÅ><Serienr>`)**  
  När en maskin klarmarkeras (`Klar`) ändras individnumret automatiskt till det 2-siffriga klarmarkeringsåret följt av serienumret (t.ex. `2195194` + `PP018995` → `26PP018995` år 2026, `27PP018995` år 2027) och fältet `Serienr` töms. Originalvärdena sparas i bakgrunden och återställs automatiskt om status ändras tillbaka från `Klar`.

- **Anskaffningsdatum**  
  Datum då automaten anskaffades enligt Crystal-rapporten. Utgör basen för 3-årsberäkningen.

- **3-årsdatum**  
  Exakt tre år efter anskaffningsdatumet (`Anskaffningsdatum + 3 år`). När detta datum närmar sig eller passeras behöver maskinens licens förlängas. **Alla maskiner** i rapporten (inklusive skrotade) ingår i 3-årsbevakningen.

- **Framförhållning**  
  Valbart antal dagar före 3-årsdatumet (t.ex. `14`, `30`, `60`, `90`, `180` dagar eller eget dagtal) då en maskin klassas som **Snart dags** så att förlängning kan planeras i god tid.

- **Licensstatus (Arbetsstatus)**  
  Manuell handläggningsstatus per maskin som kan ändras fritt när som helst och sparas mellan importer:  
  - **Ej påbörjad** – standardstatus.  
  - **Planerad** – inplanerad för licensförlängning (ligger kvar under bevakning).  
  - **Påbörjad** – licensförlängning pågår (ligger kvar under bevakning).  
  - **Klar (90526 + nytt ID)** – licensförlängning klar med omregistrering till artikel `90526` (`Licensförlängning Evondos`), nytt individnummer `<ÅÅ><Serienr>` och tomt serienummer.  
  - **Klar (behåll ID)** – licensförlängning klar utan att ändra `Individ`, `Artikel` eller `Serienr`.  
  Båda Klar-statusarna flyttas till vyn *Klar*, kommer med i *Exportera klara* och kan ändras tillbaka till *Planerad* eller *Påbörjad* när som helst.

- **Individstatus**  
  Maskinens driftstatus i Crystal-rapporten (t.ex. `Uthyrd`, `Individen finns på lager`, `Skrotad`).

- **Skrotningskod**  
  Orsakskod för skrotning/avvikelse i Crystal-rapporten (t.ex. `Ej skrotad`, `Byte av artikelnummer`, `Borttappad/förkommen av HMC`, `Svinn via svinnrapport`, `Tekniskt skrot, försliten`, `Utrangerat men funktionellt`).

- **Halvskrotad avvikelse (`⚠️ Kontrollera`)**  
  En maskin som har en angiven skrotningskod (`Skrotningskod ≠ Ej skrotad`) men samtidigt inte har individstatus `Skrotad` eller fortfarande har ett `Restvärde > 0 kr`. Flaggar rader som bör kontrolleras i annat system.

- **Crystal-gap**  
  De överflödiga titelrader (rad 1–6), tomrader och upprepade sidbrytningsrubriker som Crystal Reports lägger in ungefär var 30:e rad i Excel-exporten. Rensas bort automatiskt vid import och export.

- **Vykort (huvudvyer)**  
  Den enda översta menyraden i *Evondos Licens* med 5 tydliga kort som både visar antal och väljer arbetsvy (*Passerat 3 år*, *Snart dags*, *Pågår / Planerad*, *Klar*, *Alla maskiner*). Att byta vykort rensar automatiskt krockande delfilter.

- **Aktiva filter**  
  Synlig rad med avtagbara filterbrickor samt **Rensa alla filter**-knapp som visas så fort något filter (artikel, individstatus, licensstatus, skrotningskod/avvikelser, 3-årsmånad eller sökning) begränsar tabellen.
