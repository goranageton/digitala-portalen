// ==================== GARANTIÄRENDEN & ERSÄTTNING (GAMMALT -> NYTT INDIVIDNR & SERIENR) ====================
(() => {
  const uiState = {
    filterStatus: 'all', // 'all' | 'waiting' | 'received' | 'replaced'
    filterArticle: 'ALL',
    searchQuery: '',
    currentPage: 1,
    activeCaseId: null,
    feedback: null // { type: 'matched' | 'already' | 'extra', message: string }
  };

  function setPage(p) {
    uiState.currentPage = Math.max(1, Number(p) || 1);
    render();
  }

  function setPageSize(val) {
    if (window.portalPagination) window.portalPagination.setPageSize('garanti', val);
    uiState.currentPage = 1;
    render();
  }

  function getStore() {
    if (typeof window.getPortalGarantiState === 'function') {
      return window.getPortalGarantiState();
    }
    if (!window._garantiFallbackStore) {
      window._garantiFallbackStore = { cases: [], copiedValues: [] };
    }
    return window._garantiFallbackStore;
  }

  async function saveStore() {
    if (typeof window.savePortalGarantiState === 'function') {
      await window.savePortalGarantiState();
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanCell(val) {
    return String(val ?? '')
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&nbsp;/g, ' ')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function cleanHeader(str) {
    return cleanCell(str)
      .normalize('NFD')
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function normCode(val) {
    return cleanCell(val).replace(/^0+/, '').toUpperCase();
  }

  function codesEqual(a, b) {
    const ca = cleanCell(a).toUpperCase();
    const cb = cleanCell(b).toUpperCase();
    if (!ca || !cb || ca === '-' || cb === '-') return false;
    if (ca === cb) return true;
    const na = normCode(ca);
    const nb = normCode(cb);
    return na.length >= 3 && na === nb;
  }

  function parseBatchCodes(rawText) {
    const tokens = String(rawText || '')
      .split(/[\s,;\t\r\n]+/)
      .map(t => cleanCell(t).toUpperCase())
      .filter(Boolean);
    const seen = new Set();
    const unique = [];
    for (const t of tokens) {
      if (!seen.has(t)) {
        seen.add(t);
        unique.push(t);
      }
    }
    return unique;
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch (e) {
      return '';
    }
  }

  function setFeedback(type, message) {
    uiState.feedback = message ? { type, message } : null;
  }

  function dismissFeedback() {
    uiState.feedback = null;
    render();
  }

  // ==================== EXCEL IMPORT & PARSNING ====================
  function parseGarantiRowsFromAoa(aoa) {
    if (!Array.isArray(aoa) || !aoa.length) return [];

    let headerIdx = -1;
    for (let i = 0; i < Math.min(25, aoa.length); i++) {
      const rowNorm = (aoa[i] || []).map(c => cleanHeader(c));
      const hasIdOrSer = rowNorm.some(h =>
        h.includes('individ') || h.includes('serienr') || h.includes('serienummer') || h.includes('serial')
      );
      if (hasIdOrSer) {
        headerIdx = i;
        break;
      }
    }

    let oldIndCol = -1, newIndCol = -1, oldSerCol = -1, newSerCol = -1, artCol = -1, nameCol = -1, noteCol = -1, statusCol = -1;
    if (headerIdx !== -1) {
      const headers = (aoa[headerIdx] || []).map(h => cleanHeader(h));
      newIndCol = headers.findIndex(h => (h.includes('nytt') || h.includes('ny ') || h.includes('ersatt')) && h.includes('individ'));
      oldIndCol = headers.findIndex((h, idx) => idx !== newIndCol && h.includes('individ'));

      newSerCol = headers.findIndex(h => (h.includes('nytt') || h.includes('ny ') || h.includes('ersatt')) && (h.includes('serie') || h.includes('serial')));
      oldSerCol = headers.findIndex((h, idx) => idx !== newSerCol && (h.includes('serie') || h.includes('serial')));

      artCol = headers.findIndex(h => h === 'artikel' || h === 'artnr' || h === 'art.nr' || h === 'artikelnr' || h === 'artikelnummer' || (h.includes('artikel') && !h.includes('benamning')));
      nameCol = headers.findIndex(h => h.includes('benamning') || h.includes('rubrik') || h.includes('beskrivning') || h === 'namn');
      noteCol = headers.findIndex(h => h.includes('notering') || h.includes('kommentar') || h.includes('arende') || h.includes('rma'));
      statusCol = headers.findIndex(h => h === 'status');
    } else {
      // Fallback utan rubrikrad: Individ, Serienummer, Artikel, Benämning
      oldIndCol = 0;
      oldSerCol = 1;
      artCol = 2;
      nameCol = 3;
    }

    const startRow = headerIdx !== -1 ? headerIdx + 1 : 0;
    const nowIso = new Date().toISOString();
    const results = [];

    for (let r = startRow; r < aoa.length; r++) {
      const row = aoa[r];
      if (!Array.isArray(row) || row.every(c => cleanCell(c) === '')) continue;

      const oldIndivid = oldIndCol !== -1 ? cleanCell(row[oldIndCol]) : '';
      const newIndivid = newIndCol !== -1 ? cleanCell(row[newIndCol]) : '';
      const oldSerial = oldSerCol !== -1 ? cleanCell(row[oldSerCol]) : '';
      const newSerial = newSerCol !== -1 ? cleanCell(row[newSerCol]) : '';
      const artikel = artCol !== -1 ? cleanCell(row[artCol]) : '';
      const benamning = nameCol !== -1 ? cleanCell(row[nameCol]) : '';
      const note = noteCol !== -1 ? cleanCell(row[noteCol]) : '';
      const rawStatus = statusCol !== -1 ? cleanHeader(row[statusCol]) : '';

      if (!oldIndivid && !oldSerial && !newSerial && !newIndivid) continue;

      let status = 'waiting';
      if (newSerial || rawStatus.includes('utbytt') || rawStatus.includes('klar')) {
        status = 'replaced';
      } else if (rawStatus.includes('mottag')) {
        status = 'received';
      }

      // Behåll alltid Artnr och Benämning exakt som i Excel
      results.push({
        id: `gar_${Date.now()}_${r}_${Math.random().toString(36).slice(2, 6)}`,
        oldIndivid,
        newIndivid,
        oldSerial,
        newSerial,
        artikel,
        benamning,
        note,
        status,
        updatedAt: nowIso
      });
    }

    return results;
  }

  async function importCases(parsed, replaceExisting = true) {
    const store = getStore();
    if (!Array.isArray(store.cases)) store.cases = [];
    if (!Array.isArray(store.copiedValues)) store.copiedValues = [];

    if (replaceExisting) {
      store.cases = parsed;
      store.copiedValues = [];
    } else {
      store.cases = [...parsed, ...store.cases];
    }

    uiState.activeCaseId = null;
    setFeedback('matched', `Importerade ${parsed.length} garantiärenden från Excel.`);
    await saveStore();
    render();
    if (typeof window.showToast === 'function') {
      window.showToast(`Importerade ${parsed.length} garantiärenden!`);
    }
  }

  function handleFileUpload(event) {
    const file = event.target?.files?.[0];
    if (!file) return;
    if (!window.XLSX) {
      if (typeof window.showToast === 'function') window.showToast('SheetJS (XLSX) kunde inte laddas.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async e => {
      try {
        const data = new Uint8Array(e.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        let bestRows = [];
        for (const sheetName of wb.SheetNames) {
          const aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });
          const parsed = parseGarantiRowsFromAoa(aoa);
          if (parsed.length > bestRows.length) bestRows = parsed;
        }
        if (!bestRows.length) {
          if (typeof window.showToast === 'function') {
            window.showToast('Hittade inga rader med Individnummer eller Serienummer i Excel-filen.');
          }
          return;
        }
        await importCases(bestRows, true);
      } catch (err) {
        if (typeof window.showToast === 'function') {
          window.showToast('Kunde inte läsa Excel-filen: ' + err.message);
        }
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
  }

  function exportToExcel() {
    if (!window.XLSX) {
      if (typeof window.showToast === 'function') window.showToast('SheetJS (XLSX) kunde inte laddas.');
      return;
    }
    const store = getStore();
    const cases = Array.isArray(store.cases) ? store.cases : [];
    if (!cases.length) {
      if (typeof window.showToast === 'function') window.showToast('Inga garantiärenden att exportera.');
      return;
    }

    const statusLabels = { waiting: 'Väntar', received: 'Mottagen', replaced: 'Utbytt & Klar' };
    const statusOrder = { replaced: 0, received: 1, waiting: 2 };
    const sortedCases = [...cases].sort((a, b) => {
      const ra = statusOrder[a.status] ?? 2;
      const rb = statusOrder[b.status] ?? 2;
      if (ra !== rb) return ra - rb;
      if (ra === 0 || ra === 1) {
        const rmaCmp = compareByRmaOrder(a, b);
        if (rmaCmp !== 0) return rmaCmp;
      }
      const aHasNew = (a.newIndivid || a.newSerial) ? 0 : 1;
      const bHasNew = (b.newIndivid || b.newSerial) ? 0 : 1;
      return aHasNew - bHasNew;
    });

    const headers = ['Status', 'Gammalt Individnr', 'Nytt Individnr', 'Gammalt Serienr', 'Nytt Serienr', 'Artnr', 'Benämning', 'Notering', 'Uppdaterad'];
    const colWidths = [15, 18, 18, 18, 18, 12, 42, 24, 18];
    const dataRows = sortedCases.map(c => [
      statusLabels[c.status] || 'Väntar',
      c.oldIndivid || '',
      c.newIndivid || '',
      c.oldSerial || '',
      c.newSerial || '',
      c.artikel || '',
      c.benamning || '',
      c.note || '',
      formatDateTime(c.updatedAt)
    ]);

    const fileName = `garantiutbyte_${new Date().toISOString().slice(0, 10)}.xlsx`;

    if (window.portalExportPreview && typeof window.portalExportPreview.open === 'function') {
      window.portalExportPreview.open({
        title: 'Förhandsvisning – Garantiutbyte',
        fileName,
        sheets: [
          {
            name: 'Garantiutbyte',
            headers,
            rows: dataRows,
            colWidths
          }
        ],
        onExported: info => {
          if (typeof window.showToast === 'function') {
            window.showToast(`Exporterade ${cases.length} garantiärenden till ${info.fileName}!`);
          }
        }
      });
      return;
    }

    const ws = window.XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    ws['!cols'] = colWidths.map(wch => ({ wch }));
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, 'Garantiutbyte');
    window.XLSX.writeFile(wb, fileName);
    if (typeof window.showToast === 'function') {
      window.showToast(`Exporterade ${cases.length} garantiärenden till ${fileName}!`);
    }
  }

  // ==================== SKANNING & MASSAVPRICKNING ====================
  function findCaseByCode(cases, code) {
    return (
      cases.find(c => c.status === 'waiting' && (codesEqual(c.oldIndivid, code) || codesEqual(c.oldSerial, code))) ||
      cases.find(c => codesEqual(c.oldIndivid, code) || codesEqual(c.oldSerial, code) || codesEqual(c.newIndivid, code) || codesEqual(c.newSerial, code))
    );
  }

  function createUnknownCaseFromCode(code, nowIso) {
    const looksLikeSerial = /[A-Z]/i.test(code);
    return {
      id: `gar_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      oldIndivid: looksLikeSerial ? '' : code,
      newIndivid: '',
      oldSerial: looksLikeSerial ? code : '',
      newSerial: '',
      artikel: '',
      benamning: 'Ej i importerad lista (tillagd vid skanning)',
      note: '',
      status: 'received',
      updatedAt: nowIso
    };
  }

  async function processScanCodes(codes, addUnknown = true) {
    if (!codes.length) return;
    const store = getStore();
    if (!Array.isArray(store.cases)) store.cases = [];
    const nowIso = new Date().toISOString();

    if (codes.length === 1) {
      const code = codes[0];
      let found = findCaseByCode(store.cases, code);
      if (found) {
        uiState.activeCaseId = found.id;
        if (found.status === 'waiting') {
          found.status = 'received';
          found.updatedAt = nowIso;
          setFeedback('matched', `HITTAD: ${found.oldIndivid || '-'} / ${found.oldSerial || '-'} (${found.benamning || 'Garantiärende'}) – skanna eller skriv nytt serienr nedan.`);
        } else if (found.status === 'replaced') {
          setFeedback('already', `Redan utbytt: Gml ${found.oldSerial || found.oldIndivid} → Nytt ${found.newSerial || '-'} / Ind ${found.newIndivid || '-'}.`);
        } else {
          setFeedback('matched', `Mottagen: ${found.oldIndivid || '-'} / ${found.oldSerial || '-'} – redo för nytt serienr / individnr.`);
        }
        await saveStore();
        render();
        focusNewSerialInput(found.id);
      } else if (addUnknown) {
        const created = createUnknownCaseFromCode(code, nowIso);
        store.cases.unshift(created);
        uiState.activeCaseId = created.id;
        setFeedback('extra', `EJ I LISTAN: "${code}" lades till som nytt mottaget garantiärende – fyll i nytt serienr / individnr nedan.`);
        await saveStore();
        render();
        focusNewSerialInput(created.id);
      } else {
        setFeedback('extra', `Koden "${code}" hittades inte i garanti-listan.`);
        render();
      }
      return;
    }

    // Massavprickning för flera koder
    let receivedNow = 0;
    let alreadyProcessed = 0;
    let addedUnknown = 0;
    let skipped = 0;

    for (const code of codes) {
      const found = findCaseByCode(store.cases, code);
      if (found) {
        if (found.status === 'waiting') {
          found.status = 'received';
          found.updatedAt = nowIso;
          receivedNow++;
        } else {
          alreadyProcessed++;
        }
      } else if (addUnknown) {
        store.cases.unshift(createUnknownCaseFromCode(code, nowIso));
        addedUnknown++;
      } else {
        skipped++;
      }
    }

    const parts = [];
    if (receivedNow > 0) parts.push(`${receivedNow} mottagna`);
    if (alreadyProcessed > 0) parts.push(`${alreadyProcessed} redan mottagna/utbytta`);
    if (addedUnknown > 0) parts.push(`${addedUnknown} tillagda (ej i listan)`);
    if (skipped > 0) parts.push(`${skipped} ej hittade`);

    const fbType = receivedNow > 0 && addedUnknown === 0 && skipped === 0
      ? 'matched'
      : (addedUnknown > 0 || skipped > 0) && receivedNow === 0 && alreadyProcessed === 0
        ? 'extra'
        : 'already';

    uiState.activeCaseId = null;
    setFeedback(fbType, `MASSAVPRICKNING KLAR (${codes.length} koder): ${parts.join(' • ')}`);
    await saveStore();
    render();
  }

  function focusNewSerialInput(caseId) {
    setTimeout(() => {
      const el = document.getElementById(`gar-new-ser-${caseId}`);
      if (el) {
        el.focus();
        el.select?.();
        el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  async function handleScanSubmit(event) {
    if (event) event.preventDefault();
    const input = document.getElementById('garanti-scan-input');
    if (!input) return;
    const codes = parseBatchCodes(input.value);
    if (!codes.length) return;
    input.value = '';
    await processScanCodes(codes, true);
    if (codes.length > 1) {
      setTimeout(() => document.getElementById('garanti-scan-input')?.focus(), 60);
    }
  }

  // ==================== RMA / LEVERANTÖRSLISTA (100% SÄKER PARMATCHNING) ====================
  const supplierState = {
    aoa: null, // sätts vid Excel-uppladdning, annars null (läser textarea)
    lastParsed: null
  };

  const SUPPLIER_FILLER_WORDS = new Set([
    'gammalt', 'gammal', 'gml', 'nytt', 'ny', 'old', 'new', 'ersatts', 'ersätts',
    'ersatter', 'ersätter', 'ersattning', 'ersättning', 'replacement', 'utbyte',
    'utbytes', 'av', 'med', 'by', 'with', 'till', 'to', 'från', 'fran', 'from',
    'sn', 's/n', 'serienr', 'serienummer', 'serial', 'serialno', 'serialnumber',
    'individ', 'individnr', 'rma', 'retur', 'return', 'order', 'datum', 'date',
    'status', 'ok', 'klar', 'done', 'st', 'pcs'
  ]);

  function looksLikeSerialToken(token) {
    const s = cleanCell(token);
    if (!s || s.length < 3 || s.length > 40) return false;
    if (SUPPLIER_FILLER_WORDS.has(s.toLowerCase())) return false;
    if (!/\d/.test(s)) return false;
    return /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(s);
  }

  function isLikelyDateOnly(token) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(token || '').trim());
  }

  function normalizeCode(val) {
    return cleanCell(val).replace(/\s+/g, '').toUpperCase();
  }

  function isHeaderLikeRow(cells) {
    const joined = cells.map(c => cleanHeader(c)).join(' ');
    return (
      (joined.includes('serien') || joined.includes('serial') || joined.includes('individ')) &&
      (joined.includes('nytt') || joined.includes('new') || joined.includes('gammalt') || joined.includes('old') || joined.includes('ersatt') || joined.includes('utbyte'))
    );
  }

  function parseTextToGrid(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (!lines.length) return { isTabular: false, rows: [], lines: [] };

    const tabLines = lines.filter(l => l.includes('\t')).length;
    if (tabLines >= Math.max(1, Math.ceil(lines.length * 0.5))) {
      return {
        isTabular: true,
        rows: lines.map(l => l.split('\t').map(c => cleanCell(c))),
        lines
      };
    }

    const semiLines = lines.filter(l => l.includes(';')).length;
    if (semiLines >= Math.max(1, Math.ceil(lines.length * 0.5))) {
      return {
        isTabular: true,
        rows: lines.map(l => l.split(';').map(c => cleanCell(c))),
        lines
      };
    }

    const commaLines = lines.filter(l => l.includes(',')).length;
    if (commaLines >= Math.max(1, Math.ceil(lines.length * 0.5))) {
      const rows = lines.map(l => l.split(',').map(c => cleanCell(c)));
      const maxCols = Math.max(...rows.map(r => r.length));
      if (maxCols >= 2) {
        return { isTabular: true, rows, lines };
      }
    }

    return { isTabular: false, rows: [], lines };
  }

  function parseSupplierReplacements(input, cases, options = {}) {
    const allowOverwrite = Boolean(options.allowOverwrite);
    const oldColOverride = Number.isInteger(options.oldCol) ? options.oldCol : null;
    const newColOverride = Number.isInteger(options.newCol) ? options.newCol : null;

    const byOldSerial = new Map();
    const byOldIndivid = new Map();
    const existingNewSerialOwner = new Map();

    (cases || []).forEach(c => {
      const ns = normalizeCode(c.oldSerial);
      if (ns) {
        if (!byOldSerial.has(ns)) byOldSerial.set(ns, []);
        byOldSerial.get(ns).push(c);
      }
      const ni = normalizeCode(c.oldIndivid);
      if (ni) {
        if (!byOldIndivid.has(ni)) byOldIndivid.set(ni, []);
        byOldIndivid.get(ni).push(c);
      }
      const nNew = normalizeCode(c.newSerial);
      if (nNew) existingNewSerialOwner.set(nNew, c.id);
    });

    function lookupExisting(token) {
      const key = normalizeCode(token);
      if (!key) return [];
      const bySer = byOldSerial.get(key) || [];
      if (bySer.length) return bySer;
      return byOldIndivid.get(key) || [];
    }

    let isTabular = false;
    let gridRows = [];
    let rawLines = [];

    if (Array.isArray(input)) {
      isTabular = true;
      gridRows = input
        .map(r => (Array.isArray(r) ? r.map(c => cleanCell(c)) : [cleanCell(r)]))
        .filter(r => r.some(Boolean));
    } else {
      const parsed = parseTextToGrid(input);
      isTabular = parsed.isTabular;
      gridRows = parsed.rows;
      rawLines = parsed.lines;
    }

    let colCount = 0;
    let headers = [];
    let detectedOldCol = null;
    let detectedNewCol = null;
    const rawEntries = [];

    if (isTabular && gridRows.length) {
      colCount = Math.max(...gridRows.map(r => r.length));
      const hasHeader = isHeaderLikeRow(gridRows[0]);
      headers = Array.from({ length: colCount }, (_, i) =>
        hasHeader && gridRows[0][i] ? gridRows[0][i] : `Kolumn ${i + 1}`
      );
      const dataRows = hasHeader ? gridRows.slice(1) : gridRows;

      if (colCount >= 3) {
        const hitsPerCol = Array.from({ length: colCount }, () => 0);
        const serialLikePerCol = Array.from({ length: colCount }, () => 0);
        dataRows.forEach(row => {
          for (let c = 0; c < colCount; c++) {
            const val = row[c] || '';
            if (lookupExisting(val).length > 0) hitsPerCol[c] += 1;
            if (looksLikeSerialToken(val) && !isLikelyDateOnly(val)) serialLikePerCol[c] += 1;
          }
        });

        let bestOld = 0;
        for (let c = 1; c < colCount; c++) {
          if (hitsPerCol[c] > hitsPerCol[bestOld]) bestOld = c;
        }
        detectedOldCol = oldColOverride !== null && oldColOverride < colCount ? oldColOverride : bestOld;

        let bestNew = -1;
        if (newColOverride !== null && newColOverride < colCount && newColOverride !== detectedOldCol) {
          bestNew = newColOverride;
        } else {
          if (hasHeader) {
            bestNew = headers.findIndex((h, idx) => {
              if (idx === detectedOldCol) return false;
              const nh = cleanHeader(h);
              return nh.includes('nytt') || nh.includes('new') || nh.includes('ersatt') || nh.includes('replace') || nh.includes('utbyte');
            });
          }
          if (bestNew === -1) {
            let maxScore = -1;
            for (let c = 0; c < colCount; c++) {
              if (c === detectedOldCol) continue;
              if (serialLikePerCol[c] > maxScore) {
                maxScore = serialLikePerCol[c];
                bestNew = c;
              }
            }
          }
        }
        detectedNewCol = bestNew >= 0 ? bestNew : (detectedOldCol === 0 ? 1 : 0);

        dataRows.forEach((row, rIdx) => {
          const a = cleanCell(row[detectedOldCol] || '');
          const b = cleanCell(row[detectedNewCol] || '');
          if (!a && !b) return;
          rawEntries.push({ lineNo: rIdx + 1, raw: `${a} → ${b}`, pair: [a, b], explicitCols: true });
        });
      } else if (colCount === 2) {
        dataRows.forEach((row, rIdx) => {
          const a = cleanCell(row[0] || '');
          const b = cleanCell(row[1] || '');
          if (!a && !b) return;
          rawEntries.push({ lineNo: rIdx + 1, raw: `${a} → ${b}`, pair: [a, b], explicitCols: false });
        });
      } else {
        dataRows.forEach((row, rIdx) => {
          if (row[0]) rawEntries.push({ lineNo: rIdx + 1, raw: row[0], freeLine: row[0] });
        });
      }
    } else {
      rawLines.forEach((line, idx) => {
        rawEntries.push({ lineNo: idx + 1, raw: line, freeLine: line });
      });
    }

    const results = [];
    const seenCaseIds = new Set();
    const seenNewSerials = new Set();

    rawEntries.forEach(entry => {
      let oldToken = '';
      let newToken = '';
      let matchedCases = [];

      if (entry.pair) {
        const [a, b] = entry.pair;
        const hitsA = lookupExisting(a);
        const hitsB = lookupExisting(b);

        if (hitsA.length > 0 && hitsB.length === 0) {
          oldToken = a;
          newToken = b;
          matchedCases = hitsA;
        } else if (hitsB.length > 0 && hitsA.length === 0) {
          oldToken = b;
          newToken = a;
          matchedCases = hitsB;
        } else if (hitsA.length > 0 && hitsB.length > 0) {
          results.push({ status: 'ambiguous', raw: entry.raw, reason: 'Båda numren finns redan som gamla nummer i Garanti-listan.' });
          return;
        } else {
          results.push({ status: 'not_found', raw: entry.raw, oldCode: a, newCode: b, reason: `Varken "${a}" eller "${b}" hittades i Garanti-listan.` });
          return;
        }
      } else {
        const cleanedLine = String(entry.freeLine || '')
          .replace(/->|=>|→|⇒/g, ' ')
          .replace(/[|;,()[\]{}]/g, ' ')
          .replace(/\s+\/\s+/g, ' ')
          .replace(/:\s+/g, ' ');
        const tokens = cleanedLine
          .split(/\s+/)
          .map(t => t.replace(/^[:=\-]+|[:=\-]+$/g, '').trim())
          .filter(Boolean);

        const matchedOlds = [];
        const otherSerials = [];
        tokens.forEach(tok => {
          const hits = lookupExisting(tok);
          if (hits.length > 0) {
            matchedOlds.push({ token: tok, hits });
          } else if (looksLikeSerialToken(tok) && !isLikelyDateOnly(tok)) {
            otherSerials.push(tok);
          }
        });

        if (matchedOlds.length === 0) {
          if (otherSerials.length === 0) return;
          results.push({
            status: 'not_found',
            raw: entry.raw,
            oldCode: otherSerials[0] || '',
            newCode: otherSerials[1] || '',
            reason: 'Inget nummer på raden matchade något gammalt serienr/individnr i Garanti-listan.'
          });
          return;
        }

        if (matchedOlds.length > 1) {
          results.push({ status: 'ambiguous', raw: entry.raw, reason: 'Flera befintliga nummer på samma rad – oklart vilket som ska ersättas.' });
          return;
        }

        if (otherSerials.length !== 1) {
          results.push({
            status: 'ambiguous',
            raw: entry.raw,
            oldCode: matchedOlds[0].token,
            reason: otherSerials.length === 0
              ? 'Saknar ett nytt ersättnings-serienummer på raden.'
              : `Hittade ${otherSerials.length} möjliga nya serienummer på raden (${otherSerials.join(', ')}) – oklart vilket som är rätt.`
          });
          return;
        }

        oldToken = matchedOlds[0].token;
        matchedCases = matchedOlds[0].hits;
        newToken = otherSerials[0];
      }

      if (!newToken) {
        results.push({ status: 'ambiguous', raw: entry.raw, oldCode: oldToken, reason: 'Saknar nytt serienummer.' });
        return;
      }

      if (matchedCases.length > 1) {
        results.push({ status: 'ambiguous', raw: entry.raw, oldCode: oldToken, newCode: newToken, reason: `Flera ärenden (${matchedCases.length} st) har samma gamla nummer "${oldToken}".` });
        return;
      }

      const targetCase = matchedCases[0];
      const normNew = normalizeCode(newToken);

      if (codesEqual(newToken, targetCase.oldSerial) || codesEqual(newToken, targetCase.oldIndivid)) {
        results.push({ status: 'ambiguous', raw: entry.raw, targetCase, oldCode: oldToken, newCode: newToken, reason: 'Nytt serienummer är identiskt med det gamla numret.' });
        return;
      }

      if (seenCaseIds.has(targetCase.id)) {
        results.push({ status: 'duplicate', raw: entry.raw, targetCase, oldCode: oldToken, newCode: newToken, reason: 'Samma garantiärende förekommer redan på en tidigare rad i listan.' });
        return;
      }

      if (seenNewSerials.has(normNew)) {
        results.push({ status: 'duplicate', raw: entry.raw, targetCase, oldCode: oldToken, newCode: newToken, reason: `Dubblett: "${newToken}" används redan på en tidigare rad i listan.` });
        return;
      }

      const otherOwnerId = existingNewSerialOwner.get(normNew);
      if (otherOwnerId && otherOwnerId !== targetCase.id) {
        results.push({ status: 'duplicate', raw: entry.raw, targetCase, oldCode: oldToken, newCode: newToken, reason: `Dubblett: "${newToken}" är redan registrerat på ett annat garantiärende.` });
        return;
      }

      if (targetCase.newSerial && codesEqual(targetCase.newSerial, newToken)) {
        seenCaseIds.add(targetCase.id);
        seenNewSerials.add(normNew);
        results.push({ status: 'already_done', raw: entry.raw, targetCase, oldCode: oldToken, newCode: newToken, reason: 'Redan ifyllt med exakt samma nya serienummer.' });
        return;
      }

      if (targetCase.newSerial && !allowOverwrite) {
        results.push({
          status: 'conflict',
          raw: entry.raw,
          targetCase,
          oldCode: oldToken,
          newCode: newToken,
          reason: `Redan ifyllt med "${targetCase.newSerial}". Kryssa i "Skriv över" nedan för att ändra.`
        });
        return;
      }

      seenCaseIds.add(targetCase.id);
      seenNewSerials.add(normNew);
      results.push({
        status: 'matched',
        raw: entry.raw,
        targetCase,
        oldCode: oldToken,
        newCode: newToken,
        willOverwrite: Boolean(targetCase.newSerial)
      });
    });

    return {
      isMultiCol: isTabular && colCount >= 3,
      headers,
      detectedOldCol,
      detectedNewCol,
      results,
      matched: results.filter(r => r.status === 'matched'),
      conflicts: results.filter(r => r.status === 'conflict' || r.status === 'duplicate' || r.status === 'ambiguous'),
      alreadyDone: results.filter(r => r.status === 'already_done'),
      notFound: results.filter(r => r.status === 'not_found')
    };
  }

  function openSupplierModal() {
    supplierState.aoa = null;
    supplierState.lastParsed = null;
    const modal = document.getElementById('garanti-supplier-modal');
    const ta = document.getElementById('garanti-supplier-textarea');
    const rma = document.getElementById('garanti-supplier-rma');
    const ow = document.getElementById('garanti-supplier-overwrite');
    if (ta) ta.value = '';
    if (rma) rma.value = '';
    if (ow) ow.checked = false;
    if (modal) modal.classList.remove('hidden');
    updateSupplierPreview(true);
    setTimeout(() => ta?.focus(), 60);
  }

  function closeSupplierModal() {
    document.getElementById('garanti-supplier-modal')?.classList.add('hidden');
    supplierState.aoa = null;
    supplierState.lastParsed = null;
  }

  function clearSupplierInput() {
    supplierState.aoa = null;
    const ta = document.getElementById('garanti-supplier-textarea');
    const fileInput = document.getElementById('garanti-supplier-file');
    if (ta) ta.value = '';
    if (fileInput) fileInput.value = '';
    updateSupplierPreview(true);
    ta?.focus();
  }

  function onSupplierTextInput() {
    supplierState.aoa = null;
    updateSupplierPreview(true);
  }

  function handleSupplierExcelFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!window.XLSX) {
      if (typeof window.showToast === 'function') window.showToast('SheetJS (XLSX) kunde inte laddas.');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = window.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const aoa = window.XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
        supplierState.aoa = aoa;
        const ta = document.getElementById('garanti-supplier-textarea');
        if (ta) {
          ta.value = aoa
            .filter(r => Array.isArray(r) && r.some(c => cleanCell(c) !== ''))
            .map(r => r.map(c => cleanCell(c)).join('\t'))
            .join('\n');
        }
        updateSupplierPreview(true);
      } catch (err) {
        if (typeof window.showToast === 'function') window.showToast('Kunde inte läsa Excel-filen: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
  }

  function updateSupplierPreview(resetColSelects = false) {
    const ta = document.getElementById('garanti-supplier-textarea');
    const colPicker = document.getElementById('garanti-supplier-col-picker');
    const oldSel = document.getElementById('garanti-supplier-old-col');
    const newSel = document.getElementById('garanti-supplier-new-col');
    const summaryEl = document.getElementById('garanti-supplier-summary');
    const tbody = document.getElementById('garanti-supplier-preview-tbody');
    const applyBtn = document.getElementById('garanti-supplier-apply-btn');
    const allowOverwrite = Boolean(document.getElementById('garanti-supplier-overwrite')?.checked);

    const store = getStore();
    const cases = Array.isArray(store.cases) ? store.cases : [];
    const input = supplierState.aoa || (ta?.value || '');

    const colOptions = { allowOverwrite };
    if (!resetColSelects && colPicker && !colPicker.classList.contains('hidden') && oldSel && newSel) {
      colOptions.oldCol = Number(oldSel.value);
      colOptions.newCol = Number(newSel.value);
    }

    const parsed = parseSupplierReplacements(input, cases, colOptions);
    supplierState.lastParsed = parsed;

    if (colPicker && oldSel && newSel) {
      if (parsed.isMultiCol && parsed.headers.length >= 3) {
        colPicker.classList.remove('hidden');
        if (resetColSelects || oldSel.options.length !== parsed.headers.length) {
          const optsHtml = parsed.headers.map((h, i) => `<option value="${i}">${escapeHtml(h)}</option>`).join('');
          oldSel.innerHTML = optsHtml;
          newSel.innerHTML = optsHtml;
          oldSel.value = String(parsed.detectedOldCol ?? 0);
          newSel.value = String(parsed.detectedNewCol ?? 1);
        }
      } else {
        colPicker.classList.add('hidden');
      }
    }

    if (summaryEl) {
      if (!parsed.results.length) {
        summaryEl.innerHTML = '';
      } else {
        summaryEl.innerHTML = `
          <span class="px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">✓ ${parsed.matched.length} säkra matchningar</span>
          ${parsed.alreadyDone.length ? `<span class="px-2.5 py-1 rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-300">● ${parsed.alreadyDone.length} redan klara</span>` : ''}
          ${parsed.conflicts.length ? `<span class="px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300">⚠ ${parsed.conflicts.length} konflikter / oklara</span>` : ''}
          ${parsed.notFound.length ? `<span class="px-2.5 py-1 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300">✕ ${parsed.notFound.length} ej hittade</span>` : ''}
        `;
      }
    }

    if (applyBtn) {
      const n = parsed.matched.length;
      applyBtn.disabled = n === 0;
      applyBtn.innerHTML = `<i class="fa-solid fa-check-double"></i><span>${n > 0 ? `Applicera ${n} säkra ersättningar` : 'Applicera ersättningar'}</span>`;
    }

    if (!tbody) return;
    if (!parsed.results.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="py-8 text-center text-slate-400">Klistra in leverantörens lista ovan eller välj en Excel-fil för att se förhandsvisning.</td></tr>`;
      return;
    }

    tbody.innerHTML = parsed.results.map(r => {
      const badge =
        r.status === 'matched'
          ? `<span class="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 font-bold">${r.willOverwrite ? '✓ Skriver över' : '✓ 100% säker'}</span>`
          : r.status === 'already_done'
          ? '<span class="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/35 font-bold">Redan ifylld</span>'
          : r.status === 'not_found'
          ? '<span class="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/35 font-bold">Ej hittad</span>'
          : '<span class="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/35 font-bold">⚠ Blockerad</span>';

      const rowCls =
        r.status === 'matched'
          ? 'bg-emerald-500/5'
          : r.status === 'not_found'
          ? 'bg-rose-500/5 opacity-80'
          : r.status === 'already_done'
          ? 'bg-sky-500/5 opacity-80'
          : 'bg-amber-500/5';

      const oldInd = r.targetCase ? escapeHtml(r.targetCase.oldIndivid || '–') : '–';
      const oldSer = r.targetCase ? escapeHtml(r.targetCase.oldSerial || r.oldCode || '–') : escapeHtml(r.oldCode || r.raw || '–');
      const newSer = r.newCode ? `<span class="text-emerald-300 font-bold">${escapeHtml(r.newCode)}</span>` : '<span class="text-slate-500">–</span>';
      const info = r.status === 'matched'
        ? `${r.targetCase.artikel ? `<span class="text-brand-400 font-bold mr-1.5">${escapeHtml(r.targetCase.artikel)}</span>` : ''}${escapeHtml(r.targetCase.benamning || '')}`
        : `<span class="text-slate-400">${escapeHtml(r.reason || '')}</span>`;

      return `
        <tr class="${rowCls}">
          <td class="py-2 px-3 whitespace-nowrap">${badge}</td>
          <td class="py-2 px-3 font-mono font-bold text-slate-200 whitespace-nowrap">${oldInd}</td>
          <td class="py-2 px-3 font-mono whitespace-nowrap">
            <span class="text-slate-300">${oldSer}</span>
            <span class="text-slate-500 mx-1.5">→</span>
            ${newSer}
          </td>
          <td class="py-2 px-3 text-slate-200">${info}</td>
        </tr>
      `;
    }).join('');
  }

  function compareByRmaOrder(a, b) {
    const aHas = typeof a.rmaOrder === 'number' && typeof a.rmaBatchSeq === 'number';
    const bHas = typeof b.rmaOrder === 'number' && typeof b.rmaBatchSeq === 'number';
    if (aHas && bHas) {
      // Nyaste RMA-listan överst, och inom samma RMA-lista exakt 0, 1, 2, ... i inklistrad ordning
      if (a.rmaBatchSeq !== b.rmaBatchSeq) return b.rmaBatchSeq - a.rmaBatchSeq;
      return a.rmaOrder - b.rmaOrder;
    }
    if (aHas) return -1;
    if (bHas) return 1;
    return 0;
  }

  async function applySupplierReplacements() {
    const parsed = supplierState.lastParsed;
    if (!parsed || !parsed.matched.length) return;

    const rmaNote = cleanCell(document.getElementById('garanti-supplier-rma')?.value || '');
    const store = getStore();
    const cases = Array.isArray(store.cases) ? store.cases : [];
    const nowIso = new Date().toISOString();
    const batchSeq = Date.now();
    let updatedCount = 0;

    parsed.matched.forEach((m, orderIdx) => {
      const target = cases.find(c => c.id === m.targetCase.id);
      if (!target) return;
      target.newSerial = m.newCode;
      target.status = target.newIndivid ? 'replaced' : 'received';
      target.rmaBatchSeq = batchSeq;
      target.rmaOrder = orderIdx;
      if (rmaNote && !target.note) {
        target.note = rmaNote;
      } else if (rmaNote && !target.note.includes(rmaNote)) {
        target.note = `${rmaNote} • ${target.note}`;
      }
      target.updatedAt = nowIso;
      updatedCount += 1;
    });

    await saveStore();
    closeSupplierModal();
    uiState.filterStatus = 'received';
    uiState.currentPage = 1;
    uiState.feedback = {
      type: 'matched',
      message: `RMA-LISTA APPLICERAD: ${updatedCount} ${updatedCount === 1 ? 'ärende' : 'ärenden'} fick nytt serienummer och flyttades till "Mottagna" – fyll nu i Nytt individnr manuellt.`
    };
    render();
    setTimeout(() => {
      const firstInd = document.querySelector('#garanti-table-tbody input[id^="gar-new-ind-"]');
      if (firstInd) {
        firstInd.focus();
        firstInd.select?.();
      }
    }, 50);
    if (typeof window.showToast === 'function') {
      window.showToast(`Uppdaterade ${updatedCount} RMA-ärenden! Visar fliken Mottagna.`);
    }
  }

  // ==================== INLINE REDIGERING & STATUS ====================
  async function updateCaseField(caseId, field, value, moveNext = false) {
    const store = getStore();
    const item = (store.cases || []).find(c => c.id === caseId);
    if (!item) return;

    const cleaned = cleanCell(value);
    if (item[field] === cleaned && !moveNext) return;

    const cases = store.cases || [];
    const beforeFiltered = moveNext && field === 'newIndivid' ? getFilteredCases(cases) : [];
    const curFilteredIdx = beforeFiltered.findIndex(c => c.id === caseId);
    const nextCaseId = curFilteredIdx >= 0 && curFilteredIdx + 1 < beforeFiltered.length
      ? beforeFiltered[curFilteredIdx + 1].id
      : null;

    item[field] = cleaned;
    item.updatedAt = new Date().toISOString();

    if (field === 'newSerial' || field === 'newIndivid') {
      if (item.newSerial) {
        item.status = 'replaced';
      } else if (item.status === 'replaced' && !item.newSerial && !item.newIndivid) {
        item.status = 'received';
      }
    }

    render();

    if (moveNext) {
      if (field === 'newSerial') {
        const nextEl = document.getElementById(`gar-new-ind-${caseId}`);
        if (nextEl) {
          nextEl.focus();
          nextEl.select?.();
        }
      } else if (field === 'newIndivid') {
        let targetEl = nextCaseId ? document.getElementById(`gar-new-ind-${nextCaseId}`) : null;
        if (!targetEl) {
          const allIndInputs = Array.from(document.querySelectorAll('#garanti-table-tbody input[id^="gar-new-ind-"]'));
          targetEl = allIndInputs.find(el => !el.value.trim()) || allIndInputs[0] || null;
        }
        if (targetEl) {
          targetEl.focus();
          targetEl.select?.();
        } else {
          const scanEl = document.getElementById('garanti-scan-input');
          if (scanEl) scanEl.focus();
        }
      }
    }

    await saveStore();
  }

  async function toggleCaseStatus(caseId) {
    const store = getStore();
    const item = (store.cases || []).find(c => c.id === caseId);
    if (!item) return;

    if (item.status === 'replaced') {
      item.status = 'received';
    } else if (item.status === 'received') {
      item.status = 'replaced';
    } else {
      item.status = 'received';
    }
    item.updatedAt = new Date().toISOString();
    await saveStore();
    render();
  }

  async function deleteCase(caseId) {
    const store = getStore();
    store.cases = (store.cases || []).filter(c => c.id !== caseId);
    if (uiState.activeCaseId === caseId) uiState.activeCaseId = null;
    await saveStore();
    render();
    if (typeof window.showToast === 'function') window.showToast('Garantiärende borttaget.');
  }

  function resetStatuses() {
    const doReset = async () => {
      const store = getStore();
      (store.cases || []).forEach(c => {
        c.status = c.newSerial ? 'replaced' : 'waiting';
      });
      store.copiedValues = [];
      uiState.activeCaseId = null;
      uiState.feedback = null;
      await saveStore();
      render();
      if (typeof window.showToast === 'function') window.showToast('Status & kopieringsmarkeringar har nollställts.');
    };
    if (typeof window.openConfirmModal === 'function') {
      window.openConfirmModal('Nollställ garanti-status', 'Vill du nollställa kopieringsmarkeringar och sätta oavslutade ärenden till "Väntar"?', doReset);
    } else {
      doReset();
    }
  }

  function clearAllCases() {
    const doClear = async () => {
      const store = getStore();
      store.cases = [];
      store.copiedValues = [];
      uiState.activeCaseId = null;
      uiState.feedback = null;
      await saveStore();
      render();
      if (typeof window.showToast === 'function') window.showToast('Alla garantiärenden har rensats.');
    };
    if (typeof window.openConfirmModal === 'function') {
      window.openConfirmModal('Rensa alla garantiärenden', 'Vill du ta bort hela listan med garantiärenden? Detta går inte att ångra.', doClear);
    } else {
      doClear();
    }
  }

  // ==================== KOPIERA INDIVIDNR / SERIENR ====================
  async function copyValue(caseId, field, label) {
    const store = getStore();
    const item = (store.cases || []).find(c => c.id === caseId);
    if (!item) return;
    const text = cleanCell(item[field] || '');
    if (!text || text === '-') return;

    if (!Array.isArray(store.copiedValues)) store.copiedValues = [];
    if (!store.copiedValues.includes(text)) {
      store.copiedValues.push(text);
      await saveStore();
    }

    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (e) {}
    }
    if (!copied && typeof window.fallbackCopyText === 'function') {
      window.fallbackCopyText(text);
    }
    if (typeof window.showToast === 'function') {
      window.showToast(`Kopierade ${label}: ${text}`);
    }
    render();
  }

  // ==================== MODALER ====================
  function openBatchModal() {
    const modal = document.getElementById('garanti-batch-modal');
    const ta = document.getElementById('garanti-batch-textarea');
    if (!modal) return;
    modal.classList.remove('hidden');
    updateBatchCount();
    setTimeout(() => ta?.focus(), 60);
  }

  function closeBatchModal() {
    document.getElementById('garanti-batch-modal')?.classList.add('hidden');
  }

  function updateBatchCount() {
    const ta = document.getElementById('garanti-batch-textarea');
    const countEl = document.getElementById('garanti-batch-count');
    const btn = document.getElementById('garanti-batch-submit-btn');
    const codes = parseBatchCodes(ta?.value || '');
    if (countEl) countEl.textContent = `Hittade: ${codes.length} ${codes.length === 1 ? 'kod' : 'koder'}`;
    if (btn) btn.innerHTML = `<i class="fa-solid fa-check-double"></i><span>${codes.length > 0 ? `Pricka av ${codes.length}` : 'Pricka av alla'}</span>`;
  }

  async function processBatchModal() {
    const ta = document.getElementById('garanti-batch-textarea');
    const includeUnknown = document.getElementById('garanti-batch-include-unknown')?.checked !== false;
    const codes = parseBatchCodes(ta?.value || '');
    if (!codes.length) {
      if (typeof window.showToast === 'function') window.showToast('Klistra in minst ett nummer först.');
      ta?.focus();
      return;
    }
    if (ta) ta.value = '';
    updateBatchCount();
    closeBatchModal();
    await processScanCodes(codes, includeUnknown);
    setTimeout(() => document.getElementById('garanti-scan-input')?.focus(), 60);
  }

  function openPasteExcelModal() {
    document.getElementById('garanti-paste-excel-modal')?.classList.remove('hidden');
    setTimeout(() => document.getElementById('garanti-paste-excel-textarea')?.focus(), 60);
  }

  function closePasteExcelModal() {
    document.getElementById('garanti-paste-excel-modal')?.classList.add('hidden');
  }

  async function processPastedExcel() {
    const ta = document.getElementById('garanti-paste-excel-textarea');
    const replace = document.getElementById('garanti-paste-replace')?.checked !== false;
    const raw = (ta?.value || '').trim();
    if (!raw) {
      if (typeof window.showToast === 'function') window.showToast('Klistra in rader från Excel först.');
      return;
    }
    const lines = raw.split(/\r?\n/).filter(l => l.trim() !== '');
    const aoa = lines.map(line => line.includes('\t') ? line.split('\t') : line.split(';'));
    const parsed = parseGarantiRowsFromAoa(aoa);
    if (!parsed.length) {
      if (typeof window.showToast === 'function') window.showToast('Kunde inte hitta Individnummer eller Serienummer i inklistrad data.');
      return;
    }
    if (ta) ta.value = '';
    closePasteExcelModal();
    await importCases(parsed, replace);
  }

  function openAddModal() {
    document.getElementById('garanti-add-modal')?.classList.remove('hidden');
    setTimeout(() => document.getElementById('garanti-add-old-ind')?.focus(), 60);
  }

  function closeAddModal() {
    document.getElementById('garanti-add-modal')?.classList.add('hidden');
  }

  async function submitAddModal(event) {
    if (event) event.preventDefault();
    const oldIndivid = cleanCell(document.getElementById('garanti-add-old-ind')?.value || '');
    const oldSerial = cleanCell(document.getElementById('garanti-add-old-ser')?.value || '');
    const newIndivid = cleanCell(document.getElementById('garanti-add-new-ind')?.value || '');
    const newSerial = cleanCell(document.getElementById('garanti-add-new-ser')?.value || '');
    const artikel = cleanCell(document.getElementById('garanti-add-artnr')?.value || '');
    const benamning = cleanCell(document.getElementById('garanti-add-benamning')?.value || '');
    const note = cleanCell(document.getElementById('garanti-add-note')?.value || '');

    if (!oldIndivid && !oldSerial) {
      if (typeof window.showToast === 'function') window.showToast('Ange minst Gammalt individnr eller Gammalt serienr.');
      return;
    }

    const store = getStore();
    if (!Array.isArray(store.cases)) store.cases = [];
    const created = {
      id: `gar_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      oldIndivid,
      newIndivid,
      oldSerial,
      newSerial,
      artikel,
      benamning,
      note,
      status: newSerial ? 'replaced' : 'waiting',
      updatedAt: new Date().toISOString()
    };
    store.cases.unshift(created);
    ['garanti-add-old-ind', 'garanti-add-old-ser', 'garanti-add-new-ind', 'garanti-add-new-ser', 'garanti-add-artnr', 'garanti-add-benamning', 'garanti-add-note']
      .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    closeAddModal();
    await saveStore();
    render();
    if (typeof window.showToast === 'function') window.showToast('Nytt garantiärende tillagt!');
  }

  // ==================== FILTER & RENDERING ====================
  function setFilterStatus(status) {
    uiState.filterStatus = status;
    render();
  }

  function setFilterArticle(art) {
    uiState.filterArticle = art;
    render();
  }

  function setSearchQuery(val) {
    uiState.searchQuery = String(val ?? '');
    renderTableOnly();
  }

  function getFilteredCases(cases) {
    const q = uiState.searchQuery.trim().toLowerCase();
    const filtered = cases.filter(c => {
      if (uiState.filterStatus !== 'all' && c.status !== uiState.filterStatus) return false;
      if (uiState.filterArticle !== 'ALL' && (c.artikel || '') !== uiState.filterArticle) return false;
      if (!q) return true;
      const fields = [c.oldIndivid, c.newIndivid, c.oldSerial, c.newSerial, c.artikel, c.benamning, c.note];
      if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
        return window.portalLiveFilter.matches(fields, q);
      }
      const hay = fields.map(f => String(f || '')).join(' ').toLowerCase();
      return q.split(/\s+/).filter(Boolean).every(tok => hay.includes(tok));
    });
    if (uiState.filterStatus === 'received' || uiState.filterStatus === 'replaced') {
      return [...filtered].sort(compareByRmaOrder);
    }
    return filtered;
  }

  function renderCopyBtn(caseId, field, value, label, copiedValues) {
    const clean = cleanCell(value);
    if (!clean || clean === '-') return '';
    const isCopied = copiedValues.includes(clean);
    return `
      <button
        type="button"
        onclick="window.portalGaranti.copyValue('${caseId}', '${field}', '${label}')"
        class="w-6 h-6 rounded-lg ${isCopied ? 'bg-blue-500 text-white' : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-500 dark:text-slate-300'} hover:bg-blue-600 hover:text-white flex items-center justify-center shrink-0 transition"
        title="Kopiera ${label}"
      >
        <i class="fa-regular fa-copy text-[11px]"></i>
      </button>
    `;
  }

  function renderTableRows(filteredCases, copiedValues) {
    if (!filteredCases.length) {
      return `
        <tr>
          <td colspan="6" class="py-12 px-4 text-center text-xs sm:text-sm text-slate-400 font-semibold">
            Inga garantiärenden att visa. Klicka på <strong>"Importera Excel"</strong>, <strong>"Klistra in Excel"</strong> eller <strong>"+ Nytt ärende"</strong> ovan.
          </td>
        </tr>
      `;
    }

    return filteredCases.map(c => {
      const isActive = uiState.activeCaseId === c.id;
      let badgeHtml = '';
      let rowBg = '';
      if (c.status === 'replaced') {
        badgeHtml = '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30" title="Utbytt & Klar"><i class="fa-solid fa-check text-[11px]"></i></span>';
        rowBg = 'bg-emerald-500/5';
      } else if (c.status === 'received') {
        badgeHtml = '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-sky-500/15 text-sky-400 border border-sky-500/30" title="Mottagen – redo för utbyte"><i class="fa-solid fa-box-open text-[11px]"></i></span>';
        rowBg = 'bg-sky-500/5';
      } else {
        badgeHtml = '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30" title="Väntar på retur från leverantör"><i class="fa-regular fa-clock text-[11px]"></i></span>';
      }
      if (isActive) rowBg += ' ring-2 ring-inset ring-brand-500/60';

      const oldIndCopied = copiedValues.includes(cleanCell(c.oldIndivid));
      const newIndCopied = copiedValues.includes(cleanCell(c.newIndivid));
      const oldSerCopied = copiedValues.includes(cleanCell(c.oldSerial));
      const newSerCopied = copiedValues.includes(cleanCell(c.newSerial));

      return `
        <tr class="${rowBg} hover:bg-slate-100/60 dark:hover:bg-slate-800/70 transition align-middle">
          <td class="py-1.5 px-2.5 text-center whitespace-nowrap">${badgeHtml}</td>

          <!-- GAMMALT -> NYTT INDIVIDNR (1-rads kompakt, spikrak linjering) -->
          <td class="py-1.5 px-2.5 font-mono whitespace-nowrap">
            <div class="inline-flex items-center gap-1.5 text-xs">
              <span class="inline-block w-20 truncate ${oldIndCopied ? 'text-blue-500 dark:text-blue-400 underline decoration-blue-500/50 font-bold' : 'text-slate-600 dark:text-slate-200 font-bold'}" title="${escapeHtml(c.oldIndivid || '–')}">${escapeHtml(c.oldIndivid || '–')}</span>
              <span class="inline-flex w-6 shrink-0 justify-center">${renderCopyBtn(c.id, 'oldIndivid', c.oldIndivid, 'gammalt individnr', copiedValues)}</span>
              <span class="text-slate-500 px-0.5 shrink-0">→</span>
              <input
                id="gar-new-ind-${c.id}"
                type="text"
                value="${escapeHtml(c.newIndivid || '')}"
                placeholder="Nytt individnr..."
                onchange="window.portalGaranti.updateCaseField('${c.id}', 'newIndivid', this.value, false)"
                onkeydown="if (event.key === 'Enter') { event.preventDefault(); window.portalGaranti.updateCaseField('${c.id}', 'newIndivid', this.value, true); }"
                class="w-28 h-7 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold ${newIndCopied ? 'text-blue-500 dark:text-blue-400 border-blue-500/50' : 'text-emerald-600 dark:text-emerald-300'} focus:outline-none focus:ring-2 focus:ring-emerald-500 shrink-0"
              />
              <span class="inline-flex w-6 shrink-0 justify-center">${renderCopyBtn(c.id, 'newIndivid', c.newIndivid, 'nytt individnr', copiedValues)}</span>
            </div>
          </td>

          <!-- GAMMALT -> NYTT SERIENR (1-rads kompakt, spikrak linjering) -->
          <td class="py-1.5 px-2.5 font-mono whitespace-nowrap">
            <div class="inline-flex items-center gap-1.5 text-xs">
              <span class="inline-block w-36 truncate ${oldSerCopied ? 'text-blue-500 dark:text-blue-400 underline decoration-blue-500/50 font-bold' : 'text-slate-600 dark:text-slate-200 font-bold'}" title="${escapeHtml(c.oldSerial || '–')}">${escapeHtml(c.oldSerial || '–')}</span>
              <span class="inline-flex w-6 shrink-0 justify-center">${renderCopyBtn(c.id, 'oldSerial', c.oldSerial, 'gammalt serienr', copiedValues)}</span>
              <span class="text-slate-500 px-0.5 shrink-0">→</span>
              <input
                id="gar-new-ser-${c.id}"
                type="text"
                value="${escapeHtml(c.newSerial || '')}"
                placeholder="Nytt serienr..."
                onchange="window.portalGaranti.updateCaseField('${c.id}', 'newSerial', this.value, false)"
                onkeydown="if (event.key === 'Enter') { event.preventDefault(); window.portalGaranti.updateCaseField('${c.id}', 'newSerial', this.value, true); }"
                class="w-32 h-7 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold ${newSerCopied ? 'text-blue-500 dark:text-blue-400 border-blue-500/50' : 'text-emerald-600 dark:text-emerald-300'} focus:outline-none focus:ring-2 focus:ring-emerald-500 shrink-0"
              />
              <span class="inline-flex w-6 shrink-0 justify-center">${renderCopyBtn(c.id, 'newSerial', c.newSerial, 'nytt serienr', copiedValues)}</span>
            </div>
          </td>

          <!-- ARTNR & BENÄMNING (1-rads kompakt med full tooltip) -->
          <td class="py-1.5 px-2.5 max-w-[280px]">
            <div class="flex items-center gap-1.5 min-w-0">
              ${c.artikel ? `<span class="px-1.5 py-0.5 rounded-md bg-brand-500/15 text-brand-500 dark:text-brand-300 font-mono text-[11px] font-bold shrink-0">${escapeHtml(c.artikel)}</span>` : ''}
              <span class="text-xs font-medium text-slate-800 dark:text-slate-100 truncate" title="${escapeHtml(c.benamning || '–')}">${escapeHtml(c.benamning || '–')}</span>
            </div>
          </td>

          <!-- NOTERING (1-rads kompakt) -->
          <td class="py-1.5 px-2.5 w-40">
            <input
              type="text"
              value="${escapeHtml(c.note || '')}"
              placeholder="Notering..."
              onchange="window.portalGaranti.updateCaseField('${c.id}', 'note', this.value, false)"
              class="w-full h-7 px-2 rounded-lg bg-transparent hover:bg-slate-100 dark:hover:bg-slate-900/70 focus:bg-white dark:focus:bg-slate-900 border border-transparent focus:border-slate-300 dark:focus:border-slate-700 text-xs text-slate-500 dark:text-slate-300 focus:outline-none"
            />
          </td>

          <!-- ÅTGÄRD -->
          <td class="py-1.5 px-2.5 text-right whitespace-nowrap">
            <div class="inline-flex items-center gap-1">
              <button
                type="button"
                onclick="window.portalGaranti.toggleCaseStatus('${c.id}')"
                class="h-7 px-2.5 rounded-lg text-xs font-bold transition ${
                  c.status === 'replaced'
                    ? 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-amber-500 hover:text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }"
              >
                ${c.status === 'replaced' ? 'Ångra' : c.status === 'received' ? 'Klar' : 'Mottagen'}
              </button>
              <button
                type="button"
                onclick="window.portalGaranti.deleteCase('${c.id}')"
                class="w-7 h-7 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-600 hover:text-white flex items-center justify-center text-xs transition"
                title="Ta bort ärende"
              >
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderTableOnly() {
    const tbody = document.getElementById('garanti-table-tbody');
    if (!tbody) {
      render();
      return;
    }
    const store = getStore();
    const cases = Array.isArray(store.cases) ? store.cases : [];
    const copiedValues = Array.isArray(store.copiedValues) ? store.copiedValues : [];
    tbody.innerHTML = renderTableRows(getFilteredCases(cases), copiedValues);
  }

  function renderFeedbackBanner() {
    if (!uiState.feedback) return '';
    const { type, message } = uiState.feedback;
    const styles = type === 'matched'
      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
      : type === 'already'
        ? 'bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-300'
        : 'bg-rose-500/15 border-rose-500/30 text-rose-600 dark:text-rose-300';
    const icon = type === 'matched' ? 'fa-circle-check' : type === 'already' ? 'fa-circle-info' : 'fa-triangle-exclamation';
    return `
      <div class="p-3.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${styles}">
        <span><i class="fa-solid ${icon} mr-2"></i>${escapeHtml(message)}</span>
        <button type="button" onclick="window.portalGaranti.dismissFeedback()" class="w-7 h-7 rounded-xl bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 flex items-center justify-center shrink-0 transition" title="Stäng">
          <i class="fa-solid fa-xmark text-xs"></i>
        </button>
      </div>
    `;
  }

  function render() {
    const root = document.getElementById('garanti-app-root');
    if (!root) return;

    const store = getStore();
    const cases = Array.isArray(store.cases) ? store.cases : [];
    const copiedValues = Array.isArray(store.copiedValues) ? store.copiedValues : [];

    const total = cases.length;
    const replacedCount = cases.filter(c => c.status === 'replaced').length;
    const receivedCount = cases.filter(c => c.status === 'received').length;
    const waitingCount = cases.filter(c => c.status === 'waiting').length;

    const uniqueArticles = [...new Set(cases.map(c => c.artikel).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'sv'));
    if (uiState.filterArticle !== 'ALL' && !uniqueArticles.includes(uiState.filterArticle)) {
      uiState.filterArticle = 'ALL';
    }

    const filtered = getFilteredCases(cases);
    const garantiPageSize = window.portalPagination ? window.portalPagination.getPageSize('garanti', 25) : 25;
    const garantiPaged = window.portalPagination
      ? window.portalPagination.paginate(filtered, uiState.currentPage, garantiPageSize)
      : { slice: filtered, page: 1, totalPages: 1, start: 1, end: filtered.length, total: filtered.length };
    uiState.currentPage = garantiPaged.page;
    const garantiPagHtml = window.portalPagination
      ? window.portalPagination.renderBarHtml({
          total: garantiPaged.total,
          page: garantiPaged.page,
          totalPages: garantiPaged.totalPages,
          start: garantiPaged.start,
          end: garantiPaged.end,
          pageSize: garantiPageSize,
          onPage: 'window.portalGaranti.setPage',
          onSize: 'window.portalGaranti.setPageSize'
        })
      : '';

    const statusTabs = [
      { id: 'all', label: `Alla (${total})` },
      { id: 'waiting', label: `Väntar (${waitingCount})` },
      { id: 'received', label: `Mottagna (${receivedCount})` },
      { id: 'replaced', label: `Utbytta (${replacedCount})` }
    ];

    root.innerHTML = `
      <div class="space-y-4">
        <!-- Topp-panel: KPI, Excel Import/Export & Skanningsfält -->
        <div class="bg-white dark:bg-slate-800/95 p-4 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <!-- KPI-pills -->
            <div class="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
              <span class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                Totalt: <span class="font-mono">${total}</span>
              </span>
              <span class="px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500">
                <i class="fa-solid fa-check mr-1"></i>Utbytta: <span class="font-mono">${replacedCount}</span>
              </span>
              <span class="px-2.5 py-1.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-400">
                <i class="fa-solid fa-box-open mr-1"></i>Mottagna: <span class="font-mono">${receivedCount}</span>
              </span>
              <span class="px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400">
                <i class="fa-regular fa-clock mr-1"></i>Väntar: <span class="font-mono">${waitingCount}</span>
              </span>
            </div>

            <!-- Åtgärdsknappar -->
            <div class="flex flex-wrap items-center gap-1.5">
              <label class="cursor-pointer h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition">
                <i class="fa-solid fa-file-excel"></i>
                <span>Importera</span>
                <input type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalGaranti.handleFileUpload(event)" />
              </label>
              <button type="button" onclick="window.portalGaranti.openSupplierModal()" class="h-8 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition" title="Klistra in RMA-/ersättningslista från leverantör (mail eller Excel)">
                <i class="fa-solid fa-truck-fast"></i>
                <span>RMA-lista</span>
              </button>
              <button type="button" onclick="window.portalGaranti.openPasteExcelModal()" class="h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition">
                <i class="fa-solid fa-table"></i>
                <span>Klistra in Excel</span>
              </button>
              <button type="button" onclick="window.portalGaranti.exportToExcel()" class="h-8 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition">
                <i class="fa-solid fa-download"></i>
                <span>Exportera</span>
              </button>
              <button type="button" onclick="window.portalGaranti.resetStatuses()" class="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-amber-500 hover:text-white text-xs font-bold flex items-center gap-1 transition" title="Nollställ status och kopieringsmarkeringar">
                <i class="fa-solid fa-rotate-left"></i>
                <span class="hidden sm:inline">Nollställ</span>
              </button>
              <button type="button" onclick="window.portalGaranti.clearAllCases()" class="h-8 w-8 rounded-xl bg-rose-500/10 text-rose-500 hover:bg-rose-600 hover:text-white flex items-center justify-center transition" title="Rensa alla garantiärenden">
                <i class="fa-solid fa-trash-can text-xs"></i>
              </button>
            </div>
          </div>

          <!-- Skanningsrad -->
          <form onsubmit="window.portalGaranti.handleScanSubmit(event)" class="flex items-center gap-2 w-full pt-0.5">
            <div class="relative flex-1">
              <i class="fa-solid fa-barcode absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-400 text-sm"></i>
              <input
                id="garanti-scan-input"
                type="text"
                autocomplete="off"
                placeholder="Skanna eller skriv individnr / serienr (eller klistra in flera, tryck Enter)..."
                class="w-full pl-10 pr-3 py-2 h-10 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold tracking-wide focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <button type="button" onclick="window.portalGaranti.openBatchModal()" class="h-10 px-3.5 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-indigo-600 hover:text-white text-slate-700 dark:text-slate-100 font-extrabold text-xs sm:text-sm shadow-sm flex items-center justify-center gap-2 shrink-0 transition" title="Klistra in en lista med flera individnr eller serienr">
              <i class="fa-solid fa-paste text-xs"></i>
              <span class="hidden sm:inline">Klistra in flera</span>
            </button>
            <button type="submit" class="h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-extrabold text-xs sm:text-sm shadow-sm flex items-center justify-center gap-2 shrink-0 transition">
              <i class="fa-solid fa-check-double text-xs"></i>
              <span>Pricka av</span>
            </button>
          </form>
        </div>

        ${renderFeedbackBanner()}

        <!-- Huvudtabell för Garantiutbyte -->
        <div class="bg-white dark:bg-slate-800/95 p-3 sm:p-3.5 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-2xl border border-slate-200 dark:border-slate-700">
              ${statusTabs.map(t => {
                const active = uiState.filterStatus === t.id;
                return `
                  <button
                    type="button"
                    onclick="window.portalGaranti.setFilterStatus('${t.id}')"
                    class="px-3 py-1.5 rounded-xl text-xs font-extrabold transition ${
                      active
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }"
                  >
                    ${t.label}
                  </button>
                `;
              }).join('')}
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button type="button" onclick="window.portalGaranti.openAddModal()" class="h-9 px-3 rounded-xl bg-emerald-600/15 text-emerald-500 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white text-xs font-extrabold flex items-center gap-1.5 transition">
                <i class="fa-solid fa-plus"></i>
                <span>Nytt ärende</span>
              </button>
              <select onchange="window.portalGaranti.setFilterArticle(this.value)" class="h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold">
                <option value="ALL">Alla artiklar (${uniqueArticles.length})</option>
                ${uniqueArticles.map(art => `<option value="${escapeHtml(art)}" ${uiState.filterArticle === art ? 'selected' : ''}>${escapeHtml(art)}</option>`).join('')}
              </select>
              <div class="relative">
                <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                <input
                  type="text"
                  data-live-search="1"
                  value="${escapeHtml(uiState.searchQuery)}"
                  oninput="window.portalGaranti.setSearchQuery(this.value)"
                  placeholder="Sök..."
                  class="h-9 pl-8 pr-7 w-40 sm:w-52 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            </div>
          </div>

          <div class="overflow-x-auto overflow-y-auto custom-scrollbar rounded-2xl border border-slate-200 dark:border-slate-700 max-h-[calc(100vh-300px)] min-h-[200px]">
            <table class="w-full text-left border-collapse">
              <thead class="sticky top-0 z-10 bg-slate-100 dark:bg-slate-950 text-slate-500 dark:text-slate-400 text-[11px] font-extrabold uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th class="py-2 px-2.5 text-center w-12">Status</th>
                  <th class="py-2 px-2.5">Gammalt → Nytt Individnr</th>
                  <th class="py-2 px-2.5">Gammalt → Nytt Serienr</th>
                  <th class="py-2 px-2.5">Artnr / Benämning</th>
                  <th class="py-2 px-2.5">Notering</th>
                  <th class="py-2 px-2.5 text-right">Åtgärd</th>
                </tr>
              </thead>
              <tbody id="garanti-table-tbody" class="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                ${renderTableRows(garantiPaged.slice, copiedValues)}
              </tbody>
            </table>
          </div>
          ${garantiPagHtml}
        </div>
      </div>
    `;
  }

  function init() {
    render();
  }

  window.portalGaranti = {
    init,
    render,
    parseBatchCodes,
    parseGarantiRowsFromAoa,
    handleFileUpload,
    exportToExcel,
    handleScanSubmit,
    processScanCodes,
    updateCaseField,
    toggleCaseStatus,
    deleteCase,
    resetStatuses,
    clearAllCases,
    copyValue,
    openBatchModal,
    closeBatchModal,
    updateBatchCount,
    processBatchModal,
    openPasteExcelModal,
    closePasteExcelModal,
    processPastedExcel,
    parseSupplierReplacements,
    openSupplierModal,
    closeSupplierModal,
    clearSupplierInput,
    onSupplierTextInput,
    handleSupplierExcelFile,
    updateSupplierPreview,
    applySupplierReplacements,
    compareByRmaOrder,
    getFilteredCases,
    openAddModal,
    closeAddModal,
    submitAddModal,
    setFilterStatus,
    setFilterArticle,
    setSearchQuery,
    setPage,
    setPageSize,
    dismissFeedback
  };

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('DOMContentLoaded', init);
  }
})();
