// ==================== LAGER 97 (AVPRICKNING UTAN REKONDPLANERING & RESERVDELAR) ====================
(function () {
  'use strict';

  const CACHE_KEY = 'portal_lager97_state_v1';
  const SUPABASE_ROW_ID = 'lager97';

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cleanCellText(val) {
    return String(val ?? '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanHeaderKey(h) {
    return cleanCellText(h)
      .toLowerCase()
      .replace(/[\s._-]+/g, '');
  }

  function normCode(val) {
    return String(val ?? '')
      .replace(/[\s-]+/g, '')
      .trim()
      .toUpperCase();
  }

  const state = {
    initialized: false,
    systemItems: [],
    scannedLogs: [],
    updatedAt: '',
    viewMode: 'all', // 'all' | 'matched' | 'missing' | 'extra'
    articleFilter: 'ALL',
    searchQuery: '',
    crossCheckOnly: false,
    slicerOpen: false,
    slicerFilters: { benamning: null, artikel: null, serienummer: null, individ: null },
    copiedSerials: [],
    copiedIndivids: [],
    scanFeedback: null, // { type: 'ok'|'warn'|'err', text: '' }
    lastScanCrossCheck: null, // { code, matches }
    batchModalOpen: false,
    batchText: '',
    detailModal: null, // { kind: 'activity'|'evondos', data }
    supabaseStatus: 'idle',
    supabaseError: ''
  };

  // ==================== LAGRING (SEPARAT LOKAL CACHE + SUPABASE) ====================
  function loadLocalCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.systemItems)) state.systemItems = parsed.systemItems;
      if (Array.isArray(parsed.scannedLogs)) state.scannedLogs = parsed.scannedLogs;
      if (parsed.updatedAt) state.updatedAt = String(parsed.updatedAt);
    } catch (_) {}
  }

  function saveLocalCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        systemItems: state.systemItems,
        scannedLogs: state.scannedLogs,
        updatedAt: state.updatedAt
      }));
    } catch (_) {}
  }

  async function loadFromSupabase() {
    const client = window.portalSupabaseClient;
    if (!client) {
      state.supabaseStatus = 'offline';
      return;
    }
    try {
      const { data, error } = await client
        .from('inventory_state')
        .select('id, payload, updated_at')
        .eq('id', SUPABASE_ROW_ID)
        .maybeSingle();

      if (error) {
        state.supabaseStatus = 'error';
        state.supabaseError = error.message || 'Kunde inte hämta Lager 97 från Supabase.';
        return;
      }

      state.supabaseStatus = 'ok';
      state.supabaseError = '';
      if (data && data.payload) {
        const p = data.payload;
        const cloudTs = String(p.updatedAt || data.updated_at || '');
        if (!state.updatedAt || (cloudTs && cloudTs > state.updatedAt)) {
          state.systemItems = Array.isArray(p.systemItems) ? p.systemItems : [];
          state.scannedLogs = Array.isArray(p.scannedLogs) ? p.scannedLogs : [];
          state.updatedAt = cloudTs;
          saveLocalCache();
          render();
        }
      }
    } catch (err) {
      state.supabaseStatus = 'error';
      state.supabaseError = err?.message || 'Nätverksfel mot Supabase.';
    }
  }

  async function saveToSupabase() {
    state.updatedAt = new Date().toISOString();
    saveLocalCache();
    const client = window.portalSupabaseClient;
    if (!client) {
      state.supabaseStatus = 'offline';
      return;
    }
    try {
      const { error } = await client
        .from('inventory_state')
        .upsert({
          id: SUPABASE_ROW_ID,
          payload: {
            systemItems: state.systemItems,
            scannedLogs: state.scannedLogs,
            updatedAt: state.updatedAt
          },
          updated_at: state.updatedAt
        });
      if (error) {
        state.supabaseStatus = 'error';
        state.supabaseError = error.message || 'Kunde inte spara Lager 97.';
      } else {
        state.supabaseStatus = 'ok';
        state.supabaseError = '';
      }
    } catch (err) {
      state.supabaseStatus = 'error';
      state.supabaseError = err?.message || 'Nätverksfel vid sparning.';
    }
  }

  // ==================== EXCEL-TOLKNING (SAMMA LOGIK SOM REKOND) ====================
  function mapRawRowToLager97Item(rowObj, idx, rawRowArray = null) {
    const keys = Object.keys(rowObj || {});
    const findKey = (...candidates) => {
      for (const cand of candidates) {
        const normCand = cleanHeaderKey(cand);
        const k = keys.find(key => cleanHeaderKey(key).includes(normCand));
        if (k && rowObj[k] !== undefined && rowObj[k] !== null && String(rowObj[k]).trim() !== '') {
          return cleanCellText(rowObj[k]);
        }
      }
      return '';
    };

    const individ = findKey('individ', 'individnr', 'indnr', 'id');
    let benamning = findKey('benämning', 'benamning', 'benamn', 'artikelbenamning', 'namn', 'beskrivning', 'produkt');
    const serienummer = findKey('serienummer', 'serienr', 'serie', 'sn', 'serial');
    const artikel = findKey('artikel', 'artnr', 'art.nr', 'artikelnr');
    const status = findKey('status', 'individstatus');
    const lager = findKey('lager', 'förråd', 'forrad', 'plats');
    const liggplats = findKey('liggplats', 'hylla', 'fack');
    const lagerstatus = findKey('lagerstatus', 'tillgänglig');

    if (!benamning && Array.isArray(rawRowArray) && rawRowArray[1] && isNaN(Number(rawRowArray[1]))) {
      benamning = cleanCellText(rawRowArray[1]);
    }
    if (!individ && !serienummer && !benamning && !artikel) return null;
    if (cleanHeaderKey(individ) === 'individ' || cleanHeaderKey(benamning).includes('benamning')) return null;

    return {
      id: 'l97_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2, 6),
      individ,
      benamning,
      serienummer,
      artikel,
      status: status || 'Individen finns på lager',
      lager: lager || '97',
      liggplats: liggplats || '0',
      lagerstatus: lagerstatus || 'Tillgänglig',
      checked: false,
      checkedAt: null,
      matchedBy: ''
    };
  }

  function parseSheetRowsSmart(aoa) {
    if (!Array.isArray(aoa) || !aoa.length) return [];
    let headerRowIdx = 0;
    for (let i = 0; i < Math.min(40, aoa.length); i++) {
      const rowCells = (aoa[i] || []).map(c => cleanHeaderKey(c));
      const rowStr = rowCells.join(' | ');
      if (
        rowCells.includes('individ') &&
        (rowStr.includes('status') || rowStr.includes('lager') || (rowStr.includes('serienummer') && rowStr.includes('artikel')))
      ) {
        headerRowIdx = i;
        if (i > 2 || rowStr.includes('status') || rowStr.includes('lager')) break;
      }
    }

    const headers = (aoa[headerRowIdx] || []).map((h, i) => cleanCellText(h) || `Col_${i}`);
    const out = [];
    for (let r = headerRowIdx + 1; r < aoa.length; r++) {
      const arr = aoa[r] || [];
      if (!arr.some(c => cleanCellText(c) !== '')) continue;
      const obj = {};
      headers.forEach((h, cIdx) => { obj[h] = arr[cIdx] ?? ''; });
      const mapped = mapRawRowToLager97Item(obj, out.length, arr);
      if (mapped) out.push(mapped);
    }
    return out;
  }

  function handleExcelUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!window.XLSX) {
      window.showToast?.('Excel-biblioteket (XLSX) kunde inte laddas.', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = async e => {
      try {
        const data = new Uint8Array(e.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        let allParsed = [];
        for (const sheetName of wb.SheetNames) {
          const aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });
          const parsed = parseSheetRowsSmart(aoa);
          if (parsed.length > allParsed.length) allParsed = parsed;
        }
        if (!allParsed.length) {
          window.showToast?.('Hittade inga rader med Individ/Serienummer i Excel-filen.', true);
          return;
        }
        state.systemItems = allParsed;
        reconcileScansWithSystem();
        state.slicerOpen = true;
        render();
        await saveToSupabase();
        window.showToast?.(`Importerade ${allParsed.length} hjälpmedel till Lager 97!`);
      } catch (err) {
        window.showToast?.('Kunde inte läsa Excel-filen: ' + (err?.message || err), true);
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
  }

  // ==================== AVPRICKNING & SKANNING ====================
  function findSystemMatch(code) {
    const n = normCode(code);
    if (!n || n === '-') return null;
    return state.systemItems.find(item =>
      normCode(item.individ) === n || normCode(item.serienummer) === n
    ) || null;
  }

  function reconcileScansWithSystem() {
    const remainingLogs = [];
    state.scannedLogs.forEach(log => {
      const match = findSystemMatch(log.code);
      if (match) {
        match.checked = true;
        match.checkedAt = log.scannedAt || new Date().toISOString();
        match.matchedBy = log.code;
      } else {
        remainingLogs.push({ ...log, status: 'extra' });
      }
    });
    state.scannedLogs = remainingLogs;
  }

  function processSingleScan(rawCode, silent = false) {
    const code = cleanCellText(rawCode);
    if (!code) return { status: 'empty' };

    const cc = window.portalAktivitetKorskoll?.matchCodes?.(code) || { activities: [], evondosCases: [], hasMatch: false };
    const match = findSystemMatch(code);

    if (match) {
      if (match.checked) {
        if (!silent) {
          state.scanFeedback = { type: 'warn', text: `Redan avprickad: ${match.individ || code} (${match.benamning || '–'})` };
        }
        return { status: 'already', match, cc };
      }
      match.checked = true;
      match.checkedAt = new Date().toISOString();
      match.matchedBy = code;
      if (!silent) {
        state.scanFeedback = { type: 'ok', text: `✓ Avprickad: ${match.individ || code} – ${match.benamning || '–'}` };
      }
      return { status: 'matched', match, cc };
    }

    const existsExtra = state.scannedLogs.some(l => normCode(l.code) === normCode(code));
    if (!existsExtra) {
      state.scannedLogs.unshift({
        id: 'l97x_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        code,
        status: 'extra',
        scannedAt: new Date().toISOString()
      });
    }
    if (!silent) {
      state.scanFeedback = { type: 'err', text: `⚠️ Ej i systemfilen för Lager 97: ${code} (loggad under "Ej i system")` };
    }
    return { status: 'extra', cc };
  }

  async function handleScanSubmit(e) {
    if (e) e.preventDefault();
    const input = document.getElementById('l97-scan-input');
    const raw = (input?.value || '').trim();
    if (!raw) return;

    const tokens = raw.split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean);
    if (tokens.length > 1) {
      let matched = 0;
      let extra = 0;
      let already = 0;
      tokens.forEach(t => {
        const res = processSingleScan(t, true);
        if (res.status === 'matched') matched++;
        else if (res.status === 'extra') extra++;
        else if (res.status === 'already') already++;
      });
      state.scanFeedback = {
        type: extra > 0 ? 'warn' : 'ok',
        text: `Batch-skanning klar: ${matched} avprickade, ${already} redan avprickade, ${extra} ej i system.`
      };
      state.lastScanCrossCheck = null;
    } else {
      const res = processSingleScan(tokens[0], false);
      state.lastScanCrossCheck = res.cc && res.cc.hasMatch ? { code: tokens[0], matches: res.cc } : null;
    }

    if (input) input.value = '';
    render();
    await saveToSupabase();
    setTimeout(() => document.getElementById('l97-scan-input')?.focus(), 40);
  }

  async function processBatchPaste() {
    const lines = String(state.batchText || '')
      .split(/[\r\n,;]+/)
      .map(s => s.trim())
      .filter(Boolean);
    if (!lines.length) {
      window.showToast?.('Klistra in minst ett individnummer eller serienummer.', true);
      return;
    }
    let matched = 0;
    let extra = 0;
    let already = 0;
    lines.forEach(t => {
      const res = processSingleScan(t, true);
      if (res.status === 'matched') matched++;
      else if (res.status === 'extra') extra++;
      else if (res.status === 'already') already++;
    });
    state.batchModalOpen = false;
    state.batchText = '';
    state.scanFeedback = {
      type: extra > 0 ? 'warn' : 'ok',
      text: `Klistra in flera klar: ${matched} avprickade, ${already} redan avprickade, ${extra} ej i system.`
    };
    render();
    await saveToSupabase();
  }

  async function toggleItemCheck(id) {
    const item = state.systemItems.find(x => x.id === id);
    if (!item) return;
    item.checked = !item.checked;
    item.checkedAt = item.checked ? new Date().toISOString() : null;
    item.matchedBy = item.checked ? (item.individ || item.serienummer || 'Manuell') : '';
    render();
    await saveToSupabase();
  }

  async function removeExtraLog(id) {
    state.scannedLogs = state.scannedLogs.filter(x => x.id !== id);
    render();
    await saveToSupabase();
  }

  async function resetChecks() {
    if (!state.systemItems.length && !state.scannedLogs.length) return;
    if (!window.confirm('Vill du nollställa alla avprickningar i Lager 97? (Systemlistan behålls)')) return;
    state.systemItems.forEach(i => {
      i.checked = false;
      i.checkedAt = null;
      i.matchedBy = '';
    });
    state.scannedLogs = [];
    state.scanFeedback = null;
    state.lastScanCrossCheck = null;
    render();
    await saveToSupabase();
    window.showToast?.('Avprickningar i Lager 97 nollställda.');
  }

  async function clearAllData() {
    if (!state.systemItems.length && !state.scannedLogs.length) return;
    if (!window.confirm('Vill du radera all inventeringsdata i Lager 97? (Påverkar inte Rekond / Lager 81)')) return;
    state.systemItems = [];
    state.scannedLogs = [];
    state.slicerFilters = { benamning: null, artikel: null, serienummer: null, individ: null };
    state.articleFilter = 'ALL';
    state.searchQuery = '';
    state.scanFeedback = null;
    state.lastScanCrossCheck = null;
    render();
    await saveToSupabase();
    window.showToast?.('All data i Lager 97 raderad.');
  }

  function exportExcel() {
    if (!window.XLSX) {
      window.showToast?.('Excel-biblioteket kunde inte laddas.', true);
      return;
    }
    const extra = state.scannedLogs.filter(s => s.status === 'extra');
    const headers = ['Kontrollstatus', 'Individnr', 'Artikelnr', 'Serienummer', 'Benämning', 'Lager', 'Liggplats', 'Systemstatus', 'Kontrollerad tid'];
    const colWidths = [26, 18, 14, 20, 42, 10, 14, 22, 18];
    const rows = [
      ...state.systemItems.map(i => [
        i.checked ? 'I LAGER 97 (Stämmer)' : 'SAKNAS',
        i.individ || '',
        i.artikel || '',
        i.serienummer || '',
        i.benamning || '',
        i.lager || '97',
        i.liggplats || '',
        i.status || '',
        i.checkedAt ? i.checkedAt.slice(0, 16).replace('T', ' ') : ''
      ]),
      ...extra.map(e => [
        'EJ I SYSTEMET (Finns fysiskt)',
        e.code || '',
        '-',
        '-',
        'Fanns fysiskt men saknades i Lager 97-filen',
        '97',
        '-',
        'Ej i systemet',
        e.scannedAt ? e.scannedAt.slice(0, 16).replace('T', ' ') : ''
      ])
    ];
    const fileName = `lager97_avstamning_${new Date().toISOString().slice(0, 10)}.xlsx`;
    if (window.portalExportPreview && typeof window.portalExportPreview.open === 'function') {
      window.portalExportPreview.open({
        title: 'Förhandsvisning – Lager 97 avstämning',
        fileName,
        sheets: [{ name: 'Avstämning Lager 97', headers, rows, colWidths }],
        onExported: info => window.showToast?.(`Exporterad till "${info.fileName}"`)
      });
      return;
    }
    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = colWidths.map(w => ({ wch: w }));
    window.XLSX.utils.book_append_sheet(wb, ws, 'Avstämning Lager 97');
    window.XLSX.writeFile(wb, fileName);
  }

  // ==================== KORSKOLL-HJÄLP ====================
  function getItemCrossCheck(item) {
    if (!window.portalAktivitetKorskoll || typeof window.portalAktivitetKorskoll.matchCodes !== 'function') {
      return { activities: [], evondosCases: [], hasMatch: false };
    }
    return window.portalAktivitetKorskoll.matchCodes(item.individ, item.serienummer);
  }

  function getCrossCheckAlertSummary() {
    let actHits = 0;
    let evHits = 0;
    let totalUnitHits = 0;
    state.systemItems.forEach(item => {
      const m = getItemCrossCheck(item);
      if (m.hasMatch) {
        totalUnitHits++;
        if (m.activities.length) actHits++;
        if (m.evondosCases.length) evHits++;
      }
    });
    return { totalUnitHits, actHits, evHits };
  }

  function renderCopyBtn(val, label) {
    const clean = cleanCellText(val);
    if (!clean || clean === '-' || clean === '–') return '';
    return `
      <button type="button" class="l97-btn-copy w-6 h-6 rounded-lg bg-[#111114] border border-[#27272c] text-zinc-400 hover:bg-blue-600 hover:border-blue-500 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition" data-copy="${esc(clean)}" title="Kopiera ${esc(label)}">
        <i class="fa-regular fa-copy text-[11px]"></i>
      </button>
    `;
  }

  // ==================== SLICER-HJÄLP ====================
  function getSlicerField(item, field) {
    if (!item) return '-';
    if (field === 'benamning') return cleanCellText(item.benamning) || '-';
    if (field === 'artikel') return cleanCellText(item.artikel) || '-';
    if (field === 'serienummer') return cleanCellText(item.serienummer) || '-';
    if (field === 'individ') return cleanCellText(item.individ) || '-';
    return '-';
  }

  function getSlicerFilteredItems() {
    const sf = state.slicerFilters;
    return state.systemItems.filter(item => {
      if (sf.benamning && getSlicerField(item, 'benamning') !== sf.benamning) return false;
      if (sf.artikel && getSlicerField(item, 'artikel') !== sf.artikel) return false;
      if (sf.serienummer && getSlicerField(item, 'serienummer') !== sf.serienummer) return false;
      if (sf.individ && getSlicerField(item, 'individ') !== sf.individ) return false;
      return true;
    });
  }

  // ==================== RENDERING ====================
  function render() {
    const root = document.getElementById('lager97-root');
    if (!root) return;

    const activeEl = document.activeElement;
    const activeId = activeEl ? activeEl.id : null;
    const selStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;

    const total = state.systemItems.length;
    const matched = state.systemItems.filter(i => i.checked).length;
    const missing = total - matched;
    const extraLogs = state.scannedLogs.filter(s => s.status === 'extra');
    const extra = extraLogs.length;

    const articles = Array.from(new Set(state.systemItems.map(i => cleanCellText(i.artikel)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'sv'));

    const ccSummary = getCrossCheckAlertSummary();

    // Filtrera rader för tabellen
    const q = state.searchQuery.trim().toLowerCase();
    const sf = state.slicerFilters;
    let rows = [];
    if (state.viewMode === 'extra') {
      rows = extraLogs.filter(e => {
        if (!q) return true;
        return cleanCellText(e.code).toLowerCase().includes(q);
      });
    } else {
      rows = state.systemItems.filter(item => {
        if (state.viewMode === 'matched' && !item.checked) return false;
        if (state.viewMode === 'missing' && item.checked) return false;
        if (state.articleFilter !== 'ALL' && cleanCellText(item.artikel) !== state.articleFilter) return false;
        if (sf.benamning && getSlicerField(item, 'benamning') !== sf.benamning) return false;
        if (sf.artikel && getSlicerField(item, 'artikel') !== sf.artikel) return false;
        if (sf.serienummer && getSlicerField(item, 'serienummer') !== sf.serienummer) return false;
        if (sf.individ && getSlicerField(item, 'individ') !== sf.individ) return false;
        if (state.crossCheckOnly && !getItemCrossCheck(item).hasMatch) return false;
        if (q) {
          const fields = [item.individ, item.artikel, item.serienummer, item.benamning, item.status];
          if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
            return window.portalLiveFilter.matches(fields, q);
          }
          return fields.join(' ').toLowerCase().includes(q);
        }
        return true;
      });
    }

    // Sök-träff korskoll
    const searchCrossCheckMatches = q.length >= 3
      ? window.portalAktivitetKorskoll?.matchCodes?.(q)
      : null;

    // Slicer-listor (identisk gruppering & filtrering som Rekond / Lager 81)
    const sfHasFilter = Boolean(sf.artikel || sf.serienummer || sf.individ);
    const slicerMatchingItems = state.systemItems.filter(item => {
      if (sf.artikel && (getSlicerField(item, 'artikel') || 'Okänd') !== sf.artikel) return false;
      if (sf.serienummer && getSlicerField(item, 'serienummer') !== sf.serienummer) return false;
      if (sf.individ && getSlicerField(item, 'individ') !== sf.individ) return false;
      return true;
    });

    const slicerArticleGroups = {};
    if (state.slicerOpen) {
      state.systemItems.forEach(item => {
        const art = getSlicerField(item, 'artikel') || 'Okänd';
        const ben = getSlicerField(item, 'benamning');
        if (!slicerArticleGroups[art]) {
          slicerArticleGroups[art] = {
            artnr: art,
            count: 0,
            namesCount: {},
            firstName: (ben && ben !== '-') ? ben : art
          };
        }
        slicerArticleGroups[art].count += 1;
        if (ben && ben !== '-') {
          slicerArticleGroups[art].namesCount[ben] = (slicerArticleGroups[art].namesCount[ben] || 0) + 1;
        }
      });
    }
    const slicerArticleList = Object.values(slicerArticleGroups).map(g => {
      let bestName = g.firstName;
      let maxOcc = 0;
      for (const [name, occ] of Object.entries(g.namesCount)) {
        if (occ > maxOcc) { maxOcc = occ; bestName = name; }
      }
      return { artnr: g.artnr, benamning: bestName, totalCount: g.count };
    });
    const slicerUniqueArtCount = slicerArticleList.length;
    const slicerSortedByArt = [...slicerArticleList].sort((a, b) => b.totalCount - a.totalCount || a.artnr.localeCompare(b.artnr, 'sv', { numeric: true }));
    const slicerSortedByBen = [...slicerArticleList].sort((a, b) => b.totalCount - a.totalCount || a.benamning.localeCompare(b.benamning, 'sv'));

    root.innerHTML = `
      <div class="space-y-3.5">
        <!-- 1. Övre arbetslist -->
        <div class="bg-[#151519] border border-[#27272c] p-3 sm:px-4 sm:py-3 rounded-2xl shadow-sm space-y-2.5">
          <!-- Rad 1: Statusbrickor & Funktionsknappar -->
          <div class="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-[#27272c]">
            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
              <button type="button" class="l97-mode-btn h-8 px-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border ${state.viewMode === 'all' ? 'bg-[#1f1f24] border-zinc-400 text-zinc-100' : 'bg-[#111114] border-[#27272c] text-zinc-300 hover:bg-[#1f1f24]'}" data-mode="all">
                <span class="text-zinc-400 font-semibold">Totalt:</span>
                <span class="font-extrabold font-mono">${total}</span>
              </button>
              <button type="button" class="l97-mode-btn h-8 px-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border ${state.viewMode === 'matched' ? 'border-emerald-400 ring-1 ring-emerald-400/40' : 'border-emerald-500/30'}" data-mode="matched">
                <i class="fa-solid fa-check text-[11px]"></i>
                <span>Stämmer:</span>
                <span class="font-extrabold font-mono">${matched}</span>
              </button>
              <button type="button" class="l97-mode-btn h-8 px-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 border ${state.viewMode === 'missing' ? 'border-amber-400 ring-1 ring-amber-400/40' : 'border-amber-500/30'}" data-mode="missing">
                <i class="fa-regular fa-clock text-[11px]"></i>
                <span>Saknas:</span>
                <span class="font-extrabold font-mono">${missing}</span>
              </button>
              <button type="button" class="l97-mode-btn h-8 px-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 border ${state.viewMode === 'extra' ? 'border-rose-400 ring-1 ring-rose-400/40' : 'border-rose-500/30'}" data-mode="extra">
                <i class="fa-solid fa-triangle-exclamation text-[11px]"></i>
                <span>Ej i system:</span>
                <span class="font-extrabold font-mono">${extra}</span>
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
              <label class="cursor-pointer h-8 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition">
                <i class="fa-solid fa-file-excel"></i>
                <span>Importera</span>
                <input id="l97-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" />
              </label>
              <button type="button" id="l97-slicer-toggle" class="h-8 px-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer">
                <i class="fa-solid fa-warehouse"></i>
                <span>Lager 97</span>
              </button>
              <button type="button" id="l97-export-btn" class="h-8 px-2.5 rounded-xl bg-[#111114] hover:bg-[#1f1f24] text-zinc-200 text-xs font-bold flex items-center gap-1 border border-[#27272c] transition cursor-pointer">
                <i class="fa-solid fa-download text-sky-400"></i>
                <span class="hidden sm:inline">Exportera</span>
              </button>
              <button type="button" id="l97-reset-btn" class="h-8 px-2.5 rounded-xl bg-[#111114] hover:bg-amber-500 hover:text-zinc-950 text-zinc-300 text-xs font-bold flex items-center gap-1 border border-[#27272c] transition cursor-pointer" title="Nollställ alla avprickningar">
                <i class="fa-solid fa-rotate-left"></i>
                <span class="hidden sm:inline">Nollställ</span>
              </button>
              <button type="button" id="l97-clear-btn" class="h-8 w-8 rounded-xl bg-rose-500/10 text-rose-400 hover:bg-rose-600 hover:text-white text-xs font-bold flex items-center justify-center border border-rose-500/20 transition cursor-pointer" title="Rensa all Lager 97-data">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          </div>

          <!-- Rad 2: Skanningsfält -->
          <form id="l97-scan-form" class="flex items-center gap-2 w-full pt-0.5">
            <div class="relative flex-1">
              <i class="fa-solid fa-barcode absolute left-3.5 top-1/2 -translate-y-1/2 text-sky-400 text-sm"></i>
              <input id="l97-scan-input" type="text" autocomplete="off" placeholder="Skanna eller skriv individnr / serienr (eller klistra in flera, tryck Enter)..."
                class="w-full pl-10 pr-3 py-2 h-10 rounded-xl bg-[#070708] border border-[#27272c] text-xs sm:text-sm font-bold text-zinc-100 tracking-wide focus:outline-none focus:border-sky-400" />
            </div>
            <button type="button" id="l97-batch-open" class="h-10 px-3.5 rounded-xl bg-[#1f1f24] hover:bg-indigo-600 hover:text-white text-zinc-200 font-extrabold text-xs sm:text-sm border border-[#27272c] flex items-center justify-center gap-2 shrink-0 transition cursor-pointer">
              <i class="fa-solid fa-paste text-xs"></i>
              <span class="hidden sm:inline">Klistra in flera</span>
            </button>
            <button type="submit" class="h-10 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shrink-0 transition cursor-pointer">
              <i class="fa-solid fa-check-double text-xs"></i>
              <span>Pricka av</span>
            </button>
          </form>
        </div>

        <!-- Skanningsfeedback -->
        ${state.scanFeedback ? `
          <div class="p-3 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${
            state.scanFeedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : state.scanFeedback.type === 'warn'
                ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
          }">
            <span>${esc(state.scanFeedback.text)}</span>
            <button type="button" id="l97-close-feedback" class="text-xs opacity-70 hover:opacity-100 cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
          </div>
        ` : ''}

        <!-- Korskoll-varning vid skanning -->
        ${state.lastScanCrossCheck ? `
          <div class="p-3.5 rounded-2xl border-2 border-amber-400/70 bg-rose-500/15 text-amber-100 text-xs sm:text-sm font-bold flex flex-wrap items-center justify-between gap-3">
            <div>
              ⚠️ Enhet <span class="font-mono underline">${esc(state.lastScanCrossCheck.code)}</span> på Lager 97 matchar:
              ${state.lastScanCrossCheck.matches.activities.map(a => `<span class="ml-1.5 px-2 py-0.5 rounded-full text-[11px] bg-amber-500/25 text-amber-200 border border-amber-400/50">Aktivitet ${esc(a.aktivitetsnummer)}</span>`).join('')}
              ${state.lastScanCrossCheck.matches.evondosCases.map(() => `<span class="ml-1.5 px-2 py-0.5 rounded-full text-[11px] bg-purple-500/25 text-purple-200 border border-purple-400/50">Evondos: Inväntar från kund</span>`).join('')}
            </div>
          </div>
        ` : ''}

        <!-- Översiktspanel: Lager 97 (Slicer – identisk med Lager 81 i Rekond) -->
        ${state.slicerOpen ? `
          <div class="bg-[#151519] p-5 rounded-3xl border border-sky-500/30 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-[#27272c] pb-3">
              <div class="flex items-center gap-3">
                <div class="px-4 py-2 rounded-2xl bg-emerald-600 text-white flex items-center gap-3 shadow-md shadow-emerald-600/20">
                  <span class="text-xs font-extrabold uppercase tracking-wider">Total antal:</span>
                  <span class="text-2xl font-black leading-none">${slicerMatchingItems.length}</span>
                </div>
                <div>
                  <h3 class="text-sm font-extrabold text-zinc-100 flex items-center gap-2">
                    <span>Lager 97</span>
                    ${sfHasFilter ? '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/20 text-sky-400 border border-sky-500/30">Filtrerad</span>' : ''}
                  </h3>
                </div>
              </div>
              <div class="flex items-center gap-2">
                ${sfHasFilter ? `
                  <button type="button" id="l97-slicer-clear" class="px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-400 hover:bg-amber-500 hover:text-zinc-950 text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer">
                    <i class="fa-solid fa-filter-circle-xmark"></i>
                    <span>Rensa urval</span>
                  </button>
                ` : ''}
                <button type="button" id="l97-slicer-close" class="w-8 h-8 rounded-xl bg-[#111114] border border-[#27272c] hover:bg-rose-500 hover:text-white text-zinc-300 flex items-center justify-center transition cursor-pointer" title="Stäng Lager 97-översikt">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
            </div>

            ${ccSummary.totalUnitHits > 0 ? `
              <div class="p-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div class="font-bold text-amber-200">
                  ⚠️ ${ccSummary.totalUnitHits} ${ccSummary.totalUnitHits === 1 ? 'enhet' : 'enheter'} på Lager 97 har pågående aktivitet / Evondos: Inväntar från kund
                </div>
                <button type="button" id="l97-slicer-cc-toggle" class="px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer transition ${state.crossCheckOnly ? 'bg-amber-500 text-zinc-950' : 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/40'}">
                  ${state.crossCheckOnly ? '✓ Visar bara träffar (klicka för alla)' : 'Visa bara dessa'}
                </button>
              </div>
            ` : ''}

            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3.5">
              <!-- 1. BENÄMNING (5 kolumner bred) -->
              <div class="lg:col-span-5 bg-[#111114] rounded-2xl border border-[#27272c] p-3 flex flex-col">
                <div class="flex items-center justify-between pb-2 mb-2 border-b border-[#27272c]">
                  <span class="text-xs font-extrabold uppercase tracking-wider text-zinc-400">Benämning</span>
                  <span class="text-[11px] font-bold text-sky-400">${slicerUniqueArtCount} ${slicerUniqueArtCount === 1 ? 'artikel' : 'artiklar'}</span>
                </div>
                <div class="space-y-1 max-h-52 overflow-y-auto custom-scrollbar pr-1">
                  ${slicerSortedByBen.length ? slicerSortedByBen.map(item => {
                    const active = sf.artikel === item.artnr;
                    const dimmed = sf.artikel && !active;
                    const isStar = String(item.artnr).trim() === '90341';
                    return `
                      <button type="button" class="l97-slicer-item w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition border ${
                        active
                          ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                          : dimmed
                          ? 'bg-[#151519]/60 text-zinc-500 border-transparent opacity-60 hover:opacity-100'
                          : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-100 border-sky-500/20'
                      }" data-field="artikel" data-val="${esc(item.artnr)}" title="${esc(item.benamning)}">
                        <span class="truncate">${isStar ? '⭐ ' : ''}${esc(item.benamning)}</span>
                        <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${active ? 'bg-white/20 text-white' : 'bg-sky-500/20 text-sky-300'}">${item.totalCount}</span>
                      </button>
                    `;
                  }).join('') : '<div class="text-xs text-zinc-500 py-4 text-center">Ingen data</div>'}
                </div>
              </div>

              <!-- 2. ARTIKEL (2 kolumner bred) -->
              <div class="lg:col-span-2 bg-[#111114] rounded-2xl border border-[#27272c] p-3 flex flex-col">
                <div class="flex items-center justify-between pb-2 mb-2 border-b border-[#27272c]">
                  <span class="text-xs font-extrabold uppercase tracking-wider text-zinc-400">Artikel</span>
                  <span class="text-[11px] font-bold text-sky-400">${slicerUniqueArtCount} ${slicerUniqueArtCount === 1 ? 'artikel' : 'artiklar'}</span>
                </div>
                <div class="space-y-1 max-h-52 overflow-y-auto custom-scrollbar pr-1">
                  ${slicerSortedByArt.length ? slicerSortedByArt.map(item => {
                    const active = sf.artikel === item.artnr;
                    const dimmed = sf.artikel && !active;
                    const isStar = String(item.artnr).trim() === '90341';
                    return `
                      <button type="button" class="l97-slicer-item w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-mono font-bold flex items-center justify-between gap-2 cursor-pointer transition border ${
                        active
                          ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                          : dimmed
                          ? 'bg-[#151519]/60 text-zinc-500 border-transparent opacity-60 hover:opacity-100'
                          : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-100 border-sky-500/20'
                      }" data-field="artikel" data-val="${esc(item.artnr)}">
                        <span class="truncate">${isStar ? '⭐ ' : ''}${esc(item.artnr)}</span>
                        <span class="px-1.5 py-0.5 rounded-md text-[10px] font-sans font-extrabold shrink-0 ${active ? 'bg-white/20 text-white' : 'bg-sky-500/20 text-sky-300'}">${item.totalCount}</span>
                      </button>
                    `;
                  }).join('') : '<div class="text-xs text-zinc-500 py-4 text-center">Ingen data</div>'}
                </div>
              </div>

              <!-- 3. SERIENUMMER (3 kolumner bred) -->
              <div class="lg:col-span-3 bg-[#111114] rounded-2xl border border-[#27272c] p-3 flex flex-col">
                <div class="flex items-center justify-between pb-2 mb-2 border-b border-[#27272c]">
                  <span class="text-xs font-extrabold uppercase tracking-wider text-zinc-400">Serienummer</span>
                  <span class="text-[11px] font-bold text-sky-400">${slicerMatchingItems.length} st</span>
                </div>
                <div class="space-y-1 max-h-52 overflow-y-auto custom-scrollbar pr-1">
                  ${slicerMatchingItems.length ? slicerMatchingItems.map(item => {
                    const ser = getSlicerField(item, 'serienummer');
                    const active = sf.serienummer === ser;
                    const isCopied = state.copiedSerials.includes(ser);
                    return `
                      <div class="w-full px-2.5 py-1 rounded-xl text-xs font-mono font-semibold flex items-center justify-between gap-1.5 transition border ${
                        active
                          ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                          : isCopied
                          ? 'bg-blue-500/20 text-blue-400 border-blue-500/40'
                          : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-100 border-sky-500/20'
                      }">
                        <button type="button" class="l97-slicer-item flex-1 min-w-0 text-left flex items-center justify-between gap-2 py-0.5 cursor-pointer" data-field="serienummer" data-val="${esc(ser)}">
                          <span class="truncate ${isCopied && !active ? 'underline decoration-blue-500/50' : ''}">${esc(ser)}</span>
                        </button>
                        ${ser !== '-' ? `
                          <button type="button" class="l97-slicer-copy w-5 h-5 rounded-md ${isCopied ? 'bg-blue-500 text-white' : 'bg-white/10 text-zinc-400'} hover:bg-blue-600 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition" data-kind="ser" data-copy="${esc(ser)}" title="Kopiera serienummer">
                            <i class="fa-regular fa-copy text-[10px]"></i>
                          </button>
                        ` : ''}
                      </div>
                    `;
                  }).join('') : '<div class="text-xs text-zinc-500 py-4 text-center">Ingen data</div>'}
                </div>
              </div>

              <!-- 4. INDIVID (2 kolumner bred) -->
              <div class="lg:col-span-2 bg-[#111114] rounded-2xl border border-[#27272c] p-3 flex flex-col">
                <div class="flex items-center justify-between pb-2 mb-2 border-b border-[#27272c]">
                  <span class="text-xs font-extrabold uppercase tracking-wider text-zinc-400">Individ</span>
                  <span class="text-[11px] font-bold text-sky-400">${slicerMatchingItems.length} st</span>
                </div>
                <div class="space-y-1 max-h-52 overflow-y-auto custom-scrollbar pr-1">
                  ${slicerMatchingItems.length ? slicerMatchingItems.map(item => {
                    const ind = getSlicerField(item, 'individ');
                    const active = sf.individ === ind;
                    const isCopied = state.copiedIndivids.includes(ind);
                    return `
                      <div class="w-full px-2.5 py-1 rounded-xl text-xs font-mono font-bold flex items-center justify-between gap-1.5 transition border ${
                        active
                          ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                          : isCopied
                          ? 'bg-blue-500/20 text-blue-400 border-blue-500/40'
                          : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-100 border-sky-500/20'
                      }">
                        <button type="button" class="l97-slicer-item flex-1 text-left truncate py-0.5 cursor-pointer ${isCopied && !active ? 'underline decoration-blue-500/50' : ''}" data-field="individ" data-val="${esc(ind)}">
                          ${esc(ind)}
                        </button>
                        ${ind !== '-' ? `
                          <button type="button" class="l97-slicer-copy w-5 h-5 rounded-md ${isCopied ? 'bg-blue-500 text-white' : 'bg-white/10 text-zinc-400'} hover:bg-blue-600 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition" data-kind="ind" data-copy="${esc(ind)}" title="Kopiera individnummer">
                            <i class="fa-regular fa-copy text-[10px]"></i>
                          </button>
                        ` : ''}
                      </div>
                    `;
                  }).join('') : '<div class="text-xs text-zinc-500 py-4 text-center">Ingen data</div>'}
                </div>
              </div>
            </div>

            ${sfHasFilter ? `
              <div class="pt-2 border-t border-[#27272c] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300">
                <div>
                  Visar urval (${[
                    sf.artikel ? `Artikel: <strong class="text-sky-400">${esc(sf.artikel)}</strong>` : '',
                    sf.serienummer ? `Serienr: <strong class="text-sky-400">${esc(sf.serienummer)}</strong>` : '',
                    sf.individ ? `Individ: <strong class="text-sky-400">${esc(sf.individ)}</strong>` : ''
                  ].filter(Boolean).join(' • ')}) — <strong>${slicerMatchingItems.length} st</strong> individer/serienummer överensstämmer.
                </div>
              </div>
            ` : ''}
          </div>
        ` : ''}

        <!-- 2. HUVUDTABELL (FULL BREDD – UTAN RESERVDELAR) -->
        <div class="bg-[#151519] rounded-2xl border border-[#27272c] p-3.5 space-y-3">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#27272c] pb-2.5">
            <div class="flex flex-wrap items-center gap-1 bg-[#070708] p-1 rounded-xl border border-[#27272c]">
              <button type="button" class="l97-mode-btn px-2.5 py-1 rounded-lg text-xs font-extrabold transition cursor-pointer ${state.viewMode === 'all' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:text-white'}" data-mode="all">Alla (${total})</button>
              <button type="button" class="l97-mode-btn px-2.5 py-1 rounded-lg text-xs font-extrabold transition cursor-pointer ${state.viewMode === 'matched' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:text-white'}" data-mode="matched">Stämmer (${matched})</button>
              <button type="button" class="l97-mode-btn px-2.5 py-1 rounded-lg text-xs font-extrabold transition cursor-pointer ${state.viewMode === 'missing' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:text-white'}" data-mode="missing">Saknas (${missing})</button>
              <button type="button" class="l97-mode-btn px-2.5 py-1 rounded-lg text-xs font-extrabold transition cursor-pointer ${state.viewMode === 'extra' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:text-white'}" data-mode="extra">Ej i system (${extra})</button>
            </div>

            <div class="flex items-center gap-1.5 flex-1 sm:max-w-md justify-end">
              <select id="l97-filter-article" class="px-2.5 py-1.5 h-8 rounded-lg bg-[#070708] border border-[#27272c] text-xs font-bold text-zinc-100 max-w-[160px] truncate">
                <option value="ALL">Alla artiklar</option>
                ${articles.map(a => `<option value="${esc(a)}" ${state.articleFilter === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}
              </select>
              <div class="relative flex-1 min-w-[150px]">
                <i class="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 text-xs"></i>
                <input id="l97-table-search" type="text" value="${esc(state.searchQuery)}" placeholder="Sök..."
                  class="w-full pl-7 pr-2.5 py-1 h-8 rounded-lg bg-[#070708] border border-[#27272c] text-xs font-semibold text-zinc-100 focus:outline-none focus:border-sky-400" />
              </div>
            </div>
          </div>

          ${ccSummary.totalUnitHits > 0 ? `
            <div class="p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-bold text-amber-200">
                ⚠️ ${ccSummary.totalUnitHits} ${ccSummary.totalUnitHits === 1 ? 'enhet' : 'enheter'} på Lager 97 har pågående aktivitet / Evondos: Inväntar från kund
              </span>
              <button type="button" id="l97-cc-toggle" class="px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${state.crossCheckOnly ? 'bg-amber-500 text-zinc-950' : 'bg-[#111114] border border-amber-500/40 text-amber-200 hover:bg-amber-500/20'}">
                ${state.crossCheckOnly ? '✓ Visar bara dessa' : 'Visa bara dessa'}
              </button>
            </div>
          ` : ''}

          ${searchCrossCheckMatches && searchCrossCheckMatches.hasMatch ? `
            <div class="p-2.5 rounded-xl border border-rose-500/50 bg-rose-500/15 text-rose-200 text-xs font-bold flex flex-wrap items-center gap-2">
              <span>⚠️ Sökning "${esc(state.searchQuery)}" matchar pågående ärende:</span>
              ${searchCrossCheckMatches.activities.map(a => `<span class="px-2 py-0.5 rounded-full bg-amber-500/25 text-amber-200 border border-amber-400/40">Aktivitet ${esc(a.aktivitetsnummer)}</span>`).join('')}
              ${searchCrossCheckMatches.evondosCases.map(() => `<span class="px-2 py-0.5 rounded-full bg-purple-500/25 text-purple-200 border border-purple-400/40">Evondos: Inväntar från kund</span>`).join('')}
            </div>
          ` : ''}

          <div class="overflow-x-auto overflow-y-auto custom-scrollbar rounded-xl border border-[#27272c] max-h-[calc(100vh-300px)] min-h-[200px]">
            <table class="w-full text-left border-collapse text-xs">
              <thead class="sticky top-0 z-10 bg-[#111114] border-b border-[#27272c] text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                <tr>
                  <th class="px-3 py-2.5">Status</th>
                  <th class="px-3 py-2.5">Individnr</th>
                  <th class="px-3 py-2.5">Artikelnr</th>
                  <th class="px-3 py-2.5">Serienummer</th>
                  <th class="px-3 py-2.5">Benämning</th>
                  <th class="px-3 py-2.5 text-right">Åtgärd</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#27272c]/70">
                ${rows.length === 0
                  ? `<tr><td colspan="6" class="p-8 text-center text-zinc-500">${total === 0 && extra === 0 ? 'Ingen lista inläst i Lager 97. Klicka på "Importera" för att läsa in en Excel-fil.' : 'Inga rader matchar det valda filtret.'}</td></tr>`
                  : state.viewMode === 'extra'
                    ? rows.map(e => `
                        <tr class="hover:bg-[#1f1f24]/60">
                          <td class="px-3 py-2 align-top whitespace-nowrap">
                            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">Ej i system</span>
                          </td>
                          <td class="px-3 py-2 align-top font-mono font-bold text-zinc-100 whitespace-nowrap">
                            <div style="display:inline-flex;align-items:center;gap:6px;">
                              <span>${esc(e.code)}</span>
                              ${renderCopyBtn(e.code, 'kod')}
                            </div>
                          </td>
                          <td class="px-3 py-2 align-top font-mono text-zinc-500">–</td>
                          <td class="px-3 py-2 align-top font-mono text-zinc-500">–</td>
                          <td class="px-3 py-2 align-top text-zinc-400">Skannad ${esc((e.scannedAt || '').slice(0, 16).replace('T', ' '))}</td>
                          <td class="px-3 py-2 align-top text-right whitespace-nowrap">
                            <button type="button" class="l97-del-extra px-2.5 py-1 rounded-lg bg-[#111114] border border-[#27272c] hover:bg-rose-500/20 text-rose-300 text-xs font-semibold cursor-pointer" data-id="${esc(e.id)}">Ta bort</button>
                          </td>
                        </tr>
                      `).join('')
                    : rows.map(item => {
                        const cc = getItemCrossCheck(item);
                        return `
                          <tr class="hover:bg-[#1f1f24]/60">
                            <td class="px-3 py-2 align-top whitespace-nowrap">
                              ${item.checked
                                ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">✓ Stämmer</span>'
                                : '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">Saknas</span>'}
                            </td>
                            <td class="px-3 py-2 align-top font-mono font-bold text-zinc-100 whitespace-nowrap" style="white-space:nowrap;">
                              <div style="display:inline-flex;align-items:center;gap:6px;">
                                <span>${esc(item.individ || '–')}</span>
                                ${renderCopyBtn(item.individ, 'individnummer')}
                              </div>
                              ${cc.hasMatch ? `
                                <div class="mt-1 flex flex-wrap gap-1 font-sans">
                                  ${cc.activities.map(a => `<button type="button" class="l97-cc-badge px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 cursor-pointer" data-kind="activity" data-id="${esc(a.id)}">Aktivitet ${esc(a.aktivitetsnummer)}</button>`).join('')}
                                  ${cc.evondosCases.map(c => `<button type="button" class="l97-cc-badge px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40 hover:bg-purple-500/30 cursor-pointer" data-kind="evondos" data-id="${esc(c.id)}">Evondos: Inväntar från kund</button>`).join('')}
                                </div>
                              ` : ''}
                            </td>
                            <td class="px-3 py-2 align-top font-mono text-zinc-300 whitespace-nowrap">${esc(item.artikel || '–')}</td>
                            <td class="px-3 py-2 align-top font-mono text-zinc-300 whitespace-nowrap" style="white-space:nowrap;">
                              <div style="display:inline-flex;align-items:center;gap:6px;">
                                <span>${esc(item.serienummer || '–')}</span>
                                ${renderCopyBtn(item.serienummer, 'serienummer')}
                              </div>
                            </td>
                            <td class="px-3 py-2 align-top text-zinc-300 max-w-md truncate" title="${esc(item.benamning)}">${esc(item.benamning || '–')}</td>
                            <td class="px-3 py-2 align-top text-right whitespace-nowrap">
                              <button type="button" class="l97-toggle-check px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer transition ${
                                item.checked
                                  ? 'bg-[#111114] border-[#27272c] text-zinc-300 hover:bg-[#1f1f24]'
                                  : 'bg-sky-600/20 border-sky-500/40 text-sky-300 hover:bg-sky-600 hover:text-white'
                              }" data-id="${esc(item.id)}">
                                ${item.checked ? 'Ångra' : 'Pricka av'}
                              </button>
                            </td>
                          </tr>
                        `;
                      }).join('')
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Modal: Klistra in flera -->
      ${state.batchModalOpen ? `
        <div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div class="w-full max-w-lg rounded-2xl bg-[#151519] border border-[#27272c] p-5 space-y-3 shadow-2xl">
            <div class="flex items-center justify-between border-b border-[#27272c] pb-2.5">
              <h3 class="text-sm font-bold text-zinc-100">Klistra in flera (Lager 97)</h3>
              <button type="button" id="l97-batch-close" class="text-zinc-400 hover:text-zinc-100 cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <p class="text-xs text-zinc-400">Klistra in individnummer eller serienummer (ett per rad, eller separerade med komma/semikolon):</p>
            <textarea id="l97-batch-text" rows="7" placeholder="2316297&#10;2316298&#10;..." class="w-full p-3 rounded-xl bg-[#070708] border border-[#27272c] text-xs font-mono text-zinc-100 focus:outline-none focus:border-sky-400">${esc(state.batchText)}</textarea>
            <div class="flex justify-end gap-2">
              <button type="button" id="l97-batch-cancel" class="px-3.5 py-2 rounded-xl bg-[#111114] border border-[#27272c] text-zinc-300 text-xs font-bold cursor-pointer">Avbryt</button>
              <button type="button" id="l97-batch-submit" class="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer">Pricka av alla</button>
            </div>
          </div>
        </div>
      ` : ''}

      <!-- Modal: Korskoll-detalj -->
      ${state.detailModal ? `
        <div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div class="w-full max-w-md rounded-2xl bg-[#151519] border border-[#27272c] p-5 space-y-3 shadow-2xl text-xs">
            <div class="flex items-center justify-between border-b border-[#27272c] pb-2.5">
              <h3 class="text-sm font-bold ${state.detailModal.kind === 'activity' ? 'text-amber-300' : 'text-purple-300'}">
                ${state.detailModal.kind === 'activity' ? `Aktivitet ${esc(state.detailModal.data?.aktivitetsnummer || '')}` : 'Evondos: Inväntar från kund'}
              </h3>
              <button type="button" id="l97-detail-close" class="text-zinc-400 hover:text-zinc-100 cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
            </div>
            ${state.detailModal.kind === 'activity' ? `
              <div class="space-y-2 text-zinc-200">
                <div><span class="text-zinc-500">Individnr:</span> <strong class="font-mono">${esc(state.detailModal.data?.individnummer || '–')}</strong></div>
                <div><span class="text-zinc-500">Hjälpmedel:</span> ${esc(state.detailModal.data?.hjalpmedel || '–')}</div>
                <div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
                  <div class="text-amber-300 font-bold mb-0.5">Efterfrågad åtgärd</div>
                  <div>${esc(state.detailModal.data?.atgard || 'Ingen åtgärd angiven.')}</div>
                </div>
              </div>
            ` : `
              <div class="space-y-2 text-zinc-200">
                <div><span class="text-zinc-500">Individnr:</span> <strong class="font-mono">${esc(state.detailModal.data?.individualNumber || '–')}</strong></div>
                <div><span class="text-zinc-500">Beskrivning:</span> ${esc(state.detailModal.data?.description || '–')}</div>
              </div>
            `}
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" id="l97-detail-goto" class="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold cursor-pointer">
                ${state.detailModal.kind === 'activity' ? 'Öppna Pågående Aktiviteter' : 'Öppna Evondos Garantiflöde'}
              </button>
            </div>
          </div>
        </div>
      ` : ''}
    `;

    bindEvents(root);

    if (activeId === 'l97-table-search' || activeId === 'l97-scan-input') {
      const el = document.getElementById(activeId);
      if (el) {
        el.focus();
        if (selStart !== null) el.setSelectionRange(selStart, selStart);
      }
    }
  }

  function bindEvents(root) {
    const fileInput = document.getElementById('l97-file-input');
    if (fileInput) fileInput.onchange = handleExcelUpload;

    const slicerToggle = document.getElementById('l97-slicer-toggle');
    if (slicerToggle) slicerToggle.onclick = () => { state.slicerOpen = !state.slicerOpen; render(); };

    const slicerClose = document.getElementById('l97-slicer-close');
    if (slicerClose) slicerClose.onclick = () => { state.slicerOpen = false; render(); };

    const slicerClear = document.getElementById('l97-slicer-clear');
    if (slicerClear) slicerClear.onclick = () => {
      state.slicerFilters = { benamning: null, artikel: null, serienummer: null, individ: null };
      render();
    };

    root.querySelectorAll('.l97-slicer-item').forEach(btn => {
      btn.onclick = () => {
        const f = btn.getAttribute('data-field');
        const v = btn.getAttribute('data-val');
        state.slicerFilters[f] = state.slicerFilters[f] === v ? null : v;
        render();
      };
    });

    const slicerCcToggle = document.getElementById('l97-slicer-cc-toggle');
    if (slicerCcToggle) slicerCcToggle.onclick = () => { state.crossCheckOnly = !state.crossCheckOnly; render(); };

    root.querySelectorAll('.l97-slicer-copy').forEach(btn => {
      btn.onclick = async e => {
        e.stopPropagation();
        e.preventDefault();
        const val = btn.getAttribute('data-copy') || '';
        const kind = btn.getAttribute('data-kind') || '';
        if (!val) return;
        let ok = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(val);
            ok = true;
          }
        } catch (_) {}
        if (!ok) {
          try {
            const ta = document.createElement('textarea');
            ta.value = val;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            document.body.removeChild(ta);
          } catch (_) {}
        }
        if (ok) {
          if (kind === 'ser' && !state.copiedSerials.includes(val)) state.copiedSerials.push(val);
          if (kind === 'ind' && !state.copiedIndivids.includes(val)) state.copiedIndivids.push(val);
          window.showToast?.(`Kopierat: ${val}`);
          render();
        }
      };
    });

    const exportBtn = document.getElementById('l97-export-btn');
    if (exportBtn) exportBtn.onclick = exportExcel;

    const resetBtn = document.getElementById('l97-reset-btn');
    if (resetBtn) resetBtn.onclick = resetChecks;

    const clearBtn = document.getElementById('l97-clear-btn');
    if (clearBtn) clearBtn.onclick = clearAllData;

    const scanForm = document.getElementById('l97-scan-form');
    if (scanForm) scanForm.onsubmit = handleScanSubmit;

    const closeFb = document.getElementById('l97-close-feedback');
    if (closeFb) closeFb.onclick = () => { state.scanFeedback = null; render(); };

    root.querySelectorAll('.l97-mode-btn').forEach(btn => {
      btn.onclick = () => {
        state.viewMode = btn.getAttribute('data-mode') || 'all';
        render();
      };
    });

    const artSel = document.getElementById('l97-filter-article');
    if (artSel) artSel.onchange = e => { state.articleFilter = e.target.value; render(); };

    const searchInput = document.getElementById('l97-table-search');
    if (searchInput) searchInput.oninput = e => { state.searchQuery = e.target.value; render(); };

    const ccToggle = document.getElementById('l97-cc-toggle');
    if (ccToggle) ccToggle.onclick = () => { state.crossCheckOnly = !state.crossCheckOnly; render(); };

    root.querySelectorAll('.l97-toggle-check').forEach(btn => {
      btn.onclick = () => toggleItemCheck(btn.getAttribute('data-id'));
    });

    root.querySelectorAll('.l97-del-extra').forEach(btn => {
      btn.onclick = () => removeExtraLog(btn.getAttribute('data-id'));
    });

    root.querySelectorAll('.l97-btn-copy').forEach(btn => {
      btn.onclick = async e => {
        e.stopPropagation();
        e.preventDefault();
        const val = btn.getAttribute('data-copy') || '';
        if (!val) return;
        let ok = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(val);
            ok = true;
          }
        } catch (_) {}
        if (!ok) {
          try {
            const ta = document.createElement('textarea');
            ta.value = val;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            document.body.removeChild(ta);
          } catch (_) {}
        }
        if (ok) {
          const origHtml = btn.innerHTML;
          btn.innerHTML = '<i class="fa-solid fa-check text-[11px] text-emerald-300"></i>';
          window.showToast?.(`Kopierat: ${val}`);
          setTimeout(() => { btn.innerHTML = origHtml; }, 1500);
        }
      };
    });

    root.querySelectorAll('.l97-cc-badge').forEach(btn => {
      btn.onclick = () => {
        const kind = btn.getAttribute('data-kind');
        const id = btn.getAttribute('data-id');
        if (kind === 'activity') {
          const list = window.portalAktiviteter?.getActiveActivities?.() || [];
          const act = list.find(x => String(x.id) === String(id));
          if (act) state.detailModal = { kind: 'activity', data: act };
        } else {
          const list = window.portalEvondosGarantiBridge?.getWaitingCustomerCases?.() || [];
          const c = list.find(x => String(x.id) === String(id));
          if (c) state.detailModal = { kind: 'evondos', data: c };
        }
        render();
      };
    });

    const batchOpen = document.getElementById('l97-batch-open');
    if (batchOpen) {
      batchOpen.onclick = () => {
        state.batchModalOpen = true;
        render();
        setTimeout(() => document.getElementById('l97-batch-text')?.focus(), 40);
      };
    }
    const batchText = document.getElementById('l97-batch-text');
    if (batchText) batchText.oninput = e => { state.batchText = e.target.value; };
    const batchClose = document.getElementById('l97-batch-close');
    if (batchClose) batchClose.onclick = () => { state.batchModalOpen = false; render(); };
    const batchCancel = document.getElementById('l97-batch-cancel');
    if (batchCancel) batchCancel.onclick = () => { state.batchModalOpen = false; render(); };
    const batchSubmit = document.getElementById('l97-batch-submit');
    if (batchSubmit) batchSubmit.onclick = processBatchPaste;

    const detailClose = document.getElementById('l97-detail-close');
    if (detailClose) detailClose.onclick = () => { state.detailModal = null; render(); };
    const detailGoto = document.getElementById('l97-detail-goto');
    if (detailGoto) {
      detailGoto.onclick = () => {
        const kind = state.detailModal?.kind;
        state.detailModal = null;
        if (typeof window.switchTab === 'function') {
          window.switchTab(kind === 'activity' ? 'aktiviteter' : 'evondosGaranti');
        }
      };
    }
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;
    loadLocalCache();
    loadFromSupabase();
    window.addEventListener('portal:crosscheck-updated', () => {
      if (document.getElementById('view-lager97') && !document.getElementById('view-lager97').classList.contains('hidden')) {
        render();
      }
    });
  }

  window.portalLager97 = {
    init,
    render,
    onTabActivated() {
      render();
      loadFromSupabase();
      setTimeout(() => document.getElementById('l97-scan-input')?.focus(), 80);
    },
    getItems() {
      return state.systemItems;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
