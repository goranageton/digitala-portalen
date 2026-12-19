// ==================== INDIVIDINFO FRÅN CRYSTAL (SEPARAT LÄGE I EVONDOS LICENS) ====================
(function () {
  'use strict';

  const IDB_NAME = 'portal_crystal_individinfo_db';
  const IDB_STORE = 'datasets';
  const IDB_KEY = 'current';
  const PREFS_KEY = 'portal_crystal_individinfo_prefs';
  const SUPABASE_ROW_ID = 'crystal_individinfo';
  const BYTE_AV_ARTIKELNR = 'byte av artikelnummer';
  const EJ_SKROTAD = 'Ej skrotad';

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toIsoDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseCrystalDate(val) {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date && !Number.isNaN(val.getTime())) return toIsoDate(val);
    if (typeof val === 'number' && val > 20000 && val < 90000) {
      const utcMs = Math.round((val - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
      }
    }
    const s = String(val).trim();
    if (!s) return '';

    const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (iso) return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;

    const mdy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (mdy) {
      const a = parseInt(mdy[1], 10);
      const b = parseInt(mdy[2], 10);
      const y = parseInt(mdy[3], 10);
      let month = a;
      let day = b;
      if (a > 12 && b <= 12) {
        day = a;
        month = b;
      }
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${y}-${pad2(month)}-${pad2(day)}`;
      }
    }
    return '';
  }

  function parseSafeAmount(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
    const raw = String(val ?? '').trim();
    if (!raw) return 0;
    const cleaned = raw
      .replace(/kr/gi, '')
      .replace(/\u00A0/g, '')
      .replace(/\s+/g, '')
      .replace(/,(?=\d{3}\b)/g, '')
      .replace(',', '.');
    const n = Number(cleaned);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  function fmtKr(n) {
    const num = Number(n);
    return `${(Number.isFinite(num) ? Math.round(num) : 0).toLocaleString('sv-SE')} kr`;
  }

  function diffDaysBetweenIso(startIso, endIso) {
    if (!startIso || !endIso) return null;
    const m1 = String(startIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const m2 = String(endIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m1 || !m2) return null;
    const d1 = new Date(parseInt(m1[1], 10), parseInt(m1[2], 10) - 1, parseInt(m1[3], 10));
    const d2 = new Date(parseInt(m2[1], 10), parseInt(m2[2], 10) - 1, parseInt(m2[3], 10));
    const diff = Math.round((d2.getTime() - d1.getTime()) / 86400000);
    return diff >= 0 ? diff : null;
  }

  // ==================== TÅLIG RUBRIKTOLKNING ====================
  function normalizeHeaderText(h) {
    return String(h ?? '')
      .replace(/\u00AD/g, '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/([a-zåäöA-ZÅÄÖ])-\s*([a-zåäöA-ZÅÄÖ])/g, '$1$2')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .replace(/w/g, 'vv');
  }

  function compactHeaderText(h) {
    return normalizeHeaderText(h).replace(/[^a-zåäö0-9]/g, '');
  }

  function findHeaderColumnIndex(headersNorm, headersCompact, candidates) {
    for (let c = 0; c < candidates.length; c++) {
      const candNorm = normalizeHeaderText(candidates[c]);
      const candComp = compactHeaderText(candidates[c]);
      const exactIdx = headersNorm.findIndex((h, i) => h === candNorm || headersCompact[i] === candComp);
      if (exactIdx !== -1) return exactIdx;
    }
    for (let c = 0; c < candidates.length; c++) {
      const candComp = compactHeaderText(candidates[c]);
      if (candComp.length < 4) continue;
      const partialIdx = headersCompact.findIndex(h => h.includes(candComp));
      if (partialIdx !== -1) return partialIdx;
    }
    return -1;
  }

  function parseCrystalWorkbookRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('Excel-filen är tom.');
    }

    let headerRowIdx = -1;
    for (let r = 0; r < Math.min(rows.length, 30); r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      const compacts = row.map(compactHeaderText);
      const hasIndivid = compacts.some(c => c === 'individ' || c === 'individnr' || c === 'individnummer');
      const hasArtikel = compacts.some(c => c === 'artikel' || c === 'artikelnr' || c === 'artikelnummer');
      if (hasIndivid && hasArtikel) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx === -1) {
      throw new Error('Kunde inte hitta rubrikraden (saknar kolumnerna Individ och Artikel).');
    }

    const headerRow = rows[headerRowIdx];
    const headersNorm = headerRow.map(normalizeHeaderText);
    const headersCompact = headerRow.map(compactHeaderText);

    const col = {
      individ: findHeaderColumnIndex(headersNorm, headersCompact, ['Individ', 'Individnr', 'Individnummer']),
      artikel: findHeaderColumnIndex(headersNorm, headersCompact, ['Artikel', 'Artikelnr', 'Artikelnummer']),
      benamning: findHeaderColumnIndex(headersNorm, headersCompact, ['Artikel benämning', 'Artikelbenämning', 'Benämning']),
      serienr: findHeaderColumnIndex(headersNorm, headersCompact, ['Serienr', 'Serienummer']),
      isokod: findHeaderColumnIndex(headersNorm, headersCompact, ['ISOkod', 'ISO-kod', 'ISO kod']),
      anskaffningsdatum: findHeaderColumnIndex(headersNorm, headersCompact, ['Anskaffningsdatum', 'Anskaffnings-datum']),
      inkopspris: findHeaderColumnIndex(headersNorm, headersCompact, ['Inköpspris', 'Inköps-pris']),
      anskaffningsvarde: findHeaderColumnIndex(headersNorm, headersCompact, ['Anskaffningsvärde', 'Anskaffningsv-ärde', 'Anskaffnings-värde']),
      skrotningsdatum: findHeaderColumnIndex(headersNorm, headersCompact, ['Skrotningsdatum', 'Skrotnings-datum']),
      avskrivningsregel: findHeaderColumnIndex(headersNorm, headersCompact, ['Avskrivningsregel', 'Avskrivnings-regel']),
      avvikandeAvskrivningsregel: findHeaderColumnIndex(headersNorm, headersCompact, ['Avvikande avskrivningsregel', 'Awikande avskrivningsregel', 'Avvikande avskrivnings-regel']),
      individstatus: findHeaderColumnIndex(headersNorm, headersCompact, ['Individstatus', 'Individ-status']),
      artikelstatus: findHeaderColumnIndex(headersNorm, headersCompact, ['Artikel status', 'Artikelstatus', 'Artikel-status']),
      skrotningskod: findHeaderColumnIndex(headersNorm, headersCompact, ['Skrotningskod', 'Skrotnings-kod']),
      restvarde: findHeaderColumnIndex(headersNorm, headersCompact, ['Restvärde', 'Rest-värde']),
      artikelAnsvar: findHeaderColumnIndex(headersNorm, headersCompact, ['Artikel ansvar', 'Artikelansvar', 'Artikel-ansvar'])
    };

    const records = [];
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;

      const individ = col.individ !== -1 ? String(row[col.individ] ?? '').trim() : '';
      const artikel = col.artikel !== -1 ? String(row[col.artikel] ?? '').trim() : '';
      const serienr = col.serienr !== -1 ? String(row[col.serienr] ?? '').trim() : '';
      const firstCellNorm = normalizeHeaderText(row[0]);

      // Hoppa över tomrader, sidrubriker och totalsummor
      if (
        (!individ && !artikel && !serienr) ||
        firstCellNorm === 'individ' ||
        firstCellNorm.startsWith('summa') ||
        firstCellNorm.startsWith('totalt') ||
        firstCellNorm.startsWith('sida ')
      ) {
        continue;
      }

      const rawSkrotKod = col.skrotningskod !== -1 ? String(row[col.skrotningskod] ?? '').trim() : '';
      const skrotningskod = (!rawSkrotKod || rawSkrotKod.toLowerCase() === 'ej skrotad') ? EJ_SKROTAD : rawSkrotKod;
      const skrotningsdatum = col.skrotningsdatum !== -1 ? parseCrystalDate(row[col.skrotningsdatum]) : '';

      // Behåll ALLA rader inklusive Byte av artikelnummer!
      records.push({
        individ,
        artikel,
        benamning: col.benamning !== -1 ? String(row[col.benamning] ?? '').trim() : '',
        serienr,
        isokod: col.isokod !== -1 ? String(row[col.isokod] ?? '').trim() : '',
        anskaffningsdatum: col.anskaffningsdatum !== -1 ? parseCrystalDate(row[col.anskaffningsdatum]) : '',
        inkopspris: col.inkopspris !== -1 ? parseSafeAmount(row[col.inkopspris]) : 0,
        anskaffningsvarde: col.anskaffningsvarde !== -1 ? parseSafeAmount(row[col.anskaffningsvarde]) : 0,
        skrotningsdatum,
        avskrivningsregel: col.avskrivningsregel !== -1 ? String(row[col.avskrivningsregel] ?? '').trim() : '',
        avvikandeAvskrivningsregel: col.avvikandeAvskrivningsregel !== -1 ? String(row[col.avvikandeAvskrivningsregel] ?? '').trim() : '',
        individstatus: col.individstatus !== -1 ? String(row[col.individstatus] ?? '').trim() : '',
        artikelstatus: col.artikelstatus !== -1 ? String(row[col.artikelstatus] ?? '').trim() : '',
        skrotningskod,
        restvarde: col.restvarde !== -1 ? parseSafeAmount(row[col.restvarde]) : 0,
        artikelAnsvar: col.artikelAnsvar !== -1 ? String(row[col.artikelAnsvar] ?? '').trim() : ''
      });
    }

    if (records.length === 0) {
      throw new Error('Inga individer hittades i Excel-filen.');
    }

    return records;
  }

  function enrichCrystalRecord(rec, currentYearStr) {
    const skrotKod = rec.skrotningskod || EJ_SKROTAD;
    const hasActiveScrapCode = skrotKod.toLowerCase() !== 'ej skrotad';
    const hasScrapDate = Boolean(rec.skrotningsdatum);
    const isScrapped = hasActiveScrapCode || hasScrapDate;
    const isByteAvArtnr = skrotKod.toLowerCase() === BYTE_AV_ARTIKELNR;
    const scrappedThisYear = Boolean(rec.skrotningsdatum && rec.skrotningsdatum.startsWith(currentYearStr));
    const normIndStatus = String(rec.individstatus || '').trim().toLowerCase();

    const missingDateOnCode = hasActiveScrapCode && !hasScrapDate;
    const missingCodeOnDate = !hasActiveScrapCode && hasScrapDate;
    const activeStatusWhileScrapped = isScrapped && (normIndStatus === 'uthyrd' || normIndStatus === 'individen finns på lager');
    const isDeviation = missingDateOnCode || missingCodeOnDate || activeStatusWhileScrapped;

    const lifespanDays = (rec.anskaffningsdatum && rec.skrotningsdatum)
      ? diffDaysBetweenIso(rec.anskaffningsdatum, rec.skrotningsdatum)
      : null;

    return {
      ...rec,
      skrotningskod: skrotKod,
      hasActiveScrapCode,
      hasScrapDate,
      isScrapped,
      isByteAvArtnr,
      scrappedThisYear,
      isDeviation,
      deviationReason: [
        missingDateOnCode ? 'Skrotningskod saknar Skrotningsdatum' : '',
        missingCodeOnDate ? 'Skrotningsdatum saknar Skrotningskod' : '',
        activeStatusWhileScrapped ? 'Skrotad men status "' + rec.individstatus + '"' : ''
      ].filter(Boolean).join(' · '),
      lifespanDays,
      skrotYear: rec.skrotningsdatum ? rec.skrotningsdatum.slice(0, 4) : '',
      skrotMonth: rec.skrotningsdatum ? rec.skrotningsdatum.slice(0, 7) : ''
    };
  }

  // ==================== INDEXEDDB + SUPABASE LAGRING ====================
  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveDatasetToIdb(dataset) {
    try {
      const db = await openIdb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(dataset, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {}
  }

  async function loadDatasetFromIdb() {
    try {
      const db = await openIdb();
      if (!db) return null;
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return null;
    }
  }

  async function clearDatasetInIdb() {
    try {
      const db = await openIdb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {}
  }

  async function syncDatasetToSupabase(dataset) {
    const client = window.portalSupabaseClient;
    if (!client) return;
    try {
      await client.from('inventory_state').upsert({
        id: SUPABASE_ROW_ID,
        payload: dataset,
        updated_at: new Date().toISOString()
      });
    } catch (_) {}
  }

  async function loadDatasetFromSupabase() {
    const client = window.portalSupabaseClient;
    if (!client) return null;
    try {
      const { data, error } = await client
        .from('inventory_state')
        .select('payload, updated_at')
        .eq('id', SUPABASE_ROW_ID)
        .maybeSingle();
      if (error || !data || !data.payload) return null;
      return data.payload;
    } catch (_) {
      return null;
    }
  }

  // ==================== TILLSTÅND ====================
  const state = {
    initialized: false,
    loading: false,
    fileName: '',
    importedAt: '',
    records: [],
    kpiFilter: 'ALL', // 'ALL' | 'SCRAPPED' | 'ACTIVE' | 'SCRAPPED_THIS_YEAR' | 'RESIDUAL_SCRAPPED' | 'DEVIATIONS'
    filters: {
      skrotningskod: 'ALL',
      hideByteAvArtnr: false,
      skrotPeriod: 'ALL', // YYYY or YYYY-MM
      selectedArticles: [],
      individstatus: 'ALL',
      artikelstatus: 'ALL',
      isokod: 'ALL',
      artikelAnsvar: 'ALL',
      search: ''
    },
    articleSearch: '',
    sortBy: 'restvarde',
    sortDir: 'desc',
    page: 1,
    pageSize: 50,
    statsOpen: true,
    statsMetric: 'count', // 'count' | 'restvarde' | 'anskaffningsvarde'
    exportMenuOpen: false,
    lager81FallbackItems: null,
    lager81Status: 'idle', // 'idle' | 'loading' | 'ok' | 'error'
    lager81Error: '',
    lager97FallbackItems: null,
    lager97Status: 'idle', // 'idle' | 'loading' | 'ok' | 'error'
    lager97Error: ''
  };

  function normL81(val) {
    return String(val ?? '')
      .replace(/[\s-]+/g, '')
      .trim()
      .toUpperCase();
  }

  function cleanL81Code(val) {
    const s = normL81(val);
    return (!s || s === '–') ? '' : s;
  }

  async function ensureLager81Loaded() {
    if (typeof window.getPortalLager81Items === 'function') {
      const live = window.getPortalLager81Items() || [];
      if (live.length > 0) {
        state.lager81Status = 'ok';
        state.lager81Error = '';
        return;
      }
    }
    if (state.lager81Status === 'loading' || state.lager81Status === 'ok') return;
    const client = window.portalSupabaseClient;
    if (!client) {
      state.lager81Status = 'error';
      state.lager81Error = 'Supabase ej ansluten';
      return;
    }
    state.lager81Status = 'loading';
    state.lager81Error = '';
    try {
      const { data, error } = await client
        .from('inventory_state')
        .select('id, payload')
        .eq('id', 'main')
        .maybeSingle();
      if (error) {
        state.lager81Status = 'error';
        state.lager81Error = error.message || 'Kunde inte hämta Lager 81';
      } else {
        const items = data && data.payload && Array.isArray(data.payload.systemItems)
          ? data.payload.systemItems
          : [];
        state.lager81FallbackItems = items;
        state.lager81Status = 'ok';
        state.lager81Error = '';
      }
    } catch (err) {
      state.lager81Status = 'error';
      state.lager81Error = err?.message || 'Nätverksfel mot Lager 81';
    }
    if (document.getElementById('crystal-individinfo-root')) render();
  }

  function getLager81Source() {
    if (typeof window.getPortalLager81Items === 'function') {
      const live = window.getPortalLager81Items() || [];
      if (live.length > 0) {
        return { items: live, status: 'ok', error: '' };
      }
    }
    if (Array.isArray(state.lager81FallbackItems)) {
      return { items: state.lager81FallbackItems, status: 'ok', error: '' };
    }
    if (state.lager81Status === 'error') {
      return { items: [], status: 'error', error: state.lager81Error || 'Kunde inte hämta Lager 81' };
    }
    if (state.lager81Status === 'ok') {
      return { items: [], status: 'ok', error: '' };
    }
    return { items: [], status: 'loading', error: '' };
  }

  async function ensureLager97Loaded() {
    if (window.portalLager97 && typeof window.portalLager97.getItems === 'function') {
      const live = window.portalLager97.getItems() || [];
      if (live.length > 0) {
        state.lager97Status = 'ok';
        state.lager97Error = '';
        return;
      }
    }
    if (state.lager97Status === 'loading' || state.lager97Status === 'ok') return;
    const client = window.portalSupabaseClient;
    if (!client) {
      state.lager97Status = 'error';
      state.lager97Error = 'Supabase ej ansluten';
      return;
    }
    state.lager97Status = 'loading';
    state.lager97Error = '';
    try {
      const { data, error } = await client
        .from('inventory_state')
        .select('id, payload')
        .eq('id', 'lager97')
        .maybeSingle();
      if (error) {
        state.lager97Status = 'error';
        state.lager97Error = error.message || 'Kunde inte hämta Lager 97';
      } else {
        const items = data && data.payload && Array.isArray(data.payload.systemItems)
          ? data.payload.systemItems
          : [];
        state.lager97FallbackItems = items;
        state.lager97Status = 'ok';
        state.lager97Error = '';
      }
    } catch (err) {
      state.lager97Status = 'error';
      state.lager97Error = err?.message || 'Nätverksfel mot Lager 97';
    }
    if (document.getElementById('crystal-individinfo-root')) render();
  }

  function getLager97Source() {
    if (window.portalLager97 && typeof window.portalLager97.getItems === 'function') {
      const live = window.portalLager97.getItems() || [];
      if (live.length > 0) {
        return { items: live, status: 'ok', error: '' };
      }
    }
    if (Array.isArray(state.lager97FallbackItems)) {
      return { items: state.lager97FallbackItems, status: 'ok', error: '' };
    }
    if (state.lager97Status === 'error') {
      return { items: [], status: 'error', error: state.lager97Error || 'Kunde inte hämta Lager 97' };
    }
    if (state.lager97Status === 'ok') {
      return { items: [], status: 'ok', error: '' };
    }
    return { items: [], status: 'loading', error: '' };
  }

  function crossCheckWarehouse(enriched, sourceItems, prefix, label, expectedLagerCode) {
    const statusKey = prefix + 'Status';
    const reasonKey = prefix + 'Reason';
    const entries = [];
    (sourceItems || []).forEach((item, idx) => {
      const rawLager = cleanL81Code(item?.lager);
      // Om raden uttryckligen tillhör ett annat lager (t.ex. 97 i Rekond-fil eller 81 i Lager 97-fil), hoppa över den
      if (rawLager && expectedLagerCode && (rawLager === '81' || rawLager === '97') && rawLager !== expectedLagerCode) {
        return;
      }
      const rawInd = String(item?.individ || '').trim();
      const rawSer = String(item?.serienummer || '').trim();
      const rawArt = String(item?.artikel || '').trim();
      entries.push({
        idx,
        rawInd,
        rawSer,
        rawArt,
        ind: cleanL81Code(rawInd),
        ser: cleanL81Code(rawSer),
        art: cleanL81Code(rawArt)
      });
    });

    const byInd = new Map();
    const bySer = new Map();
    entries.forEach(e => {
      if (e.ind) {
        if (!byInd.has(e.ind)) byInd.set(e.ind, []);
        byInd.get(e.ind).push(e);
      }
      if (e.ser) {
        if (!bySer.has(e.ser)) bySer.set(e.ser, []);
        bySer.get(e.ser).push(e);
      }
    });

    const matchedIndices = new Set();
    enriched.forEach(r => {
      const cInd = cleanL81Code(r.individ);
      const cSer = cleanL81Code(r.serienr);
      const cArt = cleanL81Code(r.artikel);

      const candidatesMap = new Map();
      if (cInd && byInd.has(cInd)) byInd.get(cInd).forEach(e => candidatesMap.set(e.idx, e));
      if (cSer && bySer.has(cSer)) bySer.get(cSer).forEach(e => candidatesMap.set(e.idx, e));
      const candidates = Array.from(candidatesMap.values());

      if (!candidates.length) {
        r[statusKey] = 'NONE';
        r[reasonKey] = '';
        return;
      }

      const exact = candidates.find(e =>
        cInd && e.ind === cInd &&
        cSer && e.ser === cSer &&
        (!cArt || !e.art || cArt === e.art)
      );

      if (exact) {
        matchedIndices.add(exact.idx);
        r[statusKey] = 'EXACT';
        r[reasonKey] = '';
        return;
      }

      const first = candidates[0];
      matchedIndices.add(first.idx);
      let reason = `Avvikelse mot ${label}`;
      if (cInd && first.ind === cInd && cSer && first.ser === cSer && cArt && first.art && cArt !== first.art) {
        reason = `Individ & Serienr matchar, men Artikel skiljer (${first.rawArt})`;
      } else if (cInd && first.ind === cInd) {
        reason = `Individ matchar ${label}, men Serienr skiljer (${first.rawSer || 'saknas'})`;
      } else if (cSer && first.ser === cSer) {
        reason = `Serienr matchar ${label}, men Individ skiljer (${first.rawInd || 'saknas'})`;
      }
      r[statusKey] = 'MISMATCH';
      r[reasonKey] = reason;
    });

    const missingInCrystalEntries = entries.filter(e => !matchedIndices.has(e.idx));
    return { missingInCrystalEntries };
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (typeof p.statsOpen === 'boolean') state.statsOpen = p.statsOpen;
      if (p.statsMetric) state.statsMetric = p.statsMetric;
      if ([10, 15, 25, 50, 100, 200].includes(Number(p.pageSize))) state.pageSize = Number(p.pageSize);
    } catch (_) {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        statsOpen: state.statsOpen,
        statsMetric: state.statsMetric,
        pageSize: state.pageSize
      }));
    } catch (_) {}
  }

  async function initStorage() {
    if (state.initialized) return;
    state.initialized = true;
    loadPrefs();
    ensureLager81Loaded();
    ensureLager97Loaded();
    window.addEventListener('portal:crosscheck-updated', () => {
      if (document.getElementById('crystal-individinfo-root')) render();
    });

    const localData = await loadDatasetFromIdb();
    if (localData && Array.isArray(localData.records)) {
      state.fileName = localData.fileName || '';
      state.importedAt = localData.importedAt || '';
      state.records = localData.records;
      render();
    }

    const cloudData = await loadDatasetFromSupabase();
    if (cloudData && Array.isArray(cloudData.records)) {
      const localTs = state.importedAt || '';
      const cloudTs = cloudData.importedAt || '';
      if (!state.records.length || (cloudTs && cloudTs > localTs)) {
        state.fileName = cloudData.fileName || '';
        state.importedAt = cloudTs;
        state.records = cloudData.records;
        await saveDatasetToIdb(cloudData);
        render();
      }
    }
  }

  function getEnrichedRecords() {
    const yearStr = String(new Date().getFullYear());
    const enriched = state.records.map(r => enrichCrystalRecord(r, yearStr));
    const l81Src = getLager81Source();
    if (l81Src.status === 'loading') ensureLager81Loaded();
    const l81Res = crossCheckWarehouse(enriched, l81Src.items, 'lager81', 'Lager 81', '81');
    state._lastL81MissingEntries = l81Res.missingInCrystalEntries;
    state._lastL81SourceStatus = l81Src.status;
    state._lastL81SourceError = l81Src.error;

    const l97Src = getLager97Source();
    if (l97Src.status === 'loading') ensureLager97Loaded();
    const l97Res = crossCheckWarehouse(enriched, l97Src.items, 'lager97', 'Lager 97', '97');
    state._lastL97MissingEntries = l97Res.missingInCrystalEntries;
    state._lastL97SourceStatus = l97Src.status;
    state._lastL97SourceError = l97Src.error;

    return enriched;
  }

  function getFilteredRecords(enriched, opts = {}) {
    const f = state.filters;
    let list = enriched;

    if (!opts.ignoreKpi) {
      if (state.kpiFilter === 'SCRAPPED') list = list.filter(r => r.isScrapped);
      else if (state.kpiFilter === 'ACTIVE') list = list.filter(r => !r.isScrapped);
      else if (state.kpiFilter === 'SCRAPPED_THIS_YEAR') list = list.filter(r => r.scrappedThisYear);
      else if (state.kpiFilter === 'RESIDUAL_SCRAPPED') list = list.filter(r => r.isScrapped && r.restvarde > 0);
      else if (state.kpiFilter === 'DEVIATIONS') list = list.filter(r => r.isDeviation);
      else if (state.kpiFilter === 'LAGER81') list = list.filter(r => r.lager81Status === 'EXACT' || r.lager81Status === 'MISMATCH');
      else if (state.kpiFilter === 'LAGER97') list = list.filter(r => r.lager97Status === 'EXACT' || r.lager97Status === 'MISMATCH');
    }

    if (f.hideByteAvArtnr) list = list.filter(r => !r.isByteAvArtnr);
    if (f.skrotningskod !== 'ALL') list = list.filter(r => r.skrotningskod === f.skrotningskod);
    if (f.skrotPeriod !== 'ALL') {
      list = list.filter(r => f.skrotPeriod.length === 4 ? r.skrotYear === f.skrotPeriod : r.skrotMonth === f.skrotPeriod);
    }
    if (Array.isArray(f.selectedArticles) && f.selectedArticles.length > 0) {
      const artSet = new Set(f.selectedArticles);
      list = list.filter(r => artSet.has(r.artikel || '–'));
    }
    if (f.individstatus !== 'ALL') {
      const targetInd = String(f.individstatus).trim().toLowerCase();
      list = list.filter(r => String(r.individstatus || '–').trim().toLowerCase() === targetInd);
    }
    if (f.artikelstatus !== 'ALL') list = list.filter(r => (r.artikelstatus || '–') === f.artikelstatus);
    if (f.isokod !== 'ALL') list = list.filter(r => (r.isokod || '–') === f.isokod);
    if (f.artikelAnsvar !== 'ALL') list = list.filter(r => (r.artikelAnsvar || '–') === f.artikelAnsvar);

    const q = f.search.trim().toLowerCase();
    if (q) {
      list = list.filter(r => {
        const fields = [
          r.individ, r.artikel, r.benamning, r.serienr, r.isokod,
          r.skrotningskod, r.individstatus, r.artikelstatus, r.artikelAnsvar,
          r.anskaffningsdatum, r.skrotningsdatum, r.avskrivningsregel, r.deviationReason
        ];
        if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
          return window.portalLiveFilter.matches(fields, q);
        }
        const hay = fields.join(' ').toLowerCase();
        return q.split(/\s+/).filter(Boolean).every(tok => hay.includes(tok));
      });
    }

    const dir = state.sortDir === 'asc' ? 1 : -1;
    const col = state.sortBy;
    const numCols = new Set(['restvarde', 'anskaffningsvarde', 'inkopspris']);
    return [...list].sort((a, b) => {
      if (numCols.has(col)) {
        return ((Number(a[col]) || 0) - (Number(b[col]) || 0)) * dir;
      }
      return String(a[col] || '').localeCompare(String(b[col] || ''), 'sv') * dir;
    });
  }

  function computeStats(enriched, selectedArtikel = []) {
    const allTotal = enriched.length;
    const scrappedAllDataset = enriched.filter(r => r.isScrapped);

    // Topp-artiklar beräknas alltid på hela datasetet så användaren kan växla/toggla mellan artiklar
    const artMap = new Map();
    scrappedAllDataset.forEach(r => {
      const key = r.artikel || '–';
      const prev = artMap.get(key) || { artikel: key, benamning: r.benamning || '–', count: 0, lifeDaysSum: 0, lifeDaysN: 0 };
      prev.count += 1;
      if (r.lifespanDays !== null) {
        prev.lifeDaysSum += r.lifespanDays;
        prev.lifeDaysN += 1;
      }
      artMap.set(key, prev);
    });
    const topArticles = Array.from(artMap.values()).sort((a, b) => b.count - a.count).slice(0, 10);

    // Alla unika artiklar med totalantal (för multi-select artikelfiltret)
    const allArtCountMap = new Map();
    enriched.forEach(r => {
      const key = r.artikel || '–';
      const prev = allArtCountMap.get(key) || { artikel: key, benamning: r.benamning || '–', count: 0 };
      prev.count += 1;
      if ((!prev.benamning || prev.benamning === '–') && r.benamning) prev.benamning = r.benamning;
      allArtCountMap.set(key, prev);
    });
    const allArticlesSummary = Array.from(allArtCountMap.values())
      .sort((a, b) => (b.count - a.count) || a.artikel.localeCompare(b.artikel, 'sv'));

    // Om en eller flera artiklar är valda reagerar ALLA KPI-kort, diagram och tabell på urvalet
    let statsBase = enriched;
    if (Array.isArray(selectedArtikel) && selectedArtikel.length > 0) {
      const artSet = new Set(selectedArtikel);
      statsBase = enriched.filter(r => artSet.has(r.artikel || '–'));
    } else if (typeof selectedArtikel === 'string' && selectedArtikel && selectedArtikel !== 'ALL') {
      statsBase = enriched.filter(r => (r.artikel || '–') === selectedArtikel);
    }

    const total = statsBase.length;
    const statsScrapped = statsBase.filter(r => r.isScrapped);
    const activeCount = total - statsScrapped.length;
    const scrappedThisYear = statsScrapped.filter(r => r.scrappedThisYear).length;
    const scrappedRestvarde = statsScrapped.reduce((s, r) => s + (r.restvarde || 0), 0);
    const scrappedAnskaffning = statsScrapped.reduce((s, r) => s + (r.anskaffningsvarde || 0), 0);
    const deviations = statsBase.filter(r => r.isDeviation).length;
    const normStatus = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const inStockCount = statsBase.filter(r => normStatus(r.individstatus) === 'individen finns på lager').length;
    const rentedOutCount = statsBase.filter(r => normStatus(r.individstatus) === 'uthyrd').length;
    const lager81ExactCount = statsBase.filter(r => r.lager81Status === 'EXACT').length;
    const lager81MismatchCount = statsBase.filter(r => r.lager81Status === 'MISMATCH').length;
    const lager97ExactCount = statsBase.filter(r => r.lager97Status === 'EXACT').length;
    const lager97MismatchCount = statsBase.filter(r => r.lager97Status === 'MISMATCH').length;

    const missingEntries = Array.isArray(state._lastL81MissingEntries) ? state._lastL81MissingEntries : [];
    const missingEntries97 = Array.isArray(state._lastL97MissingEntries) ? state._lastL97MissingEntries : [];
    let selectedArtNormSet = null;
    if (Array.isArray(selectedArtikel) && selectedArtikel.length > 0) {
      selectedArtNormSet = new Set(selectedArtikel.map(a => cleanL81Code(a)).filter(Boolean));
    } else if (typeof selectedArtikel === 'string' && selectedArtikel && selectedArtikel !== 'ALL') {
      const c = cleanL81Code(selectedArtikel);
      if (c) selectedArtNormSet = new Set([c]);
    }
    const lager81MissingInCrystalCount = selectedArtNormSet
      ? missingEntries.filter(e => e.art && selectedArtNormSet.has(e.art)).length
      : missingEntries.length;
    const lager97MissingInCrystalCount = selectedArtNormSet
      ? missingEntries97.filter(e => e.art && selectedArtNormSet.has(e.art)).length
      : missingEntries97.length;

    // Fördelning per skrotningskod
    const kodMap = new Map();
    statsBase.forEach(r => {
      const k = r.skrotningskod || EJ_SKROTAD;
      const prev = kodMap.get(k) || { kod: k, count: 0, restvarde: 0, anskaffningsvarde: 0 };
      prev.count += 1;
      prev.restvarde += r.restvarde || 0;
      prev.anskaffningsvarde += r.anskaffningsvarde || 0;
      kodMap.set(k, prev);
    });
    const bySkrotningskod = Array.from(kodMap.values()).sort((a, b) => b.count - a.count);

    // Skrotning över tid (år-månad inkl. restvärde & anskaffningsvärde)
    const timeMap = new Map();
    statsScrapped.forEach(r => {
      if (!r.skrotMonth) return;
      const prev = timeMap.get(r.skrotMonth) || { ym: r.skrotMonth, count: 0, restvarde: 0, anskaffningsvarde: 0 };
      prev.count += 1;
      prev.restvarde += r.restvarde || 0;
      prev.anskaffningsvarde += r.anskaffningsvarde || 0;
      timeMap.set(r.skrotMonth, prev);
    });
    const byMonth = Array.from(timeMap.values())
      .sort((a, b) => a.ym.localeCompare(b.ym))
      .slice(-18);

    // Snittålder på vald statistikbas
    let totalLifeDays = 0;
    let lifeCount = 0;
    statsScrapped.forEach(r => {
      if (r.lifespanDays !== null) {
        totalLifeDays += r.lifespanDays;
        lifeCount += 1;
      }
    });
    const avgLifeYears = lifeCount > 0 ? (totalLifeDays / lifeCount / 365.25).toFixed(1) : '–';

    // ISOkod & Artikel ansvar (skrotade i vald statistikbas, används bl.a. i PDF/Excel-export)
    const isoMap = new Map();
    const ansvarMap = new Map();
    statsScrapped.forEach(r => {
      const iso = r.isokod || '–';
      const ans = r.artikelAnsvar || '–';
      isoMap.set(iso, (isoMap.get(iso) || 0) + 1);
      ansvarMap.set(ans, (ansvarMap.get(ans) || 0) + 1);
    });
    const topIso = Array.from(isoMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const topAnsvar = Array.from(ansvarMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);

    return {
      allTotal,
      total,
      statsBaseCount: statsBase.length,
      scrappedCount: statsScrapped.length,
      scrappedPct: total ? ((statsScrapped.length / total) * 100).toFixed(1) : '0.0',
      activeCount,
      activePct: total ? ((activeCount / total) * 100).toFixed(1) : '0.0',
      scrappedThisYear,
      scrappedRestvarde,
      scrappedAnskaffning,
      deviations,
      inStockCount,
      rentedOutCount,
      lager81ExactCount,
      lager81MismatchCount,
      lager81MissingInCrystalCount,
      lager97ExactCount,
      lager97MismatchCount,
      lager97MissingInCrystalCount,
      bySkrotningskod,
      byMonth,
      topArticles,
      allArticlesSummary,
      avgLifeYears,
      topIso,
      topAnsvar
    };
  }

  // ==================== EXCEL IMPORT & EXPORT ====================
  async function handleFileImport(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      window.showToast?.('Excel-biblioteket (XLSX) är inte laddat.', true);
      return;
    }
    state.loading = true;
    render();
    try {
      const buffer = await file.arrayBuffer();
      const wb = window.XLSX.read(buffer, { type: 'array', cellDates: true, codepage: 65001 });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
      const records = parseCrystalWorkbookRows(rows);

      const dataset = {
        fileName: file.name,
        importedAt: new Date().toISOString(),
        records
      };
      state.fileName = dataset.fileName;
      state.importedAt = dataset.importedAt;
      state.records = dataset.records;
      state.page = 1;
      state.loading = false;

      await saveDatasetToIdb(dataset);
      syncDatasetToSupabase(dataset);
      window.showToast?.(`Läste in ${records.length.toLocaleString('sv-SE')} individer från "${file.name}"`);
      render();
    } catch (err) {
      state.loading = false;
      window.showToast?.(err?.message || 'Kunde inte läsa in Excel-filen.', true);
      render();
    }
  }

  async function clearDataset() {
    if (!confirm('Vill du rensa all inläst data i Individinfo från Crystal? (Påverkar inte Evondos Licens)')) return;
    state.fileName = '';
    state.importedAt = '';
    state.records = [];
    state.kpiFilter = 'ALL';
    state.page = 1;
    await clearDatasetInIdb();
    await syncDatasetToSupabase({ fileName: '', importedAt: new Date().toISOString(), records: [] });
    render();
    window.showToast?.('Crystal-data rensad.');
  }

  function buildExecutiveSummaryText(stats, activeArtikel) {
    const tot = stats.total.toLocaleString('sv-SE');
    const scr = stats.scrappedCount.toLocaleString('sv-SE');
    const act = stats.activeCount.toLocaleString('sv-SE');
    const yr = new Date().getFullYear();
    const yrScr = stats.scrappedThisYear.toLocaleString('sv-SE');
    const rest = fmtKr(stats.scrappedRestvarde);
    const hist = fmtKr(stats.scrappedAnskaffning);
    let artNote = '';
    if (activeArtikel && activeArtikel !== 'ALL') {
      artNote = activeArtikel.includes(',') || activeArtikel.includes('valda')
        ? ` (filtrerad vy för ${activeArtikel})`
        : ` (filtrerad vy för artikel ${activeArtikel})`;
    }
    return `Totalt ${tot} enheter${artNote}, varav ${scr} skrotade (${stats.scrappedPct} %) och ${act} ej skrotade (${stats.activePct} %). Under ${yr} har ${yrScr} enheter skrotats. Totalt kvarvarande restvärde på skrotade enheter är ${rest} (historiskt anskaffningsvärde: ${hist}).`;
  }

  function ensureReportPrintStyles() {
    if (document.getElementById('ci-report-print-style')) return;
    const style = document.createElement('style');
    style.id = 'ci-report-print-style';
    style.textContent = `
      #ci-report-modal {
        position: fixed;
        inset: 0;
        z-index: 9999;
        background: rgba(2, 6, 23, 0.88);
        backdrop-filter: blur(4px);
        display: flex;
        flex-direction: column;
        font-family: 'Segoe UI', Inter, system-ui, sans-serif;
      }
      #ci-report-modal .ci-rm-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 20px;
        background: #0f172a;
        border-bottom: 1px solid #1e293b;
        color: #f8fafc;
        flex-shrink: 0;
      }
      #ci-report-modal .ci-rm-body {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: 340px 1fr;
      }
      #ci-report-modal .ci-rm-sidebar {
        background: #111827;
        border-right: 1px solid #1e293b;
        padding: 16px;
        overflow-y: auto;
        color: #e2e8f0;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      #ci-report-modal .ci-rm-preview-wrap {
        background: #1e293b;
        padding: 24px;
        overflow-y: auto;
        display: flex;
        justify-content: center;
        align-items: flex-start;
      }
      #ci-report-preview-sheet {
        width: 100%;
        max-width: 1060px;
        background: #ffffff;
        color: #0f172a;
        border-radius: 12px;
        padding: 26px 30px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      #ci-report-preview-sheet .cr-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2px solid #e2e8f0;
        padding-bottom: 12px;
        margin-bottom: 14px;
        gap: 16px;
      }
      #ci-report-preview-sheet .cr-header h1 {
        margin: 0;
        font-size: 20px;
        font-weight: 800;
        color: #0f172a;
      }
      #ci-report-preview-sheet .cr-meta {
        font-size: 11px;
        color: #64748b;
        text-align: right;
        flex-shrink: 0;
      }
      #ci-report-preview-sheet .cr-note {
        background: #fffbeb;
        border-left: 4px solid #f59e0b;
        padding: 9px 13px;
        border-radius: 8px;
        font-size: 12px;
        line-height: 1.45;
        color: #78350f;
        margin-bottom: 12px;
        white-space: pre-wrap;
      }
      #ci-report-preview-sheet .cr-summary {
        background: #f8fafc;
        border-left: 4px solid #0284c7;
        padding: 10px 14px;
        border-radius: 8px;
        font-size: 12.5px;
        line-height: 1.5;
        color: #1e293b;
        margin-bottom: 14px;
      }
      #ci-report-preview-sheet .cr-kpis {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
        margin-bottom: 14px;
      }
      #ci-report-preview-sheet .cr-kpi {
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 10px 12px;
        background: #ffffff;
      }
      #ci-report-preview-sheet .cr-kpi .lbl {
        font-size: 10.5px;
        font-weight: 700;
        color: #64748b;
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
      #ci-report-preview-sheet .cr-kpi .val {
        font-size: 19px;
        font-weight: 800;
        margin-top: 4px;
        color: #0f172a;
        font-variant-numeric: tabular-nums;
      }
      #ci-report-preview-sheet .cr-kpi .sub {
        font-size: 11px;
        color: #64748b;
        margin-top: 2px;
      }
      #ci-report-preview-sheet .cr-kpi.warn .val { color: #b91c1c; }
      #ci-report-preview-sheet .cr-kpi.ok .val { color: #047857; }
      #ci-report-preview-sheet .cr-kpi.amber .val { color: #b45309; }
      #ci-report-preview-sheet .cr-grid2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
        margin-bottom: 14px;
      }
      #ci-report-preview-sheet .cr-grid1 {
        display: grid;
        grid-template-columns: 1fr;
        gap: 14px;
        margin-bottom: 14px;
      }
      #ci-report-preview-sheet .cr-card {
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 12px 14px;
        background: #ffffff;
        break-inside: avoid;
      }
      #ci-report-preview-sheet .cr-card h2 {
        margin: 0 0 10px;
        font-size: 13px;
        font-weight: 800;
        color: #0f172a;
        border-bottom: 1px solid #f1f5f9;
        padding-bottom: 6px;
      }
      #ci-report-preview-sheet .cr-bar-row { margin-bottom: 7px; }
      #ci-report-preview-sheet .cr-bar-head {
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        margin-bottom: 3px;
        gap: 8px;
      }
      #ci-report-preview-sheet .cr-bar-track {
        height: 7px;
        background: #e2e8f0;
        border-radius: 999px;
        overflow: hidden;
      }
      #ci-report-preview-sheet .cr-bar-fill {
        height: 100%;
        background: #d97706;
        border-radius: 999px;
      }
      #ci-report-preview-sheet .cr-bar-fill.ok { background: #10b981; }
      #ci-report-preview-sheet .cr-chart-svg { width: 100%; height: auto; display: block; }
      #ci-report-preview-sheet table {
        width: 100%;
        border-collapse: collapse;
        font-size: 11px;
      }
      #ci-report-preview-sheet th,
      #ci-report-preview-sheet td {
        padding: 5px 6px;
        border-bottom: 1px solid #e2e8f0;
        text-align: left;
      }
      #ci-report-preview-sheet th {
        font-weight: 700;
        color: #475569;
        background: #f8fafc;
      }
      #ci-report-preview-sheet td.num,
      #ci-report-preview-sheet th.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      #ci-report-preview-sheet .cr-empty {
        font-size: 11px;
        color: #64748b;
        padding: 12px 0;
      }
      #ci-report-preview-sheet .cr-footer {
        font-size: 10px;
        color: #94a3b8;
        text-align: right;
        margin-top: 8px;
      }
      @media (max-width: 960px) {
        #ci-report-modal .ci-rm-body {
          grid-template-columns: 1fr;
          grid-template-rows: auto 1fr;
        }
        #ci-report-modal .ci-rm-sidebar {
          max-height: 42vh;
          border-right: 0;
          border-bottom: 1px solid #1e293b;
        }
      }
      @media print {
        @page { size: A4 landscape; margin: 10mm; }
        html, body {
          background: #ffffff !important;
          margin: 0 !important;
          padding: 0 !important;
          height: auto !important;
          overflow: visible !important;
        }
        body > *:not(#ci-report-modal) {
          display: none !important;
        }
        #ci-report-modal {
          position: static !important;
          inset: auto !important;
          width: 100% !important;
          height: auto !important;
          background: #ffffff !important;
          backdrop-filter: none !important;
          padding: 0 !important;
          margin: 0 !important;
          overflow: visible !important;
          display: block !important;
        }
        #ci-report-modal .ci-rm-topbar,
        #ci-report-modal .ci-rm-sidebar {
          display: none !important;
        }
        #ci-report-modal .ci-rm-body {
          display: block !important;
          height: auto !important;
          overflow: visible !important;
          padding: 0 !important;
          background: #ffffff !important;
        }
        #ci-report-modal .ci-rm-preview-wrap {
          padding: 0 !important;
          margin: 0 !important;
          overflow: visible !important;
          background: #ffffff !important;
          display: block !important;
        }
        #ci-report-preview-sheet {
          box-shadow: none !important;
          border-radius: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
          width: 100% !important;
          max-width: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function openPresentationReport() {
    const allEnriched = getEnrichedRecords();
    if (!allEnriched.length) {
      window.showToast?.('Ingen data att skapa rapport från.', true);
      return;
    }

    ensureReportPrintStyles();
    const existing = document.getElementById('ci-report-modal');
    if (existing) existing.remove();

    const distinctArticlesMap = new Map();
    allEnriched.forEach(r => {
      const k = r.artikel || '–';
      if (!distinctArticlesMap.has(k)) distinctArticlesMap.set(k, r.benamning || '');
    });
    const distinctArticles = Array.from(distinctArticlesMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'sv'));

    const cfg = {
      title: 'Individinfo från Crystal – Sammanfattning',
      comment: '',
      selectedArticles: new Set(Array.isArray(state.filters.selectedArticles) ? state.filters.selectedArticles : []),
      articleSearch: '',
      dateFrom: '',
      dateTo: '',
      showSummary: true,
      showKpis: true,
      showMonthChart: true,
      showKodChart: true,
      showTopArticles: true,
      topCount: 10,
      showIso: true,
      showAnsvar: true
    };

    const modal = document.createElement('div');
    modal.id = 'ci-report-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Presentationsrapport – Urval och förhandsvisning');

    modal.innerHTML = `
      <div class="ci-rm-topbar">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:15px;font-weight:800;">Presentationsrapport (PDF / Utskrift)</span>
          <span style="font-size:12px;color:#94a3b8;">Välj innehåll till vänster och se live-förhandsvisning till höger</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" id="ci-rm-print-top" style="background:#10b981;color:#052e16;border:0;border-radius:8px;padding:8px 14px;font-weight:700;font-size:12px;cursor:pointer;">Spara som PDF / Skriv ut</button>
          <button type="button" id="ci-rm-close-top" style="background:#334155;color:#f8fafc;border:0;border-radius:8px;padding:8px 14px;font-weight:700;font-size:12px;cursor:pointer;">Stäng</button>
        </div>
      </div>
      <div class="ci-rm-body">
        <aside class="ci-rm-sidebar">
          <div>
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#94a3b8;margin-bottom:6px;">Rubrik &amp; kommentar</div>
            <label style="display:block;font-size:12px;margin-bottom:8px;">
              <span style="display:block;color:#cbd5e1;margin-bottom:4px;">Rapportrubrik</span>
              <input id="ci-rm-title" type="text" value="${esc(cfg.title)}" style="width:100%;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:7px 10px;color:#f8fafc;font-size:12px;" />
            </label>
            <label style="display:block;font-size:12px;">
              <span style="display:block;color:#cbd5e1;margin-bottom:4px;">Kommentar / notering högst upp (valfritt)</span>
              <textarea id="ci-rm-comment" rows="2" placeholder="T.ex. Underlag inför driftmöte..." style="width:100%;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:7px 10px;color:#f8fafc;font-size:12px;resize:vertical;"></textarea>
            </label>
          </div>

          <div style="border-top:1px solid #1e293b;padding-top:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
              <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#94a3b8;">Artikelurval</span>
              <span id="ci-rm-art-count" style="font-size:11px;font-weight:700;color:#38bdf8;">Alla artiklar</span>
            </div>
            <input id="ci-rm-art-search" type="search" placeholder="Sök artikelnr eller benämning..." style="width:100%;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:6px 9px;color:#f8fafc;font-size:11.5px;margin-bottom:6px;" />
            <div style="display:flex;gap:6px;margin-bottom:6px;">
              <button type="button" id="ci-rm-art-all" style="flex:1;background:#1e293b;border:1px solid #334155;border-radius:6px;padding:4px 8px;color:#e2e8f0;font-size:11px;font-weight:600;cursor:pointer;">Välj alla</button>
              <button type="button" id="ci-rm-art-none" style="flex:1;background:#1e293b;border:1px solid #334155;border-radius:6px;padding:4px 8px;color:#e2e8f0;font-size:11px;font-weight:600;cursor:pointer;">Rensa alla</button>
            </div>
            <div id="ci-rm-art-list" style="max-height:165px;overflow-y:auto;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:4px 6px;margin-bottom:10px;display:flex;flex-direction:column;gap:2px;"></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
              <label>
                <span style="display:block;color:#cbd5e1;margin-bottom:3px;font-size:11px;">Skrotad från</span>
                <input id="ci-rm-date-from" type="date" style="width:100%;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:6px 7px;color:#f8fafc;font-size:11.5px;" />
              </label>
              <label>
                <span style="display:block;color:#cbd5e1;margin-bottom:3px;font-size:11px;">Skrotad till</span>
                <input id="ci-rm-date-to" type="date" style="width:100%;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:6px 7px;color:#f8fafc;font-size:11.5px;" />
              </label>
            </div>
            <button type="button" id="ci-rm-clear-dates" style="margin-top:6px;background:transparent;border:0;color:#38bdf8;font-size:11px;cursor:pointer;padding:0;">Rensa datumfilter</button>
          </div>

          <div style="border-top:1px solid #1e293b;padding-top:12px;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#94a3b8;margin-bottom:8px;">Innehåll i rapporten</div>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:12.5px;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="ci-rm-cb-summary" checked />
                <span>Sammanfattning i text (svenska)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="ci-rm-cb-kpis" checked />
                <span>KPI-kort (6 nyckeltal)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="ci-rm-cb-month" checked />
                <span>Diagram: Skrotning över tid (18 mån)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="ci-rm-cb-kod" checked />
                <span>Diagram: Fördelning per skrotningskod</span>
              </label>
              <div>
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                  <input type="checkbox" id="ci-rm-cb-topart" checked />
                  <span>Mest skrotade artiklar &amp; snittålder</span>
                </label>
                <div style="margin:5px 0 0 22px;display:flex;gap:12px;font-size:11.5px;color:#cbd5e1;">
                  <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                    <input type="radio" name="ci-rm-topn" value="5" /> Topp 5
                  </label>
                  <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                    <input type="radio" name="ci-rm-topn" value="10" checked /> Topp 10
                  </label>
                </div>
              </div>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="ci-rm-cb-iso" checked />
                <span>Fördelning per ISOkod</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="ci-rm-cb-ansvar" checked />
                <span>Fördelning per Artikel ansvar</span>
              </label>
            </div>
          </div>

          <div style="margin-top:auto;padding-top:12px;border-top:1px solid #1e293b;display:flex;flex-direction:column;gap:8px;">
            <button type="button" id="ci-rm-print-bottom" style="width:100%;background:#10b981;color:#052e16;border:0;border-radius:8px;padding:10px 14px;font-weight:800;font-size:13px;cursor:pointer;">Spara som PDF / Skriv ut</button>
          </div>
        </aside>

        <div class="ci-rm-preview-wrap">
          <div id="ci-report-preview-sheet"></div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const getVisibleArticleEntries = () => {
      const q = cfg.articleSearch.trim().toLowerCase();
      if (!q) return distinctArticles;
      return distinctArticles.filter(([art, ben]) =>
        art.toLowerCase().includes(q) || (ben && ben.toLowerCase().includes(q))
      );
    };

    const updateArticleCountBadge = () => {
      const badge = modal.querySelector('#ci-rm-art-count');
      if (!badge) return;
      const selCount = cfg.selectedArticles.size;
      if (selCount === 0 || selCount === distinctArticles.length) {
        badge.textContent = 'Alla artiklar';
      } else if (selCount === 1) {
        badge.textContent = '1 artikel vald';
      } else {
        badge.textContent = `${selCount} artiklar valda`;
      }
    };

    const renderArticleList = () => {
      const listEl = modal.querySelector('#ci-rm-art-list');
      if (!listEl) return;
      const entries = getVisibleArticleEntries();
      if (!entries.length) {
        listEl.innerHTML = '<div style="font-size:11px;color:#64748b;padding:8px 4px;text-align:center;">Inga artiklar matchar sökningen.</div>';
        updateArticleCountBadge();
        return;
      }
      listEl.innerHTML = entries.map(([art, ben]) => {
        const checked = cfg.selectedArticles.has(art) ? 'checked' : '';
        const text = ben ? `${art} – ${ben}` : art;
        return `
          <label style="display:flex;align-items:center;gap:7px;padding:4px;border-radius:5px;cursor:pointer;font-size:11.5px;color:#e2e8f0;" title="${esc(text)}">
            <input type="checkbox" class="ci-rm-art-cb" value="${esc(art)}" ${checked} style="flex-shrink:0;" />
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><strong>${esc(art)}</strong>${ben ? ' – ' + esc(ben) : ''}</span>
          </label>
        `;
      }).join('');
      listEl.querySelectorAll('.ci-rm-art-cb').forEach(cb => {
        cb.onchange = e => {
          const val = e.target.value;
          if (e.target.checked) cfg.selectedArticles.add(val);
          else cfg.selectedArticles.delete(val);
          updateArticleCountBadge();
          renderPreview();
        };
      });
      updateArticleCountBadge();
    };

    const getSelectionSummaryLabel = () => {
      const selCount = cfg.selectedArticles.size;
      if (selCount === 0 || selCount === distinctArticles.length) return 'ALL';
      const arr = Array.from(cfg.selectedArticles).sort((a, b) => a.localeCompare(b, 'sv'));
      if (arr.length === 1) return arr[0];
      const joined = arr.join(', ');
      if (arr.length <= 4 && joined.length <= 45) return `artiklarna ${joined}`;
      return `${arr.length} valda artiklar`;
    };

    const getModalRecords = () => {
      const selCount = cfg.selectedArticles.size;
      const isAll = selCount === 0 || selCount === distinctArticles.length;
      let base = isAll
        ? allEnriched
        : allEnriched.filter(r => cfg.selectedArticles.has(r.artikel || '–'));
      const activeArtLabel = getSelectionSummaryLabel();
      if (cfg.dateFrom || cfg.dateTo) {
        base = base.filter(r => {
          if (!r.skrotningsdatum) return false;
          if (cfg.dateFrom && r.skrotningsdatum < cfg.dateFrom) return false;
          if (cfg.dateTo && r.skrotningsdatum > cfg.dateTo) return false;
          return true;
        });
      }
      return { records: base, activeArtLabel };
    };

    const renderPreview = () => {
      const sheet = modal.querySelector('#ci-report-preview-sheet');
      if (!sheet) return;
      const { records, activeArtLabel } = getModalRecords();
      const stats = computeStats(records, 'ALL');
      const todayStr = new Date().toLocaleDateString('sv-SE');
      const summaryText = buildExecutiveSummaryText(stats, activeArtLabel);
      const maxKod = Math.max(1, ...stats.bySkrotningskod.map(k => k.count || 0));
      const maxMonth = Math.max(1, ...stats.byMonth.map(m => m.count || 0));
      const baseTotal = Math.max(1, stats.statsBaseCount || stats.total);

      const scopeSubtitleParts = [];
      if (activeArtLabel === 'ALL') scopeSubtitleParts.push('Alla artiklar');
      else if (!activeArtLabel.includes(',') && !activeArtLabel.includes('valda')) scopeSubtitleParts.push(`Artikel ${activeArtLabel}`);
      else if (activeArtLabel.startsWith('artiklarna ')) scopeSubtitleParts.push(`Artiklar: ${activeArtLabel.slice(11)}`);
      else scopeSubtitleParts.push(activeArtLabel);
      if (cfg.dateFrom || cfg.dateTo) {
        scopeSubtitleParts.push(`Skrotad ${cfg.dateFrom || '…'} – ${cfg.dateTo || '…'}`);
      }

      const monthSvg = (() => {
        const items = stats.byMonth.slice(-18);
        if (!items.length) return '<div class="cr-empty">Inga skrotningsdatum i urvalet.</div>';
        const w = 540;
        const h = 195;
        const padL = 26;
        const padB = 34;
        const padT = 22;
        const chartH = h - padT - padB;
        const slotW = (w - padL - 10) / items.length;
        const barW = Math.min(24, Math.max(9, slotW * 0.62));
        const bars = items.map((m, idx) => {
          const bh = Math.max(4, Math.round((m.count / maxMonth) * chartH));
          const x = padL + idx * slotW + (slotW - barW) / 2;
          const y = padT + chartH - bh;
          return `
            <g>
              <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh}" rx="3" fill="#0284c7" />
              <text x="${(x + barW / 2).toFixed(1)}" y="${y - 5}" text-anchor="middle" font-size="${items.length > 14 ? 8.5 : 10}" font-weight="700" fill="#0f172a">${m.count}</text>
              <text x="${(x + barW / 2).toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="${items.length > 14 ? 7.5 : 8.5}" fill="#475569">${esc(m.ym.slice(2))}</text>
            </g>
          `;
        }).join('');
        return `<svg viewBox="0 0 ${w} ${h}" class="cr-chart-svg"><line x1="${padL}" y1="${padT + chartH}" x2="${w - 8}" y2="${padT + chartH}" stroke="#cbd5e1" stroke-width="1" />${bars}</svg>`;
      })();

      const chartsHtml = (cfg.showMonthChart || cfg.showKodChart) ? `
        <div class="${cfg.showMonthChart && cfg.showKodChart ? 'cr-grid2' : 'cr-grid1'}">
          ${cfg.showMonthChart ? `
            <div class="cr-card">
              <h2>Skrotning över tid (senaste 18 månaderna)</h2>
              ${monthSvg}
            </div>
          ` : ''}
          ${cfg.showKodChart ? `
            <div class="cr-card">
              <h2>Fördelning per skrotningskod</h2>
              ${stats.bySkrotningskod.slice(0, 8).map(row => {
                const pctW = Math.max(2, Math.round((row.count / maxKod) * 100));
                const pctShare = ((row.count / baseTotal) * 100).toFixed(1);
                return `
                  <div class="cr-bar-row">
                    <div class="cr-bar-head">
                      <span style="font-weight:600;">${esc(row.kod)}</span>
                      <span style="color:#475569;">${row.count} st (${pctShare} %) · Rest: ${fmtKr(row.restvarde)}</span>
                    </div>
                    <div class="cr-bar-track"><div class="cr-bar-fill ${row.kod === EJ_SKROTAD ? 'ok' : ''}" style="width:${pctW}%"></div></div>
                  </div>
                `;
              }).join('') || '<div class="cr-empty">Ingen data i urvalet.</div>'}
            </div>
          ` : ''}
        </div>
      ` : '';

      const topArtSlice = stats.topArticles.slice(0, cfg.topCount);
      const showRightCard = cfg.showIso || cfg.showAnsvar;
      const bottomGridClass = (cfg.showTopArticles && showRightCard) ? 'cr-grid2' : 'cr-grid1';

      const tablesHtml = (cfg.showTopArticles || showRightCard) ? `
        <div class="${bottomGridClass}">
          ${cfg.showTopArticles ? `
            <div class="cr-card">
              <h2>Topp ${cfg.topCount} mest skrotade artiklar &amp; snittålder (Snitt: ${esc(stats.avgLifeYears)} år)</h2>
              ${topArtSlice.length ? `
                <table>
                  <thead><tr><th>Artikel</th><th>Benämning</th><th class="num">Antal</th><th class="num">Snittålder</th></tr></thead>
                  <tbody>
                    ${topArtSlice.map(a => {
                      const avg = a.lifeDaysN > 0 ? (a.lifeDaysSum / a.lifeDaysN / 365.25).toFixed(1) + ' år' : '–';
                      return `<tr><td style="font-weight:700;">${esc(a.artikel)}</td><td>${esc(a.benamning)}</td><td class="num">${a.count}</td><td class="num">${avg}</td></tr>`;
                    }).join('')}
                  </tbody>
                </table>
              ` : '<div class="cr-empty">Inga skrotade artiklar i urvalet.</div>'}
            </div>
          ` : ''}
          ${showRightCard ? `
            <div class="cr-card">
              <h2>${cfg.showIso && cfg.showAnsvar ? 'Skrot per ISOkod &amp; Artikel ansvar' : (cfg.showIso ? 'Skrot per ISOkod' : 'Skrot per Artikel ansvar')}</h2>
              <div style="display:grid;grid-template-columns:${cfg.showIso && cfg.showAnsvar ? '1fr 1fr' : '1fr'};gap:12px;">
                ${cfg.showIso ? `
                  <table>
                    <thead><tr><th>ISOkod</th><th class="num">Antal</th></tr></thead>
                    <tbody>${stats.topIso.slice(0, 8).map(([k, cnt]) => `<tr><td>${esc(k)}</td><td class="num">${cnt}</td></tr>`).join('') || '<tr><td colspan="2">–</td></tr>'}</tbody>
                  </table>
                ` : ''}
                ${cfg.showAnsvar ? `
                  <table>
                    <thead><tr><th>Artikel ansvar</th><th class="num">Antal</th></tr></thead>
                    <tbody>${stats.topAnsvar.slice(0, 8).map(([k, cnt]) => `<tr><td>${esc(k)}</td><td class="num">${cnt}</td></tr>`).join('') || '<tr><td colspan="2">–</td></tr>'}</tbody>
                  </table>
                ` : ''}
              </div>
            </div>
          ` : ''}
        </div>
      ` : '';

      sheet.innerHTML = `
        <div class="cr-header">
          <div>
            <h1>${esc(cfg.title.trim() || 'Individinfo från Crystal – Sammanfattning')}</h1>
            <div style="font-size:12px;color:#475569;margin-top:2px;">Översikt över bestånd, skrotning och restvärden · ${esc(scopeSubtitleParts.join(' · '))}</div>
          </div>
          <div class="cr-meta">
            <div><strong>Rapportdatum:</strong> ${esc(todayStr)}</div>
            <div><strong>Källa:</strong> ${esc(state.fileName || 'Crystal-import')}</div>
          </div>
        </div>

        ${cfg.comment.trim() ? `<div class="cr-note">${esc(cfg.comment.trim())}</div>` : ''}
        ${cfg.showSummary ? `<div class="cr-summary">${esc(summaryText)}</div>` : ''}

        ${cfg.showKpis ? `
          <div class="cr-kpis">
            <div class="cr-kpi"><div class="lbl">Totalt individer</div><div class="val">${stats.total.toLocaleString('sv-SE')} st</div><div class="sub">100 % av valt urval</div></div>
            <div class="cr-kpi amber"><div class="lbl">Skrotade</div><div class="val">${stats.scrappedCount.toLocaleString('sv-SE')} st</div><div class="sub">${stats.scrappedPct} % av totalt</div></div>
            <div class="cr-kpi ok"><div class="lbl">Ej skrotade</div><div class="val">${stats.activeCount.toLocaleString('sv-SE')} st</div><div class="sub">${stats.activePct} % aktiva enheter</div></div>
            <div class="cr-kpi"><div class="lbl">Skrotade i år (${new Date().getFullYear()})</div><div class="val">${stats.scrappedThisYear.toLocaleString('sv-SE')} st</div><div class="sub">Enligt Skrotningsdatum</div></div>
            <div class="cr-kpi warn"><div class="lbl">Restvärde (skrotade)</div><div class="val">${fmtKr(stats.scrappedRestvarde)}</div><div class="sub">Historiskt värde: ${fmtKr(stats.scrappedAnskaffning)}</div></div>
            <div class="cr-kpi ${stats.deviations > 0 ? 'warn' : ''}"><div class="lbl">Avvikelser</div><div class="val">${stats.deviations.toLocaleString('sv-SE')} st</div><div class="sub">Saknat datum/kod eller aktiv status</div></div>
          </div>
        ` : ''}

        ${chartsHtml}
        ${tablesHtml}

        ${!cfg.showSummary && !cfg.showKpis && !cfg.showMonthChart && !cfg.showKodChart && !cfg.showTopArticles && !cfg.showIso && !cfg.showAnsvar
          ? '<div class="cr-empty" style="text-align:center;padding:30px 0;">Kryssa i minst en del i panelen till vänster för att visa innehåll.</div>'
          : ''}

        <div class="cr-footer">Digitala Portalen · Genererad ${esc(todayStr)}</div>
      `;
    };

    const closeModal = () => {
      document.removeEventListener('keydown', onEsc);
      modal.remove();
    };
    const onEsc = e => {
      if (e.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onEsc);

    modal.querySelector('#ci-rm-close-top').onclick = closeModal;
    modal.querySelector('#ci-rm-print-top').onclick = () => window.print();
    modal.querySelector('#ci-rm-print-bottom').onclick = () => window.print();

    modal.querySelector('#ci-rm-title').oninput = e => { cfg.title = e.target.value; renderPreview(); };
    modal.querySelector('#ci-rm-comment').oninput = e => { cfg.comment = e.target.value; renderPreview(); };
    modal.querySelector('#ci-rm-art-search').oninput = e => {
      cfg.articleSearch = e.target.value;
      renderArticleList();
    };
    modal.querySelector('#ci-rm-art-all').onclick = () => {
      getVisibleArticleEntries().forEach(([art]) => cfg.selectedArticles.add(art));
      renderArticleList();
      renderPreview();
    };
    modal.querySelector('#ci-rm-art-none').onclick = () => {
      cfg.selectedArticles.clear();
      renderArticleList();
      renderPreview();
    };
    modal.querySelector('#ci-rm-date-from').onchange = e => { cfg.dateFrom = e.target.value; renderPreview(); };
    modal.querySelector('#ci-rm-date-to').onchange = e => { cfg.dateTo = e.target.value; renderPreview(); };
    modal.querySelector('#ci-rm-clear-dates').onclick = () => {
      cfg.dateFrom = '';
      cfg.dateTo = '';
      modal.querySelector('#ci-rm-date-from').value = '';
      modal.querySelector('#ci-rm-date-to').value = '';
      renderArticleList();
    renderPreview();
    };

    const bindCb = (id, key) => {
      modal.querySelector(id).onchange = e => { cfg[key] = Boolean(e.target.checked); renderPreview(); };
    };
    bindCb('#ci-rm-cb-summary', 'showSummary');
    bindCb('#ci-rm-cb-kpis', 'showKpis');
    bindCb('#ci-rm-cb-month', 'showMonthChart');
    bindCb('#ci-rm-cb-kod', 'showKodChart');
    bindCb('#ci-rm-cb-topart', 'showTopArticles');
    bindCb('#ci-rm-cb-iso', 'showIso');
    bindCb('#ci-rm-cb-ansvar', 'showAnsvar');

    modal.querySelectorAll('input[name="ci-rm-topn"]').forEach(radio => {
      radio.onchange = e => {
        cfg.topCount = parseInt(e.target.value, 10) || 10;
        renderArticleList();
    renderPreview();
      };
    });

    renderArticleList();
    renderPreview();
  }

  async function exportRecords(list, labelSuffix, exportOpts = {}) {
    const formatLagerCell = st => st === 'EXACT' ? 'Ja' : st === 'MISMATCH' ? 'Avvikelse' : 'Nej';
    const headers = [
      'Individ', 'Artikel', 'Artikel benämning', 'Serienr', 'ISOkod',
      'Anskaffningsdatum', 'Inköpspris', 'Anskaffningsvärde', 'Skrotningsdatum',
      'Avskrivningsregel', 'Avvikande avskrivningsregel', 'Individstatus',
      'Artikel status', 'Skrotningskod', 'Restvärde', 'Artikel ansvar',
      'Lager 81', 'Lager 97'
    ];
    const colWidths = [16, 12, 34, 16, 14, 16, 14, 18, 16, 18, 22, 24, 16, 26, 15, 18, 12, 12];
    const rawRows = list.map(r => [
      r.individ || '', r.artikel || '', r.benamning || '', r.serienr || '', r.isokod || '',
      r.anskaffningsdatum || '', r.inkopspris || 0, r.anskaffningsvarde || 0, r.skrotningsdatum || '',
      r.avskrivningsregel || '', r.avvikandeAvskrivningsregel || '', r.individstatus || '',
      r.artikelstatus || '', r.skrotningskod || EJ_SKROTAD, r.restvarde || 0, r.artikelAnsvar || '',
      formatLagerCell(r.lager81Status), formatLagerCell(r.lager97Status)
    ]);
    const dateStr = new Date().toISOString().slice(0, 10);
    const slug = String(exportOpts.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    const fileName = slug ? `crystal_export_${slug}_${dateStr}.xlsx` : `crystal_export_${dateStr}.xlsx`;
    const allTotalCount = Number(exportOpts.allTotal) || list.length;
    const stats = computeStats(list, exportOpts.selectedArticles || []);
    const baseTotal = Math.max(1, stats.total);
    const curYear = new Date().getFullYear();
    const l81NoteParts = ['Matchade mot Rekond → Lager 81'];
    if (stats.lager81MismatchCount > 0) l81NoteParts.push(`${stats.lager81MismatchCount} avvikelse`);
    if (stats.lager81MissingInCrystalCount > 0) l81NoteParts.push(`${stats.lager81MissingInCrystalCount} saknas i Crystal`);
    const l97NoteParts = ['Matchade mot Lager 97'];
    if (stats.lager97MismatchCount > 0) l97NoteParts.push(`${stats.lager97MismatchCount} avvikelse`);
    if (stats.lager97MissingInCrystalCount > 0) l97NoteParts.push(`${stats.lager97MissingInCrystalCount} saknas i Crystal`);
    const totalComment = allTotalCount > stats.total
      ? `Av ${allTotalCount.toLocaleString('sv-SE')} inlästa rader`
      : '100 % av inlästa rader';

    if (typeof window.ExcelJS !== 'undefined') {
      try {
        const wb = new window.ExcelJS.Workbook();
        wb.creator = 'Digitala Portalen';
        wb.created = new Date();

        // === FLIK 1: SAMMANFATTNING ===
        const wsSum = wb.addWorksheet('Sammanfattning');
        wsSum.views = [{ showGridLines: true }];

        const titleRow = wsSum.addRow([`Individinfo från Crystal – Sammanfattning (${labelSuffix})`]);
        titleRow.font = { bold: true, size: 15, color: { argb: 'FF0F172A' } };
        wsSum.mergeCells('A1:E1');
        const subRow = wsSum.addRow([`Fil: ${state.fileName || 'Crystal'} · Exporterad: ${dateStr} · Antal rader i urval: ${list.length.toLocaleString('sv-SE')}`]);
        subRow.font = { size: 10, color: { argb: 'FF475569' } };
        wsSum.mergeCells('A2:E2');
        wsSum.addRow([]);

        const styleSectionHeader = (row, argbFill) => {
          row.eachCell(cell => {
            cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argbFill } };
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
          });
          row.height = 22;
        };

        // KPI-ruta (alla 10 KPI-kort)
        styleSectionHeader(wsSum.addRow(['KPI-Översikt', 'Värde', 'Kommentar']), 'FF1E293B');
        const kpiRows = [
          ['Totalt individer', stats.total, totalComment],
          ['Skrotade', stats.scrappedCount, `${stats.scrappedPct} % av totalt`],
          ['Ej skrotade', stats.activeCount, `${stats.activePct} % aktiva`],
          [`Skrotade i år (${curYear})`, stats.scrappedThisYear, 'Enligt Skrotningsdatum'],
          ['Restvärde (skrotade)', stats.scrappedRestvarde, `Historiskt anskaffningsvärde: ${stats.scrappedAnskaffning.toLocaleString('sv-SE')} kr`],
          ['Historiskt anskaffningsvärde (skrotade)', stats.scrappedAnskaffning, 'Totalt anskaffningsvärde (kr)'],
          ['Avvikelser', stats.deviations, 'Saknat datum/kod eller aktiv status'],
          ['På lager', stats.inStockCount, 'Individen finns på lager'],
          ['Lager 81', stats.lager81ExactCount, l81NoteParts.join(' · ')],
          ['Lager 97', stats.lager97ExactCount, l97NoteParts.join(' · ')],
          ['Uthyrd', stats.rentedOutCount, 'Individstatus: Uthyrd']
        ];
        kpiRows.forEach((kr, idx) => {
          const r = wsSum.addRow(kr);
          if (idx === 4 || idx === 5) r.getCell(2).numFmt = '#,##0 "kr"';
          else r.getCell(2).numFmt = '#,##0';
          r.getCell(1).font = { bold: true };
        });
        wsSum.addRow([]);

        // Tabell: Skrotningskod
        styleSectionHeader(wsSum.addRow(['Skrotningskod', 'Antal', 'Andel %', 'Restvärde (kr)', 'Anskaffningsvärde (kr)']), 'FF0F766E');
        stats.bySkrotningskod.forEach(item => {
          const r = wsSum.addRow([
            item.kod,
            item.count,
            Number(((item.count / baseTotal) * 100).toFixed(1)),
            item.restvarde || 0,
            item.anskaffningsvarde || 0
          ]);
          r.getCell(2).numFmt = '#,##0';
          r.getCell(3).numFmt = '0.0"%"';
          r.getCell(4).numFmt = '#,##0 "kr"';
          r.getCell(5).numFmt = '#,##0 "kr"';
        });
        wsSum.addRow([]);

        // Tabell: Skrotning per månad
        styleSectionHeader(wsSum.addRow(['Skrotningsmånad', 'Antal skrotade', 'Restvärde (kr)', 'Anskaffningsvärde (kr)']), 'FF0369A1');
        stats.byMonth.forEach(m => {
          const r = wsSum.addRow([m.ym, m.count, m.restvarde || 0, m.anskaffningsvarde || 0]);
          r.getCell(2).numFmt = '#,##0';
          r.getCell(3).numFmt = '#,##0 "kr"';
          r.getCell(4).numFmt = '#,##0 "kr"';
        });
        wsSum.addRow([]);

        // Tabell: Topp 10 artiklar
        styleSectionHeader(wsSum.addRow(['Artikel (Topp 10 skrotade)', 'Benämning', 'Antal skrotade', 'Snittålder (år)']), 'FF4338CA');
        stats.topArticles.forEach(a => {
          const avg = a.lifeDaysN > 0 ? Number((a.lifeDaysSum / a.lifeDaysN / 365.25).toFixed(1)) : '';
          const r = wsSum.addRow([a.artikel, a.benamning, a.count, avg]);
          r.getCell(3).numFmt = '#,##0';
          if (avg !== '') r.getCell(4).numFmt = '0.0';
        });
        wsSum.addRow([]);

        // Tabell: ISOkod & Artikel ansvar
        styleSectionHeader(wsSum.addRow(['ISOkod', 'Antal skrotade']), 'FF334155');
        stats.topIso.forEach(([k, cnt]) => {
          const r = wsSum.addRow([k, cnt]);
          r.getCell(2).numFmt = '#,##0';
        });
        wsSum.addRow([]);

        styleSectionHeader(wsSum.addRow(['Artikel ansvar', 'Antal skrotade']), 'FF334155');
        stats.topAnsvar.forEach(([k, cnt]) => {
          const r = wsSum.addRow([k, cnt]);
          r.getCell(2).numFmt = '#,##0';
        });

        wsSum.columns = [{ width: 34 }, { width: 36 }, { width: 22 }, { width: 20 }, { width: 24 }];

        // === FLIK 2: RÅDATA ===
        const wsRaw = wb.addWorksheet('Rådata');
        wsRaw.views = [{ state: 'frozen', ySplit: 1 }];
        const rawHdr = wsRaw.addRow(headers);
        styleSectionHeader(rawHdr, 'FF1E293B');
        wsRaw.autoFilter = { from: 'A1', to: 'R1' };

        rawRows.forEach(rowVals => {
          const r = wsRaw.addRow(rowVals);
          r.getCell(7).numFmt = '#,##0 "kr"';
          r.getCell(8).numFmt = '#,##0 "kr"';
          r.getCell(15).numFmt = '#,##0 "kr"';
        });
        wsRaw.columns = colWidths.map(w => ({ width: w }));

        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        window.showToast?.(`Exporterade "${fileName}" med flikarna Sammanfattning & Rådata.`);
        return;
      } catch (err) {
        window.showToast?.('ExcelJS-fel, använder reservexport: ' + (err?.message || ''), true);
      }
    }

    if (typeof window.XLSX === 'undefined') return;
    const sumRows = [
      ['KPI', 'Värde', 'Kommentar'],
      ['Totalt individer', stats.total, totalComment],
      ['Skrotade', stats.scrappedCount, `${stats.scrappedPct} % av totalt`],
      ['Ej skrotade', stats.activeCount, `${stats.activePct} % aktiva`],
      [`Skrotade i år (${curYear})`, stats.scrappedThisYear, 'Enligt Skrotningsdatum'],
      ['Restvärde (skrotade)', stats.scrappedRestvarde, `Historiskt värde: ${stats.scrappedAnskaffning.toLocaleString('sv-SE')} kr`],
      ['Historiskt anskaffningsvärde (skrotade)', stats.scrappedAnskaffning, 'Totalt anskaffningsvärde (kr)'],
      ['Avvikelser', stats.deviations, 'Saknat datum/kod eller aktiv status'],
      ['På lager', stats.inStockCount, 'Individen finns på lager'],
      ['Lager 81', stats.lager81ExactCount, l81NoteParts.join(' · ')],
      ['Lager 97', stats.lager97ExactCount, l97NoteParts.join(' · ')],
      ['Uthyrd', stats.rentedOutCount, 'Individstatus: Uthyrd']
    ];
    const sheets = [
      { name: 'Sammanfattning', headers: sumRows[0], rows: sumRows.slice(1), colWidths: [34, 20, 40] },
      { name: 'Rådata', headers, rows: rawRows, colWidths }
    ];
    const wb = window.XLSX.utils.book_new();
    sheets.forEach(s => {
      const ws = window.XLSX.utils.aoa_to_sheet([s.headers, ...s.rows]);
      ws['!cols'] = s.colWidths.map(w => ({ wch: w }));
      window.XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
    });
    window.XLSX.writeFile(wb, fileName);
  }

  // ==================== RENDERING ====================
  function getActiveFilterChips() {
    const chips = [];
    const kpiLabels = {
      SCRAPPED: 'Kort: Skrotade',
      ACTIVE: 'Kort: Ej skrotade',
      SCRAPPED_THIS_YEAR: `Kort: Skrotade i år (${new Date().getFullYear()})`,
      RESIDUAL_SCRAPPED: 'Kort: Restvärde (skrotade)',
      DEVIATIONS: 'Kort: Avvikelser',
      LAGER81: 'Kort: Lager 81',
      LAGER97: 'Kort: Lager 97'
    };
    if (state.kpiFilter !== 'ALL' && kpiLabels[state.kpiFilter]) {
      chips.push({ key: 'kpi', label: kpiLabels[state.kpiFilter] });
    }
    const f = state.filters;
    if (f.skrotningskod !== 'ALL') chips.push({ key: 'skrotningskod', label: `Skrotningskod: ${f.skrotningskod}` });
    if (f.skrotPeriod !== 'ALL') {
      const disp = f.skrotPeriod.length === 7 ? f.skrotPeriod.slice(2) : f.skrotPeriod;
      chips.push({ key: 'skrotPeriod', label: `Månad/År: ${disp}` });
    }
    if (Array.isArray(f.selectedArticles) && f.selectedArticles.length > 0) {
      f.selectedArticles.forEach(art => {
        chips.push({ key: `artikel:${art}`, label: `Artikel: ${art}` });
      });
    }
    if (f.isokod !== 'ALL') chips.push({ key: 'isokod', label: `ISOkod: ${f.isokod}` });
    if (f.artikelAnsvar !== 'ALL') chips.push({ key: 'artikelAnsvar', label: `Artikel ansvar: ${f.artikelAnsvar}` });
    if (f.individstatus !== 'ALL') chips.push({ key: 'individstatus', label: `Individstatus: ${f.individstatus}` });
    if (f.artikelstatus !== 'ALL') chips.push({ key: 'artikelstatus', label: `Artikel status: ${f.artikelstatus}` });
    if (f.hideByteAvArtnr) chips.push({ key: 'hideByteAvArtnr', label: 'Dölj Byte av artikelnummer' });
    if (f.search.trim()) chips.push({ key: 'search', label: `Sök: "${f.search.trim()}"` });
    return chips;
  }

  function renderStatsBlock(stats) {
    const metric = state.statsMetric;
    const maxVal = Math.max(1, ...stats.bySkrotningskod.map(k => k[metric] || 0));
    const maxMonth = Math.max(1, ...stats.byMonth.map(m => m.count || 0));
    const baseTotal = Math.max(1, stats.statsBaseCount || stats.total);
    const selectedArr = Array.isArray(state.filters.selectedArticles) ? state.filters.selectedArticles : [];
    const selectedSet = new Set(selectedArr);
    const artSearchQ = (state.articleSearch || '').trim().toLowerCase();
    const visibleArticles = artSearchQ
      ? (stats.allArticlesSummary || []).filter(a =>
          a.artikel.toLowerCase().includes(artSearchQ) ||
          (a.benamning && a.benamning.toLowerCase().includes(artSearchQ))
        )
      : (stats.allArticlesSummary || []);

    return `
      <div class="rounded-2xl bg-[#151519] border border-[#27272c] overflow-hidden">
        <div class="px-4 py-3 bg-[#111114] border-b border-[#27272c] flex flex-wrap items-center justify-between gap-2">
          <button id="ci-toggle-stats" type="button" class="flex items-center gap-2 text-sm font-bold text-zinc-100 cursor-pointer">
            <i class="fa-solid ${state.statsOpen ? 'fa-chevron-down' : 'fa-chevron-right'} text-xs text-zinc-400"></i>
            <span>Statistik &amp; Analys</span>
            <span class="text-xs font-normal text-zinc-400">(Snittålder skrotade: <strong class="font-mono text-zinc-200">${esc(stats.avgLifeYears)} år</strong>)</span>
            ${selectedArr.length > 0 ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-400/40">${selectedArr.length === 1 ? 'Artikel: ' + esc(selectedArr[0]) : selectedArr.length + ' artiklar valda'}</span>` : ''}
          </button>
          ${state.statsOpen ? `
            <div class="flex flex-wrap items-center gap-2">
              <div class="inline-flex items-center gap-1 p-1 rounded-xl bg-[#070708] border border-[#27272c]">
                <button type="button" class="ci-stats-metric px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${metric === 'count' ? 'bg-[#1f1f24] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}" data-metric="count">Antal</button>
                <button type="button" class="ci-stats-metric px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${metric === 'restvarde' ? 'bg-[#1f1f24] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}" data-metric="restvarde">Restvärde</button>
                <button type="button" class="ci-stats-metric px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${metric === 'anskaffningsvarde' ? 'bg-[#1f1f24] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}" data-metric="anskaffningsvarde">Anskaffningsvärde</button>
              </div>
            </div>
          ` : ''}
        </div>

        ${state.statsOpen ? `
          <div class="p-4 grid grid-cols-1 xl:grid-cols-2 gap-4">
            <!-- 1. Fördelning per skrotningskod -->
            <div class="p-3.5 rounded-xl bg-[#111114] border border-[#27272c] space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-zinc-200">Fördelning per skrotningskod</span>
                <span class="text-[11px] text-zinc-500">Klicka för att filtrera / klicka igen för att rensa</span>
              </div>
              <div class="space-y-1.5 max-h-64 overflow-y-auto custom-scrollbar pr-1">
                ${stats.bySkrotningskod.map(row => {
                  const val = row[metric] || 0;
                  const pctBar = Math.max(2, Math.round((val / maxVal) * 100));
                  const pctShare = stats.statsBaseCount ? ((row.count / baseTotal) * 100).toFixed(1) : '0.0';
                  const active = state.filters.skrotningskod === row.kod;
                  const activeBorder = row.kod === EJ_SKROTAD
                    ? 'bg-emerald-500/10 border-emerald-400 ring-1 ring-emerald-400/50'
                    : 'bg-amber-500/10 border-amber-400 ring-1 ring-amber-400/50';
                  return `
                    <button type="button" class="ci-kod-bar w-full text-left p-2 rounded-lg border cursor-pointer transition ${active ? activeBorder : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24] hover:border-zinc-500'}" data-kod="${esc(row.kod)}" title="Klicka för att ${active ? 'rensa' : 'filtrera på'} ${esc(row.kod)}">
                      <div class="flex items-center justify-between text-xs gap-2 mb-1">
                        <span class="font-semibold ${active ? 'text-white' : 'text-zinc-200'} truncate">${active ? '✓ ' : ''}${esc(row.kod)}</span>
                        <span class="font-mono text-zinc-400 shrink-0">
                          ${row.count} st (${pctShare}%) · Rest: ${fmtKr(row.restvarde)} · Ansk: ${fmtKr(row.anskaffningsvarde)}
                        </span>
                      </div>
                      <div class="w-full h-1.5 rounded-full bg-[#070708] overflow-hidden">
                        <div class="h-full rounded-full ${row.kod === EJ_SKROTAD ? 'bg-emerald-400' : 'bg-amber-400'}" style="width:${pctBar}%"></div>
                      </div>
                    </button>
                  `;
                }).join('') || '<div class="text-xs text-zinc-500 py-3">Inga rader för valt urval.</div>'}
              </div>
            </div>

            <!-- 2. Skrotning över tid -->
            <div class="p-3.5 rounded-xl bg-[#111114] border border-[#27272c] space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-zinc-200">Skrotning över tid (senaste 18 månaderna)</span>
                <span class="text-[11px] text-zinc-500">Klicka på en stapel</span>
              </div>
              ${stats.byMonth.length === 0
                ? '<div class="text-xs text-zinc-500 py-6 text-center">Inga skrotningsdatum registrerade.</div>'
                : `<div class="flex items-end gap-1.5 h-48 pt-6 pb-4">
                    ${stats.byMonth.map(m => {
                      const hPct = Math.max(8, Math.round((m.count / maxMonth) * 100));
                      const active = state.filters.skrotPeriod === m.ym;
                      const tooltipText = `${m.ym}: ${m.count} st · Restvärde: ${fmtKr(m.restvarde)} · Anskaffningsvärde: ${fmtKr(m.anskaffningsvarde)}`;
                      return `
                        <button type="button" class="ci-month-bar relative flex-1 flex flex-col items-center justify-end h-full group cursor-pointer rounded-md px-0.5 ${active ? 'bg-sky-500/15 ring-1 ring-sky-400' : ''}" data-ym="${esc(m.ym)}" title="${esc(tooltipText)}">
                          <span class="hidden group-hover:block absolute -top-2 left-1/2 -translate-x-1/2 -translate-y-full z-30 whitespace-nowrap px-2.5 py-1.5 rounded-lg bg-[#070708] border border-[#36363b] text-[11px] text-zinc-100 shadow-xl pointer-events-none">
                            <strong class="font-mono text-sky-300">${esc(m.ym)}</strong>: ${m.count} st<br/>
                            Rest: <span class="font-mono">${fmtKr(m.restvarde)}</span> · Ansk: <span class="font-mono">${fmtKr(m.anskaffningsvarde)}</span>
                          </span>
                          <span class="text-[10px] font-mono mb-1 ${active ? 'text-sky-300 font-bold' : 'text-zinc-400 group-hover:text-zinc-100'}">${m.count}</span>
                          <div class="w-full rounded-t transition ${active ? 'bg-sky-300 ring-2 ring-sky-400' : 'bg-sky-400/75 group-hover:bg-sky-300'}" style="height:${hPct}%"></div>
                          <span class="text-[9px] font-mono mt-1 rotate-45 origin-left whitespace-nowrap ${active ? 'text-sky-300 font-bold' : 'text-zinc-500'}">${esc(m.ym.slice(2))}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>`
              }
            </div>

            <!-- 3. Topp-artiklar & snittålder -->
            <div class="p-3.5 rounded-xl bg-[#111114] border border-[#27272c] space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-zinc-200">Mest skrotade artiklar &amp; snittålder</span>
                <span class="text-[11px] text-zinc-500">Klicka för att välja/ta bort i urval</span>
              </div>
              ${stats.topArticles.length === 0
                ? '<div class="text-xs text-zinc-500 py-3">Inga skrotade artiklar.</div>'
                : `<div class="space-y-1 text-xs">
                    ${stats.topArticles.map(a => {
                      const avg = a.lifeDaysN > 0 ? (a.lifeDaysSum / a.lifeDaysN / 365.25).toFixed(1) + ' år' : '–';
                      const active = selectedSet.has(a.artikel);
                      return `
                        <button type="button" class="ci-art-row w-full text-left px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition ${active ? 'bg-indigo-500/15 border-indigo-400 ring-1 ring-indigo-400/50' : 'bg-[#151519] border-[#27272c]/70 hover:bg-[#1f1f24] hover:border-zinc-500'}" data-art="${esc(a.artikel)}" title="Klicka för att ${active ? 'ta bort från' : 'lägga till i'} artikelurvalet">
                          <span class="truncate ${active ? 'text-white' : 'text-zinc-300'}">${active ? '✓ ' : ''}<strong class="font-mono text-zinc-100">${esc(a.artikel)}</strong> ${esc(a.benamning)}</span>
                          <span class="font-mono text-zinc-400 shrink-0">${a.count} st · ${avg}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>`
              }
            </div>

            <!-- 4. Multi-select artikelfilter -->
            <div class="p-3.5 rounded-xl bg-[#111114] border border-[#27272c] flex flex-col gap-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-zinc-200">Filtrera på artiklar (välj en eller flera)</span>
                <div class="flex items-center gap-2">
                  <span class="text-[11px] font-mono ${selectedArr.length > 0 ? 'text-indigo-300 font-bold' : 'text-zinc-400'}">
                    ${selectedArr.length > 0 ? `${selectedArr.length} ${selectedArr.length === 1 ? 'artikel vald' : 'artiklar valda'}` : 'Alla artiklar'}
                  </span>
                  ${selectedArr.length > 0 ? `
                    <button id="ci-art-clear-sel" type="button" class="px-2 py-0.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/30 text-[11px] font-semibold cursor-pointer transition">
                      Rensa val
                    </button>
                  ` : ''}
                </div>
              </div>

              <input id="ci-art-filter-search" type="search" value="${esc(state.articleSearch)}" placeholder="Sök artikelnummer eller benämning..."
                class="w-full px-3 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100 focus:outline-none focus:border-indigo-400" />

              ${selectedArr.length > 0 ? `
                <div class="flex flex-wrap gap-1.5 max-h-16 overflow-y-auto custom-scrollbar">
                  ${selectedArr.map(art => `
                    <button type="button" class="ci-art-chip-remove inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-400/40 hover:bg-indigo-500/30 cursor-pointer transition" data-art-remove="${esc(art)}" title="Ta bort ${esc(art)}">
                      <span>${esc(art)}</span>
                      <span class="font-bold">×</span>
                    </button>
                  `).join('')}
                </div>
              ` : ''}

              <div class="max-h-56 overflow-y-auto custom-scrollbar space-y-1 pr-1">
                ${visibleArticles.length === 0
                  ? '<div class="text-xs text-zinc-500 py-4 text-center">Inga artiklar matchar sökningen.</div>'
                  : visibleArticles.map(a => {
                      const isChecked = selectedSet.has(a.artikel);
                      return `
                        <label class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer transition text-xs ${isChecked ? 'bg-indigo-500/15 border-indigo-400/60 text-white' : 'bg-[#151519] border-[#27272c]/70 hover:bg-[#1f1f24] text-zinc-300'}">
                          <span class="flex items-center gap-2 min-w-0">
                            <input type="checkbox" class="ci-art-ms-cb rounded shrink-0" value="${esc(a.artikel)}" ${isChecked ? 'checked' : ''} />
                            <span class="font-mono font-bold text-zinc-100 shrink-0">${esc(a.artikel)}</span>
                            <span class="truncate text-zinc-400">${esc(a.benamning)}</span>
                          </span>
                          <span class="font-mono text-zinc-400 shrink-0">${a.count.toLocaleString('sv-SE')} st</span>
                        </label>
                      `;
                    }).join('')
                }
              </div>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function render() {
    const root = document.getElementById('crystal-individinfo-root');
    if (!root) return;

    const activeEl = document.activeElement;
    const activeId = activeEl ? activeEl.id : null;
    const selStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;

    if (!state.records.length) {
      root.innerHTML = `
        <div class="p-6 rounded-2xl bg-[#151519] border border-[#27272c] space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-xl font-bold text-zinc-100">Individinfo från Crystal</h2>
              <p class="text-xs text-zinc-400">Ofiltrerad inventerings- och skrotningsanalys med anskaffnings- &amp; restvärden.</p>
            </div>
            <label class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs cursor-pointer">
              <i class="fa-solid fa-file-excel mr-1.5"></i>${state.loading ? 'Läser in...' : 'Importera Crystal-fil'}
              <input id="ci-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" />
            </label>
          </div>
          <div id="ci-dropzone" class="p-10 rounded-2xl border-2 border-dashed border-[#36363b] bg-[#111114] text-center space-y-3 cursor-pointer hover:border-zinc-400 transition">
            <div class="text-2xl text-zinc-400"><i class="fa-solid fa-file-import"></i></div>
            <div class="text-sm font-semibold text-zinc-200">Dra och släpp din Crystal-fil här, eller klicka för att välja</div>
            <div class="text-xs text-zinc-400">Behåller alla rader (inkl. Byte av artikelnummer) och lagrar datan lokalt i IndexedDB + Supabase.</div>
          </div>
        </div>
      `;
      bindEvents();
      return;
    }

    const enriched = getEnrichedRecords();
    const stats = computeStats(enriched, state.filters.selectedArticles);
    const filtered = getFilteredRecords(enriched);
    const activeChips = getActiveFilterChips();

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const startIdx = (state.page - 1) * state.pageSize;
    const slice = filtered.slice(startIdx, startIdx + state.pageSize);

    const uniqueValues = (getter) => {
      const set = new Set();
      enriched.forEach(r => set.add(getter(r) || '–'));
      return Array.from(set).sort((a, b) => a.localeCompare(b, 'sv'));
    };

    const skrotKoder = uniqueValues(r => r.skrotningskod);
    const skrotMonths = Array.from(new Set(enriched.map(r => r.skrotMonth).filter(Boolean))).sort().reverse();
    const skrotYears = Array.from(new Set(enriched.map(r => r.skrotYear).filter(Boolean))).sort().reverse();
    const indStatuses = uniqueValues(r => r.individstatus);
    const artStatuses = uniqueValues(r => r.artikelstatus);
    const isoKoder = uniqueValues(r => r.isokod);
    const ansvarList = uniqueValues(r => r.artikelAnsvar);
    const uniqueArticles = uniqueValues(r => r.artikel);

    const sortArrow = (col) => state.sortBy === col ? (state.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    const activeIndNorm = String(state.filters.individstatus || '').trim().toLowerCase();
    const isInStockActive = activeIndNorm === 'individen finns på lager';
    const isRentedActive = activeIndNorm === 'uthyrd';
    const matchedInStock = indStatuses.find(v => v.trim().toLowerCase() === 'individen finns på lager') || 'Individen finns på lager';
    const matchedRented = indStatuses.find(v => v.trim().toLowerCase() === 'uthyrd') || 'Uthyrd';

    root.innerHTML = `
      <div class="space-y-4">
        <!-- Header -->
        <div class="p-4 rounded-2xl bg-[#151519] border border-[#27272c] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-lg font-bold text-zinc-100">Individinfo från Crystal</h2>
            <div class="text-xs text-zinc-400">
              Fil: <strong class="text-zinc-200">${esc(state.fileName || 'Synkad')}</strong> · ${stats.total.toLocaleString('sv-SE')} rader
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 relative">
            <label class="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs cursor-pointer">
              <i class="fa-solid fa-upload mr-1.5"></i>${state.loading ? 'Läser in...' : 'Importera Crystal-fil'}
              <input id="ci-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" />
            </label>
            <div class="relative">
              <button id="ci-btn-export-toggle" type="button" class="px-3.5 py-2 rounded-xl bg-[#111114] border border-[#27272c] hover:bg-[#1f1f24] text-zinc-200 font-semibold text-xs cursor-pointer">
                <i class="fa-solid fa-file-excel mr-1.5"></i>Exportera Excel <i class="fa-solid fa-chevron-down ml-1 text-[10px]"></i>
              </button>
              ${state.exportMenuOpen ? `
                <div class="absolute right-0 mt-1.5 w-72 rounded-xl bg-[#151519] border border-[#36363b] shadow-2xl z-30 py-1.5 text-xs">
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-2 hover:bg-[#1f1f24] text-zinc-100 font-semibold flex items-center justify-between gap-2 cursor-pointer" data-exp="CURRENT">
                    <span>Alla i aktuellt urval</span>
                    <span class="font-mono text-zinc-400">${filtered.length.toLocaleString('sv-SE')} st</span>
                  </button>
                  <div class="my-1 border-t border-[#27272c]"></div>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-1.5 hover:bg-[#1f1f24] text-amber-300 flex items-center justify-between gap-2 cursor-pointer" data-exp="SCRAPPED">
                    <span>Skrotade</span>
                    <span class="font-mono text-zinc-400">${stats.scrappedCount.toLocaleString('sv-SE')} st</span>
                  </button>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-1.5 hover:bg-[#1f1f24] text-emerald-300 flex items-center justify-between gap-2 cursor-pointer" data-exp="ACTIVE">
                    <span>Ej skrotade</span>
                    <span class="font-mono text-zinc-400">${stats.activeCount.toLocaleString('sv-SE')} st</span>
                  </button>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-1.5 hover:bg-[#1f1f24] text-cyan-300 flex items-center justify-between gap-2 cursor-pointer" data-exp="IN_STOCK">
                    <span>På lager</span>
                    <span class="font-mono text-zinc-400">${stats.inStockCount.toLocaleString('sv-SE')} st</span>
                  </button>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-1.5 hover:bg-[#1f1f24] text-amber-200 flex items-center justify-between gap-2 cursor-pointer" data-exp="LAGER81">
                    <span>📍 Lager 81</span>
                    <span class="font-mono text-zinc-400">${(stats.lager81ExactCount + stats.lager81MismatchCount).toLocaleString('sv-SE')} st</span>
                  </button>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-1.5 hover:bg-[#1f1f24] text-teal-300 flex items-center justify-between gap-2 cursor-pointer" data-exp="LAGER97">
                    <span>📍 Lager 97</span>
                    <span class="font-mono text-zinc-400">${(stats.lager97ExactCount + stats.lager97MismatchCount).toLocaleString('sv-SE')} st</span>
                  </button>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-1.5 hover:bg-[#1f1f24] text-indigo-300 flex items-center justify-between gap-2 cursor-pointer" data-exp="RENTED_OUT">
                    <span>Uthyrd</span>
                    <span class="font-mono text-zinc-400">${stats.rentedOutCount.toLocaleString('sv-SE')} st</span>
                  </button>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-1.5 hover:bg-[#1f1f24] text-rose-300 flex items-center justify-between gap-2 cursor-pointer" data-exp="DEVIATIONS">
                    <span>Avvikelser</span>
                    <span class="font-mono text-zinc-400">${stats.deviations.toLocaleString('sv-SE')} st</span>
                  </button>
                  <div class="my-1 border-t border-[#27272c]"></div>
                  <button type="button" class="ci-export-opt w-full text-left px-3.5 py-2 hover:bg-[#1f1f24] text-zinc-300 flex items-center justify-between gap-2 cursor-pointer" data-exp="ALL_RAW">
                    <span>Alla inlästa rader</span>
                    <span class="font-mono text-zinc-400">${enriched.length.toLocaleString('sv-SE')} st</span>
                  </button>
                </div>
              ` : ''}
            </div>
            <button id="ci-btn-pdf-report" type="button" class="px-3.5 py-2 rounded-xl bg-sky-500/15 border border-sky-400/40 hover:bg-sky-500/25 text-sky-200 font-semibold text-xs cursor-pointer">
              <i class="fa-solid fa-file-pdf mr-1.5"></i>Exportera Presentationsrapport (PDF / Utskrift)
            </button>
            <button id="ci-btn-clear" type="button" class="px-3 py-2 rounded-xl bg-[#111114] border border-[#27272c] hover:bg-rose-500/15 hover:border-rose-500/40 text-zinc-300 hover:text-rose-200 text-xs font-semibold">
              <i class="fa-solid fa-trash-can mr-1.5"></i>Rensa
            </button>
          </div>
        </div>

        <!-- 10 KPI-kort (2x5 rutnät) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition ${state.kpiFilter === 'ALL' ? 'bg-[#1f1f24] border-zinc-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="ALL">
            <div class="text-xs font-semibold text-zinc-400">Totalt individer</div>
            <div class="text-2xl font-bold font-mono text-zinc-100 mt-1">${stats.total.toLocaleString('sv-SE')} st</div>
            <div class="text-[11px] text-zinc-500 mt-0.5">${state.filters.selectedArticles.length > 0 ? `Av ${stats.allTotal.toLocaleString('sv-SE')} totalt` : '100 % av inlästa rader'}</div>
          </button>

          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition ${state.kpiFilter === 'SCRAPPED' ? 'bg-[#1f1f24] border-amber-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="SCRAPPED">
            <div class="text-xs font-semibold text-amber-300">Skrotade</div>
            <div class="text-2xl font-bold font-mono text-amber-300 mt-1">${stats.scrappedCount.toLocaleString('sv-SE')} st</div>
            <div class="text-[11px] text-zinc-400 mt-0.5">${stats.scrappedPct} % av totalt</div>
          </button>

          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition ${state.kpiFilter === 'ACTIVE' ? 'bg-[#1f1f24] border-emerald-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="ACTIVE">
            <div class="text-xs font-semibold text-emerald-300">Ej skrotade</div>
            <div class="text-2xl font-bold font-mono text-emerald-300 mt-1">${stats.activeCount.toLocaleString('sv-SE')} st</div>
            <div class="text-[11px] text-zinc-400 mt-0.5">${stats.activePct} % aktiva enheter</div>
          </button>

          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition ${state.kpiFilter === 'SCRAPPED_THIS_YEAR' ? 'bg-[#1f1f24] border-sky-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="SCRAPPED_THIS_YEAR">
            <div class="text-xs font-semibold text-sky-300">Skrotade i år (${new Date().getFullYear()})</div>
            <div class="text-2xl font-bold font-mono text-sky-300 mt-1">${stats.scrappedThisYear.toLocaleString('sv-SE')} st</div>
            <div class="text-[11px] text-zinc-500 mt-0.5">Enligt Skrotningsdatum</div>
          </button>

          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition ${state.kpiFilter === 'RESIDUAL_SCRAPPED' ? 'bg-[#1f1f24] border-rose-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="RESIDUAL_SCRAPPED">
            <div class="text-xs font-semibold text-rose-300">Restvärde (skrotade)</div>
            <div class="text-2xl font-bold font-mono text-rose-300 mt-1">${fmtKr(stats.scrappedRestvarde)}</div>
            <div class="text-[11px] text-zinc-400 mt-0.5">Historiskt värde: ${fmtKr(stats.scrappedAnskaffning)}</div>
          </button>

          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition ${state.kpiFilter === 'DEVIATIONS' ? 'bg-[#1f1f24] border-rose-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="DEVIATIONS">
            <div class="text-xs font-semibold text-rose-300">⚠️ Avvikelser</div>
            <div class="text-2xl font-bold font-mono ${stats.deviations > 0 ? 'text-rose-300' : 'text-zinc-500'} mt-1">${stats.deviations.toLocaleString('sv-SE')} st</div>
            <div class="text-[11px] text-zinc-500 mt-0.5">Saknat datum/kod eller aktiv status</div>
          </button>

          <button type="button" class="ci-status-kpi-btn p-4 rounded-xl border text-left transition cursor-pointer ${isInStockActive ? 'bg-[#1f1f24] border-cyan-400 ring-1 ring-cyan-400/40' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-status-kpi="${esc(matchedInStock)}">
            <div class="text-xs font-semibold text-cyan-300">På lager</div>
            <div class="text-2xl font-bold font-mono text-cyan-300 mt-1">${stats.inStockCount.toLocaleString('sv-SE')} st</div>
            <div class="text-[11px] text-zinc-400 mt-0.5">Individen finns på lager</div>
          </button>

          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition cursor-pointer ${state.kpiFilter === 'LAGER81' ? 'bg-[#1f1f24] border-amber-400 ring-1 ring-amber-400/40' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="LAGER81">
            <div class="text-xs font-semibold text-amber-300">📍 Lager 81</div>
            ${state._lastL81SourceStatus === 'loading' ? `
              <div class="text-2xl font-bold font-mono text-zinc-400 mt-1">...</div>
              <div class="text-[11px] text-zinc-400 mt-0.5">Laddar Lager 81...</div>
            ` : state._lastL81SourceStatus === 'error' ? `
              <div class="text-2xl font-bold font-mono text-rose-300 mt-1">–</div>
              <div class="text-[11px] text-rose-300 mt-0.5">⚠️ ${esc(state._lastL81SourceError || 'Kunde inte hämta Lager 81')}</div>
            ` : `
              <div class="text-2xl font-bold font-mono text-amber-300 mt-1">${stats.lager81ExactCount.toLocaleString('sv-SE')} st</div>
              <div class="text-[11px] text-zinc-400 mt-0.5">Matchade mot Lager 81 (Rekond)</div>
              ${stats.lager81MismatchCount > 0 ? `<div class="text-[11px] text-rose-300 mt-0.5">⚠️ ${stats.lager81MismatchCount} avvikelse(r) (individ/serienr/art)</div>` : ''}
              ${stats.lager81MissingInCrystalCount > 0 ? `<div class="text-[11px] text-amber-300 mt-0.5">⚠️ ${stats.lager81MissingInCrystalCount} st på Lager 81 saknas i Crystal</div>` : ''}
            `}
          </button>

          <button type="button" class="ci-kpi-btn p-4 rounded-xl border text-left transition cursor-pointer ${state.kpiFilter === 'LAGER97' ? 'bg-[#1f1f24] border-teal-400 ring-1 ring-teal-400/40' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-kpi="LAGER97">
            <div class="text-xs font-semibold text-teal-300">📍 Lager 97</div>
            ${state._lastL97SourceStatus === 'loading' ? `
              <div class="text-2xl font-bold font-mono text-zinc-400 mt-1">...</div>
              <div class="text-[11px] text-zinc-400 mt-0.5">Laddar Lager 97...</div>
            ` : state._lastL97SourceStatus === 'error' ? `
              <div class="text-2xl font-bold font-mono text-rose-300 mt-1">–</div>
              <div class="text-[11px] text-rose-300 mt-0.5">⚠️ ${esc(state._lastL97SourceError || 'Kunde inte hämta Lager 97')}</div>
            ` : `
              <div class="text-2xl font-bold font-mono text-teal-300 mt-1">${stats.lager97ExactCount.toLocaleString('sv-SE')} st</div>
              <div class="text-[11px] text-zinc-400 mt-0.5">Matchade mot Lager 97</div>
              ${stats.lager97MismatchCount > 0 ? `<div class="text-[11px] text-rose-300 mt-0.5">⚠️ ${stats.lager97MismatchCount} avvikelse(r) (individ/serienr/art)</div>` : ''}
              ${stats.lager97MissingInCrystalCount > 0 ? `<div class="text-[11px] text-amber-300 mt-0.5">⚠️ ${stats.lager97MissingInCrystalCount} st på Lager 97 saknas i Crystal</div>` : ''}
            `}
          </button>

          <button type="button" class="ci-status-kpi-btn p-4 rounded-xl border text-left transition cursor-pointer ${isRentedActive ? 'bg-[#1f1f24] border-violet-400 ring-1 ring-violet-400/40' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-status-kpi="${esc(matchedRented)}">
            <div class="text-xs font-semibold text-violet-300">Uthyrd</div>
            <div class="text-2xl font-bold font-mono text-violet-300 mt-1">${stats.rentedOutCount.toLocaleString('sv-SE')} st</div>
            <div class="text-[11px] text-zinc-400 mt-0.5">Individstatus: Uthyrd</div>
          </button>
        </div>

        <!-- Hopfällbart statistikblock -->
        ${renderStatsBlock(stats)}

        <!-- Aktiva filter-brickor -->
        ${activeChips.length ? `
          <div class="p-3 rounded-2xl bg-[#151519] border border-[#27272c] flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[11px] font-bold text-zinc-400 mr-1">Aktiva filter:</span>
              ${activeChips.map(ch => `
                <button type="button" class="ci-chip-remove inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-200 border border-sky-400/40 hover:bg-sky-500/25 cursor-pointer transition" data-chip="${esc(ch.key)}">
                  <span>${esc(ch.label)}</span>
                  <span class="font-bold">×</span>
                </button>
              `).join('')}
            </div>
            <button id="ci-chips-clear-all" type="button" class="px-3 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/30 text-[11px] font-bold cursor-pointer transition">
              Rensa alla filter
            </button>
          </div>
        ` : ''}

        <!-- Filter & Sök -->
        <div class="p-3.5 rounded-2xl bg-[#151519] border border-[#27272c] space-y-3">
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
            <select id="ci-f-kod" class="px-2.5 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
              <option value="ALL">Alla skrotningskoder</option>
              ${skrotKoder.map(v => `<option value="${esc(v)}" ${state.filters.skrotningskod === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
            <select id="ci-f-period" class="px-2.5 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
              <option value="ALL">Alla skrotningsår/mån</option>
              ${skrotYears.map(y => `<option value="${esc(y)}" ${state.filters.skrotPeriod === y ? 'selected' : ''}>År ${esc(y)}</option>`).join('')}
              ${skrotMonths.map(m => `<option value="${esc(m)}" ${state.filters.skrotPeriod === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
            <select id="ci-f-indstatus" class="px-2.5 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
              <option value="ALL">Alla individstatus</option>
              ${indStatuses.map(v => `<option value="${esc(v)}" ${activeIndNorm === v.trim().toLowerCase() ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
            <select id="ci-f-artstatus" class="px-2.5 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
              <option value="ALL">Alla artikelstatus</option>
              ${artStatuses.map(v => `<option value="${esc(v)}" ${state.filters.artikelstatus === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
            <select id="ci-f-iso" class="px-2.5 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
              <option value="ALL">Alla ISOkoder</option>
              ${isoKoder.map(v => `<option value="${esc(v)}" ${state.filters.isokod === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
            <select id="ci-f-ansvar" class="px-2.5 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
              <option value="ALL">Alla artikelansvar</option>
              ${ansvarList.map(v => `<option value="${esc(v)}" ${state.filters.artikelAnsvar === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
            <input id="ci-f-search" type="text" value="${esc(state.filters.search)}" placeholder="Live-sök i alla fält..."
              class="px-3 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100 focus:outline-none focus:border-zinc-400" />
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label class="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input id="ci-f-hide-byte" type="checkbox" ${state.filters.hideByteAvArtnr ? 'checked' : ''} class="rounded" />
              <span>Dölj Byte av artikelnummer</span>
            </label>
            <div class="flex items-center gap-3 text-zinc-400">
              <span>Träffar: <strong class="font-mono text-zinc-100">${filtered.length.toLocaleString('sv-SE')}</strong> st</span>
              <button id="ci-f-reset" type="button" class="text-sky-300 hover:underline">Återställ filter</button>
            </div>
          </div>
        </div>

        <!-- Tabell -->
        <div id="ci-table-section" class="rounded-2xl bg-[#151519] border border-[#27272c] overflow-hidden">
          <div class="overflow-x-auto max-h-[60vh] custom-scrollbar">
            <table class="w-full text-left border-collapse text-xs">
              <thead class="sticky top-0 bg-[#111114] border-b border-[#27272c] text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                <tr>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="individ">Individ${sortArrow('individ')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="artikel">Artikel${sortArrow('artikel')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="benamning">Benämning${sortArrow('benamning')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="serienr">Serienr${sortArrow('serienr')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="isokod">ISOkod${sortArrow('isokod')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="anskaffningsdatum">Anskaffning${sortArrow('anskaffningsdatum')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="skrotningsdatum">Skrotning${sortArrow('skrotningsdatum')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="skrotningskod">Skrotningskod${sortArrow('skrotningskod')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="individstatus">Individstatus${sortArrow('individstatus')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="restvarde">Restvärde${sortArrow('restvarde')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="anskaffningsvarde">Anskaffningsvärde${sortArrow('anskaffningsvarde')}</th>
                  <th class="px-3 py-2.5 cursor-pointer hover:text-zinc-100 ci-sort" data-col="artikelAnsvar">Ansvar${sortArrow('artikelAnsvar')}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#27272c]/70">
                ${slice.length === 0
                  ? '<tr><td colspan="12" class="p-8 text-center text-zinc-500">Inga rader matchar det valda filtret.</td></tr>'
                  : slice.map(r => {
                    const individVal = String(r.individ || '').trim();
                    const serienrVal = String(r.serienr || '').trim();
                    const hasIndivid = Boolean(individVal && individVal !== '-' && individVal !== '–');
                    const hasSerienr = Boolean(serienrVal && serienrVal !== '-' && serienrVal !== '–');
                    return `
                    <tr class="hover:bg-[#1f1f24]/60 ${r.isDeviation ? 'bg-rose-500/5' : ''}">
                      <td class="px-3 py-2 align-top font-mono font-bold text-zinc-100 whitespace-nowrap" style="white-space: nowrap;">
                        <div style="display: inline-flex; align-items: center; gap: 6px;">
                          <span>${esc(individVal || '–')}</span>
                          ${hasIndivid ? `
                            <button type="button" class="ci-btn-copy w-6 h-6 rounded-lg bg-[#111114] border border-[#27272c] text-zinc-400 hover:bg-blue-600 hover:border-blue-500 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition" data-copy="${esc(individVal)}" title="Kopiera individnummer">
                              <i class="fa-regular fa-copy text-[11px]"></i>
                            </button>
                          ` : ''}
                        </div>
                      </td>
                      <td class="px-3 py-2 align-top font-mono text-zinc-200 whitespace-nowrap">${esc(r.artikel || '–')}</td>
                      <td class="px-3 py-2 align-top text-zinc-300 max-w-[200px] truncate" title="${esc(r.benamning)}">${esc(r.benamning || '–')}</td>
                      <td class="px-3 py-2 align-top font-mono text-zinc-300 whitespace-nowrap" style="white-space: nowrap;">
                        <div style="display: inline-flex; align-items: center; gap: 6px;">
                          <span>${esc(serienrVal || '–')}</span>
                          ${hasSerienr ? `
                            <button type="button" class="ci-btn-copy w-6 h-6 rounded-lg bg-[#111114] border border-[#27272c] text-zinc-400 hover:bg-blue-600 hover:border-blue-500 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition" data-copy="${esc(serienrVal)}" title="Kopiera serienummer">
                              <i class="fa-regular fa-copy text-[11px]"></i>
                            </button>
                          ` : ''}
                        </div>
                      </td>
                      <td class="px-3 py-2 align-top font-mono text-zinc-400 whitespace-nowrap">${esc(r.isokod || '–')}</td>
                      <td class="px-3 py-2 align-top font-mono text-zinc-400 whitespace-nowrap">${esc(r.anskaffningsdatum || '–')}</td>
                      <td class="px-3 py-2 align-top font-mono text-zinc-300 whitespace-nowrap">${esc(r.skrotningsdatum || '–')}</td>
                      <td class="px-3 py-2 align-top whitespace-nowrap">
                        <span class="${r.skrotningskod === EJ_SKROTAD ? 'text-emerald-300' : 'text-amber-300 font-semibold'}">${esc(r.skrotningskod)}</span>
                        ${r.isDeviation ? `<div class="text-[10px] text-rose-300">⚠ ${esc(r.deviationReason)}</div>` : ''}
                      </td>
                      <td class="px-3 py-2 align-top text-zinc-300 whitespace-nowrap">
                        <div>${esc(r.individstatus || '–')}</div>
                        ${(r.lager81Status !== 'NONE' && r.lager97Status !== 'NONE')
                          ? `<div class="mt-0.5"><span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/40" title="Enheten finns i både Lager 81-listan och Lager 97-listan. En av listorna behöver uppdateras.">⚠️ Konflikt: både 81 &amp; 97</span></div>`
                          : `
                            ${r.lager81Status === 'EXACT' ? '<div class="mt-0.5"><span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/35">📍 Lager 81</span></div>' : ''}
                            ${r.lager81Status === 'MISMATCH' ? `<div class="mt-0.5"><span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/35" title="${esc(r.lager81Reason)}">⚠️ Avvikelse Lager 81</span></div>` : ''}
                            ${r.lager97Status === 'EXACT' ? '<div class="mt-0.5"><span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/15 text-teal-300 border border-teal-500/35">📍 Lager 97</span></div>' : ''}
                            ${r.lager97Status === 'MISMATCH' ? `<div class="mt-0.5"><span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/35" title="${esc(r.lager97Reason)}">⚠️ Avvikelse Lager 97</span></div>` : ''}
                          `}
                      </td>
                      <td class="px-3 py-2 align-top font-mono whitespace-nowrap ${r.restvarde > 0 && r.isScrapped ? 'text-rose-300 font-bold' : 'text-zinc-200'}">${fmtKr(r.restvarde)}</td>
                      <td class="px-3 py-2 align-top font-mono text-zinc-400 whitespace-nowrap">${fmtKr(r.anskaffningsvarde)}</td>
                      <td class="px-3 py-2 align-top text-zinc-400 whitespace-nowrap">${esc(r.artikelAnsvar || '–')}</td>
                    </tr>
                  `;
                  }).join('')
                }
              </tbody>
            </table>
          </div>

          <!-- Paginering -->
          <div class="px-4 py-3 bg-[#111114] border-t border-[#27272c] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <div>
              Visar <strong class="font-mono text-zinc-100">${filtered.length ? startIdx + 1 : 0}–${Math.min(startIdx + state.pageSize, filtered.length)}</strong> av <strong class="font-mono text-zinc-100">${filtered.length.toLocaleString('sv-SE')}</strong>
            </div>
            <div class="flex items-center gap-2">
              <select id="ci-page-size" class="px-2 py-1 rounded-lg bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
                ${[10, 15, 25, 50, 100, 200].map(n => `<option value="${n}" ${state.pageSize === n ? 'selected' : ''}>${n} rader/sida</option>`).join('')}
              </select>
              <button id="ci-page-prev" type="button" ${state.page <= 1 ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg bg-[#151519] border border-[#27272c] disabled:opacity-40">←</button>
              <span class="font-mono text-zinc-200">${state.page} / ${totalPages}</span>
              <button id="ci-page-next" type="button" ${state.page >= totalPages ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg bg-[#151519] border border-[#27272c] disabled:opacity-40">→</button>
            </div>
          </div>
        </div>
      </div>
    `;

    bindEvents();

    if (window.portalLiveFilter && typeof window.portalLiveFilter.enhanceInput === 'function') {
      const sEl = document.getElementById('ci-f-search');
      if (sEl) window.portalLiveFilter.enhanceInput(sEl);
    }

    if (activeId === 'ci-f-search' || activeId === 'ci-art-filter-search') {
      const el = document.getElementById(activeId);
      if (el) {
        el.focus();
        if (selStart !== null) el.setSelectionRange(selStart, selStart);
      }
    }
  }

  function bindEvents() {
    const root = document.getElementById('crystal-individinfo-root');
    if (!root) return;

    const fileInput = document.getElementById('ci-file-input');
    if (fileInput) {
      fileInput.onchange = e => {
        if (e.target.files?.[0]) {
          handleFileImport(e.target.files[0]);
          e.target.value = '';
        }
      };
    }

    const dz = document.getElementById('ci-dropzone');
    if (dz && fileInput) {
      dz.onclick = () => fileInput.click();
      dz.ondragover = e => { e.preventDefault(); dz.classList.add('border-zinc-400'); };
      dz.ondragleave = () => dz.classList.remove('border-zinc-400');
      dz.ondrop = e => {
        e.preventDefault();
        dz.classList.remove('border-zinc-400');
        if (e.dataTransfer?.files?.[0]) handleFileImport(e.dataTransfer.files[0]);
      };
    }

    const clearBtn = document.getElementById('ci-btn-clear');
    if (clearBtn) clearBtn.onclick = clearDataset;

    const expToggle = document.getElementById('ci-btn-export-toggle');
    if (expToggle) {
      expToggle.onclick = e => {
        e.stopPropagation();
        state.exportMenuOpen = !state.exportMenuOpen;
        render();
      };
    }

    root.querySelectorAll('.ci-export-opt').forEach(btn => {
      btn.onclick = () => {
        const mode = btn.getAttribute('data-exp') || 'CURRENT';
        state.exportMenuOpen = false;
        const enriched = getEnrichedRecords();
        const selArts = state.filters.selectedArticles || [];
        const artBase = selArts.length > 0
          ? enriched.filter(r => selArts.includes(r.artikel || '–'))
          : enriched;
        const normSt = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

        let targetList = [];
        let labelSuffix = 'Aktuellt urval';
        let slug = '';
        let exportArts = selArts;

        if (mode === 'CURRENT') {
          targetList = getFilteredRecords(enriched);
          labelSuffix = selArts.length ? `Urval (${selArts.join(', ')})` : 'Aktuellt urval';
          slug = '';
        } else if (mode === 'ALL_RAW') {
          targetList = enriched;
          labelSuffix = 'Alla inlästa';
          slug = 'alla';
          exportArts = [];
        } else if (mode === 'SCRAPPED') {
          targetList = artBase.filter(r => r.isScrapped);
          labelSuffix = 'Skrotade';
          slug = 'skrotade';
        } else if (mode === 'ACTIVE') {
          targetList = artBase.filter(r => !r.isScrapped);
          labelSuffix = 'Ej skrotade';
          slug = 'ej_skrotade';
        } else if (mode === 'IN_STOCK') {
          targetList = artBase.filter(r => normSt(r.individstatus) === 'individen finns på lager');
          labelSuffix = 'På lager';
          slug = 'pa_lager';
        } else if (mode === 'LAGER81') {
          targetList = artBase.filter(r => r.lager81Status === 'EXACT' || r.lager81Status === 'MISMATCH');
          labelSuffix = 'Lager 81';
          slug = 'lager_81';
        } else if (mode === 'LAGER97') {
          targetList = artBase.filter(r => r.lager97Status === 'EXACT' || r.lager97Status === 'MISMATCH');
          labelSuffix = 'Lager 97';
          slug = 'lager_97';
        } else if (mode === 'RENTED_OUT') {
          targetList = artBase.filter(r => normSt(r.individstatus) === 'uthyrd');
          labelSuffix = 'Uthyrd';
          slug = 'uthyrd';
        } else if (mode === 'DEVIATIONS') {
          targetList = artBase.filter(r => r.isDeviation);
          labelSuffix = 'Avvikelser';
          slug = 'avvikelser';
        }

        exportRecords(targetList, labelSuffix, {
          slug,
          allTotal: enriched.length,
          selectedArticles: exportArts
        });
        render();
      };
    });

    const pdfBtn = document.getElementById('ci-btn-pdf-report');
    if (pdfBtn) {
      pdfBtn.onclick = () => openPresentationReport();
    }

    root.querySelectorAll('.ci-kpi-btn').forEach(btn => {
      btn.onclick = () => {
        const kpi = btn.getAttribute('data-kpi') || 'ALL';
        state.kpiFilter = (kpi !== 'ALL' && state.kpiFilter === kpi) ? 'ALL' : kpi;
        state.page = 1;
        render();
      };
    });

    root.querySelectorAll('.ci-status-kpi-btn').forEach(btn => {
      btn.onclick = () => {
        const target = btn.getAttribute('data-status-kpi') || 'ALL';
        const curNorm = String(state.filters.individstatus || '').trim().toLowerCase();
        const targetNorm = target.trim().toLowerCase();
        state.filters.individstatus = curNorm === targetNorm ? 'ALL' : target;
        state.page = 1;
        render();
      };
    });

    const toggleStats = document.getElementById('ci-toggle-stats');
    if (toggleStats) {
      toggleStats.onclick = () => {
        state.statsOpen = !state.statsOpen;
        savePrefs();
        render();
      };
    }

    root.querySelectorAll('.ci-stats-metric').forEach(btn => {
      btn.onclick = () => {
        state.statsMetric = btn.getAttribute('data-metric') || 'count';
        savePrefs();
        render();
      };
    });

    const scrollToTable = () => {
      setTimeout(() => {
        document.getElementById('ci-table-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    };

    const resetAllFilters = () => {
      state.kpiFilter = 'ALL';
      state.filters = {
        skrotningskod: 'ALL',
        hideByteAvArtnr: false,
        skrotPeriod: 'ALL',
        selectedArticles: [],
        individstatus: 'ALL',
        artikelstatus: 'ALL',
        isokod: 'ALL',
        artikelAnsvar: 'ALL',
        search: ''
      };
      state.articleSearch = '';
      state.page = 1;
      render();
    };

    const artFilterSearch = document.getElementById('ci-art-filter-search');
    if (artFilterSearch) {
      artFilterSearch.oninput = e => {
        state.articleSearch = e.target.value;
        render();
      };
    }

    const artClearSelBtn = document.getElementById('ci-art-clear-sel');
    if (artClearSelBtn) {
      artClearSelBtn.onclick = () => {
        state.filters.selectedArticles = [];
        state.page = 1;
        render();
      };
    }

    root.querySelectorAll('.ci-art-ms-cb').forEach(cb => {
      cb.onchange = e => {
        const art = e.target.value;
        const set = new Set(state.filters.selectedArticles || []);
        if (e.target.checked) set.add(art);
        else set.delete(art);
        state.filters.selectedArticles = Array.from(set);
        state.page = 1;
        render();
      };
    });

    root.querySelectorAll('.ci-art-chip-remove').forEach(btn => {
      btn.onclick = () => {
        const art = btn.getAttribute('data-art-remove');
        state.filters.selectedArticles = (state.filters.selectedArticles || []).filter(a => a !== art);
        state.page = 1;
        render();
      };
    });

    root.querySelectorAll('.ci-kod-bar').forEach(btn => {
      btn.onclick = () => {
        const kod = btn.getAttribute('data-kod');
        const activating = state.filters.skrotningskod !== kod;
        state.filters.skrotningskod = activating ? kod : 'ALL';
        state.page = 1;
        render();
        if (activating) scrollToTable();
      };
    });

    root.querySelectorAll('.ci-month-bar').forEach(btn => {
      btn.onclick = () => {
        const ym = btn.getAttribute('data-ym');
        const activating = state.filters.skrotPeriod !== ym;
        state.filters.skrotPeriod = activating ? ym : 'ALL';
        state.page = 1;
        render();
        if (activating) scrollToTable();
      };
    });

    root.querySelectorAll('.ci-art-row').forEach(btn => {
      btn.onclick = () => {
        const art = btn.getAttribute('data-art');
        const set = new Set(state.filters.selectedArticles || []);
        if (set.has(art)) set.delete(art);
        else set.add(art);
        state.filters.selectedArticles = Array.from(set);
        state.page = 1;
        render();
      };
    });

    root.querySelectorAll('.ci-chip-remove').forEach(btn => {
      btn.onclick = () => {
        const key = btn.getAttribute('data-chip');
        if (key === 'kpi') state.kpiFilter = 'ALL';
        else if (key === 'hideByteAvArtnr') state.filters.hideByteAvArtnr = false;
        else if (key === 'search') state.filters.search = '';
        else if (key && key.startsWith('artikel:')) {
          const art = key.slice(8);
          state.filters.selectedArticles = (state.filters.selectedArticles || []).filter(a => a !== art);
        }
        else if (key && key in state.filters) state.filters[key] = 'ALL';
        state.page = 1;
        render();
      };
    });

    const clearChipsBtn = document.getElementById('ci-chips-clear-all');
    if (clearChipsBtn) clearChipsBtn.onclick = resetAllFilters;

    const bindSelect = (id, key) => {
      const el = document.getElementById(id);
      if (el) {
        el.onchange = e => {
          state.filters[key] = e.target.value;
          state.page = 1;
          render();
        };
      }
    };
    bindSelect('ci-f-kod', 'skrotningskod');
    bindSelect('ci-f-period', 'skrotPeriod');
    bindSelect('ci-f-indstatus', 'individstatus');
    bindSelect('ci-f-artstatus', 'artikelstatus');
    bindSelect('ci-f-iso', 'isokod');
    bindSelect('ci-f-ansvar', 'artikelAnsvar');

    const hideByteCb = document.getElementById('ci-f-hide-byte');
    if (hideByteCb) {
      hideByteCb.onchange = e => {
        state.filters.hideByteAvArtnr = Boolean(e.target.checked);
        state.page = 1;
        render();
      };
    }

    const searchInput = document.getElementById('ci-f-search');
    if (searchInput) {
      searchInput.oninput = e => {
        state.filters.search = e.target.value;
        state.page = 1;
        render();
      };
    }

    const resetBtn = document.getElementById('ci-f-reset');
    if (resetBtn) resetBtn.onclick = resetAllFilters;

    root.querySelectorAll('.ci-sort').forEach(th => {
      th.onclick = () => {
        const col = th.getAttribute('data-col');
        if (state.sortBy === col) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        else { state.sortBy = col; state.sortDir = 'desc'; }
        state.page = 1;
        render();
      };
    });

    const pageSizeSel = document.getElementById('ci-page-size');
    if (pageSizeSel) {
      pageSizeSel.onchange = e => {
        state.pageSize = parseInt(e.target.value, 10) || 50;
        state.page = 1;
        savePrefs();
        render();
      };
    }
    const prevBtn = document.getElementById('ci-page-prev');
    if (prevBtn) prevBtn.onclick = () => { state.page = Math.max(1, state.page - 1); render(); };
    const nextBtn = document.getElementById('ci-page-next');
    if (nextBtn) nextBtn.onclick = () => { state.page += 1; render(); };

    root.querySelectorAll('.ci-btn-copy').forEach(btn => {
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
          setTimeout(() => {
            btn.innerHTML = origHtml;
          }, 1500);
        }
      };
    });
  }

  window.portalCrystalIndividinfo = {
    initStorage,
    render,
    parseCrystalWorkbookRows,
    enrichCrystalRecord,
    computeStats,
    normalizeHeaderText
  };
})();
