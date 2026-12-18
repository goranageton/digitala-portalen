(function () {
  'use strict';

  const STORAGE_KEYS = {
    data: 'portal_evondos_licens_data',
    tracking: 'portal_evondos_licens_tracking',
    settings: 'portal_evondos_licens_settings',
    klarHistory: 'portal_evondos_licens_klar_history'
  };

  const WORK_STATUSES = [
    { id: 'ej_paborjad', label: 'Ej påbörjad', cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600' },
    { id: 'planerad', label: 'Planerad', cls: 'bg-sky-500/15 text-sky-500 dark:text-sky-300 border-sky-500/40' },
    { id: 'paborjad', label: 'Påbörjad', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/40' },
    { id: 'klar', label: 'Klar (90526 + nytt ID)', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/40' },
    { id: 'klar_behall', label: 'Klar (behåll ID) Lager 87', cls: 'bg-teal-500/15 text-teal-600 dark:text-teal-300 border-teal-500/40' },
    { id: 'raderad', label: 'Radera', filterLabel: 'Raderad', cls: 'bg-rose-500/15 text-rose-500 dark:text-rose-300 border-rose-500/40' }
  ];

  function isKlarStatus(id) {
    return id === 'klar' || id === 'klar_behall';
  }

  function isDeletedStatus(id) {
    return id === 'raderad';
  }

  const LICENSE_YEARS = 3;
  const RENEWAL_LICENSE_YEARS = 1;
  const RENEWAL_ARTICLE = '90526';
  const RENEWAL_BENAMNING = 'Licensförlängning Evondos';
  const LAGER_INDIVID_STATUS = 'individen finns på lager';
  const UTHYRD_INDIVID_STATUS = 'uthyrd';
  const ARTICLE_SWAP_SCRAP_CODE = 'byte av artikelnummer';

  function isArticleSwapScrap(rec) {
    return String(rec?.skrotningskod || '').trim().toLowerCase() === ARTICLE_SWAP_SCRAP_CODE;
  }

  const LEAD_PRESETS = [
    { days: 14, label: '14 dgr' },
    { days: 30, label: '1 mån (30 dgr)' },
    { days: 60, label: '2 mån (60 dgr)' },
    { days: 90, label: '3 mån (90 dgr)' },
    { days: 180, label: '6 mån (180 dgr)' }
  ];

  // ==================== HJÄLPFUNKTIONER ====================
  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeReadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function safeWriteJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toIsoDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function getTodayLocal() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  /**
   * Tolkar datum från Crystal Reports / SheetJS:
   * - Excel-serienummer (t.ex. 45245)
   * - M/D/YYYY eller M-D-YYYY (t.ex. 11/15/2023 eller 11-17-2023)
   * - YYYY-MM-DD (ISO)
   * - Date-objekt
   */
  function parseCrystalDate(val) {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return toIsoDate(val);
    }
    if (typeof val === 'number' && val > 20000 && val < 90000) {
      // Excel epoch (1899-12-30)
      const utcMs = Math.round((val - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
      }
    }
    const s = String(val).trim();
    if (!s) return '';

    // ISO YYYY-MM-DD
    const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (iso) {
      return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
    }

    // M/D/YYYY eller M-D-YYYY (Crystal-standard i filen: t.ex. 11/15/2023, 3/25/2026)
    const mdy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (mdy) {
      let a = parseInt(mdy[1], 10);
      let b = parseInt(mdy[2], 10);
      const y = parseInt(mdy[3], 10);
      // Om första siffran > 12 är det D/M/YYYY, annars M/D/YYYY (Crystal US-format)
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

  function addYearsIso(isoDate, years) {
    const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    const targetYear = parseInt(m[1], 10) + years;
    const targetMonth = parseInt(m[2], 10) - 1;
    const origDay = parseInt(m[3], 10);
    const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
    const d = new Date(targetYear, targetMonth, Math.min(origDay, maxDay));
    return toIsoDate(d);
  }

  function diffDaysIso(targetIso, fromDate) {
    const m = String(targetIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const target = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    const base = fromDate instanceof Date ? fromDate : getTodayLocal();
    return Math.round((target.getTime() - base.getTime()) / 86400000);
  }

  function parseCurrency(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
    const raw = String(val ?? '').trim();
    if (!raw) return 0;
    // Hantera "15,782 kr", "15 782 kr", "83 550 kr"
    const cleaned = raw
      .replace(/kr/gi, '')
      .replace(/\u00A0/g, '')
      .replace(/\s+/g, '')
      .replace(/,(?=\d{3}\b)/g, '') // tusentalskomma
      .replace(',', '.');
    const n = Number(cleaned);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  function fmtKr(n) {
    return `${Number(n || 0).toLocaleString('sv-SE')} kr`;
  }

  function normalizeHeader(h) {
    return String(h ?? '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  /**
   * Läser en Crystal Reports Excel-matris (array-of-arrays) och:
   * - hittar riktiga rubrikraden ("Individ", "Artikel", "Serienr"...)
   * - rensar bort Crystal-huvudet (rad 1-6), alla tomrader och alla upprepade sidbrytningsrubriker!
   */
  function parseCrystalAoa(aoa) {
    if (!Array.isArray(aoa) || !aoa.length) return { records: [], skippedGapRows: 0 };

    // Hitta första rubrikraden
    let headerIdx = -1;
    for (let i = 0; i < Math.min(aoa.length, 40); i++) {
      const row = aoa[i];
      if (!Array.isArray(row)) continue;
      const norms = row.map(normalizeHeader);
      if (norms.includes('individ') && (norms.includes('artikel') || norms.includes('serienr'))) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx === -1) {
      throw new Error('Kunde inte hitta rubrikraden (Individ / Artikel / Serienr) i filen.');
    }

    const headerNorms = aoa[headerIdx].map(normalizeHeader);
    const colOf = (...names) => {
      for (const n of names) {
        const idx = headerNorms.indexOf(n);
        if (idx !== -1) return idx;
      }
      for (const n of names) {
        const idx = headerNorms.findIndex(h => h.includes(n));
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const idxIndivid = colOf('individ', 'individnr', 'individnummer');
    const idxArtikel = colOf('artikel', 'artnr', 'artikelnummer');
    const idxBenamning = colOf('artikel benämning', 'benämning', 'artikelbenämning');
    const idxSerienr = colOf('serienr', 'serienummer');
    const idxAnskaff = colOf('anskaffningsdatum');
    const idxSkrotDatum = colOf('skrotningsdatum');
    const idxIndividStatus = colOf('individstatus');
    const idxArtikelStatus = colOf('artikel status', 'artikelstatus');
    const idxSkrotKod = colOf('skrotningskod');
    const idxRestvarde = colOf('restvärde');
    const idxInkop = colOf('inköpspris');
    const idxAnsvar = colOf('artikel ansvar', 'ansvar');

    const records = [];
    let skippedGapRows = headerIdx + 1;

    for (let r = headerIdx + 1; r < aoa.length; r++) {
      const row = aoa[r];
      if (!Array.isArray(row) || row.every(c => c === null || c === undefined || String(c).trim() === '')) {
        skippedGapRows++;
        continue;
      }

      const individ = idxIndivid !== -1 ? String(row[idxIndivid] ?? '').trim() : '';
      const artikel = idxArtikel !== -1 ? String(row[idxArtikel] ?? '').trim() : '';
      const serienr = idxSerienr !== -1 ? String(row[idxSerienr] ?? '').trim() : '';

      // Hoppa över Crystal sidbrytnings-rubriker som upprepas var ~30:e rad!
      if (
        normalizeHeader(individ) === 'individ' ||
        normalizeHeader(artikel) === 'artikel' ||
        (!individ && !artikel && !serienr)
      ) {
        skippedGapRows++;
        continue;
      }

      const anskaffningsdatum = idxAnskaff !== -1 ? parseCrystalDate(row[idxAnskaff]) : '';
      const skrotningsdatum = idxSkrotDatum !== -1 ? parseCrystalDate(row[idxSkrotDatum]) : '';
      const benamning = idxBenamning !== -1 ? String(row[idxBenamning] ?? '').trim() : '';
      const individstatus = idxIndividStatus !== -1 ? String(row[idxIndividStatus] ?? '').trim() : '';
      const artikelstatus = idxArtikelStatus !== -1 ? String(row[idxArtikelStatus] ?? '').trim() : '';
      const skrotningskod = idxSkrotKod !== -1 ? String(row[idxSkrotKod] ?? '').trim() : '';
      const restvarde = idxRestvarde !== -1 ? parseCurrency(row[idxRestvarde]) : 0;
      const inkopspris = idxInkop !== -1 ? parseCurrency(row[idxInkop]) : 0;
      const ansvar = idxAnsvar !== -1 ? String(row[idxAnsvar] ?? '').trim() : '';

      records.push({
        individ,
        artikel,
        benamning,
        serienr,
        anskaffningsdatum,
        skrotningsdatum,
        individstatus,
        artikelstatus,
        skrotningskod,
        restvarde,
        inkopspris,
        ansvar
      });
    }

    return { records, skippedGapRows };
  }

  function isValidSerial(ser) {
    const s = String(ser || '').trim();
    if (!s || s.length < 3) return false;
    if (/^[\-–—_0\s]+$/.test(s)) return false;
    if (/^(saknas|okänd|okand|ingen|n\/a|null|undefined)$/i.test(s)) return false;
    return true;
  }

  function parseYearPrefixedSerial(str) {
    const s = String(str || '').trim();
    // Kräver exakt 2 siffror (år 20–39) följt av ett bokstavsbaserat serienummer (t.ex. 26PP018995, 27TT105626)
    // så att vanliga 7-siffriga individnummer (t.ex. 2195194) aldrig misstas för år+serienr!
    const m = s.match(/^([23]\d)([A-Za-z][A-Za-z0-9_-]{2,})$/);
    if (!m || !isValidSerial(m[2])) return null;
    return { year: m[1], serial: m[2].toUpperCase() };
  }

  function sanitizeTrackingMap(map) {
    const clean = {};
    if (!map || typeof map !== 'object') return clean;
    Object.entries(map).forEach(([k, v]) => {
      if (!k || !v || typeof v !== 'object') return;
      if (k.startsWith('SER:')) {
        if (!isValidSerial(k.slice(4))) return; // Rensa bort giftiga SER:-, SER:0 m.fl.
      }
      clean[k] = v;
    });
    return clean;
  }

  function extractRenewedSerials(records) {
    const renewedSerials = new Set();
    if (!Array.isArray(records)) return renewedSerials;
    records.forEach(r => {
      if (String(r?.artikel || '').trim() !== RENEWAL_ARTICLE) return;
      const ind = String(r?.individ || '').trim();
      const ser = String(r?.serienr || '').trim();
      if (isValidSerial(ser)) {
        renewedSerials.add(ser.toUpperCase());
      }
      // Strikt 100 % matchning: exakt 2-siffrigt år före bokstavsbaserat serienummer (t.ex. 26PP018995 -> PP018995)
      const parsed = parseYearPrefixedSerial(ind);
      if (parsed) {
        renewedSerials.add(parsed.serial);
      }
    });
    return renewedSerials;
  }

  function mergeAndDeduplicateRecords(incomingRecords, preservedKlarRecords = []) {
    const incoming = Array.isArray(incomingRecords) ? incomingRecords : [];
    const preserved = Array.isArray(preservedKlarRecords) ? preservedKlarRecords : [];
    const combined = [...incoming, ...preserved];
    if (!combined.length) {
      return { records: [], removedOldCount: 0, duplicateSkippedCount: 0, crystal90526Count: 0, keptPreservedCount: 0 };
    }

    // Steg 1: Samla ALLA giltiga 90526-serienummer från både nya Crystal-filen och sparade Klar-rader
    const renewedSerials = extractRenewedSerials(combined);

    // Steg 2 & 3: Prioritera nya Crystal-rader (fräsch data), rensa äldre 83322/87613 som matchar 90526 100 %,
    // och deduplicera enbart på normaliserat Individ (kasta ALDRIG bort olika Individ som råkar dela Serienr/platshållare).
    const seenIndivids = new Set();
    const seenNoIndividKeys = new Set();
    const kept = [];
    let removedOldCount = 0;
    let removedSwapCount = 0;
    let duplicateSkippedCount = 0;
    let crystal90526Count = 0;
    let keptPreservedCount = 0;

    const processList = (list, isPreserved) => {
      list.forEach(r => {
        if (!r || typeof r !== 'object') return;
        const art = String(r.artikel || '').trim();
        const normInd = String(r.individ || '').trim().toUpperCase();
        const rawSer = String(r.serienr || '').trim();
        const normSer = rawSer.toUpperCase();

        // Skrotningskod "Byte av artikelnummer" är ej en fysisk maskin (serienumret finns på annan individ)
        if (art !== RENEWAL_ARTICLE && isArticleSwapScrap(r)) {
          removedSwapCount++;
          return;
        }

        if (art !== RENEWAL_ARTICLE && isValidSerial(rawSer) && renewedSerials.has(normSer)) {
          removedOldCount++;
          return;
        }

        if (normInd) {
          if (seenIndivids.has(normInd)) {
            duplicateSkippedCount++;
            return;
          }
          seenIndivids.add(normInd);
        } else {
          const fallbackKey = `${art}|${normSer}|${String(r.anskaffningsdatum || '').trim()}`;
          if (seenNoIndividKeys.has(fallbackKey)) {
            duplicateSkippedCount++;
            return;
          }
          seenNoIndividKeys.add(fallbackKey);
        }

        if (art === RENEWAL_ARTICLE) crystal90526Count++;
        if (isPreserved) keptPreservedCount++;
        kept.push(r);
      });
    };

    processList(incoming, false);
    processList(preserved, true);

    return { records: kept, removedOldCount, removedSwapCount, duplicateSkippedCount, crystal90526Count, keptPreservedCount };
  }

  function deduplicateRenewedRecords(records) {
    return mergeAndDeduplicateRecords(records, []);
  }

  function getWorkStatusDef(id) {
    return WORK_STATUSES.find(s => s.id === id) || WORK_STATUSES[0];
  }

  function enrichRecord(rec, trackingMap, leadDays, todayDate) {
    const origIndivid = rec.individ || '';
    const origArtikel = rec.artikel || '';
    const origBenamning = rec.benamning || '';
    const origSerienr = rec.serienr || '';
    const key = origIndivid || origSerienr;
    const upperKey = key ? key.toUpperCase() : '';
    const validOrigSer = isValidSerial(origSerienr);
    const upperSer = validOrigSer ? origSerienr.toUpperCase() : '';
    const track = trackingMap[key]
      || (upperKey && upperKey !== key ? trackingMap[upperKey] : null)
      || (validOrigSer ? (trackingMap[`SER:${origSerienr}`] || (upperSer !== origSerienr ? trackingMap[`SER:${upperSer}`] : null)) : null)
      || {};
    const isCrystalRenewal = origArtikel === RENEWAL_ARTICLE;
    const hasExplicitStatus = WORK_STATUSES.some(s => s.id === track.status);
    const workStatus = hasExplicitStatus
      ? track.status
      : (isCrystalRenewal ? 'klar' : 'ej_paborjad');
    const note = track.note || '';
    const updatedAt = track.updatedAt || '';

    const refDate = todayDate instanceof Date ? todayDate : getTodayLocal();
    const isDeleted = isDeletedStatus(workStatus);
    const isKlar = isKlarStatus(workStatus);
    const isManualKlarBehall = workStatus === 'klar_behall' && !isCrystalRenewal;
    const isRenewed = workStatus === 'klar';
    let klarYear = '';
    let individ = origIndivid;
    let artikel = origArtikel;
    let benamning = origBenamning;
    let serienr = origSerienr;
    let missingSerienrOnKlar = false;

    if (isRenewed) {
      klarYear = track.klarYear
        || (updatedAt && /^\d{4}/.test(updatedAt) ? updatedAt.slice(2, 4) : String(refDate.getFullYear()).slice(-2));
      artikel = RENEWAL_ARTICLE;
      benamning = RENEWAL_BENAMNING;
      if (origArtikel === RENEWAL_ARTICLE) {
        // Redan omregistrerad i Crystal-filen – dubblera inte årsprefix
        individ = origIndivid;
        serienr = '';
      } else if (validOrigSer) {
        individ = `${klarYear}${origSerienr}`;
        serienr = '';
      } else {
        missingSerienrOnKlar = true;
        serienr = '';
      }
    }

    const isRenewalArticle = isCrystalRenewal || artikel === RENEWAL_ARTICLE || isRenewed;
    const licenseYears = isRenewalArticle ? RENEWAL_LICENSE_YEARS : LICENSE_YEARS;
    const dueDate = addYearsIso(rec.anskaffningsdatum, licenseYears);
    const diffDays = dueDate ? diffDaysIso(dueDate, refDate) : null;
    const dueMonth = dueDate ? dueDate.slice(0, 7) : '';

    const isArticleSwap = origArtikel !== RENEWAL_ARTICLE && isArticleSwapScrap(rec);
    const hasScrapCode = Boolean(rec.skrotningskod && rec.skrotningskod.toLowerCase() !== 'ej skrotad');
    const isScrappedStatus = rec.individstatus.toLowerCase() === 'skrotad';
    const normIndStatus = String(rec.individstatus || '').trim().toLowerCase();
    const isUthyrd = !isDeleted && !isArticleSwap && !isKlar && !isRenewalArticle && normIndStatus === UTHYRD_INDIVID_STATUS;
    const isOnLager = !isDeleted && !isArticleSwap && !isKlar && !isRenewalArticle && normIndStatus === LAGER_INDIVID_STATUS;
    const isOtherStatus = !isDeleted && !isArticleSwap && !isKlar && !isRenewalArticle && !isUthyrd && !isOnLager;
    const isHalfScrapped = !isArticleSwap && hasScrapCode && (!isScrappedStatus || rec.restvarde > 0);

    let bucket = 'ok';
    if (isDeleted) {
      bucket = 'deleted';
    } else if (isArticleSwap) {
      bucket = 'excluded_swap';
    } else if (isManualKlarBehall) {
      bucket = 'klar_behall';
    } else if (isKlar) {
      bucket = 'klar';
    } else if (diffDays !== null && diffDays <= 0) {
      bucket = 'overdue';
    } else if (diffDays !== null && diffDays <= leadDays) {
      bucket = 'soon';
    } else {
      bucket = 'ok';
    }

    // Fysisk maskin (räknas i Alla maskiner) = aktiv, ej Byte av artikelnummer, ej 90526 (varken från Crystal eller omvandlad till Klar 90526)
    const isPhysicalMachine = !isDeleted && !isArticleSwap && !isRenewalArticle && bucket !== 'klar';

    return {
      ...rec,
      individ,
      artikel,
      benamning,
      serienr,
      origIndivid,
      origArtikel,
      origBenamning,
      origSerienr,
      isCrystalRenewal,
      isRenewalArticle,
      isPhysicalMachine,
      licenseYears,
      isManualKlarBehall,
      isArticleSwap,
      isDeleted,
      isRenewed,
      isUthyrd,
      isOnLager,
      isOtherStatus,
      klarYear,
      missingSerienrOnKlar,
      _key: key,
      workStatus,
      note,
      updatedAt,
      dueDate,
      dueMonth,
      diffDays,
      hasScrapCode,
      isScrappedStatus,
      isHalfScrapped,
      bucket
    };
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }

  // ==================== TILLSTÅND ====================
  const savedData = safeReadJSON(STORAGE_KEYS.data, null);
  const savedSettings = safeReadJSON(STORAGE_KEYS.settings, {});

  const state = {
    fileName: savedData?.fileName || '',
    importedAt: savedData?.importedAt || '',
    skippedGapRows: savedData?.skippedGapRows || 0,
    records: Array.isArray(savedData?.records) ? savedData.records : [],
    tracking: sanitizeTrackingMap(safeReadJSON(STORAGE_KEYS.tracking, {})),
    klarHistory: Array.isArray(safeReadJSON(STORAGE_KEYS.klarHistory, [])) ? safeReadJSON(STORAGE_KEYS.klarHistory, []) : [],
    leadDays: Number(savedSettings.leadDays) > 0 ? Number(savedSettings.leadDays) : 30,
    lastResetAt: savedSettings.lastResetAt || '',
    activeTab: 'overdue', // 'overdue' | 'soon' | 'uthyrd' | 'lager' | 'other' | 'klar' | 'klar_behall' | 'all'
    showMonthPanel: false,
    showKlarHistoryPanel: false,
    scrapFilter: 'all', // 'all' | 'HAS_SCRAP' | 'ANOMALIES' | 'NO_SCRAP' | <exact skrotningskod>
    monthFilter: '',
    artFilter: 'all',
    individStatusFilter: 'all',
    workStatusFilter: 'all',
    searchQuery: '',
    currentPage: 1,
    pageSize: window.portalPagination ? window.portalPagination.getPageSize('evondosLicens', 25) : 25,
    subMode: (function () {
      try { return localStorage.getItem('portal_evondos_submode') === 'crystal' ? 'crystal' : 'licens'; } catch (e) { return 'licens'; }
    })(),
    initialized: false
  };

  function saveImportData() {
    safeWriteJSON(STORAGE_KEYS.data, {
      fileName: state.fileName,
      importedAt: state.importedAt,
      skippedGapRows: state.skippedGapRows,
      records: state.records
    });
  }

  function saveTracking() {
    state.tracking = sanitizeTrackingMap(state.tracking);
    safeWriteJSON(STORAGE_KEYS.tracking, state.tracking);
  }

  function saveKlarHistory() {
    safeWriteJSON(STORAGE_KEYS.klarHistory, state.klarHistory);
  }

  function saveSettings() {
    safeWriteJSON(STORAGE_KEYS.settings, { leadDays: state.leadDays, lastResetAt: state.lastResetAt || '' });
  }

  function getEnrichedAll() {
    const today = getTodayLocal();
    return state.records.map(r => enrichRecord(r, state.tracking, state.leadDays, today));
  }

  function getPermanentKlarRawRecords() {
    const today = getTodayLocal();
    const kept = [];
    state.records.forEach(raw => {
      const enr = enrichRecord(raw, state.tracking, state.leadDays, today);
      if (!enr.isDeleted && (enr.bucket === 'klar' || enr.bucket === 'klar_behall')) {
        kept.push(raw);
      }
    });
    return kept;
  }

  function notifyCloudSync() {
    if (typeof window.syncEvondosLicensToCloud === 'function') {
      window.syncEvondosLicensToCloud(api.getCloudState());
    }
  }

  function matchesScrapFilter(x, scrapFilter) {
    if (scrapFilter === 'all') return true;
    if (scrapFilter === 'HAS_SCRAP') return x.hasScrapCode;
    if (scrapFilter === 'ANOMALIES') return x.isHalfScrapped;
    if (scrapFilter === 'NO_SCRAP') return !x.hasScrapCode;
    return x.skrotningskod === scrapFilter;
  }

  function matchesSearchQuery(x, q) {
    const trimmed = String(q || '').trim().toLowerCase();
    if (!trimmed) return true;
    const fields = [
      x.individ,
      x.origIndivid,
      x.artikel,
      x.origArtikel,
      x.benamning,
      x.serienr,
      x.origSerienr,
      x.anskaffningsdatum,
      x.dueDate,
      x.individstatus,
      x.skrotningskod,
      x.note
    ];
    if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
      return window.portalLiveFilter.matches(fields, trimmed);
    }
    const hay = fields.join(' ').toLowerCase();
    return trimmed.split(/\s+/).filter(Boolean).every(tok => hay.includes(tok));
  }

  function getFiltered(all) {
    const q = state.searchQuery.trim().toLowerCase();
    const showDeletedOnly = state.workStatusFilter === 'raderad';
    return all.filter(x => {
      if (x.isArticleSwap) return false;
      if (showDeletedOnly) {
        if (!x.isDeleted) return false;
      } else {
        if (x.isDeleted) return false;
        // Vid aktiv sökning söker vi globalt över alla aktiva maskiner (inkl. Klar 90526 & Lager 87) så man alltid hittar maskinen
        if (!q) {
          if (state.activeTab === 'overdue' && x.bucket !== 'overdue') return false;
          if (state.activeTab === 'soon' && x.bucket !== 'soon') return false;
          if (state.activeTab === 'uthyrd' && !x.isUthyrd) return false;
          if (state.activeTab === 'lager' && !x.isOnLager) return false;
          if (state.activeTab === 'other' && !x.isOtherStatus) return false;
          if (state.activeTab === 'klar' && x.bucket !== 'klar') return false;
          if (state.activeTab === 'klar_behall' && x.bucket !== 'klar_behall') return false;
          // "Alla maskiner" visar endast fysiska maskiner (aldrig 90526), om man inte uttryckligen filtrerat på 90526 / Klar
          if (state.activeTab === 'all' && !x.isPhysicalMachine && state.artFilter !== RENEWAL_ARTICLE && state.workStatusFilter !== 'klar') return false;
        }
      }

      if (!matchesScrapFilter(x, state.scrapFilter)) return false;
      if (state.monthFilter && x.dueMonth !== state.monthFilter) return false;
      if (state.artFilter !== 'all' && x.artikel !== state.artFilter) return false;
      if (state.individStatusFilter !== 'all' && x.individstatus !== state.individStatusFilter) return false;
      if (state.workStatusFilter !== 'all' && x.workStatus !== state.workStatusFilter) return false;

      if (q && !matchesSearchQuery(x, q)) return false;
      return true;
    }).sort((a, b) => {
      // Sortera tidigast utgående licens överst
      if (a.diffDays === null && b.diffDays === null) return 0;
      if (a.diffDays === null) return 1;
      if (b.diffDays === null) return -1;
      return a.diffDays - b.diffDays;
    });
  }

  function getScrapFilterLabel(val) {
    if (val === 'HAS_SCRAP') return 'Alla med skrotningskod';
    if (val === 'ANOMALIES') return '⚠️ Bara avvikelser';
    if (val === 'NO_SCRAP') return 'Ej skrotad / utan kod';
    return val;
  }

  function getActiveFilterBadges() {
    const badges = [];
    if (state.monthFilter) {
      badges.push({
        label: `Månad: ${state.monthFilter}`,
        clearJs: "window.portalEvondosLicens.setMonthFilter('')"
      });
    }
    if (state.artFilter !== 'all') {
      const artSuffix = state.artFilter === '83322' ? ' (E300)'
        : state.artFilter === '87613' ? ' (Anna)'
        : state.artFilter === RENEWAL_ARTICLE ? ` (${RENEWAL_BENAMNING})`
        : '';
      badges.push({
        label: `Artikel: ${state.artFilter}${artSuffix}`,
        clearJs: "window.portalEvondosLicens.setArtFilter('all')"
      });
    }
    if (state.individStatusFilter !== 'all') {
      badges.push({
        label: `Individstatus: ${state.individStatusFilter}`,
        clearJs: "window.portalEvondosLicens.setIndividStatusFilter('all')"
      });
    }
    if (state.workStatusFilter !== 'all') {
      const wsDef = getWorkStatusDef(state.workStatusFilter);
      badges.push({
        label: `Licensstatus: ${wsDef.filterLabel || wsDef.label}`,
        clearJs: "window.portalEvondosLicens.setWorkStatusFilter('all')"
      });
    }
    if (state.scrapFilter !== 'all') {
      badges.push({
        label: `Skrotningskod: ${getScrapFilterLabel(state.scrapFilter)}`,
        clearJs: "window.portalEvondosLicens.setScrapFilter('all')"
      });
    }
    if (state.searchQuery.trim()) {
      badges.push({
        label: `Sök: "${state.searchQuery.trim()}"`,
        clearJs: "window.portalEvondosLicens.setSearch('')"
      });
    }
    return badges;
  }

  function getViewMeta() {
    if (state.workStatusFilter === 'raderad') {
      return { title: 'Raderade maskiner', desc: 'Manuellt raderade rader (dolda från alla aktiva vyer och exporter). Ändra Licensstatus för att återställa.' };
    }
    if (state.searchQuery.trim()) {
      return { title: `Sökresultat: "${state.searchQuery.trim()}"`, desc: 'Söker automatiskt över alla aktiva maskiner (inkl. Klar och Klar (behåll ID) Lager 87).' };
    }
    switch (state.activeTab) {
      case 'overdue':
        return { title: 'Passerat 3 år', desc: 'Fysiska maskiner vars 3-årsgräns har passerats och som inte är markerade som Klar.' };
      case 'soon':
        return { title: `Snart dags (inom ${state.leadDays} dgr)`, desc: 'Fysiska maskiner som når 3-årsgränsen inom vald framförhållning.' };
      case 'uthyrd':
        return { title: 'Uthyrd', desc: 'Ej klarmarkerade maskiner med individstatus "Uthyrd" (exkl. 90526 och Klar).' };
      case 'lager':
        return { title: 'På lager (Individen finns på lager)', desc: 'Ej klarmarkerade maskiner med individstatus "Individen finns på lager" (exkl. 90526 och Klar).' };
      case 'other':
        return { title: 'Skrotad / Övriga', desc: 'Ej klarmarkerade maskiner som varken är "Uthyrd" eller "Individen finns på lager" (exkl. Byte av artikelnummer).' };
      case 'klar':
        return { title: 'Klar (90526 · +1 år)', desc: '1-åriga licensförlängningar på artikel 90526 (ej fysiska maskiner – räknas ej in i Alla maskiner).' };
      case 'klar_behall':
        return { title: 'Klar (behåll ID) Lager 87', desc: 'Fysiska maskiner som manuellt markerats som Klar (behåll ID) Lager 87 med oförändrat ID.' };
      default:
        return { title: 'Alla fysiska maskiner', desc: 'Samtliga aktiva fysiska maskiner (exkl. 90526, Byte av artikelnummer och manuellt raderade).' };
    }
  }

  // ==================== LÄGESVÄXLARE ====================
  function syncPageTitle() {
    const view = document.getElementById('view-evondosLicens');
    if (!view || view.classList.contains('hidden')) return;
    const titleEl = document.getElementById('portal-page-title');
    const subEl = document.getElementById('portal-page-subtitle');
    if (state.subMode === 'crystal') {
      if (titleEl) titleEl.textContent = 'Individinfo från Crystal';
      if (subEl) subEl.textContent = 'Ofiltrerad inventering & skrotningsanalys';
    } else {
      if (titleEl) titleEl.textContent = 'Evondos Licens';
      if (subEl) subEl.textContent = 'Licensplanering';
    }
  }

  function renderSubModeSwitcher() {
    const isLicens = state.subMode !== 'crystal';
    return `
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div class="inline-flex items-center p-1 rounded-2xl bg-slate-900/90 border border-slate-700/80 shadow-sm">
          <button type="button" onclick="window.portalEvondosLicens.setSubMode('licens')"
            class="px-4 py-2 rounded-xl text-xs font-extrabold transition inline-flex items-center gap-2 ${isLicens ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30' : 'text-slate-400 hover:text-white'}">
            <i class="fa-solid fa-calendar-check"></i>
            <span>Evondos Licens</span>
          </button>
          <button type="button" onclick="window.portalEvondosLicens.setSubMode('crystal')"
            class="px-4 py-2 rounded-xl text-xs font-extrabold transition inline-flex items-center gap-2 ${!isLicens ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30' : 'text-slate-400 hover:text-white'}">
            <i class="fa-solid fa-database"></i>
            <span>Individinfo från Crystal</span>
          </button>
        </div>
      </div>
    `;
  }

  // ==================== RENDERING ====================
  function render() {
    const root = document.getElementById('evondos-licens-root');
    if (!root) return;
    syncPageTitle();

    if (state.subMode === 'crystal') {
      root.innerHTML = `${renderSubModeSwitcher()}<div id="crystal-individinfo-root"></div>`;
      if (window.portalCrystalIndividinfo) {
        window.portalCrystalIndividinfo.render();
        if (typeof window.portalCrystalIndividinfo.initStorage === 'function') {
          window.portalCrystalIndividinfo.initStorage().then(() => {
            if (state.subMode === 'crystal') window.portalCrystalIndividinfo.render();
          });
        }
      }
      return;
    }

    const hasData = state.records.length > 0;
    const all = getEnrichedAll();

    if (!hasData) {
      root.innerHTML = `${renderSubModeSwitcher()}
        <div class="bg-white dark:bg-slate-800/95 p-6 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-4">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/25 shrink-0">
                <i class="fa-solid fa-calendar-check text-lg"></i>
              </div>
              <div>
                <h2 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">Evondos Licens</h2>
                <p class="text-xs text-slate-500 dark:text-slate-400">Licensplanering – ladda upp din Crystal-rapport (.xlsx/.xls) för 3-årsbevakning, 90526-avstämning och ren Excel-export.</p>
              </div>
            </div>
          </div>

          <div id="ev-dropzone" class="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-600 hover:border-indigo-500 dark:hover:border-indigo-400 bg-slate-50/80 dark:bg-slate-900/60 p-10 text-center transition">
            <input id="ev-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalEvondosLicens.handleFileInput(event)" />
            <input id="ev-klar90526-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalEvondosLicens.handleKlar90526Input(event)" />
            <input id="ev-lager87-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalEvondosLicens.handleLager87Input(event)" />
            <div class="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center text-2xl mb-3">
              <i class="fa-solid fa-file-excel"></i>
            </div>
            <div class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">Dra och släpp din Crystal-fil här, eller klicka för att välja</div>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-lg mx-auto">
              Rensar automatiskt bort tomrader, sidrubriker och Byte av artikelnummer, beräknar 3-årsdatum för alla fysiska maskiner (83322 &amp; 87613) samt flyttar 90526 automatiskt till Klar.
            </p>
            <div class="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button type="button" onclick="document.getElementById('ev-file-input').click()"
                class="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm shadow-emerald-600/25 transition inline-flex items-center gap-2">
                <i class="fa-solid fa-upload"></i>
                <span>Importera Crystal-fil (.xlsx / .xls)</span>
              </button>
              <button type="button" onclick="document.getElementById('ev-klar90526-input').click()"
                class="h-10 px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-300 border border-emerald-500/40 text-xs font-bold transition inline-flex items-center gap-2"
                title="Importera Excel/CSV med Individ eller Serienr (t.ex. Serial/Lot Number) för att automatiskt flytta nya maskiner till Klar (90526)">
                <i class="fa-solid fa-circle-check"></i>
                <span>Importera Klar (90526)</span>
              </button>
              <button type="button" onclick="document.getElementById('ev-lager87-input').click()"
                class="h-10 px-4 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-600 dark:text-teal-300 border border-teal-500/40 text-xs font-bold transition inline-flex items-center gap-2"
                title="Importera 83322 / 87613 från annat system så de automatiskt flyttas till Klar (behåll ID) Lager 87">
                <i class="fa-solid fa-warehouse"></i>
                <span>Importera Lager 87</span>
              </button>
            </div>
          </div>
        </div>
      `;
      bindDropzone();
      return;
    }

    const today = getTodayLocal();
    const todayYm = toIsoDate(today).slice(0, 7);
    const cutoff = new Date(today.getTime() + state.leadDays * 86400000);
    const cutoffYm = toIsoDate(cutoff).slice(0, 7);

    const activeAll = all.filter(x => !x.isDeleted && !x.isArticleSwap);
    const physicalAll = activeAll.filter(x => x.isPhysicalMachine);
    const cntDeleted = all.filter(x => x.isDeleted).length;
    const cntOverdue = physicalAll.filter(x => x.bucket === 'overdue').length;
    const cntSoon = physicalAll.filter(x => x.bucket === 'soon').length;
    const cntUthyrd = physicalAll.filter(x => x.isUthyrd).length;
    const cntLager = physicalAll.filter(x => x.isOnLager).length;
    const cntOther = physicalAll.filter(x => x.isOtherStatus).length;
    const cntKlar = activeAll.filter(x => x.bucket === 'klar').length;
    const cntKlarBehall = physicalAll.filter(x => x.bucket === 'klar_behall').length;
    const cntScrap = physicalAll.filter(x => x.hasScrapCode).length;
    const cntHalfScrapped = physicalAll.filter(x => x.isHalfScrapped).length;

    // Unika artiklar & individstatus med antal för dropdowns (fysiska maskiner)
    const artCounts = {};
    const indStatusCounts = {};
    physicalAll.forEach(x => {
      if (x.artikel) artCounts[x.artikel] = (artCounts[x.artikel] || 0) + 1;
      if (x.individstatus) indStatusCounts[x.individstatus] = (indStatusCounts[x.individstatus] || 0) + 1;
    });
    const uniqueArts = Object.keys(artCounts).sort();
    const uniqueIndStatus = Object.keys(indStatusCounts).sort((a, b) => (indStatusCounts[b] - indStatusCounts[a]) || a.localeCompare(b, 'sv'));

    // Månadsprognos per YYYY-MM (fysiska maskiner)
    const byMonth = {};
    physicalAll.forEach(x => {
      if (!x.dueMonth) return;
      if (!byMonth[x.dueMonth]) byMonth[x.dueMonth] = { total: 0, remaining: 0 };
      byMonth[x.dueMonth].total++;
      if (!isKlarStatus(x.workStatus)) byMonth[x.dueMonth].remaining++;
    });
    const months = Object.keys(byMonth).sort();

    // Filtrera + sidindela
    const filtered = getFiltered(all);
    const trimmedQ = state.searchQuery.trim().toLowerCase();
    const deletedSearchMatches = (trimmedQ && !filtered.length && state.workStatusFilter !== 'raderad')
      ? all.filter(x => x.isDeleted && matchesSearchQuery(x, trimmedQ)).length
      : 0;
    const totalRestvarde = filtered.reduce((sum, x) => sum + (x.restvarde || 0), 0);
    const activeBadges = getActiveFilterBadges();
    const viewMeta = getViewMeta();

    const pag = (window.portalPagination && typeof window.portalPagination.paginate === 'function')
      ? window.portalPagination.paginate(filtered, state.currentPage, state.pageSize)
      : {
          slice: state.pageSize === 'all' ? filtered : filtered.slice(0, Number(state.pageSize) || 25),
          page: 1,
          totalPages: 1,
          start: filtered.length ? 1 : 0,
          end: filtered.length,
          total: filtered.length
        };
    state.currentPage = pag.page;
    const visibleRows = pag.slice;

    // Skrotningskoder för chip-vyn (fysiska maskiner)
    const scrapCounts = {};
    physicalAll.filter(x => x.hasScrapCode).forEach(x => {
      scrapCounts[x.skrotningskod] = (scrapCounts[x.skrotningskod] || 0) + 1;
    });

    const viewCards = [
      {
        id: 'overdue',
        icon: '🔴',
        title: 'Passerat 3 år',
        count: cntOverdue,
        sub: 'Förläng nu',
        activeCls: 'border-rose-500 bg-rose-500/15 ring-1 ring-rose-500/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-rose-500/60',
        numCls: 'text-rose-500 dark:text-rose-400'
      },
      {
        id: 'soon',
        icon: '🟡',
        title: 'Snart dags',
        count: cntSoon,
        sub: `Inom ${state.leadDays} dgr`,
        activeCls: 'border-amber-500 bg-amber-500/15 ring-1 ring-amber-500/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-amber-500/60',
        numCls: 'text-amber-500 dark:text-amber-400'
      },
      {
        id: 'uthyrd',
        icon: '🏠',
        title: 'Uthyrd',
        count: cntUthyrd,
        sub: 'Uthyrda maskiner',
        activeCls: 'border-violet-500 bg-violet-500/15 ring-1 ring-violet-500/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-violet-500/60',
        numCls: 'text-violet-500 dark:text-violet-400'
      },
      {
        id: 'lager',
        icon: '📦',
        title: 'På lager',
        count: cntLager,
        sub: 'Individen finns på lager',
        activeCls: 'border-sky-500 bg-sky-500/15 ring-1 ring-sky-500/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-sky-500/60',
        numCls: 'text-sky-500 dark:text-sky-400'
      },
      {
        id: 'other',
        icon: '🗑️',
        title: 'Skrotad / Övriga',
        count: cntOther,
        sub: 'Ej uthyrd / ej lager',
        activeCls: 'border-slate-400 bg-slate-500/15 ring-1 ring-slate-400/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-slate-400',
        numCls: 'text-slate-600 dark:text-slate-300'
      },
      {
        id: 'klar',
        icon: '🟢',
        title: 'Klar',
        count: cntKlar,
        sub: 'Förlängda 90526 (+1 år)',
        activeCls: 'border-emerald-500 bg-emerald-500/15 ring-1 ring-emerald-500/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-emerald-500/60',
        numCls: 'text-emerald-500 dark:text-emerald-400'
      },
      {
        id: 'klar_behall',
        icon: '🩵',
        title: 'Klar (behåll ID) Lager 87',
        count: cntKlarBehall,
        sub: 'Oförändrat ID',
        activeCls: 'border-teal-500 bg-teal-500/15 ring-1 ring-teal-500/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-teal-500/60',
        numCls: 'text-teal-500 dark:text-teal-400'
      },
      {
        id: 'all',
        icon: '📋',
        title: 'Alla maskiner',
        count: physicalAll.length,
        sub: 'Fysiska maskiner',
        activeCls: 'border-indigo-500 bg-indigo-500/15 ring-1 ring-indigo-500/40',
        idleCls: 'border-slate-200 dark:border-slate-700/80 hover:border-indigo-400',
        numCls: 'text-slate-900 dark:text-white'
      }
    ];

    root.innerHTML = `${renderSubModeSwitcher()}
      <div class="bg-white dark:bg-slate-800/95 p-5 sm:p-6 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 space-y-4">
        <!-- Topprad: Titel + Import/Export -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-4">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/25 shrink-0">
              <i class="fa-solid fa-calendar-check text-lg"></i>
            </div>
            <div class="min-w-0">
              <h2 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">Evondos Licens</h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 truncate">
                Licensplanering • Fil: <strong class="text-slate-700 dark:text-slate-200">${esc(state.fileName)}</strong>
                ${state.importedAt ? ` • Importerad ${esc(state.importedAt)}` : ''}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <input id="ev-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalEvondosLicens.handleFileInput(event)" />
            <input id="ev-klar90526-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalEvondosLicens.handleKlar90526Input(event)" />
            <input id="ev-lager87-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="window.portalEvondosLicens.handleLager87Input(event)" />
            <button type="button" onclick="document.getElementById('ev-file-input').click()"
              class="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm shadow-emerald-600/25 transition inline-flex items-center gap-1.5">
              <i class="fa-solid fa-file-excel"></i>
              <span>Importera Crystal-fil</span>
            </button>
            <button type="button" onclick="document.getElementById('ev-klar90526-input').click()"
              class="h-9 px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-300 border border-emerald-500/40 text-xs font-bold transition inline-flex items-center gap-1.5"
              title="Importera Excel/CSV med Individ eller Serienr (t.ex. Serial/Lot Number) så nya maskiner automatiskt flyttas till Klar (90526) utan dubbletter">
              <i class="fa-solid fa-circle-check"></i>
              <span>Importera Klar (90526)</span>
            </button>
            <button type="button" onclick="document.getElementById('ev-lager87-input').click()"
              class="h-9 px-3.5 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-600 dark:text-teal-300 border border-teal-500/40 text-xs font-bold transition inline-flex items-center gap-1.5"
              title="Importera 83322 / 87613 från annat system så de automatiskt flyttas till Klar (behåll ID) Lager 87 (kan köras flera gånger i rad)">
              <i class="fa-solid fa-warehouse"></i>
              <span>Importera Lager 87</span>
            </button>
            <button type="button" onclick="window.portalEvondosLicens.openExportPreview()"
              class="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-sm shadow-indigo-600/25 transition inline-flex items-center gap-1.5">
              <i class="fa-solid fa-download"></i>
              <span>Exportera alla</span>
            </button>
            <button type="button" onclick="window.portalEvondosLicens.clearImport()"
              class="h-9 w-9 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 dark:text-rose-400 flex items-center justify-center transition" title="Rensa ej klarmarkerade rader (Klar &amp; Klar behåll ID Lager 87 behålls alltid kvar)">
              <i class="fa-solid fa-trash-can text-xs"></i>
            </button>
          </div>
        </div>

        <!-- LAGER 1: 8 RENA VYKORT (2x4-grid, kort = flikar) -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          ${viewCards.map(c => {
            const isActive = state.activeTab === c.id;
            return `
              <button type="button" onclick="window.portalEvondosLicens.setTab('${c.id}')"
                class="text-left rounded-2xl bg-slate-50 dark:bg-slate-900/70 border p-3 transition ${isActive ? c.activeCls : c.idleCls}">
                <div class="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span class="truncate">${c.icon} ${c.title}</span>
                </div>
                <div class="text-lg font-extrabold font-mono tabular-nums mt-0.5 ${c.numCls}">${c.count} st</div>
                <div class="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">${c.sub}</div>
              </button>
            `;
          }).join('')}
        </div>

        <!-- LAGER 2: SAMLAD FILTER- OCH FRAMFÖRHÅLLNINGSPANEL -->
        <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-3">
          <!-- Rad A: Framförhållning + Fällbar Månadsprognos-knapp -->
          <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200/80 dark:border-slate-800">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 mr-1">
                <i class="fa-solid fa-clock text-amber-400"></i>
                <span>Framförhållning:</span>
              </span>
              ${LEAD_PRESETS.map(p => `
                <button type="button" onclick="window.portalEvondosLicens.setLeadDays(${p.days})"
                  class="h-7 px-2.5 rounded-lg text-xs font-semibold border transition ${state.leadDays === p.days
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'}">
                  ${p.label}
                </button>
              `).join('')}
              <label class="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 ml-1">
                <span>Eget:</span>
                <input type="number" min="1" max="1095" value="${state.leadDays}"
                  onchange="window.portalEvondosLicens.setLeadDays(this.value)"
                  class="w-16 h-7 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 font-mono font-bold text-center text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50" />
                <span>dgr</span>
              </label>
              <span class="text-[11px] text-slate-500 dark:text-slate-400 hidden lg:inline ml-1">
                (t.o.m. <strong class="font-mono text-slate-700 dark:text-slate-200">${toIsoDate(cutoff)}</strong>)
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              ${state.klarHistory.length ? `
                <button type="button" onclick="window.portalEvondosLicens.toggleKlarHistoryPanel()"
                  class="h-7 px-3 rounded-lg text-xs font-bold border transition inline-flex items-center gap-1.5 ${state.showKlarHistoryPanel
                    ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/25'}"
                  title="Visa klarmarkerade maskiner vars status du ändrat – och ta tillbaka med 1 klick">
                  <i class="fa-solid fa-rotate-left"></i>
                  <span>Ändrade klara (${state.klarHistory.length})</span>
                </button>
              ` : ''}
                <button type="button" onclick="window.portalEvondosLicens.resetAllTracking()"
                  class="h-7 px-2.5 rounded-lg text-xs font-semibold border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 dark:text-rose-300 transition inline-flex items-center gap-1.5"
                  title="Nollställ sparade manuella statusar och historik (börja rent och synka till molnet)">
                  <i class="fa-solid fa-broom text-[10px]"></i>
                  <span>Nollställ statusar</span>
                </button>
              ${months.length ? `
                <button type="button" onclick="window.portalEvondosLicens.toggleMonthPanel()"
                  class="h-7 px-3 rounded-lg text-xs font-semibold border transition inline-flex items-center gap-1.5 ${state.showMonthPanel || state.monthFilter
                    ? 'bg-sky-500/15 text-sky-500 dark:text-sky-300 border-sky-500/40'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'}">
                  <i class="fa-solid fa-calendar-days"></i>
                  <span>Månadsprognos (${months.length} mån)</span>
                  <i class="fa-solid fa-chevron-${state.showMonthPanel ? 'up' : 'down'} text-[10px]"></i>
                </button>
              ` : ''}
            </div>
          </div>

          <!-- Fällbar panel: Ändrade klara (Ta tillbaka med 1 klick) -->
          ${state.showKlarHistoryPanel && state.klarHistory.length ? `
            <div class="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-bold text-amber-600 dark:text-amber-300 inline-flex items-center gap-1.5">
                  <i class="fa-solid fa-rotate-left"></i>
                  <span>Klarmarkerade maskiner vars status du ändrat (klicka Ta tillbaka för att återställa):</span>
                </span>
                <div class="flex items-center gap-2">
                  <button type="button" onclick="window.portalEvondosLicens.clearKlarHistory()" class="px-2 py-0.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 dark:text-rose-300 text-[11px] font-bold transition">Rensa historik</button>
                  <button type="button" onclick="window.portalEvondosLicens.toggleKlarHistoryPanel()" class="text-xs font-semibold text-slate-400 hover:text-slate-200 transition">Stäng ×</button>
                </div>
              </div>
              <div class="divide-y divide-amber-500/20 max-h-52 overflow-y-auto">
                ${state.klarHistory.map(h => `
                  <div class="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div class="flex flex-wrap items-center gap-2 min-w-0">
                      <span class="font-mono font-bold text-slate-900 dark:text-white">${esc(h.individ || h.key)}</span>
                      ${h.artikel ? `<span class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300">${esc(h.artikel)}</span>` : ''}
                      <span class="text-slate-500 dark:text-slate-400">Var: <strong class="text-emerald-600 dark:text-emerald-300">${esc(h.prevLabel || h.prevStatus)}</strong> → Nu: <strong>${esc(h.newLabel || h.newStatus)}</strong></span>
                      ${h.changedAt ? `<span class="text-[10px] text-slate-400">(${esc(String(h.changedAt).slice(0, 10))})</span>` : ''}
                    </div>
                    <button type="button" onclick="window.portalEvondosLicens.restoreFromKlarHistory('${esc(h.key)}')"
                      class="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition inline-flex items-center gap-1 shrink-0">
                      <i class="fa-solid fa-rotate-left text-[10px]"></i>
                      <span>Ta tillbaka</span>
                    </button>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <!-- Fällbar Månadsprognos (hopfälld som standard för ren arbetsyta) -->
          ${state.showMonthPanel && months.length ? `
            <div class="rounded-xl bg-white/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-semibold text-slate-600 dark:text-slate-300">
                  Klicka på en månad för att direkt visa alla fysiska maskiner med 3-årsgräns den månaden:
                </span>
                ${state.monthFilter ? `
                  <button type="button" onclick="window.portalEvondosLicens.setMonthFilter('')" class="text-xs font-bold text-rose-400 hover:text-rose-300 transition">
                    Rensa månad (${esc(state.monthFilter)}) ×
                  </button>
                ` : ''}
              </div>
              <div class="flex flex-wrap gap-1.5">
                ${months.map(m => {
                  const active = state.monthFilter === m;
                  const info = byMonth[m];
                  const isPast = m <= todayYm;
                  const isSoonMonth = !isPast && m <= cutoffYm;
                  return `
                    <button type="button" onclick="window.portalEvondosLicens.setMonthFilter('${m}')"
                      class="px-2.5 py-1 rounded-lg text-xs font-mono border transition ${active
                        ? 'bg-indigo-600 text-white border-indigo-500 font-bold shadow-sm'
                        : isPast
                          ? 'bg-rose-500/10 text-rose-500 dark:text-rose-300 border-rose-500/30 hover:border-rose-400'
                          : isSoonMonth
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30 hover:border-amber-400'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'}">
                      <span>${m}:</span> <strong>${info.total} st</strong>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}

          <!-- Rad B: Alla filter samlade och tydligt märkta -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <label class="block">
              <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">Artikel</span>
              <select onchange="window.portalEvondosLicens.setArtFilter(this.value)"
                class="w-full h-8 px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <option value="all" ${state.artFilter === 'all' ? 'selected' : ''}>Alla artiklar (${physicalAll.length} st)</option>
                ${uniqueArts.map(a => `<option value="${esc(a)}" ${state.artFilter === a ? 'selected' : ''}>${esc(a)}${a === '83322' ? ' – E300' : a === '87613' ? ' – Anna' : a === RENEWAL_ARTICLE ? ` – ${RENEWAL_BENAMNING}` : ''} (${artCounts[a]} st)</option>`).join('')}
              </select>
            </label>

            <label class="block">
              <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">Individstatus</span>
              <select onchange="window.portalEvondosLicens.setIndividStatusFilter(this.value)"
                class="w-full h-8 px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <option value="all" ${state.individStatusFilter === 'all' ? 'selected' : ''}>Alla individstatus (${physicalAll.length} st)</option>
                ${uniqueIndStatus.map(s => `<option value="${esc(s)}" ${state.individStatusFilter === s ? 'selected' : ''}>${esc(s)} (${indStatusCounts[s]} st)</option>`).join('')}
              </select>
            </label>

            <label class="block">
              <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">Licensstatus</span>
              <select onchange="window.portalEvondosLicens.setWorkStatusFilter(this.value)"
                class="w-full h-8 px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <option value="all" ${state.workStatusFilter === 'all' ? 'selected' : ''}>Alla licensstatus</option>
                ${WORK_STATUSES.map(ws => {
                  const lbl = ws.id === 'raderad'
                    ? `${ws.filterLabel || ws.label}${cntDeleted ? ` (${cntDeleted} st)` : ''}`
                    : (ws.filterLabel || ws.label);
                  return `<option value="${ws.id}" ${state.workStatusFilter === ws.id ? 'selected' : ''}>${lbl}</option>`;
                }).join('')}
              </select>
            </label>

            <label class="block">
              <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">Skrotningskod</span>
              <select onchange="window.portalEvondosLicens.setScrapFilter(this.value)"
                class="w-full h-8 px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <option value="all" ${state.scrapFilter === 'all' ? 'selected' : ''}>Alla</option>
                <option value="HAS_SCRAP" ${state.scrapFilter === 'HAS_SCRAP' ? 'selected' : ''}>Alla med skrotningskod (${cntScrap} st)</option>
                <option value="ANOMALIES" ${state.scrapFilter === 'ANOMALIES' ? 'selected' : ''}>⚠️ Bara avvikelser (${cntHalfScrapped} st)</option>
                <option value="NO_SCRAP" ${state.scrapFilter === 'NO_SCRAP' ? 'selected' : ''}>Ej skrotad / utan kod (${physicalAll.length - cntScrap} st)</option>
                ${Object.entries(scrapCounts).sort((a, b) => b[1] - a[1]).map(([code, cnt]) =>
                  `<option value="${esc(code)}" ${state.scrapFilter === code ? 'selected' : ''}>${esc(code)} (${cnt} st)</option>`
                ).join('')}
              </select>
            </label>

            <label class="block">
              <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">3-årsmånad</span>
              <select onchange="window.portalEvondosLicens.setMonthDropdown(this.value)"
                class="w-full h-8 px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 font-mono">
                <option value="" ${!state.monthFilter ? 'selected' : ''}>Alla månader</option>
                ${months.map(m => `<option value="${m}" ${state.monthFilter === m ? 'selected' : ''}>${m} (${byMonth[m].total} st)</option>`).join('')}
              </select>
            </label>

            <label class="block">
              <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">Sök</span>
              <div class="relative">
                <i class="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[11px]"></i>
                <input id="ev-search-input" type="text" value="${esc(state.searchQuery)}"
                  oninput="window.portalEvondosLicens.setSearch(this.value)"
                  placeholder="Individ, serienr, kod..."
                  class="w-full h-8 pl-8 pr-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50" />
              </div>
            </label>
          </div>

          <!-- Aktiva filter-brickor + Rensa alla filter (visas bara när filter är aktiva) -->
          ${activeBadges.length ? `
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">Aktiva filter:</span>
                ${activeBadges.map(b => `
                  <button type="button" onclick="${b.clearJs}"
                    class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-500 dark:text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25 transition">
                    <span>${esc(b.label)}</span>
                    <span class="font-bold">×</span>
                  </button>
                `).join('')}
              </div>
              <button type="button" onclick="window.portalEvondosLicens.clearAllFilters()"
                class="h-7 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 dark:text-rose-300 border border-rose-500/30 text-[11px] font-bold transition">
                Rensa alla filter
              </button>
            </div>
          ` : ''}
        </div>

        <!-- Tydlig rad som alltid förklarar vad tabellen visar just nu -->
        <div class="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-extrabold text-slate-900 dark:text-white">${esc(viewMeta.title)}</span>
            <span class="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-500 dark:text-indigo-300 font-mono font-bold text-[11px]">${filtered.length} maskiner</span>
            <span class="text-slate-500 dark:text-slate-400 hidden md:inline">– ${esc(viewMeta.desc)}</span>
          </div>
        </div>

        <!-- LAGER 3: TABELL -->
        <div class="rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-x-auto bg-slate-50/40 dark:bg-slate-900/50">
          <table class="w-full text-xs text-left border-collapse">
            <thead class="bg-slate-100 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th class="py-2.5 px-3 whitespace-nowrap">${state.activeTab === 'klar' ? '1-årsstatus' : '3-årsstatus'}</th>
                <th class="py-2.5 px-3 whitespace-nowrap">Licensstatus</th>
                <th class="py-2.5 px-3 whitespace-nowrap">Individ</th>
                <th class="py-2.5 px-3 whitespace-nowrap">Artikel</th>
                <th class="py-2.5 px-3 whitespace-nowrap">Serienr</th>
                <th class="py-2.5 px-3 whitespace-nowrap">${state.activeTab === 'klar' ? 'Anskaffning → +1 år' : 'Anskaffning → +3 år'}</th>
                <th class="py-2.5 px-3 whitespace-nowrap">Individstatus</th>
                <th class="py-2.5 px-3 whitespace-nowrap">Skrotningskod</th>
                <th class="py-2.5 px-3 whitespace-nowrap text-right">Restvärde</th>
                <th class="py-2.5 px-3 whitespace-nowrap">Notering</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200/70 dark:divide-slate-800/80">
              ${visibleRows.length ? visibleRows.map(x => {
                const wsDef = getWorkStatusDef(x.workStatus);
                let licBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200/70 dark:bg-slate-800 text-slate-500">Saknar datum</span>';
                if (x.isDeleted) {
                  licBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-500 dark:text-rose-300 border border-rose-500/30">🗑️ Raderad</span>';
                } else if (x.bucket === 'klar_behall') {
                  licBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-500/15 text-teal-600 dark:text-teal-300 border border-teal-500/30">🩵 Klar (behåll ID) Lager 87</span>';
                } else if (x.bucket === 'klar') {
                  licBadge = x.isCrystalRenewal
                    ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 dark:text-emerald-300 border border-emerald-500/30" title="Automatiskt klarmarkerad från artikel 90526 i Crystal">✅ Klar • Crystal</span>'
                    : '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 dark:text-emerald-300 border border-emerald-500/30">✅ Klar</span>';
                } else if (x.diffDays !== null && x.diffDays <= 0) {
                  licBadge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-500 dark:text-rose-300 border border-rose-500/30 tabular-nums">🔴 ${Math.abs(x.diffDays)} dgr över</span>`;
                } else if (x.diffDays !== null && x.diffDays <= state.leadDays) {
                  licBadge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 tabular-nums">🟡 ${x.diffDays} dgr kvar</span>`;
                } else if (x.diffDays !== null) {
                  licBadge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 tabular-nums">🟢 ${x.diffDays} dgr kvar</span>`;
                }

                return `
                  <tr class="hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition">
                    <td class="py-2 px-3 whitespace-nowrap">${licBadge}</td>
                    <td class="py-2 px-3 whitespace-nowrap">
                      <select onchange="window.portalEvondosLicens.setRowWorkStatus('${esc(x._key)}', '${esc(x.origSerienr)}', this.value)"
                        class="h-7 px-2 rounded-lg text-[11px] font-bold border cursor-pointer focus:outline-none ${wsDef.cls}">
                        ${WORK_STATUSES.map(ws => `<option value="${ws.id}" ${x.workStatus === ws.id ? 'selected' : ''} class="bg-slate-900 text-white">${ws.label}</option>`).join('')}
                      </select>
                    </td>
                    <td class="py-2 px-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      <div class="inline-flex items-center gap-1.5">
                        <span class="${x.isRenewed ? 'text-emerald-500 dark:text-emerald-300' : ''}">${esc(x.individ)}</span>
                        ${x.missingSerienrOnKlar ? '<span class="text-[10px] text-amber-400" title="Saknar serienummer – behöll ursprungligt individnr">⚠️</span>' : ''}
                        <button type="button" onclick="window.portalEvondosLicens.copyCell('${esc(x.individ)}', this)"
                          class="w-6 h-6 rounded-md bg-slate-200/70 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-400 flex items-center justify-center transition" title="Kopiera individnr">
                          <i class="fa-regular fa-copy text-[10px]"></i>
                        </button>
                      </div>
                      ${x.isRenewed && x.origIndivid && x.origIndivid !== x.individ ? `<div class="text-[10px] font-normal text-slate-400">f.d. ${esc(x.origIndivid)}</div>` : ''}
                    </td>
                    <td class="py-2 px-3 whitespace-nowrap">
                      <div>
                        <span class="px-2 py-0.5 rounded-md font-mono font-bold text-[11px] ${x.artikel === RENEWAL_ARTICLE ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-300 border border-emerald-500/30' : x.artikel === '87613' ? 'bg-sky-500/15 text-sky-400' : 'bg-indigo-500/15 text-indigo-400'}">${esc(x.artikel)}</span>
                        <span class="text-[11px] text-slate-500 dark:text-slate-400 ml-1">${x.artikel === '83322' ? 'E300' : x.artikel === '87613' ? 'Anna' : x.artikel === RENEWAL_ARTICLE ? RENEWAL_BENAMNING : ''}</span>
                      </div>
                      ${x.isRenewed && x.origArtikel && x.origArtikel !== x.artikel ? `<div class="text-[10px] text-slate-400 mt-0.5">f.d. ${esc(x.origArtikel)}</div>` : ''}
                    </td>
                    <td class="py-2 px-3 font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      ${x.serienr ? `
                        <div class="inline-flex items-center gap-1.5">
                          <span>${esc(x.serienr)}</span>
                          <button type="button" onclick="window.portalEvondosLicens.copyCell('${esc(x.serienr)}', this)"
                            class="w-6 h-6 rounded-md bg-slate-200/70 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-400 flex items-center justify-center transition" title="Kopiera serienr">
                            <i class="fa-regular fa-copy text-[10px]"></i>
                          </button>
                        </div>
                      ` : '<span class="text-slate-400">–</span>'}
                    </td>
                    <td class="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      ${esc(x.anskaffningsdatum || '–')} <span class="text-slate-400">→</span> <strong class="text-slate-900 dark:text-white">${esc(x.dueDate || '–')}</strong>
                    </td>
                    <td class="py-2 px-3 whitespace-nowrap text-slate-700 dark:text-slate-200">${esc(x.individstatus)}</td>
                    <td class="py-2 px-3 whitespace-nowrap">
                      <span class="${x.hasScrapCode ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-400'}">${esc(x.skrotningskod || '–')}</span>
                      ${x.isHalfScrapped ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold" title="Har skrotningskod men står ej som Skrotad eller har Restvärde > 0 kr">⚠️ Kontrollera</span>` : ''}
                    </td>
                    <td class="py-2 px-3 font-mono tabular-nums text-right whitespace-nowrap text-slate-800 dark:text-slate-100">${fmtKr(x.restvarde)}</td>
                    <td class="py-2 px-3 whitespace-nowrap">
                      <input type="text" value="${esc(x.note)}" placeholder="Notering..."
                        onchange="window.portalEvondosLicens.setRowNote('${esc(x._key)}', '${esc(x.origSerienr)}', this.value)"
                        class="w-32 h-7 px-2 rounded-lg bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                    </td>
                  </tr>
                `;
              }).join('') : `
                <tr>
                  <td colspan="10" class="py-10 text-center space-y-2.5 text-slate-500 dark:text-slate-400">
                    <div>Inga maskiner i vyn <strong>${esc(viewMeta.title)}</strong>${activeBadges.length ? ' med dina aktiva filter.' : '.'}</div>
                    ${deletedSearchMatches > 0 ? `
                      <div>
                        <button type="button" onclick="window.portalEvondosLicens.setWorkStatusFilter('raderad')"
                          class="h-8 px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 border border-amber-500/40 text-xs font-bold transition">
                          🗑️ Hittades bland Raderade (${deletedSearchMatches} st) – klicka för att visa
                        </button>
                      </div>
                    ` : ''}
                    ${activeBadges.length ? `
                      <button type="button" onclick="window.portalEvondosLicens.clearAllFilters()"
                        class="h-8 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition">
                        Rensa alla filter
                      </button>
                    ` : ''}
                  </td>
                </tr>
              `}
            </tbody>
          </table>
        </div>

        <!-- Sidindelning + Restvärdesumma -->
        <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div id="ev-pagination-wrap" class="flex-1"></div>
          <div class="text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl">
            💰 Summa restvärde i vyn: <strong class="font-mono text-slate-900 dark:text-white ml-1">${fmtKr(totalRestvarde)}</strong>
          </div>
        </div>
      </div>
    `;

    // Rendera portalens gemensamma sidindelning (inkl. "Visa rader: Alla")
    const pagWrap = document.getElementById('ev-pagination-wrap');
    if (pagWrap && window.portalPagination && typeof window.portalPagination.renderBarHtml === 'function') {
      pagWrap.innerHTML = window.portalPagination.renderBarHtml({
        total: pag.total,
        page: pag.page,
        totalPages: pag.totalPages,
        start: pag.start,
        end: pag.end,
        pageSize: state.pageSize,
        onPage: 'window.portalEvondosLicens.setPage',
        onSize: 'window.portalEvondosLicens.setPageSize'
      });
    } else if (pagWrap) {
      pagWrap.innerHTML = `<span class="text-xs text-slate-400">Visar ${visibleRows.length} av ${filtered.length} maskiner</span>`;
    }
  }

  function bindDropzone() {
    const dz = document.getElementById('ev-dropzone');
    if (!dz) return;
    dz.addEventListener('dragover', e => {
      e.preventDefault();
      dz.classList.add('border-indigo-400', 'bg-indigo-500/5');
    });
    dz.addEventListener('dragleave', () => {
      dz.classList.remove('border-indigo-400', 'bg-indigo-500/5');
    });
    dz.addEventListener('drop', e => {
      e.preventDefault();
      dz.classList.remove('border-indigo-400', 'bg-indigo-500/5');
      const file = e.dataTransfer?.files?.[0];
      if (file) readUploadedFile(file);
    });
  }

  function readUploadedFile(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      if (typeof window.showToast === 'function') window.showToast('Excel-biblioteket (XLSX) saknas.');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = new Uint8Array(e.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const aoa = window.XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
        const { records: rawRecords, skippedGapRows } = parseCrystalAoa(aoa);
        if (!rawRecords.length) {
          if (typeof window.showToast === 'function') window.showToast('Hittade inga maskinrader i filen.');
          return;
        }
        // Varje 90526-rad som finns i nya Crystal-filen ska alltid in i Klar-kortet (nollställ ev. gammal raderad-spärr)
        let trackingUpdated = false;
        rawRecords.forEach(r => {
          if (String(r?.artikel || '').trim() !== RENEWAL_ARTICLE) return;
          const k = String(r.individ || r.serienr || '').trim();
          const ser = String(r.serienr || '').trim();
          if (k && state.tracking[k] && isDeletedStatus(state.tracking[k].status)) {
            delete state.tracking[k];
            trackingUpdated = true;
          }
          if (ser && state.tracking[`SER:${ser}`] && isDeletedStatus(state.tracking[`SER:${ser}`].status)) {
            delete state.tracking[`SER:${ser}`];
            trackingUpdated = true;
          }
        });
        if (trackingUpdated) saveTracking();

        const preservedKlar = getPermanentKlarRawRecords();
        const {
          records,
          removedOldCount,
          removedSwapCount,
          duplicateSkippedCount,
          crystal90526Count,
          keptPreservedCount
        } = mergeAndDeduplicateRecords(rawRecords, preservedKlar);
        state.fileName = file.name;
        state.importedAt = new Date().toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
        state.skippedGapRows = skippedGapRows;
        state.records = records;
        state.currentPage = 1;
        state.monthFilter = '';
        saveImportData();
        notifyCloudSync();
        render();
        if (typeof window.showToast === 'function') {
          const parts = [];
          if (crystal90526Count > 0) parts.push(`${crystal90526Count} st 90526 → Klar`);
          if (removedSwapCount > 0) parts.push(`${removedSwapCount} st Byte av artikelnummer bortfiltrerade`);
          if (removedOldCount > 0) parts.push(`${removedOldCount} st äldre rader bortrensade`);
          if (duplicateSkippedCount > 0) parts.push(`${duplicateSkippedCount} st dubbletter förhindrade`);
          if (keptPreservedCount > 0) parts.push(`${keptPreservedCount} st sparade klara bevarade`);
          const physCount = records.filter(r => String(r.artikel || '').trim() !== RENEWAL_ARTICLE).length;
          if (parts.length) {
            window.showToast(`Importerade ${physCount} fysiska maskiner (${parts.join(', ')})!`);
          } else {
            window.showToast(`Importerade ${physCount} fysiska maskiner!`);
          }
        }
      } catch (err) {
        if (typeof window.showToast === 'function') window.showToast('Kunde inte läsa Crystal-filen: ' + (err?.message || 'Okänt fel'));
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function parseLager87Aoa(aoa, options = {}) {
    if (!Array.isArray(aoa) || !aoa.length) return { entries: [], count: 0 };
    const allow90526 = Boolean(options.allow90526);

    let headerIdx = -1;
    let headers = [];
    for (let i = 0; i < Math.min(aoa.length, 40); i++) {
      const row = aoa[i];
      if (!Array.isArray(row)) continue;
      const norm = row.map(normalizeHeader);
      const hasIndivid = norm.some(h => h === 'individ' || h === 'individnr' || h === 'individnummer' || h === 'individ-nr' || h === 'individ nr');
      const hasSerienr = norm.some(h =>
        h === 'serienr' || h === 'serienummer' || h === 'serial' || h === 'serie-nr'
        || h.includes('serial/lot') || h.includes('serial / lot') || h.includes('serial number')
      );
      if (hasIndivid || hasSerienr) {
        headerIdx = i;
        headers = norm;
        break;
      }
    }

    const entries = [];
    const seen = new Set();

    if (headerIdx !== -1) {
      const colOf = (names, excludeSubstr = '') => {
        for (const n of names) {
          const idx = headers.indexOf(n);
          if (idx !== -1 && (!excludeSubstr || !headers[idx].includes(excludeSubstr))) return idx;
        }
        for (const n of names) {
          const idx = headers.findIndex(h => h.includes(n) && (!excludeSubstr || !h.includes(excludeSubstr)));
          if (idx !== -1) return idx;
        }
        return -1;
      };

      const idxIndivid = colOf(['individ', 'individnr', 'individnummer', 'individ-nr', 'individ nr'], 'status');
      const idxSerienr = colOf(['serienr', 'serienummer', 'serial/lot', 'serial / lot', 'serial number', 'serial', 'serie-nr']);
      const idxArtikel = colOf(['artikel', 'artnr', 'artikelnummer', 'artikelnr', 'art.nr'], 'status');

      for (let r = headerIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!Array.isArray(row)) continue;
        const individ = idxIndivid !== -1 ? String(row[idxIndivid] ?? '').trim() : '';
        const serienr = idxSerienr !== -1 ? String(row[idxSerienr] ?? '').trim() : '';
        const artikel = idxArtikel !== -1 ? String(row[idxArtikel] ?? '').trim() : '';

        if (!individ && !serienr) continue;
        if (
          normalizeHeader(individ) === 'individ'
          || normalizeHeader(serienr) === 'serienr'
          || normalizeHeader(serienr).includes('serial/lot')
        ) continue;
        if (!allow90526 && artikel === RENEWAL_ARTICLE) continue;

        const dedupKey = `${individ.toUpperCase()}|${serienr.toUpperCase()}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        entries.push({ individ, serienr, artikel });
      }
    } else {
      // Reserv: enkel 1- eller 2-kolumnslista utan rubrikrad (individnr eller serienr)
      for (let r = 0; r < aoa.length; r++) {
        const row = aoa[r];
        if (!Array.isArray(row)) continue;
        const c0 = String(row[0] ?? '').trim();
        const c1 = row.length > 1 ? String(row[1] ?? '').trim() : '';
        if (!c0 && !c1) continue;
        if (normalizeHeader(c0) === 'individ' || normalizeHeader(c0) === 'serienr') continue;
        const individ = c0;
        const serienr = c1 && isValidSerial(c1) ? c1 : '';
        const dedupKey = `${individ.toUpperCase()}|${serienr.toUpperCase()}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        entries.push({ individ, serienr, artikel: '' });
      }
    }

    return { entries, count: entries.length };
  }

  function applyLager87Entries(entries) {
    const nowIso = new Date().toISOString();
    const byIndivid = new Map();
    const bySerial = new Map();

    state.records.forEach(rec => {
      if (!rec || isArticleSwapScrap(rec)) return;
      const normInd = String(rec.individ || '').trim().toUpperCase();
      const rawSer = String(rec.serienr || '').trim();
      const normSer = rawSer.toUpperCase();
      if (normInd) byIndivid.set(normInd, rec);
      if (isValidSerial(rawSer)) {
        if (!bySerial.has(normSer)) bySerial.set(normSer, []);
        bySerial.get(normSer).push(rec);
      }
    });

    let newlyMatchedCount = 0;
    let alreadyKlarCount = 0;
    let savedForFutureCount = 0;
    let skipped90526Count = 0;

    entries.forEach(item => {
      if (String(item.artikel || '').trim() === RENEWAL_ARTICLE) {
        skipped90526Count++;
        return;
      }
      const rawInd = String(item.individ || '').trim();
      const rawSer = String(item.serienr || '').trim();
      const normInd = rawInd.toUpperCase();
      const normSer = rawSer.toUpperCase();

      const matchedRecs = [];
      if (normInd && byIndivid.has(normInd)) {
        matchedRecs.push(byIndivid.get(normInd));
      } else if (isValidSerial(rawSer) && bySerial.has(normSer)) {
        matchedRecs.push(...bySerial.get(normSer));
      } else if (isValidSerial(rawInd) && bySerial.has(normInd)) {
        // Om en 1-kolumnslista innehöll serienummer i kolumn 0
        matchedRecs.push(...bySerial.get(normInd));
      }

      if (matchedRecs.length) {
        matchedRecs.forEach(rec => {
          if (String(rec.artikel || '').trim() === RENEWAL_ARTICLE) {
            skipped90526Count++;
            return;
          }
          const recKey = rec.individ || rec.serienr;
          const validRecSer = isValidSerial(rec.serienr);
          const existing = state.tracking[recKey] || (validRecSer ? state.tracking[`SER:${rec.serienr}`] : null) || {};
          if (existing.status === 'klar') {
            skipped90526Count++;
            return;
          }
          if (existing.status === 'klar_behall') {
            alreadyKlarCount++;
            return;
          }
          const nextEntry = {
            ...existing,
            status: 'klar_behall',
            updatedAt: nowIso
          };
          delete nextEntry.klarYear;
          state.tracking[recKey] = nextEntry;
          if (validRecSer) state.tracking[`SER:${rec.serienr}`] = nextEntry;
          newlyMatchedCount++;
        });
      } else {
        // Spara för framtida Crystal-importer (rör aldrig befintlig 'klar' 90526)
        let saved = false;
        if (rawInd) {
          const ex = state.tracking[rawInd] || {};
          if (ex.status === 'klar') {
            skipped90526Count++;
            return;
          }
          if (ex.status === 'klar_behall') {
            alreadyKlarCount++;
            return;
          }
          state.tracking[rawInd] = { ...ex, status: 'klar_behall', updatedAt: nowIso };
          delete state.tracking[rawInd].klarYear;
          saved = true;
        }
        if (isValidSerial(rawSer)) {
          const serKey = `SER:${rawSer}`;
          const ex = state.tracking[serKey] || {};
          if (ex.status !== 'klar') {
            state.tracking[serKey] = { ...ex, status: 'klar_behall', updatedAt: nowIso };
            delete state.tracking[serKey].klarYear;
            saved = true;
          }
        }
        if (saved) savedForFutureCount++;
      }
    });

    saveTracking();
    notifyCloudSync();
    return { newlyMatchedCount, alreadyKlarCount, savedForFutureCount, skipped90526Count };
  }

  function readLager87File(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      if (typeof window.showToast === 'function') window.showToast('Excel-biblioteket (XLSX) saknas.');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = new Uint8Array(e.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        const targetSheetName = wb.SheetNames.find(n => /lager\s*87|behåll/i.test(n)) || wb.SheetNames[0];
        const sheet = wb.Sheets[targetSheetName];
        const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        const { entries } = parseLager87Aoa(aoa);
        if (!entries.length) {
          if (typeof window.showToast === 'function') window.showToast('Hittade inga individ- eller serienummer i Lager 87-filen.');
          return;
        }
        const { newlyMatchedCount, alreadyKlarCount, savedForFutureCount } = applyLager87Entries(entries);
        render();
        if (typeof window.showToast === 'function') {
          const parts = [];
          parts.push(`${newlyMatchedCount} nya → Klar (behåll ID) Lager 87`);
          if (alreadyKlarCount > 0) parts.push(`${alreadyKlarCount} st redan klara`);
          if (savedForFutureCount > 0) parts.push(`${savedForFutureCount} st sparade inför nästa Crystal-import`);
          window.showToast(`Lager 87: ${parts.join(', ')}!`);
        }
      } catch (err) {
        if (typeof window.showToast === 'function') window.showToast('Kunde inte läsa Lager 87-filen: ' + (err?.message || 'Okänt fel'));
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function applyKlar90526Entries(entries) {
    const today = getTodayLocal();
    const nowIso = new Date().toISOString();
    const defaultYY = String(today.getFullYear()).slice(-2);

    // Samla alla redan klara (både 90526 och Lager 87) så vi hoppar över dem 100 % utan dubbletter
    const existingRenewedSerials = extractRenewedSerials(state.records);
    const existingKlarIndivids = new Set();
    const existingKlarSerials = new Set(existingRenewedSerials);
    const byIndivid = new Map();
    const bySerial = new Map();

    state.records.forEach(rec => {
      if (!rec || isArticleSwapScrap(rec)) return;
      const enr = enrichRecord(rec, state.tracking, state.leadDays, today);
      const normInd = String(rec.individ || '').trim().toUpperCase();
      const rawSer = String(rec.serienr || '').trim();
      const normSer = rawSer.toUpperCase();

      if (!enr.isDeleted && (enr.bucket === 'klar' || enr.bucket === 'klar_behall')) {
        if (normInd) existingKlarIndivids.add(normInd);
        if (enr.individ) existingKlarIndivids.add(String(enr.individ).trim().toUpperCase());
        if (isValidSerial(rawSer)) existingKlarSerials.add(normSer);
      }
      if (normInd) byIndivid.set(normInd, rec);
      if (isValidSerial(rawSer)) {
        if (!bySerial.has(normSer)) bySerial.set(normSer, []);
        bySerial.get(normSer).push(rec);
      }
    });

    let newlyMatchedCount = 0;
    let skippedExistingCount = 0;
    let savedForFutureCount = 0;
    const touchedKeys = new Set();

    entries.forEach(item => {
      const rawInd = String(item.individ || '').trim();
      const rawSer = String(item.serienr || '').trim();
      const normInd = rawInd.toUpperCase();
      const normSer = rawSer.toUpperCase();

      // Strikt år+serienr-tolkning (t.ex. "26PP022809" -> år 26 + PP022809, ALDRIG 7-siffrigt individnr som "2195194"!)
      const parsedYr = parseYearPrefixedSerial(rawInd);
      const strippedSerFromInd = parsedYr ? parsedYr.serial : '';
      const entryYear = parsedYr ? parsedYr.year : defaultYY;

      // 100 % skydd: finns Individ eller Serienr redan i Klar eller Klar (behåll ID) Lager 87 -> hoppa över!
      if (
        (normInd && existingKlarIndivids.has(normInd))
        || (isValidSerial(rawSer) && existingKlarSerials.has(normSer))
        || (isValidSerial(rawInd) && existingKlarSerials.has(normInd))
        || (strippedSerFromInd && existingKlarSerials.has(strippedSerFromInd))
      ) {
        skippedExistingCount++;
        return;
      }

      const matchedRecs = [];
      if (normInd && byIndivid.has(normInd)) {
        matchedRecs.push(byIndivid.get(normInd));
      } else if (isValidSerial(rawSer) && bySerial.has(normSer)) {
        matchedRecs.push(...bySerial.get(normSer));
      } else if (isValidSerial(rawInd) && bySerial.has(normInd)) {
        matchedRecs.push(...bySerial.get(normInd));
      } else if (strippedSerFromInd && bySerial.has(strippedSerFromInd)) {
        matchedRecs.push(...bySerial.get(strippedSerFromInd));
      }

      if (matchedRecs.length) {
        matchedRecs.forEach(rec => {
          const recKey = rec.individ || rec.serienr;
          const normRecKey = String(recKey || '').trim().toUpperCase();
          if (!recKey || touchedKeys.has(normRecKey)) {
            skippedExistingCount++;
            return;
          }
          const enr = enrichRecord(rec, state.tracking, state.leadDays, today);
          if (!enr.isDeleted && (enr.bucket === 'klar' || enr.bucket === 'klar_behall')) {
            skippedExistingCount++;
            return;
          }

          const validRecSer = isValidSerial(rec.serienr);
          const existing = state.tracking[recKey] || (validRecSer ? state.tracking[`SER:${rec.serienr}`] : null) || {};
          const nextEntry = {
            ...existing,
            status: 'klar',
            klarYear: entryYear,
            updatedAt: nowIso
          };
          state.tracking[recKey] = nextEntry;
          if (validRecSer) {
            state.tracking[`SER:${rec.serienr}`] = nextEntry;
            existingKlarSerials.add(String(rec.serienr).trim().toUpperCase());
          }
          existingKlarIndivids.add(normRecKey);
          touchedKeys.add(normRecKey);
          newlyMatchedCount++;
        });
      } else {
        // Spara för framtida Crystal-import ENDAST om inte redan markerad som Klar / Lager 87 i tracking
        const trackCandidateInd = rawInd ? (state.tracking[rawInd] || state.tracking[normInd] || null) : null;
        const trackCandidateSer = isValidSerial(rawSer) ? (state.tracking[`SER:${rawSer}`] || state.tracking[`SER:${normSer}`] || null) : null;
        if (
          (trackCandidateInd && isKlarStatus(trackCandidateInd.status))
          || (trackCandidateSer && isKlarStatus(trackCandidateSer.status))
        ) {
          skippedExistingCount++;
          return;
        }

        let saved = false;
        const nextEntry = {
          status: 'klar',
          klarYear: entryYear,
          updatedAt: nowIso
        };
        if (rawInd && !touchedKeys.has(normInd)) {
          state.tracking[rawInd] = { ...(trackCandidateInd || {}), ...nextEntry };
          if (parsedYr) {
            state.tracking[`SER:${parsedYr.serial}`] = { ...(state.tracking[`SER:${parsedYr.serial}`] || {}), ...nextEntry };
            existingKlarSerials.add(parsedYr.serial);
          } else if (isValidSerial(rawInd) && /[A-Za-z]/.test(rawInd)) {
            state.tracking[`SER:${rawInd}`] = { ...(state.tracking[`SER:${rawInd}`] || {}), ...nextEntry };
            existingKlarSerials.add(normInd);
          }
          existingKlarIndivids.add(normInd);
          touchedKeys.add(normInd);
          saved = true;
        }
        if (isValidSerial(rawSer) && !existingKlarSerials.has(normSer)) {
          state.tracking[`SER:${rawSer}`] = { ...(trackCandidateSer || {}), ...nextEntry };
          existingKlarSerials.add(normSer);
          saved = true;
        }
        if (saved) savedForFutureCount++;
      }
    });

    saveTracking();
    notifyCloudSync();
    return { newlyMatchedCount, skippedExistingCount, savedForFutureCount };
  }

  function readKlar90526File(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      if (typeof window.showToast === 'function') window.showToast('Excel-biblioteket (XLSX) saknas.');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = new Uint8Array(e.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        // Läs enbart Klar (90526)-bladet om arbetsboken har flera flikar, annars enbart första bladet
        const targetSheetName = wb.SheetNames.find(n => /90526/i.test(n))
          || wb.SheetNames.find(n => /klar/i.test(n) && !/lager\s*87|behåll/i.test(n))
          || wb.SheetNames[0];
        const sheet = wb.Sheets[targetSheetName];
        const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        const { entries } = parseLager87Aoa(aoa, { allow90526: true });
        if (!entries.length) {
          if (typeof window.showToast === 'function') window.showToast('Hittade inga individ- eller serienummer i Klar (90526)-filen.');
          return;
        }
        const { newlyMatchedCount, skippedExistingCount, savedForFutureCount } = applyKlar90526Entries(entries);
        render();
        if (typeof window.showToast === 'function') {
          const parts = [];
          parts.push(`${newlyMatchedCount} nya → Klar (90526)`);
          if (skippedExistingCount > 0) parts.push(`${skippedExistingCount} st hoppades över (fanns redan i Klar/Lager 87)`);
          if (savedForFutureCount > 0) parts.push(`${savedForFutureCount} st sparade inför nästa Crystal-import`);
          window.showToast(`Klar (90526): ${parts.join(', ')}!`);
        }
      } catch (err) {
        if (typeof window.showToast === 'function') window.showToast('Kunde inte läsa Klar (90526)-filen: ' + (err?.message || 'Okänt fel'));
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function buildExportSheets(all, leadDays) {
    const headers = [
      '3-årsstatus',
      'Licensstatus',
      'Individ',
      'F.d. individnr',
      'Artikel',
      'Artikel benämning',
      'Serienr',
      'Anskaffningsdatum',
      '3-årsdatum',
      'Dagar kvar',
      'Individstatus',
      'Skrotningskod',
      'Avvikelse skrot',
      'Restvärde (kr)',
      'Notering'
    ];

    const toRow = x => [
      x.bucket === 'klar' ? 'Klar (90526)' : x.bucket === 'klar_behall' ? 'Klar (behåll ID) Lager 87' : x.bucket === 'overdue' ? 'Passerat 3 år' : x.bucket === 'soon' ? 'Snart dags' : 'OK',
      getWorkStatusDef(x.workStatus).label,
      x.individ,
      x.isRenewed && x.origIndivid && x.origIndivid !== x.individ ? x.origIndivid : '',
      x.artikel,
      x.benamning,
      x.serienr,
      x.anskaffningsdatum,
      x.dueDate,
      x.diffDays !== null ? x.diffDays : '',
      x.individstatus,
      x.skrotningskod,
      x.isHalfScrapped ? 'Kontrollera (ej skrotad / restvärde > 0)' : '',
      x.restvarde,
      x.note
    ];

    const colWidths = [16, 22, 18, 15, 10, 42, 14, 16, 14, 12, 22, 28, 34, 15, 24];

    const active = all.filter(x => !x.isDeleted && !x.isArticleSwap);
    const physical = active.filter(x => x.isPhysicalMachine);
    const klar90526 = active.filter(x => x.bucket === 'klar');
    const klarBehall = physical.filter(x => x.bucket === 'klar_behall');
    const overdue = physical.filter(x => x.bucket === 'overdue');
    const soon = physical.filter(x => x.bucket === 'soon');
    const uthyrd = physical.filter(x => x.isUthyrd);
    const lager = physical.filter(x => x.isOnLager);
    const other = physical.filter(x => x.isOtherStatus);
    const scrap = physical.filter(x => x.hasScrapCode);

    const sheets = [];
    if (overdue.length) sheets.push({ name: 'Passerat 3 år', headers, rows: overdue.map(toRow), colWidths });
    if (soon.length) sheets.push({ name: `Snart dags (${leadDays} dgr)`, headers, rows: soon.map(toRow), colWidths });
    if (uthyrd.length) sheets.push({ name: 'Uthyrd', headers, rows: uthyrd.map(toRow), colWidths });
    if (lager.length) sheets.push({ name: 'På lager', headers, rows: lager.map(toRow), colWidths });
    if (other.length) sheets.push({ name: 'Skrotad & Övriga', headers, rows: other.map(toRow), colWidths });
    if (klar90526.length) sheets.push({ name: 'Klar (90526)', headers, rows: klar90526.map(toRow), colWidths });
    if (klarBehall.length) sheets.push({ name: 'Klar (behåll ID) Lager 87', headers, rows: klarBehall.map(toRow), colWidths });
    if (scrap.length) sheets.push({ name: 'Skrotningskoder', headers, rows: scrap.map(toRow), colWidths });
    sheets.push({ name: 'Alla fysiska maskiner', headers, rows: physical.map(toRow), colWidths });

    return sheets;
  }

  // ==================== PUBLIKT API ====================
  const api = {
    init() {
      if (!state.initialized) {
        state.initialized = true;
        render();
      }
    },

    setSubMode(mode) {
      state.subMode = mode === 'crystal' ? 'crystal' : 'licens';
      try { localStorage.setItem('portal_evondos_submode', state.subMode); } catch (e) {}
      render();
    },

    onTabActivated() {
      if (typeof window.getEvondosLicensCloudSnapshot === 'function') {
        const snap = window.getEvondosLicensCloudSnapshot();
        if (snap) this.applyCloudState(snap);
      }
      this.init();
      render();
    },

    handleFileInput(event) {
      const file = event?.target?.files?.[0];
      if (file) readUploadedFile(file);
      if (event?.target) event.target.value = '';
    },

    handleLager87Input(event) {
      const file = event?.target?.files?.[0];
      if (file) readLager87File(file);
      if (event?.target) event.target.value = '';
    },

    handleKlar90526Input(event) {
      const file = event?.target?.files?.[0];
      if (file) readKlar90526File(file);
      if (event?.target) event.target.value = '';
    },

    clearImport() {
      const preservedKlar = getPermanentKlarRawRecords();
      const msg = preservedKlar.length
        ? `Rensa alla ej klarmarkerade rader? Dina ${preservedKlar.length} sparade maskiner i Klar och Klar (behåll ID) Lager 87 behålls alltid kvar.`
        : 'Rensa den importerade listan? (Dina sparade statusar och noteringar finns kvar inför nästa import.)';
      if (!confirm(msg)) return;
      state.records = preservedKlar;
      state.fileName = preservedKlar.length ? 'Sparade klarmarkeringar' : '';
      state.importedAt = '';
      state.skippedGapRows = 0;
      state.monthFilter = '';
      state.currentPage = 1;
      if (preservedKlar.length && state.activeTab !== 'klar' && state.activeTab !== 'klar_behall') {
        const today = getTodayLocal();
        const hasKlar90526 = preservedKlar.some(r => enrichRecord(r, state.tracking, state.leadDays, today).bucket === 'klar');
        state.activeTab = hasKlar90526 ? 'klar' : 'klar_behall';
      }
      saveImportData();
      notifyCloudSync();
      render();
      if (typeof window.showToast === 'function' && preservedKlar.length) {
        window.showToast(`Rensade ej klarmarkerade rader. ${preservedKlar.length} st i Klar / Lager 87 behölls kvar.`);
      }
    },

    setLeadDays(days) {
      const n = Math.max(1, Math.min(1095, parseInt(days, 10) || 30));
      state.leadDays = n;
      state.currentPage = 1;
      saveSettings();
      notifyCloudSync();
      render();
    },

    setTab(tab) {
      state.activeTab = tab;
      // Rensa krockande delfilter automatiskt så klickat kort alltid visar sina maskiner direkt
      state.monthFilter = '';
      state.workStatusFilter = 'all';
      state.scrapFilter = 'all';
      if (tab === 'lager' || tab === 'uthyrd' || tab === 'other') state.individStatusFilter = 'all';
      state.currentPage = 1;
      render();
    },

    toggleMonthPanel() {
      state.showMonthPanel = !state.showMonthPanel;
      render();
    },

    toggleKlarHistoryPanel() {
      state.showKlarHistoryPanel = !state.showKlarHistoryPanel;
      render();
    },

    clearKlarHistory() {
      if (!confirm('Rensa listan över Ändrade klara? (Påverkar inte nuvarande statusar på maskinerna.)')) return;
      state.klarHistory = [];
      state.showKlarHistoryPanel = false;
      saveKlarHistory();
      notifyCloudSync();
      render();
      if (typeof window.showToast === 'function') window.showToast('Historiken för Ändrade klara har rensats.');
    },

    resetAllTracking() {
      const ok = confirm(
        '⚠️ Nollställ alla sparade manuella statusar och historik?\n\n' +
        'Alla 90526-rader från din Crystal-fil ligger automatiskt kvar i Klar, medan manuella statusar (t.ex. felaktiga Klar/Raderad/Lager 87) och Ändrade klara nollställs på alla enheter via Supabase så du kan börja helt rent.'
      );
      if (!ok) return;
      state.tracking = {};
      state.klarHistory = [];
      state.showKlarHistoryPanel = false;
      state.lastResetAt = new Date().toISOString();
      saveTracking();
      saveKlarHistory();
      saveSettings();
      notifyCloudSync();
      render();
      if (typeof window.showToast === 'function') {
        window.showToast('Alla sparade statusar & historik nollställdes (synkat till molnet). Importera gärna Crystal / Lager 87 igen!');
      }
    },

    restoreFromKlarHistory(key) {
      const idx = state.klarHistory.findIndex(h => h.key === key);
      if (idx === -1) return;
      const item = state.klarHistory[idx];
      const nowIso = new Date().toISOString();

      if (item.wasImplicitCrystalKlar) {
        delete state.tracking[item.key];
        if (isValidSerial(item.origSerienr)) delete state.tracking[`SER:${item.origSerienr}`];
      } else {
        const restored = {
          ...(state.tracking[item.key] || {}),
          status: item.prevStatus,
          updatedAt: nowIso
        };
        if (item.prevStatus === 'klar' && item.prevKlarYear) {
          restored.klarYear = item.prevKlarYear;
        } else {
          delete restored.klarYear;
        }
        state.tracking[item.key] = restored;
        if (isValidSerial(item.origSerienr)) state.tracking[`SER:${item.origSerienr}`] = restored;
      }

      state.klarHistory.splice(idx, 1);
      if (!state.klarHistory.length) state.showKlarHistoryPanel = false;
      saveTracking();
      saveKlarHistory();
      notifyCloudSync();
      render();
      if (typeof window.showToast === 'function') {
        window.showToast(`Tog tillbaka ${item.individ || item.key} till ${item.prevLabel || 'Klar'}!`);
      }
    },

    filterByWorkInProgress() {
      this.setTab('lager');
    },

    openHalfScrapped() {
      state.activeTab = 'all';
      state.scrapFilter = 'ANOMALIES';
      state.currentPage = 1;
      render();
    },

    setMonthFilter(month) {
      const next = (!month || state.monthFilter === month) ? '' : month;
      state.monthFilter = next;
      // Växla till "Alla" när en specifik månad väljs så den aldrig krockar med t.ex. "Snart dags"
      if (next && state.activeTab !== 'all') {
        state.activeTab = 'all';
      }
      state.currentPage = 1;
      render();
    },

    setMonthDropdown(month) {
      state.monthFilter = month || '';
      if (state.monthFilter && state.activeTab !== 'all') {
        state.activeTab = 'all';
      }
      state.currentPage = 1;
      render();
    },

    setArtFilter(val) {
      state.artFilter = val;
      if (val === RENEWAL_ARTICLE && state.activeTab !== 'klar' && state.activeTab !== 'all') {
        state.activeTab = 'all';
      }
      state.currentPage = 1;
      render();
    },

    setIndividStatusFilter(val) {
      state.individStatusFilter = val;
      const normVal = String(val || '').trim().toLowerCase();
      if (state.activeTab === 'lager' && val !== 'all' && normVal !== LAGER_INDIVID_STATUS) {
        state.activeTab = 'all';
      } else if (state.activeTab === 'uthyrd' && val !== 'all' && normVal !== UTHYRD_INDIVID_STATUS) {
        state.activeTab = 'all';
      } else if (state.activeTab === 'other' && val !== 'all' && (normVal === LAGER_INDIVID_STATUS || normVal === UTHYRD_INDIVID_STATUS)) {
        state.activeTab = 'all';
      }
      state.currentPage = 1;
      render();
    },

    setWorkStatusFilter(val) {
      state.workStatusFilter = val;
      // Förhindra krockar mellan Licensstatus-dropdown och nuvarande vykort
      if (isDeletedStatus(val)) {
        state.activeTab = 'all';
      } else if (val === 'klar' && (state.activeTab === 'overdue' || state.activeTab === 'soon' || state.activeTab === 'uthyrd' || state.activeTab === 'lager' || state.activeTab === 'other' || state.activeTab === 'klar_behall')) {
        state.activeTab = 'all';
      } else if (val === 'klar_behall' && (state.activeTab === 'overdue' || state.activeTab === 'soon' || state.activeTab === 'uthyrd' || state.activeTab === 'lager' || state.activeTab === 'other')) {
        state.activeTab = 'all';
      } else if (val !== 'all' && !isKlarStatus(val) && (state.activeTab === 'klar' || state.activeTab === 'klar_behall')) {
        state.activeTab = 'all';
      }
      state.currentPage = 1;
      render();
    },

    setScrapFilter(val) {
      state.scrapFilter = val || 'all';
      // Om nuvarande vy ger 0 träffar med vald skrotningskod men det finns träffar i hela listan, byt automatiskt till "Alla"
      if (state.scrapFilter !== 'all' && state.activeTab !== 'all') {
        const all = getEnrichedAll();
        const inCurrent = getFiltered(all).length;
        if (inCurrent === 0 && all.some(x => matchesScrapFilter(x, state.scrapFilter))) {
          state.activeTab = 'all';
        }
      }
      state.currentPage = 1;
      render();
    },

    clearAllFilters() {
      state.monthFilter = '';
      state.artFilter = 'all';
      state.individStatusFilter = 'all';
      state.workStatusFilter = 'all';
      state.scrapFilter = 'all';
      state.searchQuery = '';
      state.currentPage = 1;
      render();
    },

    setSearch(val) {
      const prevInp = document.getElementById('ev-search-input');
      const hadFocus = document.activeElement === prevInp;
      const selStart = prevInp && typeof prevInp.selectionStart === 'number' ? prevInp.selectionStart : null;
      const selEnd = prevInp && typeof prevInp.selectionEnd === 'number' ? prevInp.selectionEnd : null;

      state.searchQuery = String(val ?? '');
      state.currentPage = 1;
      render();

      const inp = document.getElementById('ev-search-input');
      if (inp) {
        if (window.portalLiveFilter && typeof window.portalLiveFilter.enhanceInput === 'function') {
          window.portalLiveFilter.enhanceInput(inp);
        }
        if (hadFocus || state.searchQuery) {
          inp.focus();
          const posStart = selStart !== null ? Math.min(selStart, inp.value.length) : inp.value.length;
          const posEnd = selEnd !== null ? Math.min(selEnd, inp.value.length) : posStart;
          try { inp.setSelectionRange(posStart, posEnd); } catch (e) {}
        }
      }
    },

    setPage(page) {
      state.currentPage = Math.max(1, parseInt(page, 10) || 1);
      render();
    },

    setPageSize(size) {
      state.pageSize = size === 'all' ? 'all' : (parseInt(size, 10) || 25);
      state.currentPage = 1;
      if (window.portalPagination && typeof window.portalPagination.setPageSize === 'function') {
        window.portalPagination.setPageSize('evondosLicens', state.pageSize);
      }
      render();
    },

    setRowWorkStatus(key, origSerienr, newStatus) {
      if (!WORK_STATUSES.some(s => s.id === newStatus)) return;
      const validSer = isValidSerial(origSerienr);
      const existing = state.tracking[key] || (validSer ? state.tracking[`SER:${origSerienr}`] : null) || {};
      const rawRec = state.records.find(r => (r.individ || r.serienr) === key) || null;
      const isCrystal90526 = Boolean(rawRec && String(rawRec.artikel || '').trim() === RENEWAL_ARTICLE);
      const hasExplicitExisting = WORK_STATUSES.some(s => s.id === existing.status);
      const currentEffectiveStatus = hasExplicitExisting
        ? existing.status
        : (isCrystal90526 ? 'klar' : 'ej_paborjad');

      if (currentEffectiveStatus === newStatus) return;

      // Varning alltid när man ändrar status på en klarmarkerad maskin (Klar / Klar (behåll ID) Lager 87)
      const isCurrentlyKlar = isKlarStatus(currentEffectiveStatus);
      const prevLabel = isCrystal90526 && isKlarStatus(currentEffectiveStatus)
        ? 'Klar (90526 • Crystal)'
        : getWorkStatusDef(currentEffectiveStatus).label;
      const nextLabel = getWorkStatusDef(newStatus).filterLabel || getWorkStatusDef(newStatus).label;
      const displayIndivid = rawRec ? (rawRec.individ || key) : key;

      if (isCurrentlyKlar) {
        const ok = confirm(
          `⚠️ VARNING: Maskinen ${displayIndivid} är markerad som "${prevLabel}".\n\n` +
          `Är du säker på att du verkligen vill ändra dess status till "${nextLabel}"?\n\n` +
          `(Du kan alltid ta tillbaka den senare via knappen "Ändrade klara".)`
        );
        if (!ok) {
          render();
          return;
        }
      }

      const wasTransformedKlar = existing.status === 'klar';
      const today = getTodayLocal();
      const nowIso = new Date().toISOString();
      const entry = {
        ...existing,
        status: newStatus,
        updatedAt: nowIso
      };

      if (newStatus === 'klar') {
        // Lås årets 2-siffriga prefix vid klarmarkering (t.ex. '26' år 2026, '27' år 2027)
        entry.klarYear = wasTransformedKlar && existing.klarYear ? existing.klarYear : String(today.getFullYear()).slice(-2);
      } else {
        delete entry.klarYear;
      }

      if (isCurrentlyKlar) {
        state.klarHistory = [
          {
            key,
            origSerienr: validSer ? origSerienr : '',
            individ: displayIndivid,
            artikel: rawRec ? (rawRec.artikel || '') : '',
            prevStatus: currentEffectiveStatus,
            prevKlarYear: existing.klarYear || '',
            prevLabel,
            wasImplicitCrystalKlar: isCrystal90526 && !hasExplicitExisting,
            newStatus,
            newLabel: nextLabel,
            changedAt: nowIso
          },
          ...state.klarHistory.filter(h => h.key !== key)
        ].slice(0, 100);
        saveKlarHistory();
      } else if (isKlarStatus(newStatus)) {
        // Om man sätter tillbaka till Klar manuellt, rensa eventuell gammal historikpost för samma maskin
        const nextHist = state.klarHistory.filter(h => h.key !== key);
        if (nextHist.length !== state.klarHistory.length) {
          state.klarHistory = nextHist;
          saveKlarHistory();
        }
      }

      state.tracking[key] = entry;
      if (validSer) state.tracking[`SER:${origSerienr}`] = entry;
      saveTracking();
      notifyCloudSync();
      render();

      if (typeof window.showToast === 'function') {
        if (isDeletedStatus(newStatus)) {
          window.showToast(`Raderade ${key} från bevakningen (kan återställas via Licensstatus: Raderad${isCurrentlyKlar ? ' eller Ändrade klara' : ''}).`);
        } else if (newStatus === 'klar' && !wasTransformedKlar) {
          if (validSer) {
            window.showToast(`Klarmarkerad: ${key} → ${entry.klarYear}${origSerienr} (art. ${RENEWAL_ARTICLE}, +1 år)`);
          } else {
            window.showToast(`OBS: Saknar giltigt serienummer – behöll individnr ${key}, ändrade artikel till ${RENEWAL_ARTICLE}.`);
          }
        } else if (newStatus === 'klar_behall') {
          window.showToast(`Klarmarkerad i Lager 87 med oförändrat individnr (${key}).`);
        } else if (isCurrentlyKlar) {
          window.showToast(`Ändrade status på ${displayIndivid} till ${nextLabel} (kan tas tillbaka via "Ändrade klara").`);
        } else if (wasTransformedKlar && newStatus !== 'klar') {
          window.showToast(`Återställde ursprungligt individnr och artikel för ${key}.`);
        }
      }
    },

    setRowNote(key, origSerienr, noteText) {
      const validSer = isValidSerial(origSerienr);
      const existing = state.tracking[key] || (validSer ? state.tracking[`SER:${origSerienr}`] : null) || { status: 'ej_paborjad' };
      const entry = {
        ...existing,
        note: String(noteText ?? '').trim(),
        updatedAt: new Date().toISOString()
      };
      state.tracking[key] = entry;
      if (validSer) state.tracking[`SER:${origSerienr}`] = entry;
      saveTracking();
      notifyCloudSync();
    },

    async copyCell(val, btn) {
      const ok = await copyToClipboard(val);
      if (ok && btn) {
        const orig = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-check text-[10px] text-emerald-400"></i>';
        setTimeout(() => { btn.innerHTML = orig; }, 1000);
      }
    },

    openExportPreview() {
      const all = getEnrichedAll();
      if (!all.length) return;
      const sheets = buildExportSheets(all, state.leadDays);
      const outName = `Evondos_Licens_${new Date().toISOString().slice(0, 10)}.xlsx`;

      if (window.portalExportPreview && typeof window.portalExportPreview.open === 'function') {
        window.portalExportPreview.open({
          title: 'Förhandsvisning inför export – Evondos Licens',
          fileName: outName,
          sheets
        });
      } else if (typeof window.XLSX !== 'undefined') {
        const wb = window.XLSX.utils.book_new();
        sheets.forEach(s => {
          const ws = window.XLSX.utils.aoa_to_sheet([s.headers, ...s.rows]);
          window.XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
        });
        window.XLSX.writeFile(wb, outName);
      }
    },

    // --- Molnsynk (Supabase) ---
    getCloudState() {
      return {
        klarRecords: getPermanentKlarRawRecords(),
        tracking: sanitizeTrackingMap(state.tracking),
        klarHistory: state.klarHistory,
        leadDays: state.leadDays,
        lastResetAt: state.lastResetAt || '',
        updatedAt: new Date().toISOString()
      };
    },

    applyCloudState(cloudData) {
      if (!cloudData || typeof cloudData !== 'object') return;
      let changed = false;

      // Om en annan enhet körde "Nollställ statusar" nyare än vår lokala reset, ersätt tracking/historik rent
      const cloudResetAt = String(cloudData.lastResetAt || '');
      if (cloudResetAt && (!state.lastResetAt || cloudResetAt > state.lastResetAt)) {
        state.lastResetAt = cloudResetAt;
        state.tracking = sanitizeTrackingMap(cloudData.tracking || {});
        state.klarHistory = Array.isArray(cloudData.klarHistory) ? cloudData.klarHistory.slice(0, 100) : [];
        saveTracking();
        saveKlarHistory();
        saveSettings();
        changed = true;
      } else {
        if (cloudData.tracking && typeof cloudData.tracking === 'object') {
          const cleanCloudTrack = sanitizeTrackingMap(cloudData.tracking);
          const mergedTracking = sanitizeTrackingMap(state.tracking);
          Object.entries(cleanCloudTrack).forEach(([k, v]) => {
            const local = mergedTracking[k];
            if (!local || (v.updatedAt && (!local.updatedAt || v.updatedAt > local.updatedAt))) {
              mergedTracking[k] = { ...v };
              changed = true;
            }
          });
          state.tracking = mergedTracking;
          saveTracking();
        }

        if (Array.isArray(cloudData.klarHistory)) {
          const byKey = new Map();
          [...state.klarHistory, ...cloudData.klarHistory].forEach(h => {
            if (!h || !h.key) return;
            const prev = byKey.get(h.key);
            if (!prev || (h.changedAt && (!prev.changedAt || h.changedAt > prev.changedAt))) {
              byKey.set(h.key, h);
            }
          });
          const nextHist = Array.from(byKey.values()).slice(0, 100);
          if (nextHist.length !== state.klarHistory.length) {
            state.klarHistory = nextHist;
            saveKlarHistory();
            changed = true;
          }
        }
      }

      if (Number(cloudData.leadDays) > 0 && Number(cloudData.leadDays) !== state.leadDays) {
        state.leadDays = Number(cloudData.leadDays);
        saveSettings();
        changed = true;
      }

      if (Array.isArray(cloudData.klarRecords) && cloudData.klarRecords.length) {
        const merged = mergeAndDeduplicateRecords(state.records, cloudData.klarRecords);
        if (merged.records.length !== state.records.length || merged.keptPreservedCount > 0 || merged.removedOldCount > 0) {
          state.records = merged.records;
          if (!state.fileName && state.records.length) {
            state.fileName = 'Synkad från molnet';
          }
          saveImportData();
          changed = true;
        }
      }

      if (changed && state.initialized) render();
    },

    // --- Backup ---
    getBackupData() {
      return {
        fileName: state.fileName,
        importedAt: state.importedAt,
        skippedGapRows: state.skippedGapRows,
        records: state.records,
        tracking: state.tracking,
        leadDays: state.leadDays
      };
    },

    restoreBackupData(data) {
      if (!data || typeof data !== 'object') return;
      if (data.tracking && typeof data.tracking === 'object') {
        state.tracking = data.tracking;
        saveTracking();
      }
      if (Number(data.leadDays) > 0) {
        state.leadDays = Number(data.leadDays);
        saveSettings();
      }
      if (Array.isArray(data.records)) {
        const preservedKlar = getPermanentKlarRawRecords();
        const merged = mergeAndDeduplicateRecords(data.records, preservedKlar);
        state.records = merged.records;
        state.fileName = data.fileName || '';
        state.importedAt = data.importedAt || '';
        state.skippedGapRows = data.skippedGapRows || 0;
        saveImportData();
      }
      notifyCloudSync();
      if (state.initialized) render();
    },

    _test: {
      parseCrystalDate,
      addYearsIso,
      parseCurrency,
      parseCrystalAoa,
      isValidSerial,
      parseYearPrefixedSerial,
      sanitizeTrackingMap,
      extractRenewedSerials,
      mergeAndDeduplicateRecords,
      deduplicateRenewedRecords,
      parseLager87Aoa,
      applyLager87Entries,
      applyKlar90526Entries,
      getPermanentKlarRawRecords,
      enrichRecord,
      buildExportSheets,
      getFiltered,
      getEnrichedAll,
      getState: () => ({ ...state })
    }
  };

  window.portalEvondosLicens = api;
})();
