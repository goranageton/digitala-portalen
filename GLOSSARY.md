# Ordlista – Digitala Hjälpmedel Portalen

Denna ordlista definierar domänbegrepp för portalen, med särskilt fokus på **Evondos Licens (3-årsbevakning)**.

---

## Evondos Licens

- **Individ**  
  Unikt individnummer för en läkemedelsautomat i verksamhetssystemet (t.ex. `2120990`). Primär nyckel för att bevara licensstatus och noteringar mellan nya Crystal-importer.

- **Serienr**  
  Tillverkarens serienummer på automaten (t.ex. `PP018971`). Används som reservnyckel om individnummer saknas samt vid avstämning mot andra system.

- **Artikel (`83322` / `87613`)**  
  Artikelnummer i Crystal-rapporten.  
  - `83322`: Läkemedelsautomat Evondos E300 med administrationstjänst.  
  - `87613`: Läkemedelsautomat Evondos Anna med administrationstjänst.  
  Artikelnummer och benämning från Excel-importen ändras aldrig.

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
  - **Klar** – licensförlängning genomförd (flyttas ur *Passerat 3 år* / *Snart dags* till *Klar*, men syns fortfarande i *Alla / Hela listan* och kan ändras tillbaka till *Planerad* eller *Påbörjad* vid behov).

- **Individstatus**  
  Maskinens driftstatus i Crystal-rapporten (t.ex. `Uthyrd`, `Individen finns på lager`, `Skrotad`).

- **Skrotningskod**  
  Orsakskod för skrotning/avvikelse i Crystal-rapporten (t.ex. `Ej skrotad`, `Byte av artikelnummer`, `Borttappad/förkommen av HMC`, `Svinn via svinnrapport`, `Tekniskt skrot, försliten`, `Utrangerat men funktionellt`).

- **Halvskrotad avvikelse (`⚠️ Kontrollera`)**  
  En maskin som har en angiven skrotningskod (`Skrotningskod ≠ Ej skrotad`) men samtidigt inte har individstatus `Skrotad` eller fortfarande har ett `Restvärde > 0 kr`. Flaggar rader som bör kontrolleras i annat system.

- **Crystal-gap**  
  De överflödiga titelrader (rad 1–6), tomrader och upprepade sidbrytningsrubriker som Crystal Reports lägger in ungefär var 30:e rad i Excel-exporten. Rensas bort automatiskt vid import och export.

- **Vykort (huvudvyer)**  
  Den enda översta menyraden i *Evondos Licens* som både visar antal och väljer arbetsvy (*Passerat 3 år*, *Snart dags*, *Pågår / Planerad*, *Klar*, *Skrotningskoder*, *Avvikelser*, *Alla maskiner*). Att byta vykort rensar automatiskt krockande månads- och licensstatusfilter.

- **Aktiva filter**  
  Synlig rad med avtagbara filterbrickor samt **Rensa alla filter**-knapp som visas så fort något filter (artikel, individstatus, licensstatus, 3-årsmånad, skrotningskod eller sökning) begränsar tabellen.
