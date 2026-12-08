/**
 * Formelbanken – Svenska Excel-formler (ALLTID svenska funktionsnamn och semikolon ";").
 *
 * Så här lägger du enkelt till en ny formel i filen:
 * Kopiera ett objekt nedan och lägg till det i listan window.EXCEL_FORMULAS.
 * (Du kan även lägga till egna formler direkt i portalen via "+ Lägg till egen formel".)
 *
 * Fält:
 * - id:          Unikt kort namn (t.ex. "rensa-mellanslag")
 * - category:    En av: "Rensa text", "Dela & slå ihop", "Hitta & jämföra", "Räkna & summera", "Datum & felhantering"
 * - title:       Tydlig rubrik (vad formeln löser)
 * - description: Kort förklaring (1–2 meningar på enkelt språk)
 * - formula:     Själva Excel-formeln på svenska med semikolon ";"
 * - defaultCell: Startcell som användaren kan ändra live (t.ex. "A1", "A2", "B2" eller null om ingen cellreferens finns)
 * - param:       Valfritt snabbfält för ett utbytbart ord/tecken/antal:
 *                { label: "Tecken", defaultValue: "-", quote: true }
 *                (om param finns används "{PARAM}" i templateFormula, annars används formula direkt)
 * - keywords:    Extra sökord (valfritt)
 * - example:     Visuellt FÖRE / EFTER-exempel:
 *                { beforeLabel, afterLabel, rows: [ { before: "...", after: "..." } ] }
 */
