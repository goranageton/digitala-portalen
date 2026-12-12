// ==================== LAGERKONTROLL & INVENTERING (MODUL) ====================
(function () {
  // --- 1. HTML Entity & Text Cleaning Utilities ---
  const HTML_ENTITY_MAP = {
    '&aring;': 'å', '&auml;': 'ä', '&ouml;': 'ö',
    '&Aring;': 'Å', '&Auml;': 'Ä', '&Ouml;': 'Ö',
    '&eacute;': 'é', '&Eacute;': 'É',
    '&uuml;': 'ü', '&Uuml;': 'Ü',
    '&oslash;': 'ø', '&Oslash;': 'Ø',
    '&aelig;': 'æ', '&AElig;': 'Æ',
    '&nbsp;': ' ', '&amp;': '&', '&quot;': '"',
    '&apos;': "'", '&#39;': "'", '&lt;': '<', '&gt;': '>',
    '&ndash;': '–', '&mdash;': '—', '&deg;': '°',
    '&plusmn;': '±', '&times;': '×', '&micro;': 'µ'
  };

  function isViewVisible() {
    const view = document.getElementById('view-lagerkontroll');
    return Boolean(view && !view.classList.contains('hidden'));
  }

  function cleanCellValue(val) {
    if (val === null || val === undefined) return '';
    let str = String(val);
    if (!str) return '';

    for (let pass = 0; pass < 2; pass++) {
      if (!str.includes('&')) break;
      str = str.replace(
        /&(aring|auml|ouml|Aring|Auml|Ouml|eacute|Eacute|uuml|Uuml|oslash|Oslash|aelig|AElig|nbsp|amp|quot|apos|lt|gt|ndash|mdash|deg|plusmn|times|micro|#39);?/g,
        function (match, entityName) {
          const keyWithSemi = '&' + entityName + ';';
          if (HTML_ENTITY_MAP[keyWithSemi] !== undefined) return HTML_ENTITY_MAP[keyWithSemi];
          const lowerKey = '&' + entityName.toLowerCase() + ';';
          return HTML_ENTITY_MAP[lowerKey] !== undefined ? HTML_ENTITY_MAP[lowerKey] : match;
        }
      );
      str = str.replace(/&#(\d+);?/g, function (_, dec) {
        const code = parseInt(dec, 10);
        return !isNaN(code) && code > 0 ? String.fromCodePoint(code) : _;
      });
      str = str.replace(/&#x([0-9a-fA-F]+);?/g, function (_, hex) {
        const code = parseInt(hex, 16);
        return !isNaN(code) && code > 0 ? String.fromCodePoint(code) : _;
      });
    }

    str = str
      .replace(/Ã¥/g, 'å')
      .replace(/Ã¤/g, 'ä')
      .replace(/Ã¶/g, 'ö')
      .replace(/Ã…/g, 'Å')
      .replace(/Ã„/g, 'Ä')
      .replace(/Ã–/g, 'Ö')
      .replace(/Ã©/g, 'é');

    return str
      .replace(/[\u00A0\u1680\u2000-\u200B\u202F\u205F\u3000\uFEFF\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeHeaderCell(val) {
    return cleanCellValue(val)
      .toLowerCase()
      .replace(/[.:/_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function foldSwedishAscii(str) {
    return str
      .replace(/[åä]/g, 'a')
      .replace(/ö/g, 'o')
      .replace(/é/g, 'e')
      .replace(/\uFFFD/g, '');
  }

  function createGroupKey(artikel, benamning) {
    const cleanArt = cleanCellValue(artikel).toLowerCase();
    if (cleanArt && cleanArt !== '-') {
      return 'art:' + cleanArt;
    }
    return 'ben:' + cleanCellValue(benamning).toLowerCase();
  }

  // --- 2. Web Audio API Sound Effects ---
  let audioCtx = null;
  function playScanSound(type, enabled) {
    if (!enabled) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      if (type === 'SUCCESS') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(1318.5, now + 0.06);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      } else if (type === 'DUPLICATE') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.setValueAtTime(520, now + 0.1);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.setValueAtTime(0.02, now + 0.07);
        gain.gain.setValueAtTime(0.16, now + 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.22);
      } else {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.setValueAtTime(165, now + 0.12);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.28);
      }
    } catch (e) {}
  }

  // --- 3. Excel Column Detection & Workbook Parsing ---
  const COLUMN_SYNONYMS = {
    individ: ['individ', 'individnr', 'individnummer', 'individ id', 'individkod', 'enhets id', 'individer', 'ind nr', 'id'],
    benamning: ['benämning', 'benamning', 'benmning', 'artikelbenämning', 'artikelbenamning', 'art benämning', 'art benamning', 'benämning 1', 'benamning 1', 'benämn', 'benamn', 'ben', 'namn', 'produktnamn', 'artikelnamn', 'beskrivning', 'produkt', 'text'],
    serienummer: ['serienummer', 'serienr', 'serie nr', 'serie nummer', 's n', 'sn', 'serial', 'serial number'],
    artikel: ['artikel', 'artikelnr', 'artikelnummer', 'artnr', 'art nr', 'artikel id', 'artiklar', 'art'],
    status: ['status', 'lagerstatus', 'individstatus', 'tillstånd', 'tillstand', 'aktuell status', 'state']
  };

  function findHeaderRow(rows) {
    const maxRowsToScan = Math.min(rows.length, 25);
    let bestMatch = null;
    const fieldPriority = ['individ', 'benamning', 'serienummer', 'artikel', 'status'];

    for (let r = 0; r < maxRowsToScan; r++) {
      const row = rows[r];
      if (!Array.isArray(row) || row.length === 0) continue;

      const columnMap = { individ: -1, benamning: -1, serienummer: -1, artikel: -1, status: -1 };
      const detectedLabels = { individ: '', benamning: '', serienummer: '', artikel: '', status: '' };
      const usedCols = new Set();

      fieldPriority.forEach(function (field) {
        const synonyms = COLUMN_SYNONYMS[field];
        const foldedSynonyms = synonyms.map(foldSwedishAscii);
        for (let c = 0; c < row.length; c++) {
          if (usedCols.has(c)) continue;
          const cellNorm = normalizeHeaderCell(row[c]);
          if (!cellNorm) continue;
          const cellFolded = foldSwedishAscii(cellNorm);
          if (synonyms.includes(cellNorm) || foldedSynonyms.includes(cellFolded)) {
            columnMap[field] = c;
            detectedLabels[field] = cleanCellValue(row[c]);
            usedCols.add(c);
            break;
          }
        }
      });

      fieldPriority.forEach(function (field) {
        if (columnMap[field] !== -1) return;
        const synonyms = COLUMN_SYNONYMS[field];
        const foldedSynonyms = synonyms.map(foldSwedishAscii);
        for (let c = 0; c < row.length; c++) {
          if (usedCols.has(c)) continue;
          const cellNorm = normalizeHeaderCell(row[c]);
          if (!cellNorm) continue;
          const cellFolded = foldSwedishAscii(cellNorm);
          const matchesPartial =
            synonyms.some(function (syn) { return syn.length >= 3 && cellNorm.includes(syn); }) ||
            foldedSynonyms.some(function (syn) { return syn.length >= 3 && cellFolded.includes(syn); });
          if (matchesPartial) {
            columnMap[field] = c;
            detectedLabels[field] = cleanCellValue(row[c]);
            usedCols.add(c);
            break;
          }
        }
      });

      const matchedCountSoFar = Object.values(columnMap).filter(function (idx) { return idx !== -1; }).length;
      if (matchedCountSoFar >= 2 && columnMap.benamning === -1) {
        if (!usedCols.has(1) && cleanCellValue(row[1])) {
          columnMap.benamning = 1;
          detectedLabels.benamning = cleanCellValue(row[1]);
          usedCols.add(1);
        } else {
          for (let c = 0; c < row.length; c++) {
            if (!usedCols.has(c) && cleanCellValue(row[c])) {
              columnMap.benamning = c;
              detectedLabels.benamning = cleanCellValue(row[c]);
              usedCols.add(c);
              break;
            }
          }
        }
      }

      const matchedCount = Object.values(columnMap).filter(function (idx) { return idx !== -1; }).length;
      if (matchedCount >= 2 && (!bestMatch || matchedCount > bestMatch.score)) {
        bestMatch = { rowIndex: r, score: matchedCount, columnMap: columnMap, detectedLabels: detectedLabels };
        if (matchedCount === 5) break;
      }
    }
    return bestMatch;
  }

  function parseExcelWorkbook(workbook, fileName, preferredSheetName) {
    const availableSheets = workbook.SheetNames;
    if (!availableSheets || availableSheets.length === 0) {
      throw new Error('Excel-filen innehåller inga kalkylblad.');
    }

    let targetSheetName = preferredSheetName && availableSheets.includes(preferredSheetName)
      ? preferredSheetName
      : availableSheets[0];

    let chosenMatch = null;
    let chosenRows = [];

    if (preferredSheetName && availableSheets.includes(preferredSheetName)) {
      const sheet = workbook.Sheets[preferredSheetName];
      chosenRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
      chosenMatch = findHeaderRow(chosenRows);
    } else {
      for (let i = 0; i < availableSheets.length; i++) {
        const sName = availableSheets[i];
        const sheet = workbook.Sheets[sName];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
        const match = findHeaderRow(rows);
        if (match && (!chosenMatch || match.score > chosenMatch.score)) {
          chosenMatch = match;
          chosenRows = rows;
          targetSheetName = sName;
          if (match.score === 5) break;
        }
      }
      if (!chosenMatch) {
        const sheet = workbook.Sheets[targetSheetName];
        chosenRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
      }
    }

    if (chosenRows.length === 0) {
      throw new Error('Det valda bladet i Excel-filen är tomt.');
    }

    let headerRowIdx = 0;
    let colMap = { individ: 0, benamning: 1, serienummer: 2, artikel: 3, status: 4 };

    if (chosenMatch) {
      headerRowIdx = chosenMatch.rowIndex;
      colMap = Object.assign({}, chosenMatch.columnMap);

      if (colMap.benamning === -1) {
        const usedIndices = new Set(Object.values(colMap).filter(function (idx) { return idx !== -1; }));
        if (!usedIndices.has(1)) {
          colMap.benamning = 1;
        } else {
          const sampleRow = chosenRows[headerRowIdx + 1] || [];
          for (let c = 0; c < sampleRow.length; c++) {
            if (!usedIndices.has(c) && cleanCellValue(sampleRow[c])) {
              colMap.benamning = c;
              break;
            }
          }
        }
      }
    }

    const items = [];
    for (let r = headerRowIdx + 1; r < chosenRows.length; r++) {
      const row = chosenRows[r];
      if (!Array.isArray(row)) continue;

      const individ = colMap.individ !== -1 ? cleanCellValue(row[colMap.individ]) : '';
      const benamning = colMap.benamning !== -1 ? cleanCellValue(row[colMap.benamning]) : '';
      const serienummer = colMap.serienummer !== -1 ? cleanCellValue(row[colMap.serienummer]) : '';
      const artikel = colMap.artikel !== -1 ? cleanCellValue(row[colMap.artikel]) : '';
      const originalStatus = colMap.status !== -1 ? cleanCellValue(row[colMap.status]) : '';

      if (!individ && !serienummer && !benamning && !artikel) continue;

      const normalizedArtikel = artikel || '-';
      const normalizedBenamning = benamning || artikel || '-';

      items.push({
        id: 'lk-row-' + (r + 1) + '-' + Math.random().toString(36).slice(2, 8),
        rowNumber: r + 1,
        individ: individ || '-',
        benamning: normalizedBenamning,
        serienummer: serienummer || '-',
        artikel: normalizedArtikel,
        originalStatus: originalStatus || '-',
        groupKey: createGroupKey(normalizedArtikel, normalizedBenamning),
        scanned: false,
        scannedAt: undefined,
        scanCount: 0,
        matchedBy: undefined
      });
    }

    if (items.length === 0) {
      throw new Error('Inga artikelrader hittades under rubrikraden i Excel-filen.');
    }

    return {
      items: items,
      fileName: fileName,
      sheetName: targetSheetName,
      availableSheets: availableSheets,
      headerRowNumber: headerRowIdx + 1,
      totalRowsRead: items.length
    };
  }

  // --- 4. Excel Exporter (4 flikar) ---
  function isExportModalOpen() {
    return Boolean(window.portalExportPreview && typeof window.portalExportPreview.isOpen === 'function' && window.portalExportPreview.isOpen());
  }

  function exportInventoryResultToExcel(selectedItems, discrepancies, sourceFileName) {
    const summaryHeaders = ['Artnr', 'Benämning', 'Individnr', 'Serienummer'];
    const summaryColWidths = [18, 42, 20, 22];
    const summaryRows = selectedItems.map(function (item) {
      return [
        cleanCellValue(item.artikel),
        cleanCellValue(item.benamning),
        cleanCellValue(item.individ),
        cleanCellValue(item.serienummer)
      ];
    });
    discrepancies.forEach(function (disc) {
      summaryRows.push([
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.artikel) : '-',
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.benamning) : 'Avvikelse / Ej i listan',
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.individ) : cleanCellValue(disc.scannedCode),
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.serienummer) : cleanCellValue(disc.scannedCode)
      ]);
    });

    const resultHeaders = ['Artnr', 'Benämning', 'Individnr', 'Serienummer', 'Inventeringsstatus'];
    const resultColWidths = [18, 42, 20, 22, 26];
    const scannedResultRows = selectedItems
      .filter(function (item) { return item.scanned; })
      .map(function (item) {
        return [
          cleanCellValue(item.artikel),
          cleanCellValue(item.benamning),
          cleanCellValue(item.individ),
          cleanCellValue(item.serienummer),
          'Scannad'
        ];
      });
    discrepancies.forEach(function (disc) {
      scannedResultRows.push([
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.artikel) : '-',
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.benamning) : 'Avvikelse / Ej i listan',
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.individ) : cleanCellValue(disc.scannedCode),
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.serienummer) : cleanCellValue(disc.scannedCode),
        disc.reason === 'NOT_IN_SELECTION' ? 'Avvikelse: Ej i valt urval' : 'Avvikelse: Saknas i Excel-filen'
      ]);
    });

    const remainingHeaders = ['Artnr', 'Benämning', 'Individnr', 'Serienummer'];
    const remainingColWidths = [18, 42, 20, 22];
    const remainingRows = selectedItems
      .filter(function (item) { return !item.scanned; })
      .map(function (item) {
        return [
          cleanCellValue(item.artikel),
          cleanCellValue(item.benamning),
          cleanCellValue(item.individ),
          cleanCellValue(item.serienummer)
        ];
      });

    const discHeaders = ['Artnr', 'Benämning', 'Individnr', 'Serienummer', 'Scannad kod', 'Orsak', 'Antal scanningar'];
    const discColWidths = [18, 40, 20, 22, 20, 24, 18];
    const discrepancyRows = discrepancies.map(function (disc) {
      return [
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.artikel) : '-',
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.benamning) : 'Avvikelse / Ej i listan',
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.individ) : cleanCellValue(disc.scannedCode),
        disc.matchedOutItem ? cleanCellValue(disc.matchedOutItem.serienummer) : cleanCellValue(disc.scannedCode),
        cleanCellValue(disc.scannedCode),
        disc.reason === 'NOT_IN_SELECTION' ? 'Ej i valt urval' : 'Saknas i Excel-filen',
        disc.scanCount
      ];
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    const cleanBaseName = sourceFileName.replace(/\.[^/.]+$/, '');
    const fileName = 'Inventeringsresultat_' + cleanBaseName + '_' + dateStr + '.xlsx';

    if (window.portalExportPreview && typeof window.portalExportPreview.open === 'function') {
      window.portalExportPreview.open({
        title: 'Förhandsvisning – Lagerkontroll',
        fileName: fileName,
        sheets: [
          { name: 'Sammanfattning', headers: summaryHeaders, rows: summaryRows, colWidths: summaryColWidths },
          { name: 'Inventeringsresultat', headers: resultHeaders, rows: scannedResultRows, colWidths: resultColWidths },
          { name: 'Kvar att scanna', headers: remainingHeaders, rows: remainingRows, colWidths: remainingColWidths },
          { name: 'Avvikelser - Ej i listan', headers: discHeaders, rows: discrepancyRows, colWidths: discColWidths }
        ],
        onExported: function (info) {
          if (typeof window.showToast === 'function') {
            window.showToast('Lagerkontroll exporterad till "' + info.fileName + '"!');
          }
        },
        onClose: function () {
          if (isViewVisible() && state.step === 3 && !state.batchModalOpen) {
            setTimeout(function () {
              const scannerEl = document.getElementById('lk-barcode-scanner-input');
              if (scannerEl) scannerEl.focus({ preventScroll: true });
            }, 60);
          }
        }
      });
      return;
    }

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeaders].concat(summaryRows));
    wsSummary['!cols'] = summaryColWidths.map(function (wch) { return { wch: wch }; });
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Sammanfattning');

    const wsResult = XLSX.utils.aoa_to_sheet([resultHeaders].concat(scannedResultRows));
    wsResult['!cols'] = resultColWidths.map(function (wch) { return { wch: wch }; });
    XLSX.utils.book_append_sheet(wb, wsResult, 'Inventeringsresultat');

    const wsRemaining = XLSX.utils.aoa_to_sheet([remainingHeaders].concat(remainingRows));
    wsRemaining['!cols'] = remainingColWidths.map(function (wch) { return { wch: wch }; });
    XLSX.utils.book_append_sheet(wb, wsRemaining, 'Kvar att scanna');

    const wsDiscrepancies = XLSX.utils.aoa_to_sheet([discHeaders].concat(discrepancyRows));
    wsDiscrepancies['!cols'] = discColWidths.map(function (wch) { return { wch: wch }; });
    XLSX.utils.book_append_sheet(wb, wsDiscrepancies, 'Avvikelser - Ej i listan');

    XLSX.writeFile(wb, fileName);
  }

  // --- 5. Application State ---
  const state = {
    step: 1,
    rawWorkbook: null,
    parseResult: null,
    items: [],
    selectedGroupKeys: new Set(),
    discrepancies: [],
    latestFeedback: null,
    scanHistory: [],
    error: null,
    isLoading: false,
    soundEnabled: true,
    step2Search: '',
    activeFilter: 'ALL',
    tableSearch: '',
    currentPage: 1,
    scanInputValue: '',
    batchModalOpen: false,
    batchInputText: '',
    batchIncludeDiscrepancies: true
  };

  function formatCurrentTime() {
    return new Date().toLocaleTimeString('sv-SE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function getArticleGroups() {
    const map = new Map();
    state.items.forEach(function (item) {
      const existing = map.get(item.groupKey);
      const cleanBen = cleanCellValue(item.benamning);
      if (existing) {
        existing.totalCount += 1;
        if (item.scanned) existing.scannedCount += 1;
        if (cleanBen && cleanBen !== '-') {
          existing.nameCounts[cleanBen] = (existing.nameCounts[cleanBen] || 0) + 1;
          if (existing.nameCounts[cleanBen] > existing.bestNameCount) {
            existing.bestNameCount = existing.nameCounts[cleanBen];
            existing.benamning = cleanBen;
          }
        }
      } else {
        const nameCounts = {};
        if (cleanBen && cleanBen !== '-') nameCounts[cleanBen] = 1;
        map.set(item.groupKey, {
          groupKey: item.groupKey,
          artikel: item.artikel,
          benamning: cleanBen || item.artikel || '-',
          totalCount: 1,
          scannedCount: item.scanned ? 1 : 0,
          nameCounts: nameCounts,
          bestNameCount: cleanBen && cleanBen !== '-' ? 1 : 0
        });
      }
    });
    return Array.from(map.values()).sort(function (a, b) {
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      return a.benamning.localeCompare(b.benamning, 'sv');
    });
  }

  function getSelectedItems() {
    return state.items.filter(function (i) {
      return state.selectedGroupKeys.has(i.groupKey);
    });
  }

  function applyParsedResult(result) {
    state.parseResult = result;
    state.items = result.items;
    state.selectedGroupKeys = new Set(result.items.map(function (i) { return i.groupKey; }));
    state.discrepancies = [];
    state.latestFeedback = null;
    state.scanHistory = [];
    state.error = null;
    state.step2Search = '';
    state.tableSearch = '';
    state.activeFilter = 'ALL';
    state.step = 2;
    render();
  }

  async function handleFileSelected(file) {
    if (!file) return;
    state.isLoading = true;
    state.error = null;
    render();
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array', codepage: 65001 });
      const result = parseExcelWorkbook(wb, file.name);
      state.rawWorkbook = wb;
      state.isLoading = false;
      applyParsedResult(result);
    } catch (err) {
      state.isLoading = false;
      state.error = err && err.message ? err.message : 'Kunde inte läsa in Excel-filen.';
      render();
    }
  }

  function pushFeedback(fb) {
    state.latestFeedback = fb;
    state.scanHistory = [fb].concat(state.scanHistory.slice(0, 29));
  }

  function parseBatchCodes(rawText) {
    const tokens = String(rawText || '')
      .split(/[\s,;\t\r\n]+/)
      .map(function (t) { return t.trim(); })
      .filter(Boolean);
    const seen = new Set();
    const unique = [];
    for (let i = 0; i < tokens.length; i++) {
      const key = tokens[i].toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(tokens[i]);
      }
    }
    return unique;
  }

  function processSingleScanCode(rawCode, manualMode, allowDiscrepancy, nowTime) {
    const code = String(rawCode || '').trim();
    if (!code) return { outcome: 'EMPTY', code: '' };
    const normCode = code.toLowerCase();

    const matchedInSelected = state.items.filter(function (item) {
      if (!state.selectedGroupKeys.has(item.groupKey)) return false;
      const indMatch = item.individ !== '-' && item.individ.toLowerCase() === normCode;
      const snMatch = item.serienummer !== '-' && item.serienummer.toLowerCase() === normCode;
      return indMatch || snMatch;
    });

    if (matchedInSelected.length > 0) {
      const unscannedTarget = matchedInSelected.find(function (i) { return !i.scanned; });
      const targetItem = unscannedTarget || matchedInSelected[0];
      const matchedByField = manualMode
        ? 'Manuell'
        : targetItem.individ.toLowerCase() === normCode
        ? 'Individ'
        : 'Serienummer';

      if (!targetItem.scanned) {
        targetItem.scanned = true;
        targetItem.scannedAt = nowTime;
        targetItem.scanCount = 1;
        targetItem.matchedBy = matchedByField;
        return {
          outcome: 'SUCCESS',
          code: code,
          matchedByField: matchedByField,
          item: Object.assign({}, targetItem)
        };
      }
      targetItem.scanCount += 1;
      return {
        outcome: 'DUPLICATE',
        code: code,
        item: Object.assign({}, targetItem)
      };
    }

    const matchedOutside = state.items.find(function (item) {
      if (state.selectedGroupKeys.has(item.groupKey)) return false;
      const indMatch = item.individ !== '-' && item.individ.toLowerCase() === normCode;
      const snMatch = item.serienummer !== '-' && item.serienummer.toLowerCase() === normCode;
      return indMatch || snMatch;
    });

    if (!allowDiscrepancy) {
      return {
        outcome: 'SKIPPED',
        code: code,
        matchedOutside: matchedOutside || null
      };
    }

    if (matchedOutside) {
      const existing = state.discrepancies.find(function (d) { return d.scannedCode.toLowerCase() === normCode; });
      if (existing) {
        existing.lastScannedAt = nowTime;
        existing.scanCount += 1;
      } else {
        state.discrepancies.unshift({
          id: 'disc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          scannedCode: code,
          reason: 'NOT_IN_SELECTION',
          matchedOutItem: matchedOutside,
          firstScannedAt: nowTime,
          lastScannedAt: nowTime,
          scanCount: 1
        });
      }
      return {
        outcome: 'ERROR_NOT_IN_SELECTION',
        code: code,
        matchedOutside: matchedOutside
      };
    }

    const existingUnknown = state.discrepancies.find(function (d) { return d.scannedCode.toLowerCase() === normCode; });
    if (existingUnknown) {
      existingUnknown.lastScannedAt = nowTime;
      existingUnknown.scanCount += 1;
    } else {
      state.discrepancies.unshift({
        id: 'disc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        scannedCode: code,
        reason: 'NOT_IN_FILE',
        matchedOutItem: null,
        firstScannedAt: nowTime,
        lastScannedAt: nowTime,
        scanCount: 1
      });
    }
    return {
      outcome: 'ERROR_NOT_IN_FILE',
      code: code
    };
  }

  function handleBatchScanCodes(codes, allowDiscrepancy) {
    if (!codes || !codes.length) return;
    if (codes.length === 1) {
      handleScanCode(codes[0], false, allowDiscrepancy !== false);
      return;
    }

    const nowTime = formatCurrentTime();
    let successCount = 0;
    let duplicateCount = 0;
    let notInSelectionCount = 0;
    let notInFileCount = 0;
    let skippedCount = 0;

    codes.forEach(function (code) {
      const res = processSingleScanCode(code, false, allowDiscrepancy !== false, nowTime);
      if (res.outcome === 'SUCCESS') successCount += 1;
      else if (res.outcome === 'DUPLICATE') duplicateCount += 1;
      else if (res.outcome === 'ERROR_NOT_IN_SELECTION') notInSelectionCount += 1;
      else if (res.outcome === 'ERROR_NOT_IN_FILE') notInFileCount += 1;
      else if (res.outcome === 'SKIPPED') skippedCount += 1;
    });

    const errorCount = notInSelectionCount + notInFileCount;
    const parts = [];
    if (successCount > 0) parts.push(successCount + ' scannade');
    if (duplicateCount > 0) parts.push(duplicateCount + ' dubbletter');
    if (notInSelectionCount > 0) parts.push(notInSelectionCount + ' ej i urval');
    if (notInFileCount > 0) parts.push(notInFileCount + ' saknas i filen');
    if (skippedCount > 0) parts.push(skippedCount + ' hoppades över');

    const fbType =
      successCount > 0 && errorCount === 0
        ? 'SUCCESS'
        : errorCount > 0 && successCount === 0 && duplicateCount === 0
        ? 'ERROR_NOT_IN_FILE'
        : 'DUPLICATE';

    playScanSound(
      fbType === 'SUCCESS' ? 'SUCCESS' : fbType === 'DUPLICATE' ? 'DUPLICATE' : 'ERROR',
      state.soundEnabled
    );

    pushFeedback({
      id: 'fb-' + Date.now(),
      type: fbType,
      isBatch: true,
      scannedCode: codes.length + ' koder',
      title: 'Massregistrering klar (' + codes.length + ' koder)',
      message: parts.join(' • '),
      timestamp: nowTime,
      item: null
    });
    render();
  }

  function handleScanCode(rawInput, manualMode, allowDiscrepancy) {
    if (!manualMode) {
      const parsed = parseBatchCodes(rawInput);
      if (parsed.length > 1) {
        handleBatchScanCodes(parsed, allowDiscrepancy !== false);
        return;
      }
      rawInput = parsed[0] || '';
    }
    const code = String(rawInput || '').trim();
    if (!code) return;
    const nowTime = formatCurrentTime();
    const res = processSingleScanCode(code, manualMode, allowDiscrepancy !== false, nowTime);

    if (res.outcome === 'SUCCESS') {
      playScanSound('SUCCESS', state.soundEnabled);
      pushFeedback({
        id: 'fb-' + Date.now(),
        type: 'SUCCESS',
        scannedCode: code,
        title: 'Träff i urvalet – Markerad som scannad',
        message: res.item.benamning + ' (' + res.item.artikel + ') bockades av via ' + res.matchedByField + '.',
        timestamp: nowTime,
        item: res.item
      });
    } else if (res.outcome === 'DUPLICATE') {
      playScanSound('DUPLICATE', state.soundEnabled);
      pushFeedback({
        id: 'fb-' + Date.now(),
        type: 'DUPLICATE',
        scannedCode: code,
        title: 'Dubblett – Individen är redan scannad',
        message: 'Denna individ scannades redan kl. ' + (res.item.scannedAt || nowTime) + ' (scannad ' + res.item.scanCount + ' gånger totalt).',
        timestamp: nowTime,
        item: res.item
      });
    } else if (res.outcome === 'ERROR_NOT_IN_SELECTION') {
      playScanSound('ERROR', state.soundEnabled);
      pushFeedback({
        id: 'fb-' + Date.now(),
        type: 'ERROR_NOT_IN_SELECTION',
        scannedCode: code,
        title: 'Avvikelse – Ingår ej i valt urval',
        message: 'Individen finns i Excel-filen (' + res.matchedOutside.benamning + ', ' + res.matchedOutside.artikel + ') men artikeln är inte vald i ditt urval.',
        timestamp: nowTime,
        item: res.matchedOutside
      });
    } else if (res.outcome === 'SKIPPED') {
      playScanSound('DUPLICATE', state.soundEnabled);
      pushFeedback({
        id: 'fb-' + Date.now(),
        type: 'DUPLICATE',
        scannedCode: code,
        title: 'Hoppades över – Ej i urvalet',
        message: 'Koden "' + code + '" matchade ingen individ i ditt urval och lades inte till under Avvikelser.',
        timestamp: nowTime,
        item: null
      });
    } else if (res.outcome === 'ERROR_NOT_IN_FILE') {
      playScanSound('ERROR', state.soundEnabled);
      pushFeedback({
        id: 'fb-' + Date.now(),
        type: 'ERROR_NOT_IN_FILE',
        scannedCode: code,
        title: 'Saknas – Hittades ej i Excel-filen',
        message: 'Koden "' + code + '" matchar varken något Individ-ID eller Serienummer i Excel-filen. Tillagd under Avvikelser.',
        timestamp: nowTime,
        item: null
      });
    }
    render();
  }

  // --- 6. SVG Icons ---
  const ICONS = {
    upload: '<svg class="lk-icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    sheet: '<svg class="lk-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h2"/><path d="M8 17h2"/><path d="M14 13h2"/><path d="M14 17h2"/></svg>',
    download: '<svg class="lk-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    search: '<svg class="lk-icon-svg lk-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    trash: '<svg class="lk-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
    check: '<svg class="lk-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    undo: '<svg class="lk-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
    checkCircle: '<svg class="lk-icon-svg" style="color:#34d399" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    xCircle: '<svg class="lk-icon-svg" style="color:#f87171" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    copy: '<svg class="lk-icon-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    paste: '<svg class="lk-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>',
    close: '<svg class="lk-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    checkSm: '<svg class="lk-icon-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
  };

  function copyTextToClipboard(text, btnEl) {
    if (!text || text === '-') return;
    function markCopied() {
      if (typeof window.showToast === 'function') {
        window.showToast('Kopierat: ' + text);
      }
      if (!btnEl) return;
      btnEl.classList.add('copied');
      btnEl.innerHTML = ICONS.checkSm;
      btnEl.setAttribute('title', 'Kopierat!');
      if (btnEl._copyTimer) clearTimeout(btnEl._copyTimer);
      btnEl._copyTimer = setTimeout(function () {
        btnEl.classList.remove('copied');
        btnEl.innerHTML = ICONS.copy;
        btnEl.setAttribute('title', btnEl.getAttribute('data-copy-label') || 'Kopiera');
      }, 1400);
    }

    function fallbackCopy() {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        markCopied();
      } catch (err) {}
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function renderCopyButton(value, label) {
    const clean = String(value || '').trim();
    if (!clean || clean === '-') return '';
    const safeLabel = escapeHtml(label || 'Kopiera');
    return (
      '<button type="button" class="lk-copy-btn lk-btn-copy-value" data-copy-value="' + escapeHtml(clean) + '" data-copy-label="' + safeLabel + '" title="' + safeLabel + '" aria-label="' + safeLabel + '">' +
        ICONS.copy +
      '</button>'
    );
  }

  // --- 7. Render Engine ---
  function render() {
    const rootEl = document.getElementById('lagerkontroll-root');
    if (!rootEl) return;

    const activeElId = document.activeElement ? document.activeElement.id : null;
    const selectionStart = document.activeElement && typeof document.activeElement.selectionStart === 'number'
      ? document.activeElement.selectionStart
      : null;

    const hasData = Boolean(state.parseResult);
    const canControl = hasData && state.selectedGroupKeys.size > 0;
    let mainHtml = '';

    if (state.step === 1) {
      mainHtml =
        '<div class="lk-container-narrow">' +
          '<h1 class="lk-step1-title">Importera Excel-fil för lagerkontroll</h1>' +
          (state.error
            ? '<div class="lk-alert-error" role="alert"><div><strong>Kunde inte läsa in Excel-filen:</strong> ' + escapeHtml(state.error) + '</div></div>'
            : '') +
          '<div id="lk-dropzone" class="lk-dropzone" tabindex="0" role="button">' +
            '<input id="lk-file-input" type="file" accept=".xlsx,.xls,.csv" style="display:none" />' +
            '<div class="lk-dropzone-icon">' + ICONS.upload + '</div>' +
            '<h2 class="lk-dropzone-heading">' +
              (state.isLoading ? 'Läser in Excel-fil...' : 'Klicka för att välja Excel-fil eller dra och släpp här') +
            '</h2>' +
            '<span class="lk-btn lk-btn-primary lk-btn-lg">' +
              ICONS.sheet +
              '<span>Välj Excel-fil</span>' +
            '</span>' +
          '</div>' +
        '</div>';
    } else if (state.step === 2 && state.parseResult) {
      const groups = getArticleGroups();
      const q = state.step2Search.trim().toLowerCase();
      const matchLive = function (fields, query) {
        if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
          return window.portalLiveFilter.matches(fields, query);
        }
        const hay = fields.map(function (v) { return String(v || ''); }).join(' ').toLowerCase();
        return query.split(/\s+/).filter(Boolean).every(function (tok) { return hay.includes(tok); });
      };
      const filteredGroups = q
        ? groups.filter(function (g) {
            return matchLive([g.benamning, g.artikel], q);
          })
        : groups;

      const totalSelectedIndividuals = groups
        .filter(function (g) { return state.selectedGroupKeys.has(g.groupKey); })
        .reduce(function (sum, g) { return sum + g.totalCount; }, 0);

      const allSelected = groups.length > 0 && state.selectedGroupKeys.size === groups.length;

      mainHtml =
        '<div class="lk-container-medium">' +
          '<div style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:1rem;margin-bottom:1.5rem">' +
            '<div>' +
              '<div class="lk-step-kicker">Steg 2 av 3 · Urval inför inventering</div>' +
              '<h1 class="lk-page-title">Välj artiklar att kontrollera</h1>' +
              '<div class="lk-meta-row">' +
                '<span style="color:var(--lk-text-secondary);font-weight:600">' + escapeHtml(state.parseResult.fileName) + '</span>' +
                '<span>·</span>' +
                '<span>Blad: ' + escapeHtml(state.parseResult.sheetName) + '</span>' +
                '<span>·</span>' +
                '<span>Rubrikrad på rad ' + state.parseResult.headerRowNumber + '</span>' +
                '<span>·</span>' +
                '<span class="lk-mono" style="color:var(--lk-accent);font-weight:700">' + state.parseResult.totalRowsRead + ' individer totalt</span>' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;gap:0.625rem">' +
              '<button id="lk-btn-reset-file" type="button" class="lk-btn lk-btn-secondary">Byt Excel-fil</button>' +
            '</div>' +
          '</div>' +

          '<div class="lk-card lk-toolbar">' +
            '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.625rem;flex:1">' +
              '<button id="lk-btn-select-all" type="button" class="lk-btn lk-btn-secondary" ' + (allSelected ? 'disabled' : '') + '>Markera alla (' + groups.length + ')</button>' +
              '<button id="lk-btn-deselect-all" type="button" class="lk-btn lk-btn-secondary" ' + (state.selectedGroupKeys.size === 0 ? 'disabled' : '') + '>Avmarkera alla</button>' +
              '<div class="lk-search-box">' +
                ICONS.search +
                '<input id="lk-step2-search-input" type="text" class="lk-search-input" placeholder="Sök benämning eller artikelnummer..." value="' + escapeHtml(state.step2Search) + '" />' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:1rem">' +
              '<div style="text-align:right">' +
                '<div style="font-size:0.75rem;color:var(--lk-text-muted)">Valt urval</div>' +
                '<div class="lk-tabular" style="font-size:0.875rem;font-weight:700">' +
                  state.selectedGroupKeys.size + ' av ' + groups.length + ' artiklar (' + totalSelectedIndividuals + ' individer)' +
                '</div>' +
              '</div>' +
              '<button id="lk-btn-start-inventory" type="button" class="lk-btn lk-btn-primary lk-btn-lg" ' + (state.selectedGroupKeys.size === 0 ? 'disabled' : '') + '>Starta lagerkontroll →</button>' +
            '</div>' +
          '</div>' +

          '<div class="lk-card" style="overflow:hidden">' +
            '<div class="lk-group-list-header">' +
              '<div>Val &amp; Benämning</div>' +
              '<div>Artikel (Artnr)</div>' +
              '<div class="lk-text-right">Antal individer</div>' +
            '</div>' +
            '<div class="lk-group-list-body">' +
              (filteredGroups.length === 0
                ? '<div style="padding:2.5rem;text-align:center;color:var(--lk-text-muted);font-size:0.875rem">Inga artiklar matchade sökningen.</div>'
                : filteredGroups.map(function (g) {
                    const isChecked = state.selectedGroupKeys.has(g.groupKey);
                    return (
                      '<label class="lk-group-row ' + (isChecked ? 'checked' : '') + '" data-group-key="' + escapeHtml(g.groupKey) + '">' +
                        '<div class="lk-checkbox-cell">' +
                          '<input type="checkbox" class="lk-checkbox-input lk-group-checkbox" data-group-key="' + escapeHtml(g.groupKey) + '" ' + (isChecked ? 'checked' : '') + ' />' +
                          '<span style="font-weight:600;font-size:0.875rem;color:var(--lk-text-main);word-break:break-word">' + escapeHtml(g.benamning) + '</span>' +
                        '</div>' +
                        '<div class="lk-mono" style="font-size:0.875rem;color:var(--lk-accent)">' + escapeHtml(g.artikel) + '</div>' +
                        '<div class="lk-text-right lk-mono" style="font-size:0.875rem;font-weight:700">' + g.totalCount + ' <span style="font-weight:400;color:var(--lk-text-muted);font-size:0.75rem">st</span></div>' +
                      '</label>'
                    );
                  }).join('')) +
            '</div>' +
          '</div>' +
        '</div>';
    } else if (state.step === 3 && state.parseResult) {
      const selectedItems = getSelectedItems();
      const totalToCheck = selectedItems.length;
      const scannedCount = selectedItems.filter(function (i) { return i.scanned; }).length;
      const remainingCount = totalToCheck - scannedCount;
      const progressPercent = totalToCheck > 0 ? Math.round((scannedCount / totalToCheck) * 100) : 0;

      let filteredItems = selectedItems;
      if (state.activeFilter === 'REMAINING') {
        filteredItems = selectedItems.filter(function (i) { return !i.scanned; });
      } else if (state.activeFilter === 'SCANNED') {
        filteredItems = selectedItems.filter(function (i) { return i.scanned; });
      }

      const q = state.tableSearch.trim().toLowerCase();
      const matchLive3 = function (fields, query) {
        if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
          return window.portalLiveFilter.matches(fields, query);
        }
        const hay = fields.map(function (v) { return String(v || ''); }).join(' ').toLowerCase();
        return query.split(/\s+/).filter(Boolean).every(function (tok) { return hay.includes(tok); });
      };
      if (q) {
        filteredItems = filteredItems.filter(function (i) {
          return matchLive3([i.individ, i.benamning, i.serienummer, i.artikel], q);
        });
      }

      const filteredDiscrepancies = q
        ? state.discrepancies.filter(function (d) {
            return matchLive3([
              d.scannedCode,
              d.matchedOutItem && d.matchedOutItem.benamning,
              d.matchedOutItem && d.matchedOutItem.artikel,
              d.matchedOutItem && d.matchedOutItem.individ,
              d.matchedOutItem && d.matchedOutItem.serienummer
            ], q);
          })
        : state.discrepancies;

      const lkPageSize = window.portalPagination ? window.portalPagination.getPageSize('lagerkontroll', 25) : 25;
      const activeList = state.activeFilter === 'DISCREPANCIES' ? filteredDiscrepancies : filteredItems;
      const lkPaged = window.portalPagination
        ? window.portalPagination.paginate(activeList, state.currentPage, lkPageSize)
        : { slice: activeList, page: 1, totalPages: 1, start: 1, end: activeList.length, total: activeList.length };
      state.currentPage = lkPaged.page;
      const pagedDiscrepancies = state.activeFilter === 'DISCREPANCIES' ? lkPaged.slice : filteredDiscrepancies;
      const pagedItems = state.activeFilter === 'DISCREPANCIES' ? filteredItems : lkPaged.slice;
      const lkPagHtml = window.portalPagination
        ? '<div style="padding:0.75rem 1.25rem;border-top:1px solid var(--lk-border-color);background:var(--lk-bg-card-alt)">' +
            window.portalPagination.renderBarHtml({
              total: lkPaged.total,
              page: lkPaged.page,
              totalPages: lkPaged.totalPages,
              start: lkPaged.start,
              end: lkPaged.end,
              pageSize: lkPageSize,
              onPage: 'window.portalLagerkontroll.setPage',
              onSize: 'window.portalLagerkontroll.setPageSize'
            }) +
          '</div>'
        : '';

      let feedbackHtml = '';
      if (state.latestFeedback) {
        const fb = state.latestFeedback;
        const fbClass =
          fb.type === 'SUCCESS'
            ? 'lk-feedback-success'
            : fb.type === 'DUPLICATE'
            ? 'lk-feedback-duplicate'
            : 'lk-feedback-error';

        feedbackHtml =
          '<div class="lk-feedback-banner ' + fbClass + '" role="status" aria-live="polite">' +
            '<div style="flex:1">' +
              '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem">' +
                '<span style="font-size:1.125rem;font-weight:700">' + escapeHtml(fb.title) + '</span>' +
                '<span>·</span>' +
                '<span class="lk-copy-cell lk-mono" style="font-size:0.85rem;font-weight:700;padding:0.15rem 0.45rem;border-radius:0.375rem;background:rgba(0,0,0,0.35)">' +
                  '<span>' + (fb.isBatch ? escapeHtml(fb.scannedCode) : 'Kod: ' + escapeHtml(fb.scannedCode)) + '</span>' +
                  (fb.isBatch ? '' : renderCopyButton(fb.scannedCode, 'Kopiera scannad kod')) +
                '</span>' +
                '<span>·</span>' +
                '<span class="lk-mono" style="font-size:0.75rem;opacity:0.8">Kl. ' + escapeHtml(fb.timestamp) + '</span>' +
              '</div>' +
              '<p style="font-size:0.875rem;margin-top:0.35rem">' + escapeHtml(fb.message) + '</p>' +
              (fb.item
                ? '<div style="margin-top:0.65rem;padding-top:0.65rem;border-top:1px solid rgba(255,255,255,0.15);display:flex;flex-wrap:wrap;align-items:center;gap:0.75rem;font-size:0.75rem">' +
                    '<span class="lk-copy-cell"><strong>Individ:</strong> <span class="lk-mono">' + escapeHtml(fb.item.individ) + '</span>' + renderCopyButton(fb.item.individ, 'Kopiera individnummer') + '</span>' +
                    '<span>·</span>' +
                    '<span><strong>Benämning:</strong> ' + escapeHtml(fb.item.benamning) + '</span>' +
                    '<span>·</span>' +
                    '<span class="lk-copy-cell"><strong>Serienummer:</strong> <span class="lk-mono">' + escapeHtml(fb.item.serienummer) + '</span>' + renderCopyButton(fb.item.serienummer, 'Kopiera serienummer') + '</span>' +
                    '<span>·</span>' +
                    '<span><strong>Artikel:</strong> <span class="lk-mono">' + escapeHtml(fb.item.artikel) + '</span></span>' +
                  '</div>'
                : '') +
            '</div>' +
          '</div>';
      }

      mainHtml =
        '<div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1.5rem">' +
            '<div>' +
              '<div class="lk-step-kicker">Steg 3 av 3 · Aktiv lagerkontroll &amp; resultat</div>' +
              '<h1 class="lk-page-title">Scanna individer &amp; kontrollera lager</h1>' +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:0.625rem">' +
              '<button id="lk-btn-toggle-sound" type="button" class="lk-btn lk-btn-secondary">' +
                (state.soundEnabled ? 'Ljud: På' : 'Ljud: Av') +
              '</button>' +
              '<button id="lk-btn-back-step2" type="button" class="lk-btn lk-btn-secondary">Ändra urval</button>' +
              '<button id="lk-btn-export-top" type="button" class="lk-btn lk-btn-primary">' +
                ICONS.download + '<span>Exportera till Excel (.xlsx)</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="lk-counters-grid">' +
            '<button type="button" class="lk-counter-card lk-filter-card-btn ' + (state.activeFilter === 'ALL' ? 'active-all' : '') + '" data-filter="ALL">' +
              '<div style="font-size:0.75rem;font-weight:600;color:var(--lk-text-muted)">Totalt att kontrollera</div>' +
              '<div style="margin-top:0.5rem;display:flex;align-items:baseline;justify-content:space-between">' +
                '<span class="lk-counter-value lk-mono">' + totalToCheck + '</span>' +
                '<span style="font-size:0.75rem;color:var(--lk-text-muted)">individer</span>' +
              '</div>' +
            '</button>' +
            '<button type="button" class="lk-counter-card lk-filter-card-btn ' + (state.activeFilter === 'SCANNED' ? 'active-scanned' : '') + '" data-filter="SCANNED">' +
              '<div style="display:flex;justify-content:space-between;font-size:0.75rem;font-weight:600;color:var(--lk-emerald)">' +
                '<span>Scannade</span><span class="lk-mono">' + progressPercent + '% klart</span>' +
              '</div>' +
              '<div style="margin-top:0.5rem;display:flex;align-items:baseline;justify-content:space-between">' +
                '<span class="lk-counter-value lk-mono" style="color:var(--lk-emerald)">' + scannedCount + '</span>' +
                '<span style="font-size:0.75rem;color:var(--lk-text-muted)">av ' + totalToCheck + '</span>' +
              '</div>' +
              '<div class="lk-progress-track"><div class="lk-progress-fill" style="width:' + progressPercent + '%"></div></div>' +
            '</button>' +
            '<button type="button" class="lk-counter-card lk-filter-card-btn ' + (state.activeFilter === 'REMAINING' ? 'active-remaining' : '') + '" data-filter="REMAINING">' +
              '<div style="font-size:0.75rem;font-weight:600;color:var(--lk-accent)">Kvar att scanna</div>' +
              '<div style="margin-top:0.5rem;display:flex;align-items:baseline;justify-content:space-between">' +
                '<span class="lk-counter-value lk-mono" style="color:var(--lk-accent)">' + remainingCount + '</span>' +
                '<span style="font-size:0.75rem;color:var(--lk-text-muted)">' + (remainingCount === 0 ? 'Alla scannade!' : 'väntar') + '</span>' +
              '</div>' +
            '</button>' +
            '<button type="button" class="lk-counter-card lk-filter-card-btn ' + (state.activeFilter === 'DISCREPANCIES' ? 'active-disc' : '') + '" data-filter="DISCREPANCIES">' +
              '<div style="font-size:0.75rem;font-weight:600;color:var(--lk-red)">Avvikelser / Ej i listan</div>' +
              '<div style="margin-top:0.5rem;display:flex;align-items:baseline;justify-content:space-between">' +
                '<span class="lk-counter-value lk-mono" style="color:' + (state.discrepancies.length > 0 ? 'var(--lk-red)' : 'var(--lk-text-dim)') + '">' + state.discrepancies.length + '</span>' +
                '<span style="font-size:0.75rem;color:var(--lk-text-muted)">avvikande</span>' +
              '</div>' +
            '</button>' +
          '</div>' +

          '<div class="lk-card lk-scanner-card">' +
            '<form id="lk-scanner-form">' +
              '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:0.5rem">' +
                '<label for="lk-barcode-scanner-input" style="font-size:0.875rem;font-weight:700">Scanna streckkod eller mata in Individ / Serienummer</label>' +
                '<span style="font-size:0.75rem;color:var(--lk-emerald);font-weight:500">Autofokus aktivt – scanna direkt med streckkodsläsare (avslutas med Enter)</span>' +
              '</div>' +
              '<div class="lk-scanner-form-row">' +
                '<div class="lk-scanner-input-wrap">' +
                  '<input id="lk-barcode-scanner-input" type="text" autocomplete="off" class="lk-scanner-input" placeholder="Scanna eller skriv Individ eller Serienummer (eller klistra in flera, tryck Enter)..." value="' + escapeHtml(state.scanInputValue) + '" />' +
                '</div>' +
                '<button id="lk-btn-batch-modal" type="button" class="lk-btn lk-btn-secondary" title="Klistra in en lista med flera individnr eller serienr">' +
                  ICONS.paste + '<span>Klistra in flera</span>' +
                '</button>' +
                '<button type="submit" class="lk-btn lk-btn-primary lk-btn-lg">Registrera (Enter)</button>' +
              '</div>' +
            '</form>' +
            feedbackHtml +
          '</div>' +

          '<div class="lk-card" style="overflow:hidden">' +
            '<div class="lk-toolbar" style="margin-bottom:0;border-bottom:1px solid var(--lk-border-color)">' +
              '<div class="lk-filter-tabs" role="tablist">' +
                '<button type="button" class="lk-tab-btn lk-filter-tab-btn ' + (state.activeFilter === 'ALL' ? 'active-all' : '') + '" data-filter="ALL">Alla i urvalet (' + totalToCheck + ')</button>' +
                '<button type="button" class="lk-tab-btn lk-filter-tab-btn ' + (state.activeFilter === 'REMAINING' ? 'active-remaining' : '') + '" data-filter="REMAINING">Kvar att scanna (' + remainingCount + ')</button>' +
                '<button type="button" class="lk-tab-btn lk-filter-tab-btn ' + (state.activeFilter === 'SCANNED' ? 'active-scanned' : '') + '" data-filter="SCANNED">Scannade (' + scannedCount + ')</button>' +
                '<button type="button" class="lk-tab-btn lk-filter-tab-btn ' + (state.activeFilter === 'DISCREPANCIES' ? 'active-disc' : '') + '" data-filter="DISCREPANCIES">Avvikelser / Ej i listan (' + state.discrepancies.length + ')</button>' +
              '</div>' +
              '<div class="lk-search-box" style="max-width:340px">' +
                ICONS.search +
                '<input id="lk-table-search-input" type="text" class="lk-search-input" placeholder="Filtrera tabell (individ, benämning, serienr, artnr)..." value="' + escapeHtml(state.tableSearch) + '" />' +
              '</div>' +
            '</div>' +

            '<div class="lk-table-wrap">' +
              (state.activeFilter === 'DISCREPANCIES'
                ? '<table class="lk-table">' +
                    '<thead><tr>' +
                      '<th>Individ / Scannad kod</th>' +
                      '<th>Benämning</th>' +
                      '<th>Serienummer</th>' +
                      '<th>Artikel (Artnr)</th>' +
                      '<th class="lk-text-right">Åtgärd</th>' +
                    '</tr></thead>' +
                    '<tbody>' +
                      (pagedDiscrepancies.length === 0
                        ? '<tr><td colspan="5" style="text-align:center;padding:3rem;color:var(--lk-text-muted)">Inga avvikelser har registrerats under inventeringen.</td></tr>'
                        : pagedDiscrepancies.map(function (disc) {
                            const discIndivid = disc.matchedOutItem ? disc.matchedOutItem.individ : disc.scannedCode;
                            const discSerial = disc.matchedOutItem ? disc.matchedOutItem.serienummer : disc.scannedCode;
                            return (
                              '<tr class="row-disc">' +
                                '<td class="lk-mono" style="font-weight:700;color:#fca5a5;white-space:nowrap">' +
                                  '<div class="lk-copy-cell">' +
                                    ICONS.xCircle +
                                    '<span>' + escapeHtml(discIndivid) + '</span>' +
                                    renderCopyButton(discIndivid, 'Kopiera individnummer') +
                                  '</div>' +
                                '</td>' +
                                '<td style="font-weight:500">' + escapeHtml(disc.matchedOutItem ? disc.matchedOutItem.benamning : 'Avvikelse – Saknas i Excel-filen') + '</td>' +
                                '<td class="lk-mono" style="color:var(--lk-text-secondary);white-space:nowrap">' +
                                  '<div class="lk-copy-cell">' +
                                    '<span>' + escapeHtml(discSerial) + '</span>' +
                                    renderCopyButton(discSerial, 'Kopiera serienummer') +
                                  '</div>' +
                                '</td>' +
                                '<td class="lk-mono" style="color:var(--lk-accent);white-space:nowrap">' + escapeHtml(disc.matchedOutItem ? disc.matchedOutItem.artikel : '-') + '</td>' +
                                '<td class="lk-text-right" style="white-space:nowrap">' +
                                  '<button type="button" class="lk-btn lk-btn-danger lk-btn-delete-disc" data-disc-id="' + escapeHtml(disc.id) + '">' +
                                    ICONS.trash + '<span>Ta bort</span>' +
                                  '</button>' +
                                '</td>' +
                              '</tr>'
                            );
                          }).join('')) +
                    '</tbody>' +
                  '</table>'
                : '<table class="lk-table">' +
                    '<thead><tr>' +
                      '<th>Individ</th>' +
                      '<th>Benämning</th>' +
                      '<th>Serienummer</th>' +
                      '<th>Artikel (Artnr)</th>' +
                      '<th class="lk-text-right">Åtgärd</th>' +
                    '</tr></thead>' +
                    '<tbody>' +
                      (pagedItems.length === 0
                        ? '<tr><td colspan="5" style="text-align:center;padding:3rem;color:var(--lk-text-muted)">' +
                            (state.activeFilter === 'REMAINING' && remainingCount === 0
                              ? 'Alla utvalda individer är nu scannade och klara!'
                              : 'Inga individer matchar det valda filtret.') +
                          '</td></tr>'
                        : pagedItems.map(function (item) {
                            return (
                              '<tr class="' + (item.scanned ? 'row-scanned' : '') + '">' +
                                '<td class="lk-mono" style="font-weight:700;white-space:nowrap">' +
                                  '<div class="lk-copy-cell">' +
                                    (item.scanned ? ICONS.checkCircle : '') +
                                    '<span>' + escapeHtml(item.individ) + '</span>' +
                                    renderCopyButton(item.individ, 'Kopiera individnummer') +
                                  '</div>' +
                                '</td>' +
                                '<td style="font-weight:500">' + escapeHtml(item.benamning) + '</td>' +
                                '<td class="lk-mono" style="color:var(--lk-text-secondary);white-space:nowrap">' +
                                  '<div class="lk-copy-cell">' +
                                    '<span>' + escapeHtml(item.serienummer) + '</span>' +
                                    renderCopyButton(item.serienummer, 'Kopiera serienummer') +
                                  '</div>' +
                                '</td>' +
                                '<td class="lk-mono" style="color:var(--lk-accent);white-space:nowrap">' + escapeHtml(item.artikel) + '</td>' +
                                '<td class="lk-text-right" style="white-space:nowrap">' +
                                  '<div class="lk-action-group">' +
                                    (item.scanned
                                      ? '<button type="button" class="lk-btn lk-btn-secondary lk-btn-unscan-item" data-item-id="' + escapeHtml(item.id) + '">' +
                                          ICONS.undo + '<span>Ångra</span>' +
                                        '</button>'
                                      : '<button type="button" class="lk-btn lk-btn-secondary lk-btn-scan-item" data-item-code="' + escapeHtml(item.individ !== '-' ? item.individ : item.serienummer) + '">' +
                                          ICONS.check + '<span>Bocka av</span>' +
                                        '</button>') +
                                    '<button type="button" class="lk-btn lk-btn-danger lk-btn-delete-item" data-item-id="' + escapeHtml(item.id) + '">' +
                                      ICONS.trash + '<span>Ta bort</span>' +
                                    '</button>' +
                                  '</div>' +
                                '</td>' +
                              '</tr>'
                            );
                          }).join('')) +
                    '</tbody>' +
                  '</table>') +
            '</div>' +

            lkPagHtml +

            '<div class="lk-table-footer">' +
              '<div class="lk-meta-row" style="margin-top:0">' +
                '<span>Visar <strong class="lk-mono" style="color:var(--lk-text-main)">' + (state.activeFilter === 'DISCREPANCIES' ? filteredDiscrepancies.length : filteredItems.length) + '</strong> poster</span>' +
                '<span>·</span>' +
                '<span>Scannade: <strong class="lk-mono" style="color:var(--lk-emerald)">' + scannedCount + '</strong></span>' +
                '<span>·</span>' +
                '<span>Kvar: <strong class="lk-mono" style="color:var(--lk-accent)">' + remainingCount + '</strong></span>' +
                '<span>·</span>' +
                '<span>Avvikelser: <strong class="lk-mono" style="color:var(--lk-red)">' + state.discrepancies.length + '</strong></span>' +
              '</div>' +
              '<button id="lk-btn-export-bottom" type="button" class="lk-btn lk-btn-primary lk-btn-lg">' +
                ICONS.download + '<span>Exportera till Excel (.xlsx)</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    const batchCodes = state.batchModalOpen ? parseBatchCodes(state.batchInputText) : [];
    const batchModalHtml = state.batchModalOpen
      ? '<div id="lk-batch-modal-backdrop" class="lk-modal-backdrop">' +
          '<div class="lk-modal" role="dialog" aria-modal="true" aria-labelledby="lk-batch-modal-title">' +
            '<div class="lk-modal-header">' +
              '<div>' +
                '<h3 id="lk-batch-modal-title" class="lk-modal-title">' +
                  '<span style="color:var(--lk-accent);display:inline-flex">' + ICONS.paste + '</span>' +
                  '<span>Klistra in flera individnr / serienr</span>' +
                '</h3>' +
                '<p class="lk-modal-subtitle">Klistra in en lista – en per rad, eller separerade med mellanslag, komma, semikolon eller tabb.</p>' +
              '</div>' +
              '<button id="lk-batch-close" type="button" class="lk-modal-close" title="Stäng" aria-label="Stäng">' + ICONS.close + '</button>' +
            '</div>' +
            '<textarea id="lk-batch-textarea" class="lk-modal-textarea" rows="10" placeholder="PP025355&#10;PP022653&#10;PP022450&#10;1875464">' + escapeHtml(state.batchInputText) + '</textarea>' +
            '<div class="lk-modal-footer">' +
              '<div>' +
                '<div id="lk-batch-count" class="lk-modal-count">Hittade: ' + batchCodes.length + ' ' + (batchCodes.length === 1 ? 'kod' : 'koder') + '</div>' +
                '<label class="lk-modal-checkbox">' +
                  '<input id="lk-batch-include-disc" type="checkbox" ' + (state.batchIncludeDiscrepancies ? 'checked' : '') + ' />' +
                  '<span>Lägg till okända koder under Avvikelser</span>' +
                '</label>' +
              '</div>' +
              '<div class="lk-modal-actions">' +
                '<button id="lk-batch-cancel" type="button" class="lk-btn lk-btn-secondary">Avbryt</button>' +
                '<button id="lk-batch-submit-btn" type="button" class="lk-btn lk-btn-primary">' +
                  ICONS.check +
                  '<span>' + (batchCodes.length > 0 ? 'Registrera ' + batchCodes.length : 'Registrera alla') + '</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>'
      : '';

    rootEl.innerHTML =
      '<div class="lk-shell">' +
        '<header class="lk-header">' +
          '<button id="lk-nav-brand" type="button" class="lk-brand-btn">Lagerkontroll</button>' +
          '<nav class="lk-step-nav" aria-label="Steg i lagerkontroll">' +
            '<button id="lk-nav-step-1" type="button" class="lk-nav-btn ' + (state.step === 1 ? 'active' : '') + '">1. Importera Excel-fil</button>' +
            '<button id="lk-nav-step-2" type="button" class="lk-nav-btn ' + (state.step === 2 ? 'active' : '') + '" ' + (!hasData ? 'disabled' : '') + '>2. Välj urval</button>' +
            '<button id="lk-nav-step-3" type="button" class="lk-nav-btn ' + (state.step === 3 ? 'active' : '') + '" ' + (!canControl ? 'disabled' : '') + '>3. Scanna &amp; Resultat</button>' +
          '</nav>' +
          '<div class="lk-header-actions">' +
            '<button id="lk-btn-export-header" type="button" class="lk-btn lk-btn-primary" ' + (!canControl ? 'disabled' : '') + '>Exportera till Excel</button>' +
          '</div>' +
        '</header>' +
        '<div class="lk-main">' + mainHtml + '</div>' +
      '</div>' +
      batchModalHtml;

    bindEvents();

    if (isViewVisible()) {
      if (state.batchModalOpen) {
        const batchTa = document.getElementById('lk-batch-textarea');
        if (batchTa) batchTa.focus({ preventScroll: true });
      } else if (activeElId === 'lk-step2-search-input' || activeElId === 'lk-table-search-input') {
        const el = document.getElementById(activeElId);
        if (el) {
          el.focus();
          if (selectionStart !== null) {
            el.setSelectionRange(selectionStart, selectionStart);
          }
        }
      } else if (state.step === 3) {
        const scannerEl = document.getElementById('lk-barcode-scanner-input');
        if (scannerEl) scannerEl.focus({ preventScroll: true });
      }
    }
  }

  function bindEvents() {
    const rootEl = document.getElementById('lagerkontroll-root');
    if (!rootEl) return;

    const brandBtn = document.getElementById('lk-nav-brand');
    if (brandBtn) brandBtn.onclick = function () { state.step = state.parseResult ? 2 : 1; render(); };

    const nav1 = document.getElementById('lk-nav-step-1');
    if (nav1) nav1.onclick = function () { state.step = 1; render(); };

    const nav2 = document.getElementById('lk-nav-step-2');
    if (nav2) nav2.onclick = function () { if (state.parseResult) { state.step = 2; render(); } };

    const nav3 = document.getElementById('lk-nav-step-3');
    if (nav3) nav3.onclick = function () { if (state.parseResult && state.selectedGroupKeys.size > 0) { state.step = 3; render(); } };

    const doExport = function () {
      if (!state.parseResult) return;
      exportInventoryResultToExcel(getSelectedItems(), state.discrepancies, state.parseResult.fileName);
    };

    ['lk-btn-export-header', 'lk-btn-export-top', 'lk-btn-export-bottom'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.onclick = doExport;
    });

    // Step 1
    const dropzone = document.getElementById('lk-dropzone');
    const fileInput = document.getElementById('lk-file-input');
    if (dropzone && fileInput) {
      dropzone.onclick = function () { fileInput.click(); };
      dropzone.onkeydown = function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fileInput.click();
        }
      };
      dropzone.ondragover = function (e) { e.preventDefault(); dropzone.classList.add('dragging'); };
      dropzone.ondragleave = function (e) { e.preventDefault(); dropzone.classList.remove('dragging'); };
      dropzone.ondrop = function (e) {
        e.preventDefault();
        dropzone.classList.remove('dragging');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleFileSelected(e.dataTransfer.files[0]);
        }
      };
      fileInput.onchange = function (e) {
        if (e.target.files && e.target.files[0]) {
          handleFileSelected(e.target.files[0]);
          e.target.value = '';
        }
      };
    }

    // Step 2
    const resetBtn = document.getElementById('lk-btn-reset-file');
    if (resetBtn) {
      resetBtn.onclick = function () {
        state.parseResult = null;
        state.rawWorkbook = null;
        state.items = [];
        state.selectedGroupKeys = new Set();
        state.discrepancies = [];
        state.step = 1;
        render();
      };
    }

    const selectAllBtn = document.getElementById('lk-btn-select-all');
    if (selectAllBtn) {
      selectAllBtn.onclick = function () {
        state.selectedGroupKeys = new Set(getArticleGroups().map(function (g) { return g.groupKey; }));
        render();
      };
    }

    const deselectAllBtn = document.getElementById('lk-btn-deselect-all');
    if (deselectAllBtn) {
      deselectAllBtn.onclick = function () {
        state.selectedGroupKeys = new Set();
        render();
      };
    }

    const step2SearchInput = document.getElementById('lk-step2-search-input');
    if (step2SearchInput) {
      step2SearchInput.oninput = function (e) {
        state.step2Search = e.target.value;
        render();
      };
    }

    const startInvBtn = document.getElementById('lk-btn-start-inventory');
    if (startInvBtn) {
      startInvBtn.onclick = function () {
        if (state.selectedGroupKeys.size > 0) {
          state.step = 3;
          render();
        }
      };
    }

    rootEl.querySelectorAll('.lk-group-checkbox').forEach(function (cb) {
      cb.onchange = function (e) {
        const key = e.target.getAttribute('data-group-key');
        if (!key) return;
        if (state.selectedGroupKeys.has(key)) state.selectedGroupKeys.delete(key);
        else state.selectedGroupKeys.add(key);
        render();
      };
    });

    // Step 3
    const soundBtn = document.getElementById('lk-btn-toggle-sound');
    if (soundBtn) {
      soundBtn.onclick = function () {
        state.soundEnabled = !state.soundEnabled;
        render();
      };
    }

    const backStep2Btn = document.getElementById('lk-btn-back-step2');
    if (backStep2Btn) {
      backStep2Btn.onclick = function () {
        state.step = 2;
        render();
      };
    }

    const scannerInput = document.getElementById('lk-barcode-scanner-input');
    if (scannerInput) {
      scannerInput.oninput = function (e) {
        state.scanInputValue = e.target.value;
      };
      scannerInput.onblur = function () {
        setTimeout(function () {
          if (!isViewVisible() || state.step !== 3 || state.batchModalOpen || isExportModalOpen()) return;
          const active = document.activeElement;
          const activeTag = active && active.tagName ? active.tagName.toUpperCase() : '';
          if (activeTag === 'SELECT' || activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
          const currentScanner = document.getElementById('lk-barcode-scanner-input');
          if (currentScanner) currentScanner.focus({ preventScroll: true });
        }, 80);
      };
    }

    const batchModalBtn = document.getElementById('lk-btn-batch-modal');
    if (batchModalBtn) {
      batchModalBtn.onclick = function () {
        state.batchModalOpen = true;
        render();
      };
    }

    const closeBatchModal = function () {
      state.batchModalOpen = false;
      render();
    };

    const batchBackdrop = document.getElementById('lk-batch-modal-backdrop');
    if (batchBackdrop) {
      batchBackdrop.onclick = function (e) {
        if (e.target === batchBackdrop) closeBatchModal();
      };
    }

    const batchCloseBtn = document.getElementById('lk-batch-close');
    if (batchCloseBtn) batchCloseBtn.onclick = closeBatchModal;

    const batchCancelBtn = document.getElementById('lk-batch-cancel');
    if (batchCancelBtn) batchCancelBtn.onclick = closeBatchModal;

    const batchTextarea = document.getElementById('lk-batch-textarea');
    if (batchTextarea) {
      batchTextarea.oninput = function (e) {
        state.batchInputText = e.target.value;
        const codes = parseBatchCodes(state.batchInputText);
        const countEl = document.getElementById('lk-batch-count');
        const submitBtn = document.getElementById('lk-batch-submit-btn');
        if (countEl) {
          countEl.textContent = 'Hittade: ' + codes.length + ' ' + (codes.length === 1 ? 'kod' : 'koder');
        }
        if (submitBtn) {
          submitBtn.innerHTML = ICONS.check + '<span>' + (codes.length > 0 ? 'Registrera ' + codes.length : 'Registrera alla') + '</span>';
        }
      };
    }

    const batchIncludeCb = document.getElementById('lk-batch-include-disc');
    if (batchIncludeCb) {
      batchIncludeCb.onchange = function (e) {
        state.batchIncludeDiscrepancies = Boolean(e.target.checked);
      };
    }

    const batchSubmitBtn = document.getElementById('lk-batch-submit-btn');
    if (batchSubmitBtn) {
      batchSubmitBtn.onclick = function () {
        const codes = parseBatchCodes(state.batchInputText);
        if (!codes.length) {
          if (typeof window.showToast === 'function') {
            window.showToast('Klistra in minst ett individnummer eller serienummer först.');
          }
          const ta = document.getElementById('lk-batch-textarea');
          if (ta) ta.focus();
          return;
        }
        const allowDisc = state.batchIncludeDiscrepancies;
        state.batchInputText = '';
        state.batchModalOpen = false;
        handleBatchScanCodes(codes, allowDisc);
      };
    }

    const scannerForm = document.getElementById('lk-scanner-form');
    if (scannerForm) {
      scannerForm.onsubmit = function (e) {
        e.preventDefault();
        const val = state.scanInputValue;
        state.scanInputValue = '';
        handleScanCode(val, false);
      };
    }

    rootEl.querySelectorAll('.lk-filter-card-btn, .lk-filter-tab-btn').forEach(function (btn) {
      btn.onclick = function () {
        const filter = btn.getAttribute('data-filter');
        if (filter) {
          state.activeFilter = filter;
          render();
        }
      };
    });

    const tableSearchInput = document.getElementById('lk-table-search-input');
    if (tableSearchInput) {
      tableSearchInput.oninput = function (e) {
        state.tableSearch = e.target.value;
        render();
      };
    }

    rootEl.querySelectorAll('.lk-btn-scan-item').forEach(function (btn) {
      btn.onclick = function () {
        const code = btn.getAttribute('data-item-code');
        if (code) handleScanCode(code, true);
      };
    });

    rootEl.querySelectorAll('.lk-btn-unscan-item').forEach(function (btn) {
      btn.onclick = function () {
        const id = btn.getAttribute('data-item-id');
        const item = state.items.find(function (i) { return i.id === id; });
        if (item) {
          item.scanned = false;
          item.scannedAt = undefined;
          item.scanCount = 0;
          item.matchedBy = undefined;
          render();
        }
      };
    });

    rootEl.querySelectorAll('.lk-btn-delete-item').forEach(function (btn) {
      btn.onclick = function () {
        const id = btn.getAttribute('data-item-id');
        state.items = state.items.filter(function (i) { return i.id !== id; });
        render();
      };
    });

    rootEl.querySelectorAll('.lk-btn-delete-disc').forEach(function (btn) {
      btn.onclick = function () {
        const id = btn.getAttribute('data-disc-id');
        state.discrepancies = state.discrepancies.filter(function (d) { return d.id !== id; });
        render();
      };
    });

    rootEl.querySelectorAll('.lk-btn-copy-value').forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        const val = btn.getAttribute('data-copy-value');
        copyTextToClipboard(val, btn);
        if (isViewVisible() && state.step === 3) {
          const scannerEl = document.getElementById('lk-barcode-scanner-input');
          if (scannerEl) scannerEl.focus({ preventScroll: true });
        }
      };
    });
  }

  // Global keydown listener — ONLY active when Lagerkontroll tab is visible and in Step 3
  window.addEventListener('keydown', function (e) {
    if (!isViewVisible() || state.step !== 3 || isExportModalOpen()) return;
    if (state.batchModalOpen) {
      if (e.key === 'Escape') {
        state.batchModalOpen = false;
        render();
      }
      return;
    }
    const scannerEl = document.getElementById('lk-barcode-scanner-input');
    if (!scannerEl) return;
    const active = document.activeElement;
    const activeTag = active && active.tagName ? active.tagName.toUpperCase() : '';
    if (active === scannerEl || activeTag === 'SELECT' || activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key && e.key.length === 1) {
      scannerEl.focus({ preventScroll: true });
    }
  });

  function onTabActivated() {
    render();
    if (state.step === 3) {
      setTimeout(function () {
        document.getElementById('lk-barcode-scanner-input')?.focus({ preventScroll: true });
      }, 60);
    }
  }

  function setPage(p) {
    state.currentPage = Math.max(1, Number(p) || 1);
    render();
  }

  function setPageSize(val) {
    if (window.portalPagination) window.portalPagination.setPageSize('lagerkontroll', val);
    state.currentPage = 1;
    render();
  }

  window.portalLagerkontroll = {
    render: render,
    onTabActivated: onTabActivated,
    parseExcelWorkbook: parseExcelWorkbook,
    handleScanCode: handleScanCode,
    setPage: setPage,
    setPageSize: setPageSize
  };

  window.addEventListener('DOMContentLoaded', render);
})();
