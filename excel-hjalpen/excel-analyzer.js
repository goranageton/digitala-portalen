(function () {
  'use strict';

  const STORAGE_KEYS = {
    aiKey: 'portal_excel_ai_key',
    aiProvider: 'portal_excel_ai_provider'
  };

  const FOCUS_AREAS = [
    { id: 'Auto', label: 'Auto', icon: 'fa-wand-magic-sparkles' },
    { id: 'Lager', label: 'Lager', icon: 'fa-boxes-stacked' },
    { id: 'Rekond', label: 'Rekond', icon: 'fa-screwdriver-wrench' },
    { id: 'Inköp', label: 'Inköp', icon: 'fa-cart-shopping' },
    { id: 'Statistik', label: 'Statistik', icon: 'fa-chart-column' }
  ];

  const MAX_PREVIEW_ROWS = 50;
  const MAX_AI_SAMPLE_ROWS = 15;

  // ==================== HJÄLPFUNKTIONER ====================
  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Hårt skydd: Artnr och Benämning får ALDRIG ändras automatiskt.
   */
  function isProtectedColumn(header) {
    const norm = String(header || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return /^(art(\.|ikel)?\s*(nr|nummer)|artnr|ben[aä]mning|artikelben[aä]mning|produkt(namn)?)$/.test(norm);
  }

  function toNumber(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (val === null || val === undefined) return null;
    const s = String(val).replace(/\u00A0/g, ' ').replace(/\s+/g, '').replace(',', '.');
    if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function isRowEmpty(row) {
    if (!Array.isArray(row)) return true;
    return row.every(cell => cell === null || cell === undefined || String(cell).replace(/\u00A0/g, ' ').trim() === '');
  }

  function cloneSheets(sheets) {
    return (sheets || []).map(s => ({
      name: s.name,
      headers: [...s.headers],
      rows: s.rows.map(r => [...r]),
      isGenerated: !!s.isGenerated
    }));
  }

  function findColIndex(headers, patterns) {
    for (const pat of patterns) {
      const idx = headers.findIndex(h => pat.test(String(h || '').trim().toLowerCase()));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function findColIndexByName(headers, name) {
    if (!name) return -1;
    const target = String(name).trim().toLowerCase();
    let idx = headers.findIndex(h => String(h || '').trim().toLowerCase() === target);
    if (idx !== -1) return idx;
    idx = headers.findIndex(h => String(h || '').trim().toLowerCase().includes(target));
    return idx;
  }

  // ==================== LOKAL HÄLSOKONTROLL (100 % I WEBBLÄSAREN) ====================
  function analyzeSheetLocally(sheet) {
    const headers = sheet.headers || [];
    const rows = sheet.rows || [];
    const protectedCols = headers.filter(isProtectedColumn);

    let emptyRows = 0;
    let whitespaceCells = 0;
    let exactDuplicates = 0;
    const seenRowKeys = new Set();

    rows.forEach(row => {
      if (isRowEmpty(row)) {
        emptyRows++;
        return;
      }
      const key = row.map(c => String(c ?? '').trim()).join('\x1f');
      if (seenRowKeys.has(key)) exactDuplicates++;
      else seenRowKeys.add(key);

      headers.forEach((h, ci) => {
        if (isProtectedColumn(h)) return;
        const v = row[ci];
        if (typeof v === 'string' && (v !== v.trim() || /[ \t]{2,}|\u00A0|[\u200B-\u200D\uFEFF]/.test(v))) {
          whitespaceCells++;
        }
      });
    });

    // Identifiera viktiga verksamhetskolumner
    const saldoIdx = findColIndex(headers, [/^saldo$/, /lagersaldo/, /^antal$/, /^lager$/, /kvantitet/]);
    const minIdx = findColIndex(headers, [/min[\s-]*lager/, /^min$/, /best[aä]llningspunkt/, /min[\s-]*antal/]);
    const statusIdx = findColIndex(headers, [/^status$/, /rekond.*status/, /skick/, /l[aä]ge/]);
    const idIdx = findColIndex(headers, [/individ(nr|nummer)?/, /serie(nr|nummer)?/]);

    let negativeStock = 0;
    let lowStock = 0;
    let missingStatus = 0;
    let duplicateIds = 0;
    const seenIds = new Set();

    // Kolla text-siffror & stavningsvarianter per kolumn
    const numericStringCols = [];
    const casingIssueCols = [];

    headers.forEach((h, ci) => {
      if (isProtectedColumn(h)) return;
      let numericCount = 0;
      let numericStrCount = 0;
      let nonEmptyCount = 0;
      const lowerToVariants = new Map();

      rows.forEach(r => {
        if (isRowEmpty(r)) return;
        const raw = r[ci];
        if (raw === null || raw === undefined || String(raw).trim() === '') return;
        nonEmptyCount++;
        const n = toNumber(raw);
        if (n !== null) {
          numericCount++;
          if (typeof raw === 'string') numericStrCount++;
        } else if (typeof raw === 'string') {
          const trimmed = raw.replace(/\s+/g, ' ').trim();
          const low = trimmed.toLowerCase();
          if (!lowerToVariants.has(low)) lowerToVariants.set(low, new Set());
          lowerToVariants.get(low).add(trimmed);
        }
      });

      if (nonEmptyCount >= 3 && numericCount / nonEmptyCount >= 0.7 && numericStrCount > 0) {
        numericStringCols.push({ col: h, count: numericStrCount });
      }

      if (nonEmptyCount >= 3 && lowerToVariants.size > 0 && lowerToVariants.size <= 30) {
        const variants = [];
        lowerToVariants.forEach(set => {
          if (set.size > 1) variants.push(Array.from(set));
        });
        if (variants.length > 0) {
          casingIssueCols.push({ col: h, variants });
        }
      }
    });

    rows.forEach(r => {
      if (isRowEmpty(r)) return;
      if (saldoIdx !== -1) {
        const s = toNumber(r[saldoIdx]);
        if (s !== null && s < 0) negativeStock++;
        if (minIdx !== -1) {
          const m = toNumber(r[minIdx]);
          if (s !== null && m !== null && s < m) lowStock++;
        }
      }
      if (statusIdx !== -1) {
        const st = r[statusIdx];
        if (st === null || st === undefined || String(st).trim() === '') missingStatus++;
      }
      if (idIdx !== -1) {
        const idVal = String(r[idIdx] ?? '').trim().toUpperCase();
        if (idVal) {
          if (seenIds.has(idVal)) duplicateIds++;
          else seenIds.add(idVal);
        }
      }
    });

    // Bygg lokala fel & lokala 1-klicks-åtgärder
    const issues = [];
    const localActions = [];

    if (emptyRows > 0) {
      issues.push({
        severity: 'medium',
        title: `${emptyRows} tomma ${emptyRows === 1 ? 'rad' : 'rader'} i filen`,
        detail: 'Tomma rader kan bryta filter, sortering och summor i Excel.'
      });
      localActions.push({
        id: 'local-remove-empty',
        type: 'remove_empty_rows',
        title: `Ta bort ${emptyRows} tomma ${emptyRows === 1 ? 'rad' : 'rader'}`,
        description: 'Rensar helt tomma rader utan att röra din data.',
        params: {}
      });
    }

    if (whitespaceCells > 0) {
      issues.push({
        severity: 'low',
        title: `${whitespaceCells} celler har extra mellanslag/skräptecken`,
        detail: 'Extra mellanslag gör att XLETAUPP och ANTAL.OM inte matchar som de ska.'
      });
      localActions.push({
        id: 'local-clean-ws',
        type: 'clean_whitespace',
        title: 'Rensa extra mellanslag & osynligt skräp',
        description: 'Städar textceller (rör aldrig Artnr eller Benämning).',
        params: {}
      });
    }

    if (exactDuplicates > 0) {
      issues.push({
        severity: 'high',
        title: `${exactDuplicates} exakta ${exactDuplicates === 1 ? 'dubblettrad' : 'dubblettrader'}`,
        detail: 'Risk att antal, saldon eller statistik dubbelräknas.'
      });
      localActions.push({
        id: 'local-dedupe',
        type: 'remove_duplicates',
        title: `Ta bort ${exactDuplicates} exakta ${exactDuplicates === 1 ? 'dubblettrad' : 'dubblettrader'}`,
        description: 'Behåller första förekomsten av varje unik rad.',
        params: {}
      });
    }

    if (duplicateIds > 0) {
      issues.push({
        severity: 'high',
        title: `${duplicateIds} dubbletter i "${headers[idIdx]}"`,
        detail: 'Samma individnr/serienummer förekommer flera gånger i listan.'
      });
    }

    if (negativeStock > 0) {
      issues.push({
        severity: 'high',
        title: `${negativeStock} rader med negativt värde i "${headers[saldoIdx]}"`,
        detail: 'Kontrollera lagersaldon – negativa tal tyder ofta på missad inleverans eller felbokning.'
      });
    }

    if (lowStock > 0 && saldoIdx !== -1 && minIdx !== -1) {
      issues.push({
        severity: 'high',
        title: `${lowStock} rader under min-lager (${headers[saldoIdx]} < ${headers[minIdx]})`,
        detail: 'Dessa artiklar behöver ses över för inköp eller påfyllning.'
      });
      if (findColIndexByName(headers, 'Inköpsstatus') === -1) {
        localActions.push({
          id: 'local-inkopsstatus',
          type: 'add_calculated_column',
          title: 'Lägg till kolumn: "Inköpsstatus"',
          description: `Flaggar automatiskt "Beställ (X st)" när ${headers[saldoIdx]} < ${headers[minIdx]}.`,
          params: {
            mode: 'low_stock_status',
            newColName: 'Inköpsstatus',
            saldoCol: headers[saldoIdx],
            minCol: headers[minIdx]
          }
        });
      }
    }

    if (missingStatus > 0) {
      issues.push({
        severity: 'medium',
        title: `${missingStatus} rader saknar värde i "${headers[statusIdx]}"`,
        detail: 'Tomma statusceller gör att rader lätt glöms bort i rekond eller uppföljning.'
      });
    }

    casingIssueCols.forEach((ci, idx) => {
      const sample = ci.variants[0].join(' / ');
      issues.push({
        severity: 'medium',
        title: `Olika stavning i "${ci.col}" (${sample})`,
        detail: 'Olika stor/liten bokstav delar upp samma kategori i statistik och pivottabeller.'
      });
      localActions.push({
        id: 'local-casing-' + idx,
        type: 'normalize_casing',
        title: `Ena stavning i "${ci.col}"`,
        description: `Slår ihop varianter (t.ex. ${sample}) till en enhetlig stavning.`,
        params: { column: ci.col }
      });
    });

    numericStringCols.forEach((nc, idx) => {
      issues.push({
        severity: 'medium',
        title: `${nc.count} tal lagrade som text i "${nc.col}"`,
        detail: 'Tal som text gör att SUMMA och jämförelser i Excel ger fel resultat.'
      });
      localActions.push({
        id: 'local-num-' + idx,
        type: 'fix_numeric_strings',
        title: `Konvertera text-siffror i "${nc.col}" till riktiga tal`,
        description: 'Gör kolumnen redo för summering och sortering i Excel.',
        params: { column: nc.col }
      });
    });

    // Erbjud alltid ett sammanfattningsblad om det inte redan skapats
    const groupCol = statusIdx !== -1 ? headers[statusIdx] : (headers.find(h => !isProtectedColumn(h)) || headers[0]);
    localActions.push({
      id: 'local-summary-sheet',
      type: 'create_summary_sheet',
      title: 'Skapa nytt blad: "Statistik & Översikt"',
      description: `Skapar ett tydligt översiktsblad med nyckeltal och fördelning per ${groupCol || 'kolumn'}.`,
      params: {
        sheetName: 'Statistik & Översikt',
        groupBy: groupCol || ''
      }
    });

    return {
      totalRows: rows.length,
      nonEmptyRows: rows.length - emptyRows,
      emptyRows,
      whitespaceCells,
      exactDuplicates,
      duplicateIds,
      negativeStock,
      lowStock,
      missingStatus,
      protectedCols,
      saldoCol: saldoIdx !== -1 ? headers[saldoIdx] : null,
      minCol: minIdx !== -1 ? headers[minIdx] : null,
      statusCol: statusIdx !== -1 ? headers[statusIdx] : null,
      issues,
      localActions
    };
  }

  // ==================== SÄKER ÅTGÄRDSMOTOR (1-KLICK) ====================
  function applyActionToWorkbook(sheets, activeIdx, action) {
    const nextSheets = cloneSheets(sheets);
    const sheet = nextSheets[activeIdx];
    if (!sheet || !action || !action.type) {
      return { sheets: nextSheets, activeIdx, summary: 'Ingen ändring gjord.' };
    }

    const params = action.params || {};
    const headers = sheet.headers;

    switch (action.type) {
      case 'remove_empty_rows': {
        const before = sheet.rows.length;
        sheet.rows = sheet.rows.filter(r => !isRowEmpty(r));
        const removed = before - sheet.rows.length;
        return { sheets: nextSheets, activeIdx, summary: `Tog bort ${removed} tomma rader.` };
      }

      case 'clean_whitespace': {
        let changed = 0;
        sheet.rows = sheet.rows.map(row => row.map((cell, ci) => {
          if (isProtectedColumn(headers[ci])) return cell; // HÅRT SKYDD!
          if (typeof cell !== 'string') return cell;
          const cleaned = cell
            .replace(/\u00A0/g, ' ')
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .replace(/[ \t]+/g, ' ')
            .trim();
          if (cleaned !== cell) changed++;
          return cleaned;
        }));
        return { sheets: nextSheets, activeIdx, summary: `Städade ${changed} celler (Artnr & Benämning orörda).` };
      }

      case 'remove_duplicates': {
        const before = sheet.rows.length;
        const seen = new Set();
        sheet.rows = sheet.rows.filter(r => {
          if (isRowEmpty(r)) return true;
          const key = r.map(c => String(c ?? '').trim()).join('\x1f');
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const removed = before - sheet.rows.length;
        return { sheets: nextSheets, activeIdx, summary: `Tog bort ${removed} dubblettrader.` };
      }

      case 'normalize_casing': {
        const ci = findColIndexByName(headers, params.column);
        if (ci === -1 || isProtectedColumn(headers[ci])) {
          return { sheets: nextSheets, activeIdx, summary: 'Kolumnen kunde inte ändras (saknas eller är skyddad).' };
        }
        // Räkna vanligaste varianten per lowercase-nyckel
        const counts = new Map();
        sheet.rows.forEach(r => {
          const val = String(r[ci] ?? '').replace(/\s+/g, ' ').trim();
          if (!val) return;
          const low = val.toLowerCase();
          if (!counts.has(low)) counts.set(low, new Map());
          const m = counts.get(low);
          m.set(val, (m.get(val) || 0) + 1);
        });
        const canonical = new Map();
        counts.forEach((m, low) => {
          let best = '';
          let bestCount = -1;
          m.forEach((cnt, variant) => {
            if (cnt > bestCount || (cnt === bestCount && /^[A-ZÅÄÖ]/.test(variant))) {
              best = variant;
              bestCount = cnt;
            }
          });
          canonical.set(low, best);
        });
        let changed = 0;
        sheet.rows.forEach(r => {
          const raw = r[ci];
          if (typeof raw !== 'string') return;
          const trimmed = raw.replace(/\s+/g, ' ').trim();
          const best = canonical.get(trimmed.toLowerCase());
          if (best && best !== raw) {
            r[ci] = best;
            changed++;
          }
        });
        return { sheets: nextSheets, activeIdx, summary: `Enade stavning i "${headers[ci]}" (${changed} celler uppdaterade).` };
      }

      case 'fix_numeric_strings': {
        const ci = findColIndexByName(headers, params.column);
        if (ci === -1 || isProtectedColumn(headers[ci])) {
          return { sheets: nextSheets, activeIdx, summary: 'Kolumnen kunde inte konverteras (saknas eller är skyddad).' };
        }
        let changed = 0;
        sheet.rows.forEach(r => {
          if (typeof r[ci] === 'string') {
            const n = toNumber(r[ci]);
            if (n !== null) {
              r[ci] = n;
              changed++;
            }
          }
        });
        return { sheets: nextSheets, activeIdx, summary: `Konverterade ${changed} text-siffror i "${headers[ci]}" till riktiga tal.` };
      }

      case 'sort_by_column': {
        const ci = findColIndexByName(headers, params.column);
        if (ci === -1) return { sheets: nextSheets, activeIdx, summary: 'Hittade inte kolumnen att sortera på.' };
        const dir = String(params.direction || 'asc').toLowerCase() === 'desc' ? -1 : 1;
        sheet.rows.sort((a, b) => {
          const emptyA = isRowEmpty(a);
          const emptyB = isRowEmpty(b);
          if (emptyA && emptyB) return 0;
          if (emptyA) return 1;
          if (emptyB) return -1;
          const na = toNumber(a[ci]);
          const nb = toNumber(b[ci]);
          if (na !== null && nb !== null) return (na - nb) * dir;
          return String(a[ci] ?? '').localeCompare(String(b[ci] ?? ''), 'sv', { numeric: true, sensitivity: 'base' }) * dir;
        });
        return { sheets: nextSheets, activeIdx, summary: `Sorterade på "${headers[ci]}" (${dir === 1 ? 'stigande' : 'fallande'}).` };
      }

      case 'filter_rows': {
        const ci = findColIndexByName(headers, params.column);
        if (ci === -1) return { sheets: nextSheets, activeIdx, summary: 'Hittade inte kolumnen att filtrera på.' };
        const op = params.operator || 'equals';
        const val = String(params.value ?? '').trim().toLowerCase();
        const before = sheet.rows.length;
        sheet.rows = sheet.rows.filter(r => {
          if (isRowEmpty(r)) return false;
          const cellStr = String(r[ci] ?? '').trim().toLowerCase();
          if (op === 'equals') return cellStr === val;
          if (op === 'not_equals') return cellStr !== val;
          if (op === 'contains') return cellStr.includes(val);
          if (op === 'not_contains') return !cellStr.includes(val);
          if (op === 'lt_col') {
            const otherIdx = findColIndexByName(headers, params.otherColumn);
            if (otherIdx === -1) return true;
            const n1 = toNumber(r[ci]);
            const n2 = toNumber(r[otherIdx]);
            return n1 !== null && n2 !== null && n1 < n2;
          }
          return true;
        });
        return { sheets: nextSheets, activeIdx, summary: `Filtrerade rader: ${sheet.rows.length} av ${before} rader behölls.` };
      }

      case 'add_calculated_column': {
        const colName = String(params.newColName || 'Ny kolumn').trim();
        if (isProtectedColumn(colName)) {
          return { sheets: nextSheets, activeIdx, summary: 'Kan inte skapa/skriva över en skyddad kolumn.' };
        }
        const existingIdx = findColIndexByName(headers, colName);
        const targetIdx = existingIdx !== -1 ? existingIdx : headers.length;
        if (existingIdx === -1) headers.push(colName);

        const mode = params.mode || 'low_stock_status';
        const saldoIdx = findColIndexByName(headers, params.saldoCol || params.colA);
        const minIdx = findColIndexByName(headers, params.minCol || params.colB);

        sheet.rows.forEach(r => {
          while (r.length < headers.length) r.push('');
          if (isRowEmpty(r)) {
            r[targetIdx] = '';
            return;
          }
          const a = saldoIdx !== -1 ? toNumber(r[saldoIdx]) : null;
          const b = minIdx !== -1 ? toNumber(r[minIdx]) : null;

          if (mode === 'low_stock_status' && a !== null && b !== null) {
            r[targetIdx] = a < b ? `Beställ (${b - a} st)` : 'OK';
          } else if (mode === 'order_need' && a !== null && b !== null) {
            r[targetIdx] = a < b ? (b - a) : 0;
          } else if (mode === 'diff' && a !== null && b !== null) {
            r[targetIdx] = a - b;
          } else if (mode === 'negative_flag' && a !== null) {
            r[targetIdx] = a < 0 ? 'Negativt saldo!' : 'OK';
          } else {
            r[targetIdx] = '';
          }
        });
        return { sheets: nextSheets, activeIdx, summary: `Lade till kolumnen "${colName}".` };
      }

      case 'create_summary_sheet': {
        const summaryName = String(params.sheetName || 'Statistik & Översikt').slice(0, 31);
        const local = analyzeSheetLocally(sheet);
        const nonEmpty = sheet.rows.filter(r => !isRowEmpty(r));
        const summaryRows = [
          ['Totalt antal datarader', nonEmpty.length, `Från bladet "${sheet.name}"`],
          ['Tomma rader', local.emptyRows, local.emptyRows > 0 ? 'Bör rensas innan delning' : 'Inga tomrader'],
          ['Exakta dubbletter', local.exactDuplicates, local.exactDuplicates > 0 ? 'Kontrollera dubbelräkning' : 'Inga dubbletter']
        ];

        if (local.saldoCol) {
          const sIdx = findColIndexByName(headers, local.saldoCol);
          const totalSaldo = nonEmpty.reduce((acc, r) => acc + (toNumber(r[sIdx]) || 0), 0);
          summaryRows.push([`Summa ${local.saldoCol}`, totalSaldo, 'Totalt över alla rader']);
        }
        if (local.negativeStock > 0) {
          summaryRows.push(['Negativa saldon', local.negativeStock, 'Kräver kontroll']);
        }
        if (local.minCol) {
          summaryRows.push(['Under min-lager (Inköpsbehov)', local.lowStock, local.lowStock > 0 ? 'Artiklar som bör beställas' : 'Alla över min-lager']);
        }

        // Gruppering per vald kolumn (t.ex. Status eller Benämning)
        const groupIdx = findColIndexByName(headers, params.groupBy || local.statusCol || '');
        if (groupIdx !== -1) {
          const counts = new Map();
          const saldoIdx = local.saldoCol ? findColIndexByName(headers, local.saldoCol) : -1;
          nonEmpty.forEach(r => {
            const k = String(r[groupIdx] ?? '').trim() || '(Saknar värde)';
            if (!counts.has(k)) counts.set(k, { rows: 0, sum: 0 });
            const entry = counts.get(k);
            entry.rows++;
            if (saldoIdx !== -1) entry.sum += (toNumber(r[saldoIdx]) || 0);
          });
          summaryRows.push(['', '', '']);
          summaryRows.push([`Fördelning per ${headers[groupIdx]}`, 'Antal rader', saldoIdx !== -1 ? `Summa ${headers[saldoIdx]}` : '']);
          Array.from(counts.entries())
            .sort((a, b) => b[1].rows - a[1].rows)
            .slice(0, 40)
            .forEach(([label, stat]) => {
              summaryRows.push([label, stat.rows, saldoIdx !== -1 ? stat.sum : '']);
            });
        }

        const existingSummaryIdx = nextSheets.findIndex(s => s.name === summaryName);
        const newSheet = {
          name: summaryName,
          headers: ['Nyckeltal / Kategori', 'Värde', 'Kommentar'],
          rows: summaryRows,
          isGenerated: true
        };

        let nextActiveIdx = activeIdx;
        if (existingSummaryIdx !== -1) {
          nextSheets[existingSummaryIdx] = newSheet;
          nextActiveIdx = existingSummaryIdx;
        } else {
          nextSheets.push(newSheet);
          nextActiveIdx = nextSheets.length - 1;
        }
        return { sheets: nextSheets, activeIdx: nextActiveIdx, summary: `Skapade sammanfattningsbladet "${summaryName}".` };
      }

      default:
        return { sheets: nextSheets, activeIdx, summary: 'Okänd åtgärdstyp.' };
    }
  }

  // ==================== AI-ANROP (GEMINI & OPENAI) ====================
  function parseAiJsonResponse(rawText) {
    const cleaned = String(rawText || '')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();

    try {
      return JSON.parse(cleaned);
    } catch (e) {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error('Kunde inte tolka AI-svaret som strukturerat förslag.');
    }
  }

  function buildAiExpertPrompt(sheet, local, selectedColIndices, focus, customInstruction, isAdjustment) {
    const allowedHeaders = selectedColIndices.map(i => sheet.headers[i]);
    const sampleRows = sheet.rows
      .filter(r => !isRowEmpty(r))
      .slice(0, MAX_AI_SAMPLE_ROWS)
      .map(r => selectedColIndices.map(i => r[i] ?? ''));

    const payload = {
      fokus: focus,
      bladnamn: sheet.name,
      totaltAntalRader: local.totalRows,
      skyddadeKolumner_FAR_ALDRIG_ANDRAS: local.protectedCols,
      kolumner: allowedHeaders,
      lokalHalsokontroll: {
        tommaRader: local.emptyRows,
        cellerMedExtraMellanslag: local.whitespaceCells,
        exaktaDubbletter: local.exactDuplicates,
        dubbletterIndividSerienr: local.duplicateIds,
        negativaSaldon: local.negativeStock,
        underMinLager: local.lowStock,
        saknarStatus: local.missingStatus
      },
      stickprovRader: sampleRows
    };

    const sys = [
      'Du är en senior svensk Excel- och verksamhetsexpert specialiserad på LAGER, REKOND, INKÖP och STATISTIK.',
      'Du analyserar strukturen och ett litet stickprov ur användarens Excel-fil för att hitta fel, föreslå justeringar och ge tips som ger filen mer lyft, enkelhet, klarhet och struktur.',
      'HÅRDA REGLER:',
      '1. Svara ALLTID med enbart giltig JSON (ingen markdown utanför JSON) enligt schemat nedan.',
      '2. Använd ALLTID svenska och svenska Excel-funktionsnamn med semikolon (;) i swedishFormula.',
      '3. Föreslå ALDRIG åtgärder som ändrar värden i skyddade kolumner (Artnr, Benämning).',
      '4. Tillåtna action.type i suggestedActions:',
      '   - "remove_empty_rows" (params: {})',
      '   - "clean_whitespace" (params: {})',
      '   - "remove_duplicates" (params: {})',
      '   - "normalize_casing" (params: { "column": "<exakt kolumnnamn>" })',
      '   - "fix_numeric_strings" (params: { "column": "<exakt kolumnnamn>" })',
      '   - "sort_by_column" (params: { "column": "<exakt kolumnnamn>", "direction": "asc"|"desc" })',
      '   - "filter_rows" (params: { "column": "<kolumn>", "operator": "equals"|"not_equals"|"contains"|"not_contains"|"lt_col", "value": "<värde>", "otherColumn": "<vid lt_col>" })',
      '   - "add_calculated_column" (params: { "mode": "low_stock_status"|"order_need"|"diff"|"negative_flag", "newColName": "<namn>", "saldoCol": "<kolumnA>", "minCol": "<kolumnB>" })',
      '   - "create_summary_sheet" (params: { "sheetName": "Statistik & Översikt", "groupBy": "<kolumnnamn>" })',
      'JSON-SCHEMA:',
      '{',
      '  "summary": "Kort expertbedömning på 2-3 meningar på enkel svenska.",',
      '  "issues": [ { "severity": "high"|"medium"|"low", "title": "...", "detail": "..." } ],',
      '  "tips": [ { "title": "...", "detail": "...", "swedishFormula": "=VALFRI_SVENSK_FORMEL" } ],',
      '  "suggestedActions": [ { "type": "...", "title": "...", "description": "...", "params": { ... } } ]',
      '}'
    ].join('\n');

    const userMsg = isAdjustment
      ? `Användaren ber om följande justering på filen: "${customInstruction}".\nSkapa konkreta suggestedActions som löser exakt detta (plus kort summary).\n\nFildata:\n${JSON.stringify(payload)}`
      : `Analysera denna fil med fokus på ${focus}.${customInstruction ? ` Användarens egen önskan: "${customInstruction}".` : ''}\nHitta verksamhetsfel (lager/rekond/inköp/statistik), ge 3-4 vassa tips för mer lyft/klarhet/struktur och föreslå 2-5 säkra 1-klicks-åtgärder.\n\nFildata:\n${JSON.stringify(payload)}`;

    return { sys, userMsg };
  }

  async function callAiProvider(sysPrompt, userPrompt) {
    let apiKey = '';
    let provider = 'gemini';
    try {
      apiKey = localStorage.getItem(STORAGE_KEYS.aiKey) || '';
      provider = localStorage.getItem(STORAGE_KEYS.aiProvider) || 'gemini';
    } catch (e) {}

    if (!apiKey.trim()) {
      throw new Error('Ingen API-nyckel hittades. Gå till fliken "AI Excel-expert" och spara din Gemini- eller OpenAI-nyckel först.');
    }

    if (provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt }
          ]
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      return data?.choices?.[0]?.message?.content || '';
    }

    // Standard: Google Gemini med automatisk modellupptäckt (framtidssäker)
    async function discoverGeminiModels(key) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
        if (!res.ok) return [];
        const data = await res.json();
        const models = (data.models || [])
          .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map(m => String(m.name || '').replace(/^models\//, ''))
          .filter(name => /gemini/i.test(name) && !/(embedding|tts|audio|image|robotics|computer-use)/i.test(name));
        models.sort((a, b) => {
          const aFlash = /flash/i.test(a) && !/lite/i.test(a) ? 2 : (/flash/i.test(a) ? 1 : 0);
          const bFlash = /flash/i.test(b) && !/lite/i.test(b) ? 2 : (/flash/i.test(b) ? 1 : 0);
          if (bFlash !== aFlash) return bFlash - aFlash;
          return b.localeCompare(a, 'en', { numeric: true });
        });
        return models.slice(0, 5);
      } catch (e) {
        return [];
      }
    }

    const payload = {
      systemInstruction: { parts: [{ text: sysPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1600 }
    };

    const tried = new Set();
    let lastErr = null;

    async function tryList(list) {
      for (const model of list) {
        if (!model || tried.has(model)) continue;
        tried.add(model);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          state._cachedGeminiModel = model;
          const data = await res.json();
          return data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
        }
        const err = await res.json().catch(() => ({}));
        const msg = err?.error?.message || `HTTP ${res.status}`;
        lastErr = new Error(msg);
        const isModelMissing = res.status === 404 || /no longer available|not found|not supported/i.test(msg);
        if (!isModelMissing) throw lastErr;
      }
      return null;
    }

    const initial = state._cachedGeminiModel
      ? [state._cachedGeminiModel]
      : ['gemini-flash-latest', 'gemini-2.5-flash'];
    const first = await tryList(initial);
    if (first !== null) return first;

    const discovered = await discoverGeminiModels(apiKey);
    const second = await tryList(discovered);
    if (second !== null) return second;

    throw lastErr || new Error('Kunde inte kontakta Gemini API.');
  }

  // ==================== TILLSTÅND ====================
  const state = {
    fileName: '',
    originalSheets: [],
    sheets: [],
    activeSheetIdx: 0,
    history: [], // snapshots för Ångra
    appliedLog: [], // textlogg över gjorda ändringar
    focus: 'Auto',
    customGoal: '',
    excludedAiCols: new Set(),
    aiLoading: false,
    aiError: '',
    aiResult: null, // { summary, issues, tips, suggestedActions }
    adjustPrompt: ''
  };

  function getActiveSheet() {
    return state.sheets[state.activeSheetIdx] || null;
  }

  function hasApiKey() {
    try { return Boolean((localStorage.getItem(STORAGE_KEYS.aiKey) || '').trim()); } catch (e) { return false; }
  }

  // ==================== FILINLÄSNING ====================
  function loadWorkbookFromSheetJS(wb, fileName) {
    const parsedSheets = [];
    (wb.SheetNames || []).forEach(name => {
      const ws = wb.Sheets[name];
      if (!ws) return;
      const aoa = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      if (!aoa.length) return;
      // Hitta första icke-tomma raden som rubrikrad
      let headerIdx = aoa.findIndex(r => !isRowEmpty(r));
      if (headerIdx === -1) headerIdx = 0;
      const rawHeaders = aoa[headerIdx] || [];
      const colCount = Math.max(rawHeaders.length, ...aoa.slice(headerIdx + 1).map(r => r.length));
      const headers = [];
      for (let i = 0; i < colCount; i++) {
        const h = String(rawHeaders[i] ?? '').trim();
        headers.push(h || `Kolumn ${i + 1}`);
      }
      const rows = aoa.slice(headerIdx + 1).map(r => {
        const padded = [];
        for (let i = 0; i < colCount; i++) padded.push(r[i] !== undefined ? r[i] : '');
        return padded;
      });
      parsedSheets.push({ name, headers, rows, isGenerated: false });
    });

    if (!parsedSheets.length) {
      if (typeof window.showToast === 'function') window.showToast('Kunde inte hitta någon data i filen.');
      return;
    }

    state.fileName = fileName;
    state.originalSheets = cloneSheets(parsedSheets);
    state.sheets = cloneSheets(parsedSheets);
    state.activeSheetIdx = 0;
    state.history = [];
    state.appliedLog = [];
    state.excludedAiCols = new Set();
    state.aiResult = null;
    state.aiError = '';
    render();
  }

  function loadDemoWorkbook() {
    const demoSheet = {
      name: 'Lagerdata',
      headers: ['Artnr', 'Benämning', 'Status', 'Saldo', 'Min-lager'],
      rows: [
        ['83322', 'Läkemedelsautomat Evondos E300', '  Klar för utleverans  ', 3, 5],
        ['83322', 'Läkemedelsautomat Evondos E300', '  Klar för utleverans  ', 3, 5],
        ['', '', '', '', ''],
        ['86385', 'Batteripack 86385', 'Lager', ' 42 ', 20],
        ['90341', 'Laddstation E300', 'väntar rekond', 2, 6],
        ['81549', 'Trygghetslarm Careium', 'Väntar rekond', 9, 8],
        ['82730', 'Sensor dörrlarm', 'Lager', -1, 10]
      ],
      isGenerated: false
    };
    state.fileName = 'Exempel_Lager_Rekond.xlsx';
    state.originalSheets = cloneSheets([demoSheet]);
    state.sheets = cloneSheets([demoSheet]);
    state.activeSheetIdx = 0;
    state.history = [];
    state.appliedLog = [];
    state.excludedAiCols = new Set();
    state.aiResult = null;
    state.aiError = '';
    render();
  }

  // ==================== RENDERING ====================
  function render() {
    const container = document.getElementById('eh-subview-analyze');
    if (!container) return;

    const sheet = getActiveSheet();

    if (!sheet) {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-600 hover:border-emerald-500 dark:hover:border-emerald-400 bg-slate-50/80 dark:bg-slate-900/60 p-8 sm:p-10 text-center transition"
            id="eh-analyze-dropzone">
            <input id="eh-analyze-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalExcelAnalyzer.handleFileInput(event)" />
            <div class="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-2xl mb-3">
              <i class="fa-solid fa-file-excel"></i>
            </div>
            <div class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">Ladda upp en Excel- eller CSV-fil för expertanalys</div>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-lg mx-auto">
              Få direkt lokal felkoll + AI-förslag för <strong>Lager, Rekond, Inköp och Statistik</strong>, applicera 1-klicks-förbättringar och exportera en snyggare <code>.xlsx</code>-fil.
            </p>
            <div class="flex flex-wrap items-center justify-center gap-2.5 mt-5">
              <button type="button" onclick="document.getElementById('eh-analyze-file-input').click()"
                class="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm shadow-emerald-600/25 transition inline-flex items-center gap-2">
                <i class="fa-solid fa-upload"></i>
                <span>Välj Excel-fil (.xlsx / .xls / .csv)</span>
              </button>
              <button type="button" onclick="window.portalExcelAnalyzer.loadDemo()"
                class="h-10 px-4 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition inline-flex items-center gap-2">
                <i class="fa-solid fa-flask text-sky-400"></i>
                <span>Testa med exempelfil</span>
              </button>
            </div>
            <div class="mt-4 text-[11px] text-slate-400 flex flex-wrap items-center justify-center gap-4">
              <span><i class="fa-solid fa-lock text-emerald-400 mr-1"></i>Artnr &amp; Benämning skyddas alltid</span>
              <span><i class="fa-solid fa-shield-halved text-sky-400 mr-1"></i>Bara struktur + 15-raders stickprov skickas till AI</span>
            </div>
          </div>
        </div>
      `;
      bindDropzone();
      return;
    }

    const local = analyzeSheetLocally(sheet);
    const keyReady = hasApiKey();
    const allActions = [
      ...(state.aiResult?.suggestedActions || []).map((a, i) => ({ ...a, _source: 'ai', _id: 'ai-' + i })),
      ...local.localActions.map(a => ({ ...a, _source: 'local', _id: a.id }))
    ];
    // Deduplicera enkla typer (t.ex. om både AI och lokal föreslog remove_empty_rows)
    const seenTypes = new Set();
    const mergedActions = allActions.filter(a => {
      const k = a.type + '|' + JSON.stringify(a.params || {});
      if (seenTypes.has(k)) return false;
      seenTypes.add(k);
      return true;
    });

    const allIssues = [
      ...(state.aiResult?.issues || []).map(x => ({ ...x, _fromAi: true })),
      ...local.issues.map(x => ({ ...x, _fromAi: false }))
    ];

    container.innerHTML = `
      <div class="space-y-4">
        <!-- Filhuvud + Fokus + Kontroller -->
        <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <i class="fa-solid fa-file-excel"></i>
              </div>
              <div class="min-w-0">
                <div class="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">${esc(state.fileName)}</div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                  <span>${state.sheets.length} ${state.sheets.length === 1 ? 'blad' : 'blad'}</span>
                  ${local.protectedCols.length ? `<span class="text-emerald-500 dark:text-emerald-400 font-semibold"><i class="fa-solid fa-lock text-[10px] mr-1"></i>Skyddade: ${esc(local.protectedCols.join(', '))}</span>` : ''}
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <input id="eh-analyze-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalExcelAnalyzer.handleFileInput(event)" />
              <button type="button" onclick="document.getElementById('eh-analyze-file-input').click()"
                class="h-8 px-3 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition inline-flex items-center gap-1.5">
                <i class="fa-solid fa-folder-open"></i>
                <span>Byt fil</span>
              </button>
              ${state.history.length ? `
                <button type="button" onclick="window.portalExcelAnalyzer.undo()"
                  class="h-8 px-3 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition inline-flex items-center gap-1.5">
                  <i class="fa-solid fa-rotate-left"></i>
                  <span>Ångra (${state.history.length})</span>
                </button>
                <button type="button" onclick="window.portalExcelAnalyzer.resetWorkbook()"
                  class="h-8 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 dark:text-amber-300 border border-amber-500/30 text-xs font-semibold transition inline-flex items-center gap-1.5">
                  <i class="fa-solid fa-arrow-rotate-left"></i>
                  <span>Återställ</span>
                </button>
              ` : ''}
              <button type="button" onclick="window.portalExcelAnalyzer.openExportPreview()"
                class="h-8 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm shadow-emerald-600/25 transition inline-flex items-center gap-1.5">
                <i class="fa-solid fa-file-export"></i>
                <span>Exportera (.xlsx)</span>
              </button>
            </div>
          </div>

          <!-- Fokusområde + Egen önskan + Analysera med AI -->
          <div class="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-700/70">
            <span class="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Fokus:</span>
            <div class="flex flex-wrap items-center gap-1">
              ${FOCUS_AREAS.map(f => `
                <button type="button" onclick="window.portalExcelAnalyzer.setFocus('${f.id}')"
                  class="h-8 px-2.5 rounded-xl text-xs font-semibold border transition inline-flex items-center gap-1.5 ${state.focus === f.id
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'}">
                  <i class="fa-solid ${f.icon} text-[10px]"></i>
                  <span>${f.label}</span>
                </button>
              `).join('')}
            </div>

            <input id="eh-analyze-goal" type="text" value="${esc(state.customGoal)}"
              oninput="window.portalExcelAnalyzer.setCustomGoal(this.value)"
              placeholder="Valfri önskan, t.ex. 'Gör tydlig inför veckomöte' eller 'Vad behöver beställas?'..."
              class="flex-1 min-w-[220px] h-8 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50" />

            <button type="button" onclick="window.portalExcelAnalyzer.runAiAnalysis()" ${state.aiLoading ? 'disabled' : ''}
              class="h-8 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold shadow-sm shadow-indigo-600/25 transition inline-flex items-center gap-1.5 shrink-0">
              <i class="fa-solid ${state.aiLoading ? 'fa-spinner fa-spin' : 'fa-robot'}"></i>
              <span>${state.aiLoading ? 'Analyserar...' : 'Analysera med AI'}</span>
            </button>
          </div>

          <!-- Kolumnfilter för integritet -->
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span class="font-semibold"><i class="fa-solid fa-shield-halved text-sky-400 mr-1"></i>Kolumner i AI-stickprov (max 15 rader):</span>
            ${sheet.headers.map((h, i) => {
              const checked = !state.excludedAiCols.has(i);
              return `
                <label class="inline-flex items-center gap-1 cursor-pointer ${checked ? 'text-slate-700 dark:text-slate-200' : 'line-through opacity-60'}">
                  <input type="checkbox" ${checked ? 'checked' : ''} onchange="window.portalExcelAnalyzer.toggleAiCol(${i}, this.checked)" class="accent-indigo-500 rounded cursor-pointer" />
                  <span>${esc(h)}</span>
                </label>
              `;
            }).join('')}
          </div>

          ${!keyReady ? `
            <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-500 dark:text-amber-300">
              <span><i class="fa-solid fa-key mr-1.5"></i>Lokal felkoll fungerar direkt! För AI-tips &amp; smarta justeringar, lägg in din Gemini-nyckel under <strong>AI Excel-expert</strong>.</span>
              <button type="button" onclick="window.portalExcelHjalpen.setSubTab('ai')" class="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-bold transition">Lägg in nyckel →</button>
            </div>
          ` : ''}

          ${state.aiError ? `
            <div class="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
              <i class="fa-solid fa-triangle-exclamation mr-1.5"></i>${esc(state.aiError)}
            </div>
          ` : ''}
        </div>

        <!-- Lokal hälsokontroll (4 KPI-kort) -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5">
            <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Rader i aktivt blad</div>
            <div class="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">${local.nonEmptyRows} <span class="text-xs font-normal text-slate-400">(${sheet.headers.length} kol)</span></div>
          </div>
          <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5">
            <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Tomrader &amp; skräp</div>
            <div class="text-lg font-extrabold font-mono tabular-nums mt-0.5 ${(local.emptyRows + local.whitespaceCells) > 0 ? 'text-amber-400' : 'text-emerald-400'}">${(local.emptyRows + local.whitespaceCells) > 0 ? `${local.emptyRows} rad / ${local.whitespaceCells} cell` : '0 (Rent!)'}</div>
          </div>
          <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5">
            <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Dubbletter</div>
            <div class="text-lg font-extrabold font-mono tabular-nums mt-0.5 ${(local.exactDuplicates + local.duplicateIds) > 0 ? 'text-rose-400' : 'text-emerald-400'}">${(local.exactDuplicates + local.duplicateIds) > 0 ? `${local.exactDuplicates} rad / ${local.duplicateIds} ID` : '0 (Unika!)'}</div>
          </div>
          <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5">
            <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Lager / Felvarningar</div>
            <div class="text-lg font-extrabold font-mono tabular-nums mt-0.5 ${(local.lowStock + local.negativeStock) > 0 ? 'text-rose-400' : 'text-emerald-400'}">${(local.lowStock + local.negativeStock) > 0 ? `${local.lowStock} låg / ${local.negativeStock} neg` : `${allIssues.length} tips`}</div>
          </div>
        </div>

        <!-- Huvuddel: Tabellförhandsvisning (vänster) + Expertpanel (höger) -->
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <!-- Vänster: Förhandsvisning av blad -->
          <div class="xl:col-span-7 flex flex-col rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-700/80 bg-white/70 dark:bg-slate-900/90">
              <div class="flex flex-wrap items-center gap-1.5">
                ${state.sheets.map((s, idx) => `
                  <button type="button" onclick="window.portalExcelAnalyzer.setActiveSheet(${idx})"
                    class="h-7 px-3 rounded-lg text-xs font-bold transition inline-flex items-center gap-1.5 ${idx === state.activeSheetIdx
                      ? (s.isGenerated ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white')
                      : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-white'}">
                    <i class="fa-solid ${s.isGenerated ? 'fa-chart-pie' : 'fa-table'} text-[10px]"></i>
                    <span>${esc(s.name)}</span>
                  </button>
                `).join('')}
              </div>
              <span class="text-[11px] font-mono text-slate-400 tabular-nums">Visar ${Math.min(sheet.rows.length, MAX_PREVIEW_ROWS)} av ${sheet.rows.length} rader</span>
            </div>

            <div class="overflow-auto max-h-[480px]">
              <table class="w-full text-xs text-left border-collapse">
                <thead class="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 z-10">
                  <tr>
                    <th class="py-2 px-2.5 text-[10px] font-bold text-slate-400 w-9 text-right border-r border-slate-200/70 dark:border-slate-700/70">#</th>
                    ${sheet.headers.map(h => `
                      <th class="py-2 px-2.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        ${esc(h)}${isProtectedColumn(h) ? ' <i class="fa-solid fa-lock text-[9px] text-emerald-400" title="Skyddad kolumn – ändras aldrig automatiskt"></i>' : ''}
                      </th>
                    `).join('')}
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-200/70 dark:divide-slate-800/80 font-mono">
                  ${sheet.rows.slice(0, MAX_PREVIEW_ROWS).map((row, ri) => {
                    const empty = isRowEmpty(row);
                    if (empty) {
                      return `<tr class="bg-amber-500/5"><td class="py-1.5 px-2.5 text-right text-[10px] text-slate-400 border-r border-slate-200/70 dark:border-slate-800">${ri + 1}</td><td colspan="${sheet.headers.length}" class="py-1.5 px-2.5 italic text-amber-400 font-sans text-[11px]">(tom rad)</td></tr>`;
                    }
                    return `
                      <tr class="hover:bg-slate-100/80 dark:hover:bg-slate-800/60">
                        <td class="py-1.5 px-2.5 text-right text-[10px] text-slate-400 border-r border-slate-200/70 dark:border-slate-800 select-none">${ri + 1}</td>
                        ${sheet.headers.map((_h, ci) => {
                          const val = row[ci] ?? '';
                          const str = String(val);
                          const isAlert = str.startsWith('Beställ') || str.startsWith('Negativt');
                          return `<td class="py-1.5 px-2.5 whitespace-nowrap max-w-[260px] truncate ${isAlert ? 'text-rose-400 font-bold' : 'text-slate-700 dark:text-slate-200'}" title="${esc(str)}">${esc(str)}</td>`;
                        }).join('')}
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>

            ${state.appliedLog.length ? `
              <div class="px-3.5 py-2 border-t border-slate-200 dark:border-slate-700/80 bg-emerald-500/10 text-[11px] text-emerald-500 dark:text-emerald-300 flex flex-wrap items-center gap-2">
                <i class="fa-solid fa-check-circle"></i>
                <span class="font-bold">Senaste ändring:</span>
                <span>${esc(state.appliedLog[state.appliedLog.length - 1])}</span>
              </div>
            ` : ''}
          </div>

          <!-- Höger: Expertbedömning, 1-klicks åtgärder, Be AI justera & Tips -->
          <div class="xl:col-span-5 space-y-3">
            ${state.aiResult?.summary ? `
              <div class="rounded-2xl bg-indigo-500/10 border border-indigo-500/30 p-3.5 text-xs text-slate-800 dark:text-slate-100 leading-relaxed">
                <div class="font-extrabold text-indigo-500 dark:text-indigo-300 mb-1 flex items-center gap-1.5">
                  <i class="fa-solid fa-robot"></i>
                  <span>AI-expertens bedömning (${esc(state.focus)})</span>
                </div>
                <p>${esc(state.aiResult.summary)}</p>
              </div>
            ` : ''}

            <!-- Be AI justera filen -->
            <form onsubmit="window.portalExcelAnalyzer.runAiAdjustment(event)"
              class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2">
              <div class="text-[11px] font-bold uppercase tracking-wider text-sky-500 dark:text-sky-400 flex items-center gap-1.5">
                <i class="fa-solid fa-sliders"></i>
                <span>Be AI justera filen efter dina behov</span>
              </div>
              <div class="flex items-center gap-1.5">
                <input id="eh-analyze-adjust-input" type="text" value="${esc(state.adjustPrompt)}"
                  oninput="window.portalExcelAnalyzer.setAdjustPrompt(this.value)"
                  placeholder="T.ex. 'Sortera lägst saldo först' eller 'Visa bara rader under min-lager'..."
                  class="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50" />
                <button type="submit" ${state.aiLoading ? 'disabled' : ''}
                  class="h-9 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold shrink-0 transition">
                  Föreslå
                </button>
              </div>
            </form>

            <!-- 1-klicks snabbåtgärder -->
            <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-bold uppercase tracking-wider text-emerald-500 dark:text-emerald-400 flex items-center gap-1.5">
                  <i class="fa-solid fa-bolt"></i>
                  <span>1-klicks förbättringar</span>
                </span>
                <span class="text-[11px] text-slate-400">${mergedActions.length} förslag</span>
              </div>
              <div class="space-y-2 max-h-[240px] overflow-y-auto pr-0.5">
                ${mergedActions.map((a, idx) => `
                  <div class="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80">
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                        ${a._source === 'ai' ? '<span class="px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-bold">AI</span>' : ''}
                        <span>${esc(a.title)}</span>
                      </div>
                      <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${esc(a.description || '')}</div>
                    </div>
                    <button type="button" onclick="window.portalExcelAnalyzer.applyMergedAction(${idx})"
                      class="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shrink-0 transition">
                      Applicera
                    </button>
                  </div>
                `).join('')}
              </div>
            </div>

            <!-- Hittade fel & avvikelser -->
            ${allIssues.length ? `
              <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2">
                <div class="text-[11px] font-bold uppercase tracking-wider text-amber-500 dark:text-amber-400 flex items-center gap-1.5">
                  <i class="fa-solid fa-triangle-exclamation"></i>
                  <span>Hittade fel &amp; avvikelser (${allIssues.length})</span>
                </div>
                <div class="space-y-1.5 max-h-[180px] overflow-y-auto pr-0.5">
                  ${allIssues.map(iss => {
                    const dot = iss.severity === 'high' ? 'bg-rose-500' : iss.severity === 'medium' ? 'bg-amber-400' : 'bg-sky-400';
                    return `
                      <div class="p-2 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/70 text-xs">
                        <div class="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                          <span class="w-2 h-2 rounded-full ${dot} shrink-0"></span>
                          <span>${esc(iss.title)}</span>
                        </div>
                        <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 pl-3.5">${esc(iss.detail || '')}</div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : ''}

            <!-- AI-tips för mer lyft, enkelhet & struktur -->
            ${state.aiResult?.tips?.length ? `
              <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2">
                <div class="text-[11px] font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                  <i class="fa-solid fa-lightbulb"></i>
                  <span>Tips för mer lyft, enkelhet &amp; klarhet</span>
                </div>
                <div class="space-y-2">
                  ${state.aiResult.tips.map((tip, tIdx) => `
                    <div class="p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/70 text-xs space-y-1.5">
                      <div class="font-bold text-slate-800 dark:text-slate-100">${esc(tip.title)}</div>
                      <div class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">${esc(tip.detail)}</div>
                      ${tip.swedishFormula && String(tip.swedishFormula).trim().startsWith('=') ? `
                        <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-700/80">
                          <code class="text-[11px] font-mono font-semibold text-sky-300 truncate">${esc(tip.swedishFormula)}</code>
                          <button type="button" id="eh-tip-copy-${tIdx}" onclick="window.portalExcelAnalyzer.copyTipFormula(${tIdx})"
                            class="h-6 px-2 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold shrink-0">Kopiera</button>
                        </div>
                      ` : ''}
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    // Spara aktuell sammanslagen åtgärdslista för klickhantering
    state._currentMergedActions = mergedActions;
  }

  function bindDropzone() {
    const dz = document.getElementById('eh-analyze-dropzone');
    if (!dz) return;
    dz.addEventListener('dragover', e => {
      e.preventDefault();
      dz.classList.add('border-emerald-400', 'bg-emerald-500/5');
    });
    dz.addEventListener('dragleave', () => {
      dz.classList.remove('border-emerald-400', 'bg-emerald-500/5');
    });
    dz.addEventListener('drop', e => {
      e.preventDefault();
      dz.classList.remove('border-emerald-400', 'bg-emerald-500/5');
      const file = e.dataTransfer?.files?.[0];
      if (file) readUploadedFile(file);
    });
  }

  function readUploadedFile(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      if (typeof window.showToast === 'function') window.showToast('Excel-biblioteket (XLSX) är inte laddat.');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = new Uint8Array(e.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        loadWorkbookFromSheetJS(wb, file.name);
      } catch (err) {
        if (typeof window.showToast === 'function') window.showToast('Kunde inte läsa Excel-filen: ' + (err?.message || 'Okänt fel'));
      }
    };
    reader.readAsArrayBuffer(file);
  }

  // ==================== PUBLIKT API ====================
  const api = {
    render,

    handleFileInput(event) {
      const file = event?.target?.files?.[0];
      if (file) readUploadedFile(file);
      if (event?.target) event.target.value = '';
    },

    loadDemo() {
      loadDemoWorkbook();
    },

    setActiveSheet(idx) {
      if (idx >= 0 && idx < state.sheets.length) {
        state.activeSheetIdx = idx;
        state.excludedAiCols = new Set();
        render();
      }
    },

    setFocus(focus) {
      state.focus = focus;
      render();
    },

    setCustomGoal(val) {
      state.customGoal = val;
    },

    setAdjustPrompt(val) {
      state.adjustPrompt = val;
    },

    toggleAiCol(colIdx, checked) {
      if (checked) state.excludedAiCols.delete(colIdx);
      else state.excludedAiCols.add(colIdx);
      render();
    },

    applyMergedAction(index) {
      const action = state._currentMergedActions?.[index];
      if (!action) return;
      state.history.push({
        sheets: cloneSheets(state.sheets),
        activeSheetIdx: state.activeSheetIdx
      });
      const res = applyActionToWorkbook(state.sheets, state.activeSheetIdx, action);
      state.sheets = res.sheets;
      state.activeSheetIdx = res.activeIdx;
      state.appliedLog.push(res.summary);
      render();
      if (typeof window.showToast === 'function') window.showToast(res.summary);
    },

    undo() {
      const prev = state.history.pop();
      if (!prev) return;
      state.sheets = prev.sheets;
      state.activeSheetIdx = prev.activeSheetIdx;
      state.appliedLog.pop();
      render();
    },

    resetWorkbook() {
      state.sheets = cloneSheets(state.originalSheets);
      state.activeSheetIdx = 0;
      state.history = [];
      state.appliedLog = [];
      render();
      if (typeof window.showToast === 'function') window.showToast('Filen återställd till original.');
    },

    async runAiAnalysis() {
      const sheet = getActiveSheet();
      if (!sheet || state.aiLoading) return;
      const selectedCols = sheet.headers.map((_, i) => i).filter(i => !state.excludedAiCols.has(i));
      if (!selectedCols.length) {
        state.aiError = 'Bocka i minst en kolumn att skicka som stickprov till AI.';
        render();
        return;
      }

      state.aiLoading = true;
      state.aiError = '';
      render();

      try {
        const local = analyzeSheetLocally(sheet);
        const { sys, userMsg } = buildAiExpertPrompt(sheet, local, selectedCols, state.focus, state.customGoal.trim(), false);
        const raw = await callAiProvider(sys, userMsg);
        const parsed = parseAiJsonResponse(raw);
        state.aiResult = {
          summary: parsed.summary || '',
          issues: Array.isArray(parsed.issues) ? parsed.issues : [],
          tips: Array.isArray(parsed.tips) ? parsed.tips : [],
          suggestedActions: Array.isArray(parsed.suggestedActions) ? parsed.suggestedActions : []
        };
      } catch (err) {
        state.aiError = err?.message || 'Kunde inte analysera filen med AI.';
      } finally {
        state.aiLoading = false;
        render();
      }
    },

    async runAiAdjustment(event) {
      if (event) event.preventDefault();
      const sheet = getActiveSheet();
      const req = state.adjustPrompt.trim();
      if (!sheet || !req || state.aiLoading) return;

      const selectedCols = sheet.headers.map((_, i) => i).filter(i => !state.excludedAiCols.has(i));
      state.aiLoading = true;
      state.aiError = '';
      render();

      try {
        const local = analyzeSheetLocally(sheet);
        const { sys, userMsg } = buildAiExpertPrompt(sheet, local, selectedCols, state.focus, req, true);
        const raw = await callAiProvider(sys, userMsg);
        const parsed = parseAiJsonResponse(raw);
        const prevTips = state.aiResult?.tips || [];
        const prevIssues = state.aiResult?.issues || [];
        state.aiResult = {
          summary: parsed.summary || state.aiResult?.summary || '',
          issues: Array.isArray(parsed.issues) && parsed.issues.length ? parsed.issues : prevIssues,
          tips: Array.isArray(parsed.tips) && parsed.tips.length ? parsed.tips : prevTips,
          suggestedActions: Array.isArray(parsed.suggestedActions) ? parsed.suggestedActions : []
        };
        state.adjustPrompt = '';
      } catch (err) {
        state.aiError = err?.message || 'Kunde inte ta fram justeringsförslag.';
      } finally {
        state.aiLoading = false;
        render();
      }
    },

    async copyTipFormula(tipIdx) {
      const f = state.aiResult?.tips?.[tipIdx]?.swedishFormula;
      if (!f) return;
      try {
        await navigator.clipboard.writeText(f);
      } catch (e) {}
      const btn = document.getElementById(`eh-tip-copy-${tipIdx}`);
      if (btn) {
        btn.textContent = '✓ Kopierad!';
        setTimeout(() => { btn.textContent = 'Kopiera'; }, 1600);
      }
    },

    openExportPreview() {
      if (!state.sheets.length) return;
      const baseName = (state.fileName || 'excel_forbattrad').replace(/\.(xlsx|xls|csv)$/i, '');
      const outFileName = `${baseName}_forbattrad_${new Date().toISOString().slice(0, 10)}.xlsx`;

      const exportSheets = state.sheets.map(s => ({
        name: s.name,
        headers: s.headers,
        rows: s.rows,
        colWidths: s.headers.map((h, ci) => {
          const maxLen = Math.max(
            String(h || '').length,
            ...s.rows.slice(0, 60).map(r => String(r[ci] ?? '').length)
          );
          return Math.min(48, Math.max(12, maxLen + 3));
        })
      }));

      if (window.portalExportPreview && typeof window.portalExportPreview.open === 'function') {
        window.portalExportPreview.open({
          title: 'Förhandsvisning inför export – Excel-hjälpen',
          fileName: outFileName,
          sheets: exportSheets
        });
      } else if (typeof window.XLSX !== 'undefined') {
        const wb = window.XLSX.utils.book_new();
        exportSheets.forEach(s => {
          const ws = window.XLSX.utils.aoa_to_sheet([s.headers, ...s.rows]);
          window.XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
        });
        window.XLSX.writeFile(wb, outFileName);
      }
    },

    // Exponerade hjälpfunktioner för automatiska tester
    _test: {
      isProtectedColumn,
      analyzeSheetLocally,
      applyActionToWorkbook,
      parseAiJsonResponse
    }
  };

  window.portalExcelAnalyzer = api;
})();