window.EXCEL_FORMULAS = [
  // ==================== RENSA TEXT ====================
  {
    id: 'rensa-mellanslag',
    category: 'Rensa text',
    title: 'Rensa extra mellanslag och osynligt mejlskräp',
    description: 'Tar bort dubbla mellanslag, inledande/avslutande mellanslag och osynliga skräptecken som ofta följer med från mejl.',
    formula: '=RENSA(STÄDA(A1))',
    defaultCell: 'A1',
    keywords: 'trim clean mellanslag skräp mejl städa',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER',
      rows: [
        { before: '  "  Evondos   E300  "  ', after: 'Evondos E300' },
        { before: ' "  83322   ↵ " ', after: '83322' }
      ]
    }
  },
  {
    id: 'ta-bort-tecken',
    category: 'Rensa text',
    title: 'Ta bort ett visst tecken (t.ex. bindestreck)',
    description: 'Byter ut alla förekomster av ett valt tecken mot ingenting. Perfekt för att rensa bindestreck i ID- eller telefonnummer.',
    formula: '=BYT.UT(A1; "-"; "")',
    templateFormula: '=BYT.UT(A1; "{PARAM}"; "")',
    defaultCell: 'A1',
    param: { label: 'Tecken', defaultValue: '-' },
    keywords: 'substitute ersätt bindestreck ta bort tecken',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'TT-107-588', after: 'TT107588' },
        { before: '070-123-45-67', after: '0701234567' }
      ]
    }
  },
  {
    id: 'stora-bokstaver',
    category: 'Rensa text',
    title: 'Gör all text till STORA BOKSTÄVER',
    description: 'Omvandlar hela cellen till versaler så att serienummer och koder alltid har samma format.',
    formula: '=VERSALER(A1)',
    defaultCell: 'A1',
    keywords: 'upper stora bokstäver versaler serienummer',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'pp020300', after: 'PP020300' },
        { before: 'tt107586', after: 'TT107586' }
      ]
    }
  },
  {
    id: 'antal-tecken',
    category: 'Rensa text',
    title: 'Kolla antal tecken (t.ex. längd på ett ID)',
    description: 'Räknar exakt hur många tecken cellen innehåller, inklusive mellanslag. Bra för att snabbt hitta felskrivna ID-nummer.',
    formula: '=LÄNGD(A1)',
    defaultCell: 'A1',
    keywords: 'len längd tecken kontrollera id',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'PP020300', after: '8' },
        { before: '2195909', after: '7' }
      ]
    }
  },
  {
    id: 'forsta-tecken',
    category: 'Rensa text',
    title: 'Plocka ut de 4 första tecknen',
    description: 'Hämtar ett valt antal tecken från vänster i cellen. Ändra antalet direkt i rutan ovan vid behov.',
    formula: '=VÄNSTER(A1; 4)',
    templateFormula: '=VÄNSTER(A1; {PARAM})',
    defaultCell: 'A1',
    param: { label: 'Antal', defaultValue: '4', numeric: true },
    keywords: 'left vänster prefix början första tecken',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER',
      rows: [
        { before: '83322-Evondos', after: '8332' },
        { before: 'PP020300', after: 'PP02' }
      ]
    }
  },
  {
    id: 'sista-tecken',
    category: 'Rensa text',
    title: 'Plocka ut de 4 sista tecknen',
    description: 'Hämtar ett valt antal tecken från höger i cellen. Smidigt för att få ut slutnummer eller år.',
    formula: '=HÖGER(A1; 4)',
    templateFormula: '=HÖGER(A1; {PARAM})',
    defaultCell: 'A1',
    param: { label: 'Antal', defaultValue: '4', numeric: true },
    keywords: 'right höger suffix slutet sista tecken',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'PP020300', after: '0300' },
        { before: 'RMA-2026', after: '2026' }
      ]
    }
  },

  // ==================== DELA & SLÅ IHOP ====================
  {
    id: 'dela-radbrytningar',
    category: 'Dela & slå ihop',
    title: 'Dela upp radbrytningar i en cell till egna rader',
    description: 'Splittar en cell som innehåller flera rader (Alt+Enter) så att varje rad hamnar i sin egen cell nedåt.',
    formula: '=DELA.TEXT(A1;; TECKEN(10); SANT)',
    defaultCell: 'A1',
    keywords: 'textsplit dela radbrytning rader char(10)',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER (egna rader)',
      rows: [
        { before: 'PP020300 ↵ PP025991', after: 'Rad 1: PP020300\nRad 2: PP025991' }
      ]
    }
  },
  {
    id: 'dela-mellanslag-rader',
    category: 'Dela & slå ihop',
    title: 'Dela upp text vid mellanslag till egna rader nedåt',
    description: 'Splittar nummer eller ord separerade med mellanslag i en cell så varje värde hamnar på en egen rad nedåt.',
    formula: '=DELA.TEXT(A1;; " "; SANT)',
    defaultCell: 'A1',
    keywords: 'textsplit dela mellanslag rader nedåt nummer egen cell',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER (egna rader)',
      rows: [
        { before: '12 13 14 15', after: '12\n13\n14\n15' }
      ]
    }
  },
  {
    id: 'dela-mellanslag',
    category: 'Dela & slå ihop',
    title: 'Dela upp text vid mellanslag till egna kolumner',
    description: 'Delar upp orden eller numren i en cell vid varje mellanslag och placerar dem i kolumner åt höger.',
    formula: '=DELA.TEXT(A1; " ")',
    defaultCell: 'A1',
    keywords: 'textsplit dela kolumner mellanslag åt höger förnamn efternamn',
    example: {
      beforeLabel: 'FÖRE (A1)',
      afterLabel: 'EFTER (kolumner)',
      rows: [
        { before: '12 13 14 15', after: '12  |  13  |  14  |  15' }
      ]
    }
  },
  {
    id: 'sla-ihop-kolumn',
    category: 'Dela & slå ihop',
    title: 'Slå ihop en hel kolumn till en rad med kommatecken',
    description: 'Samlar ihop alla ifyllda celler i ett intervall till en enda textrad med kommatecken emellan (hoppar över tomma celler).',
    formula: '=TEXTJOIN(", "; SANT; A1:A20)',
    defaultCell: 'A1',
    keywords: 'textjoin slå ihop kolumn komma semikolon lista',
    example: {
      beforeLabel: 'FÖRE (A1:A3)',
      afterLabel: 'EFTER',
      rows: [
        { before: '83322\n86385\n90341', after: '83322, 86385, 90341' }
      ]
    }
  },
  {
    id: 'sla-ihop-tva-celler',
    category: 'Dela & slå ihop',
    title: 'Slå ihop två celler med bindestreck emellan',
    description: 'Kombinerar innehållet från två celler med " - " emellan. Enkelt för att skapa tydliga etiketter eller benämningar.',
    formula: '=A1 & " - " & B1',
    defaultCell: 'A1',
    keywords: 'sammanfoga kombinera & bindestreck två celler',
    example: {
      beforeLabel: 'FÖRE (A1 | B1)',
      afterLabel: 'EFTER',
      rows: [
        { before: '83322  |  Evondos E300', after: '83322 - Evondos E300' }
      ]
    }
  },

  // ==================== HITTA & JÄMFÖRA ====================
  {
    id: 'xletaupp',
    category: 'Hitta & jämföra',
    title: 'Matcha värde och hämta info från annat blad',
    description: 'Letar upp värdet i startcellen i Blad2 kolumn A och hämtar motsvarande värde från kolumn B. Visar "Saknas" om ingen träff finns.',
    formula: '=XLETAUPP(A2; Blad2!A:A; Blad2!B:B; "Saknas")',
    defaultCell: 'A2',
    keywords: 'xlookup letarad vlookup matcha slå upp annat blad',
    example: {
      beforeLabel: 'FÖRE (A2 → Blad2)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'PP020300 → Blad2', after: 'TT107586' },
        { before: 'PP999999 → Blad2', after: 'Saknas' }
      ]
    }
  },
  {
    id: 'flagga-dubblett',
    category: 'Hitta & jämföra',
    title: 'Flagga om ett värde finns mer än en gång',
    description: 'Kontrollerar hela kolumnen och skriver "Dubblett" om värdet förekommer flera gånger, annars "OK".',
    formula: '=OM(ANTAL.OM(A:A; A2)>1; "Dubblett"; "OK")',
    defaultCell: 'A2',
    keywords: 'if countif dubblett dubletter flagga kontroll',
    example: {
      beforeLabel: 'FÖRE (A2:A4)',
      afterLabel: 'EFTER',
      rows: [
        { before: '2195909 (finns 2 ggr)', after: 'Dubblett' },
        { before: '2232667 (finns 1 gång)', after: 'OK' }
      ]
    }
  },
  {
    id: 'unik-lista',
    category: 'Hitta & jämföra',
    title: 'Skapa en ny lista helt utan dubbletter',
    description: 'Returnerar automatiskt en ren lista med bara unika värden från ditt valda intervall.',
    formula: '=UNIK(A2:A100)',
    defaultCell: 'A2',
    keywords: 'unique unik rensa dubbletter lista',
    example: {
      beforeLabel: 'FÖRE (A2:A5)',
      afterLabel: 'EFTER',
      rows: [
        { before: '83322\n86385\n83322\n90341', after: '83322\n86385\n90341' }
      ]
    }
  },
  {
    id: 'filtrera-rader',
    category: 'Hitta & jämföra',
    title: 'Plocka ut alla rader med en viss status',
    description: 'Hämtar dynamiskt alla rader i tabellen där kolumn C har vald status. Visar "Inga träffar" om listan blir tom.',
    formula: '=FILTER(A2:C100; C2:C100="Klar"; "Inga träffar")',
    templateFormula: '=FILTER(A2:C100; C2:C100="{PARAM}"; "Inga träffar")',
    defaultCell: 'A2',
    param: { label: 'Status', defaultValue: 'Klar' },
    keywords: 'filter filtrera status rader utdrag',
    example: {
      beforeLabel: 'FÖRE (A2:C4)',
      afterLabel: 'EFTER',
      rows: [
        { before: '2195909 | E300 | Klar', after: '2195909 | E300 | Klar' },
        { before: '2232667 | E300 | Väntar', after: '(filtreras bort)' }
      ]
    }
  },

  // ==================== RÄKNA & SUMMERA ====================
  {
    id: 'rakna-visst-ord',
    category: 'Räkna & summera',
    title: 'Räkna hur många rader som har ett visst ord',
    description: 'Räknar hur många celler i kolumnen som exakt matchar valt ord. Byt ord direkt i fältet ovan vid behov.',
    formula: '=ANTAL.OM(B:B; "Klar")',
    templateFormula: '=ANTAL.OM(B:B; "{PARAM}")',
    defaultCell: 'B2',
    param: { label: 'Ord', defaultValue: 'Klar' },
    keywords: 'countif antal.om räkna ord status',
    example: {
      beforeLabel: 'FÖRE (kolumn B)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'Klar, Väntar, Klar, Klar', after: '3' }
      ]
    }
  },
  {
    id: 'rakna-ifyllda',
    category: 'Räkna & summera',
    title: 'Räkna alla ifyllda celler i en kolumn',
    description: 'Räknar alla celler som innehåller text eller siffror i intervallet och hoppar över tomma celler.',
    formula: '=ANTALV(A2:A100)',
    defaultCell: 'A2',
    keywords: 'counta antalv räkna ifyllda rader totalt',
    example: {
      beforeLabel: 'FÖRE (A2:A5)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'PP020300, (tom), PP025991, PP023299', after: '3' }
      ]
    }
  },
  {
    id: 'summera-kategori',
    category: 'Räkna & summera',
    title: 'Summera antal bara för en viss kategori',
    description: 'Letar efter vald kategori i första kolumnen och summerar motsvarande siffror i kolumnen bredvid.',
    formula: '=SUMMA.OM(A:A; "Kategori"; B:B)',
    templateFormula: '=SUMMA.OM(A:A; "{PARAM}"; B:B)',
    defaultCell: 'A2',
    param: { label: 'Kategori', defaultValue: 'Kategori' },
    keywords: 'sumif summa.om summera kategori antal',
    example: {
      beforeLabel: 'FÖRE (A | B)',
      afterLabel: 'EFTER',
      rows: [
        { before: 'Batteri | 4  &  Batteri | 8\nLaddare | 2', after: '12' }
      ]
    }
  },

  // ==================== DATUM & FELHANTERING ====================
  {
    id: 'dagar-sedan-datum',
    category: 'Datum & felhantering',
    title: 'Antal dagar sedan ett datum (formatera cellen som Tal)',
    description: 'Räknar ut hur många dagar som gått från datumet i startcellen fram till idag. Kom ihåg att formatera svarscellen som Tal.',
    formula: '=IDAG() - A2',
    defaultCell: 'A2',
    keywords: 'today idag dagar datum skillnad ålder',
    example: {
      beforeLabel: 'FÖRE (A2)',
      afterLabel: 'EFTER (som Tal)',
      rows: [
        { before: '2026-12-01 (idag 12-08)', after: '7' }
      ]
    }
  },
  {
    id: 'vardagar-mellan-datum',
    category: 'Datum & felhantering',
    title: 'Antal vardagar mellan två datum (hoppar över helger)',
    description: 'Räknar ut antalet arbetsdagar (mån–fre) mellan startdatum och slutdatum och räknar bort lördagar och söndagar.',
    formula: '=NETTOARBETSDAGAR(A2; B2)',
    defaultCell: 'A2',
    keywords: 'networkdays nettoarbetsdagar vardagar arbetsdagar helg',
    example: {
      beforeLabel: 'FÖRE (A2 → B2)',
      afterLabel: 'EFTER',
      rows: [
        { before: '2026-12-04 (fre) → 2026-12-08 (tis)', after: '3' }
      ]
    }
  },
  {
    id: 'innehaller-ord',
    category: 'Datum & felhantering',
    title: 'Kolla om en cell innehåller ett visst ord',
    description: 'Söker efter valt ord var som helst i cellen (inte skiftlägeskänsligt) och svarar "Ja" eller "Nej".',
    formula: '=OM(ÄRTAL(SÖK("ord"; A2)); "Ja"; "Nej")',
    templateFormula: '=OM(ÄRTAL(SÖK("{PARAM}"; A2)); "Ja"; "Nej")',
    defaultCell: 'A2',
    param: { label: 'Ord', defaultValue: 'ord' },
    keywords: 'search isnumber sök ärtal innehåller ord text',
    example: {
      beforeLabel: 'FÖRE (A2, sök: "E300")',
      afterLabel: 'EFTER',
      rows: [
        { before: 'Läkemedelsautomat Evondos E300', after: 'Ja' },
        { before: 'Batteripack 86385', after: 'Nej' }
      ]
    }
  },
  {
    id: 'dolj-felmeddelanden',
    category: 'Datum & felhantering',
    title: 'Dölj fula felmeddelanden (#SAKNAS!, #VÄRDE!)',
    description: 'Lindar in vilken formel som helst och visar en tom cell ("") i stället för fula felmeddelanden när något saknas.',
    formula: '=OMFEL(din_formel; "")',
    defaultCell: null,
    keywords: 'iferror omfel saknas värde felmeddelande dölj',
    example: {
      beforeLabel: 'FÖRE (utan OMFEL)',
      afterLabel: 'EFTER (med OMFEL)',
      rows: [
        { before: '#SAKNAS!', after: '(tom cell)' },
        { before: '#DIVISION/0!', after: '(tom cell)' }
      ]
    }
  }
];
