// ==================== EVONDOS GARANTIFLÖDE (SEPARAT FIREBASE: evondosApp) ====================
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const evondosFirebaseConfig = {
  apiKey: 'AIzaSyA_6nJ8bPiiZ5tdTsZP-FaIkYllR7Kc3YY',
  authDomain: 'evondos-garantiflode.firebaseapp.com',
  projectId: 'evondos-garantiflode',
  storageBucket: 'evondos-garantiflode.firebasestorage.app',
  messagingSenderId: '539699764250',
  appId: '1:539699764250:web:f6cf7a6b642f6f429b85a3'
};

// Initiera separat Firebase-app "evondosApp" så den aldrig krockar med portalens egen Firebase
const evondosApp = getApps().some(a => a.name === 'evondosApp')
  ? getApp('evondosApp')
  : initializeApp(evondosFirebaseConfig, 'evondosApp');

const evondosAuth = getAuth(evondosApp);
const evondosDb = getFirestore(evondosApp);
const WARRANTY_COLLECTION = 'warranty_cases';

// Exakta statusvärden enligt kravspecifikation
export const WARRANTY_STATUSES = [
  'Skickat till Leverantör',
  'Åter från Leverantör',
  'Tillbakalämnad till Hmc',
  'Hanteras',
  'Avslutad ärende',
  'Inväntar från kund'
];

const STATUS_BADGE_CLASS = {
  'Skickat till Leverantör': 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  'Åter från Leverantör': 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
  'Tillbakalämnad till Hmc': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  'Hanteras': 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  'Avslutad ärende': 'bg-zinc-500/20 text-zinc-300 border-zinc-500/35',
  'Inväntar från kund': 'bg-rose-500/15 text-rose-300 border-rose-500/35'
};

// ==================== RENA HJÄLPFUNKTIONER (TESTBARA) ====================
export function normalizeScanCode(val) {
  return String(val ?? '')
    .replace(/[\s-]+/g, '')
    .trim()
    .toLowerCase();
}

export function findCaseByCode(cases, rawCode) {
  const norm = normalizeScanCode(rawCode);
  if (!norm || !Array.isArray(cases)) return null;

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const combined = normalizeScanCode(String(c.prefix || '') + String(c.serialNumber || ''));
    const serial = normalizeScanCode(c.serialNumber);
    const individual = normalizeScanCode(c.individualNumber);
    if ((combined && combined === norm) || (serial && serial === norm) || (individual && individual === norm)) {
      return c;
    }
  }
  return null;
}

export function parseBatchScanInput(rawText) {
  const lines = String(rawText ?? '')
    .split(/[\r\n,;]+/)
    .map(s => s.trim())
    .filter(Boolean);
  const seen = new Set();
  const unique = [];
  for (let i = 0; i < lines.length; i++) {
    const key = normalizeScanCode(lines[i]);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(lines[i]);
  }
  return unique;
}

export function evaluateBatchScan(cases, rawText) {
  const codes = parseBatchScanInput(rawText);
  const registered = [];
  const missing = [];
  codes.forEach(code => {
    const match = findCaseByCode(cases, code);
    if (match) {
      registered.push({ code, warrantyCase: match });
    } else {
      missing.push({ code });
    }
  });
  return { total: codes.length, registered, missing };
}

export function buildUpdatePatch(originalCase, nextValues, userUid, timestampValue) {
  const editableFields = ['prefix', 'serialNumber', 'individualNumber', 'status', 'description', 'date'];
  const patch = {};
  let hasFieldChange = false;

  editableFields.forEach(field => {
    const prevVal = String(originalCase?.[field] ?? '');
    const nextVal = String(nextValues?.[field] ?? '').trim();
    if (prevVal !== nextVal) {
      patch[field] = nextVal;
      hasFieldChange = true;
    }
  });

  if (!hasFieldChange) return null;
  patch.updatedAt = timestampValue;
  patch.updatedBy = String(userUid || '');
  return patch;
}

export function buildCreatePayload(values, userUid, timestampValue) {
  return {
    prefix: String(values?.prefix ?? '').trim(),
    serialNumber: String(values?.serialNumber ?? '').trim(),
    individualNumber: String(values?.individualNumber ?? '').trim(),
    status: WARRANTY_STATUSES.includes(values?.status) ? values.status : WARRANTY_STATUSES[0],
    description: String(values?.description ?? '').trim(),
    date: String(values?.date ?? '').trim() || new Date().toISOString().slice(0, 10),
    createdAt: timestampValue,
    createdBy: String(userUid || ''),
    updatedAt: timestampValue,
    updatedBy: String(userUid || '')
  };
}

// ==================== STÄM AV MOT EXCEL (HJÄLPFUNKTIONER) ====================
export const HMC_STATUS = 'Tillbakalämnad till Hmc';
export const CLOSED_STATUS = 'Avslutad ärende';

export function normalizeReconcileKey(val) {
  const s = String(val ?? '')
    .replace(/[\s-]+/g, '')
    .trim()
    .toLowerCase();
  if (!s) return '';
  return s.replace(/^pp[o0]/, 'pp0');
}

export function splitPrefixAndSerial(rawCombined, separatePrefix) {
  const sepPref = String(separatePrefix ?? '').replace(/[\s-]+/g, '').trim();
  const cleanRaw = String(rawCombined ?? '').replace(/[\s-]+/g, '').trim();
  if (sepPref) {
    let serial = cleanRaw;
    if (serial.toLowerCase().startsWith(sepPref.toLowerCase())) {
      serial = serial.slice(sepPref.length);
    }
    return { prefix: sepPref, serialNumber: serial };
  }
  const m = cleanRaw.match(/^([A-Za-z]{1,6})(\d.*)$/);
  if (m) {
    return { prefix: m[1], serialNumber: m[2] };
  }
  return { prefix: '', serialNumber: cleanRaw };
}

export function detectReconcileColumns(rows) {
  const maxScan = Math.min(Array.isArray(rows) ? rows.length : 0, 20);
  let headerRowIdx = 0;
  let bestScore = -1;
  let guessed = { serialCol: 0, prefixCol: -1, individualCol: -1 };

  const serialSyns = ['prefix+serienummer', 'prefix serienummer', 'serienummer', 'serienr', 'serie nr', 'sn', 's/n', 'serial', 'enhet'];
  const prefixSyns = ['prefix', 'pref'];
  const indSyns = ['individnummer', 'individnr', 'individ', 'ind nr', 'individ id'];

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    let sCol = -1;
    let pCol = -1;
    let iCol = -1;
    let score = 0;

    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] ?? '').trim().toLowerCase().replace(/[._:-]+/g, ' ').replace(/\s+/g, ' ');
      if (!cell) continue;
      if (sCol === -1 && serialSyns.some(syn => cell === syn || cell.includes(syn))) {
        sCol = c;
        score += 2;
      } else if (pCol === -1 && prefixSyns.some(syn => cell === syn)) {
        pCol = c;
        score += 1;
      } else if (iCol === -1 && indSyns.some(syn => cell === syn || cell.includes(syn))) {
        iCol = c;
        score += 2;
      }
    }

    if (score > bestScore && (sCol !== -1 || iCol !== -1)) {
      bestScore = score;
      headerRowIdx = r;
      guessed = {
        serialCol: sCol !== -1 ? sCol : 0,
        prefixCol: pCol,
        individualCol: iCol
      };
    }
  }

  const headerRow = Array.isArray(rows[headerRowIdx]) ? rows[headerRowIdx] : [];
  const maxCols = Math.max(headerRow.length, (rows[headerRowIdx + 1] || []).length, 1);
  const headers = [];
  for (let c = 0; c < maxCols; c++) {
    const lbl = String(headerRow[c] ?? '').trim();
    headers.push({ index: c, label: lbl || ('Kolumn ' + (c + 1)) });
  }

  const dataRows = rows.slice(headerRowIdx + 1).filter(r =>
    Array.isArray(r) && r.some(cell => String(cell ?? '').trim() !== '')
  );

  return { headers, dataRows, guessed, headerRowNumber: headerRowIdx + 1 };
}

export function buildExcelReconcileEntries(dataRows, colConfig) {
  const serialCol = Number(colConfig?.serialCol ?? -1);
  const prefixCol = Number(colConfig?.prefixCol ?? -1);
  const individualCol = Number(colConfig?.individualCol ?? -1);
  const entries = [];
  const seenKeys = new Set();

  dataRows.forEach((row, idx) => {
    const rawSerialCell = serialCol >= 0 ? String(row[serialCol] ?? '').trim() : '';
    const rawPrefixCell = prefixCol >= 0 ? String(row[prefixCol] ?? '').trim() : '';
    const rawIndCell = individualCol >= 0 ? String(row[individualCol] ?? '').trim() : '';

    if (!rawSerialCell && !rawIndCell) return;

    const split = splitPrefixAndSerial(rawSerialCell, rawPrefixCell);
    const combinedRaw = split.prefix + split.serialNumber;
    const combinedKey = normalizeReconcileKey(combinedRaw);
    const serialKey = normalizeReconcileKey(split.serialNumber);
    const individualKey = normalizeReconcileKey(rawIndCell);

    const dedupKey = combinedKey || serialKey || individualKey;
    if (!dedupKey || seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);

    entries.push({
      rowNumber: idx + 1,
      prefix: split.prefix,
      serialNumber: split.serialNumber,
      individualNumber: rawIndCell,
      displayCode: combinedRaw || rawIndCell,
      combinedKey,
      serialKey,
      individualKey
    });
  });

  return entries;
}

function matchEntryAgainstCase(entry, c) {
  const cCombined = normalizeReconcileKey(String(c.prefix || '') + String(c.serialNumber || ''));
  const cSerial = normalizeReconcileKey(c.serialNumber);
  const cInd = normalizeReconcileKey(c.individualNumber);

  if (entry.combinedKey && ((cCombined && entry.combinedKey === cCombined) || (cSerial && entry.combinedKey === cSerial))) {
    return true;
  }
  if (entry.serialKey && ((cCombined && entry.serialKey === cCombined) || (cSerial && entry.serialKey === cSerial))) {
    return true;
  }
  if (entry.individualKey && cInd && entry.individualKey === cInd) {
    return true;
  }
  return false;
}

export function computeExcelReconciliation(excelEntries, allCases) {
  const cases = Array.isArray(allCases) ? allCases : [];
  const hmcCases = cases.filter(c => c.status === HMC_STATUS);
  const otherCases = cases.filter(c => c.status !== HMC_STATUS);

  const matchedHmcIds = new Set();
  const alreadyMatched = [];
  const toAdd = [];

  excelEntries.forEach((entry, idx) => {
    const hmcMatch = hmcCases.find(c => !matchedHmcIds.has(c.id) && matchEntryAgainstCase(entry, c));
    if (hmcMatch) {
      matchedHmcIds.add(hmcMatch.id);
      alreadyMatched.push({ id: 'm-' + idx, entry, existingCase: hmcMatch });
      return;
    }

    const otherMatch = otherCases.find(c => matchEntryAgainstCase(entry, c));
    toAdd.push({
      id: 'a-' + idx,
      entry,
      otherStatusCase: otherMatch || null,
      // Om numret redan finns med annan status: förvalt att uppdatera befintligt ärende istället för dubblett
      action: otherMatch ? 'UPDATE_EXISTING' : 'CREATE_NEW'
    });
  });

  const toClose = hmcCases
    .filter(c => !matchedHmcIds.has(c.id))
    .map(c => ({ id: c.id, existingCase: c, checked: true }));

  return {
    excelCount: excelEntries.length,
    hmcCount: hmcCases.length,
    alreadyMatched,
    toAdd,
    toClose
  };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTs(ts) {
  if (!ts) return '–';
  try {
    const d = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (isNaN(d.getTime())) return '–';
    return d.toLocaleString('sv-SE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    return '–';
  }
}

function getTodayYmd() {
  return new Date().toISOString().slice(0, 10);
}

// ==================== TILLSTÅND ====================
const state = {
  user: null,
  authReady: false,
  authError: null,
  authBusy: false,
  cases: [],
  dbLoading: false,
  dbError: null,
  unsubscribeCases: null,
  activeStatusFilter: 'ALL',
  searchQuery: '',
  currentPage: 1,
  singleScanInput: '',
  singleScanResult: null, // { code, match } | null
  batchScanInput: '',
  batchScanResult: null, // { total, registered, missing } | null
  scanTab: 'SINGLE', // 'SINGLE' | 'BATCH'
  modal: {
    open: false,
    mode: 'CREATE', // 'CREATE' | 'EDIT'
    caseId: null,
    originalCase: null,
    values: {
      prefix: '',
      serialNumber: '',
      individualNumber: '',
      status: WARRANTY_STATUSES[0],
      description: '',
      date: getTodayYmd()
    },
    saving: false,
    error: null
  },
  reconcile: {
    open: false,
    fileName: '',
    sheetName: '',
    availableSheets: [],
    workbook: null,
    parsedSheet: null, // { headers, dataRows, guessed, headerRowNumber }
    colConfig: { serialCol: 0, prefixCol: -1, individualCol: -1 },
    preview: null, // { excelCount, hmcCount, alreadyMatched, toAdd, toClose }
    syncing: false,
    syncResult: null, // { createdCount, updatedToHmcCount, closedCount, excelCount, actualHmcCount, exactMatch }
    error: null
  }
};

function isViewVisible() {
  const el = document.getElementById('view-evondosGaranti');
  return Boolean(el && !el.classList.contains('hidden'));
}

function subscribeToCases() {
  if (state.unsubscribeCases) {
    state.unsubscribeCases();
    state.unsubscribeCases = null;
  }
  state.dbLoading = true;
  state.dbError = null;
  render();

  const colRef = collection(evondosDb, WARRANTY_COLLECTION);
  state.unsubscribeCases = onSnapshot(
    colRef,
    snapshot => {
      const list = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data() || {};
        list.push({
          id: docSnap.id,
          prefix: String(data.prefix ?? ''),
          serialNumber: String(data.serialNumber ?? ''),
          individualNumber: String(data.individualNumber ?? ''),
          status: String(data.status ?? ''),
          description: String(data.description ?? ''),
          date: String(data.date ?? ''),
          createdAt: data.createdAt || null,
          createdBy: String(data.createdBy ?? ''),
          updatedAt: data.updatedAt || null,
          updatedBy: String(data.updatedBy ?? '')
        });
      });
      // Sortera senast uppdaterade/skapade överst
      list.sort((a, b) => {
        const ta = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : (a.date ? Date.parse(a.date) || 0 : 0);
        const tb = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : (b.date ? Date.parse(b.date) || 0 : 0);
        return tb - ta;
      });
      state.cases = list;
      state.dbLoading = false;
      state.dbError = null;

      // Uppdatera aktiva scanningsresultat direkt i realtid
      if (state.singleScanResult) {
        state.singleScanResult = {
          code: state.singleScanResult.code,
          match: findCaseByCode(state.cases, state.singleScanResult.code)
        };
      }
      if (state.batchScanResult) {
        state.batchScanResult = evaluateBatchScan(state.cases, state.batchScanInput);
      }

      render();
      window.portalAktivitetKorskoll?.notifyUpdated?.();
    },
    err => {
      state.dbLoading = false;
      state.dbError = err?.message || 'Kunde inte läsa från Firestore (warranty_cases).';
      render();
      window.portalAktivitetKorskoll?.notifyUpdated?.();
    }
  );
}

onAuthStateChanged(evondosAuth, user => {
  state.user = user || null;
  state.authReady = true;
  state.authBusy = false;
  state.authError = null;

  if (user) {
    subscribeToCases();
  } else {
    if (state.unsubscribeCases) {
      state.unsubscribeCases();
      state.unsubscribeCases = null;
    }
    state.cases = [];
    state.singleScanResult = null;
    state.batchScanResult = null;
    state.modal.open = false;
    render();
    window.portalAktivitetKorskoll?.notifyUpdated?.();
  }
});

// ==================== MODAL-HANTERING ====================
function openCreateModal(prefillCode) {
  const cleanCode = String(prefillCode || '').trim();
  state.modal = {
    open: true,
    mode: 'CREATE',
    caseId: null,
    originalCase: null,
    values: {
      prefix: '',
      serialNumber: cleanCode,
      individualNumber: '',
      status: WARRANTY_STATUSES[0],
      description: '',
      date: getTodayYmd()
    },
    saving: false,
    error: null
  };
  render();
}

function openEditModal(caseId) {
  const found = state.cases.find(c => c.id === caseId);
  if (!found) return;
  state.modal = {
    open: true,
    mode: 'EDIT',
    caseId: found.id,
    originalCase: found,
    values: {
      prefix: found.prefix || '',
      serialNumber: found.serialNumber || '',
      individualNumber: found.individualNumber || '',
      status: WARRANTY_STATUSES.includes(found.status) ? found.status : WARRANTY_STATUSES[0],
      description: found.description || '',
      date: found.date || getTodayYmd()
    },
    saving: false,
    error: null
  };
  render();
}

function closeModal() {
  state.modal.open = false;
  state.modal.error = null;
  state.modal.saving = false;
  render();
}

async function submitCaseModal() {
  if (!state.user || state.modal.saving) return;
  const v = state.modal.values;

  if (!String(v.serialNumber || '').trim() && !String(v.individualNumber || '').trim()) {
    state.modal.error = 'Ange minst Serienummer eller Individnummer.';
    render();
    return;
  }
  if (!WARRANTY_STATUSES.includes(v.status)) {
    state.modal.error = 'Ogiltig status vald.';
    render();
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.date || '').trim())) {
    state.modal.error = 'Datum måste ha formatet YYYY-MM-DD.';
    render();
    return;
  }

  state.modal.saving = true;
  state.modal.error = null;
  render();

  try {
    if (state.modal.mode === 'CREATE') {
      const payload = buildCreatePayload(v, state.user.uid, serverTimestamp());
      await addDoc(collection(evondosDb, WARRANTY_COLLECTION), payload);
      if (typeof window.showToast === 'function') {
        window.showToast('Nytt garantiärende sparat!');
      }
      closeModal();
    } else {
      const patch = buildUpdatePatch(state.modal.originalCase, v, state.user.uid, serverTimestamp());
      if (!patch) {
        if (typeof window.showToast === 'function') {
          window.showToast('Inga ändringar att spara.');
        }
        closeModal();
        return;
      }
      // Krav 5: Använd ALLTID updateDoc (aldrig setDoc) så bara ändrade fält + updatedAt + updatedBy uppdateras
      await updateDoc(doc(evondosDb, WARRANTY_COLLECTION, state.modal.caseId), patch);
      if (typeof window.showToast === 'function') {
        window.showToast('Garantiärende uppdaterat!');
      }
      closeModal();
    }
  } catch (err) {
    state.modal.saving = false;
    state.modal.error = err?.message || 'Kunde inte spara till Firestore.';
    render();
  }
}

// ==================== EXCEL-EXPORT ====================
function exportWarrantyCasesToExcel(list) {
  const headers = ['Prefix', 'Serienummer', 'Individnummer', 'Status', 'Beskrivning', 'Datum', 'Uppdaterad'];
  const colWidths = [12, 20, 20, 26, 44, 14, 20];
  const rows = list.map(c => [
    c.prefix || '',
    c.serialNumber || '',
    c.individualNumber || '',
    c.status || '',
    c.description || '',
    c.date || '',
    formatTs(c.updatedAt)
  ]);
  const fileName = 'Evondos_Garantiflode_' + getTodayYmd() + '.xlsx';

  if (window.portalExportPreview && typeof window.portalExportPreview.open === 'function') {
    window.portalExportPreview.open({
      title: 'Förhandsvisning – Evondos Garantiflöde',
      fileName,
      sheets: [{ name: 'Garantiärenden', headers, rows, colWidths }],
      onExported: info => {
        if (typeof window.showToast === 'function') {
          window.showToast('Exporterad till "' + info.fileName + '"!');
        }
      }
    });
    return;
  }

  if (typeof window.XLSX !== 'undefined') {
    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.aoa_to_sheet([headers].concat(rows));
    ws['!cols'] = colWidths.map(wch => ({ wch }));
    window.XLSX.utils.book_append_sheet(wb, ws, 'Garantiärenden');
    window.XLSX.writeFile(wb, fileName);
  }
}

// ==================== RENDERING ====================
function renderStatusBadge(status) {
  const cls = STATUS_BADGE_CLASS[status] || 'bg-zinc-500/20 text-zinc-300 border-zinc-500/35';
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${cls}">${escapeHtml(status || '–')}</span>`;
}

function renderLoginView() {
  return `
    <div class="max-w-md mx-auto mt-10 p-6 rounded-2xl bg-[#151519] border border-[#27272c] shadow-xl space-y-5">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
          <i class="fa-solid fa-shield-halved"></i>
        </div>
        <div>
          <h2 class="text-lg font-bold text-zinc-100">Evondos Garantiflöde</h2>
          <p class="text-xs text-zinc-400">Logga in mot separat Firebase (evondos-garantiflode)</p>
        </div>
      </div>

      ${state.authError ? `<div class="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">${escapeHtml(state.authError)}</div>` : ''}

      <form id="eg-login-form" class="space-y-4">
        <div>
          <label for="eg-login-email" class="block text-xs font-semibold text-zinc-300 mb-1.5">E-post</label>
          <input id="eg-login-email" type="email" required autocomplete="email" placeholder="namn@foretag.se"
            class="w-full px-3.5 py-2.5 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 focus:outline-none focus:border-zinc-400" />
        </div>
        <div>
          <label for="eg-login-password" class="block text-xs font-semibold text-zinc-300 mb-1.5">Lösenord</label>
          <input id="eg-login-password" type="password" required autocomplete="current-password" placeholder="••••••••"
            class="w-full px-3.5 py-2.5 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 focus:outline-none focus:border-zinc-400" />
        </div>
        <button type="submit" ${state.authBusy ? 'disabled' : ''}
          class="w-full py-2.5 px-4 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-sm transition disabled:opacity-50">
          ${state.authBusy ? 'Loggar in...' : 'Logga in'}
        </button>
      </form>
    </div>
  `;
}

function renderScannerPanel() {
  const singleRes = state.singleScanResult;
  const batchRes = state.batchScanResult;

  const singleHtml = `
    <div class="space-y-3">
      <form id="eg-single-scan-form" class="flex flex-wrap gap-2">
        <input id="eg-single-scan-input" type="text" value="${escapeHtml(state.singleScanInput)}"
          placeholder="Scanna serienummer, individnummer eller prefix+serienummer (Enter)..."
          class="flex-1 min-w-[240px] px-3.5 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 font-mono focus:outline-none focus:border-zinc-400" />
        <button type="submit" class="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-sm">
          Sök / Scanna
        </button>
        ${singleRes ? `<button id="eg-single-scan-clear" type="button" class="px-3 py-2 rounded-xl bg-[#111114] border border-[#27272c] text-xs text-zinc-300 hover:bg-[#1f1f24]">Rensa</button>` : ''}
      </form>

      ${singleRes ? (
        singleRes.match
          ? `<div class="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-3">
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-bold text-emerald-300 uppercase tracking-wide">Registrerad</span>
                  ${renderStatusBadge(singleRes.match.status)}
                  <span class="text-xs font-mono text-zinc-200">${escapeHtml((singleRes.match.prefix || '') + (singleRes.match.serialNumber || ''))}</span>
                  ${singleRes.match.individualNumber ? `<span class="text-xs text-zinc-400 font-mono">Individ: ${escapeHtml(singleRes.match.individualNumber)}</span>` : ''}
                  <span class="text-xs text-zinc-400">${escapeHtml(singleRes.match.date || '')}</span>
                </div>
                ${singleRes.match.description ? `<div class="text-xs text-zinc-300">${escapeHtml(singleRes.match.description)}</div>` : ''}
              </div>
              <button type="button" class="eg-btn-edit px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold" data-id="${escapeHtml(singleRes.match.id)}">
                <i class="fa-solid fa-pen-to-square mr-1"></i>Redigera
              </button>
            </div>`
          : `<div class="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-3">
              <div class="text-xs text-rose-200">
                <strong>Saknas:</strong> Koden <span class="font-mono font-bold">${escapeHtml(singleRes.code)}</span> finns inte i <code>warranty_cases</code>.
              </div>
              <button type="button" class="eg-btn-create-prefill px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold" data-code="${escapeHtml(singleRes.code)}">
                + Registrera nytt ärende
              </button>
            </div>`
      ) : ''}
    </div>
  `;

  const batchHtml = `
    <div class="space-y-3">
      <div class="flex flex-col sm:flex-row gap-2.5">
        <textarea id="eg-batch-scan-input" rows="4"
          placeholder="Scanna eller klistra in flera nummer i rad (Enter mellan varje)..."
          class="flex-1 px-3.5 py-2.5 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 font-mono focus:outline-none focus:border-zinc-400">${escapeHtml(state.batchScanInput)}</textarea>
        <div class="flex sm:flex-col gap-2 justify-end">
          <button id="eg-batch-scan-run" type="button" class="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-sm whitespace-nowrap">
            Kontrollera lista
          </button>
          ${state.batchScanInput || batchRes ? `<button id="eg-batch-scan-clear" type="button" class="px-3 py-2 rounded-xl bg-[#111114] border border-[#27272c] text-xs text-zinc-300 hover:bg-[#1f1f24]">Rensa</button>` : ''}
        </div>
      </div>

      ${batchRes ? `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <div class="p-3.5 rounded-xl bg-[#111114] border border-emerald-500/30 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-emerald-300 uppercase tracking-wide">Registrerade (${batchRes.registered.length})</span>
            </div>
            ${batchRes.registered.length === 0
              ? '<div class="text-xs text-zinc-500 py-2">Inga registrerade träffar.</div>'
              : `<div class="space-y-1.5 max-h-64 overflow-y-auto custom-scrollbar pr-1">
                  ${batchRes.registered.map(item => `
                    <div class="p-2 rounded-lg bg-[#151519] border border-[#27272c] flex items-center justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="font-mono text-xs font-bold text-zinc-100">${escapeHtml(item.code)}</span>
                          ${renderStatusBadge(item.warrantyCase.status)}
                        </div>
                        <div class="text-[11px] text-zinc-400 truncate mt-0.5">
                          ${escapeHtml((item.warrantyCase.prefix || '') + (item.warrantyCase.serialNumber || ''))}
                          ${item.warrantyCase.individualNumber ? ' · Ind: ' + escapeHtml(item.warrantyCase.individualNumber) : ''}
                          ${item.warrantyCase.date ? ' · ' + escapeHtml(item.warrantyCase.date) : ''}
                        </div>
                      </div>
                      <button type="button" class="eg-btn-edit px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold shrink-0" data-id="${escapeHtml(item.warrantyCase.id)}">Redigera</button>
                    </div>
                  `).join('')}
                </div>`
            }
          </div>

          <div class="p-3.5 rounded-xl bg-[#111114] border border-rose-500/30 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-rose-300 uppercase tracking-wide">Saknas (${batchRes.missing.length})</span>
            </div>
            ${batchRes.missing.length === 0
              ? '<div class="text-xs text-zinc-500 py-2">Inga saknade koder.</div>'
              : `<div class="space-y-1.5 max-h-64 overflow-y-auto custom-scrollbar pr-1">
                  ${batchRes.missing.map(item => `
                    <div class="p-2 rounded-lg bg-[#151519] border border-[#27272c] flex items-center justify-between gap-2">
                      <span class="font-mono text-xs font-bold text-rose-200">${escapeHtml(item.code)}</span>
                      <button type="button" class="eg-btn-create-prefill px-2.5 py-1 rounded-lg bg-[#1f1f24] hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-[#36363b]" data-code="${escapeHtml(item.code)}">+ Skapa</button>
                    </div>
                  `).join('')}
                </div>`
            }
          </div>
        </div>
      ` : ''}
    </div>
  `;

  return `
    <div class="p-4 rounded-2xl bg-[#151519] border border-[#27272c] space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex items-center gap-1 p-1 rounded-xl bg-[#070708] border border-[#27272c]">
          <button id="eg-scan-tab-single" type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${state.scanTab === 'SINGLE' ? 'bg-[#1f1f24] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}">
            <i class="fa-solid fa-barcode mr-1.5"></i>Enkel scanning
          </button>
          <button id="eg-scan-tab-batch" type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${state.scanTab === 'BATCH' ? 'bg-[#1f1f24] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}">
            <i class="fa-solid fa-list-check mr-1.5"></i>Batch-scanning
          </button>
        </div>
        <span class="text-xs text-zinc-500">Jämför mot prefix+serienummer, serienummer och individnummer (rensar mellanslag & bindestreck)</span>
      </div>
      ${state.scanTab === 'SINGLE' ? singleHtml : batchHtml}
    </div>
  `;
}

function renderModal() {
  if (!state.modal.open) return '';
  const m = state.modal;
  const v = m.values;
  const isEdit = m.mode === 'EDIT';

  return `
    <div id="eg-modal-backdrop" class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="w-full max-w-lg rounded-2xl bg-[#151519] border border-[#27272c] shadow-2xl overflow-hidden" role="dialog" aria-modal="true">
        <div class="px-5 py-4 bg-[#111114] border-b border-[#27272c] flex items-center justify-between">
          <div>
            <h3 class="text-base font-bold text-zinc-100">${isEdit ? 'Redigera garantiärende' : 'Nytt garantiärende'}</h3>
            <p class="text-xs text-zinc-400">${isEdit ? 'Uppdaterar endast ändrade fält via updateDoc' : 'Skapar dokument i warranty_cases'}</p>
          </div>
          <button id="eg-modal-close" type="button" class="w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f24] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form id="eg-case-form" class="p-5 space-y-4">
          ${m.error ? `<div class="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">${escapeHtml(m.error)}</div>` : ''}

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-semibold text-zinc-300 mb-1">Prefix</label>
              <input id="eg-field-prefix" type="text" value="${escapeHtml(v.prefix)}" placeholder="t.ex. PP"
                class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 font-mono focus:outline-none focus:border-zinc-400" />
            </div>
            <div class="sm:col-span-2">
              <label class="block text-xs font-semibold text-zinc-300 mb-1">Serienummer</label>
              <input id="eg-field-serial" type="text" value="${escapeHtml(v.serialNumber)}" placeholder="t.ex. 025127"
                class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 font-mono focus:outline-none focus:border-zinc-400" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold text-zinc-300 mb-1">Individnummer</label>
              <input id="eg-field-individual" type="text" value="${escapeHtml(v.individualNumber)}" placeholder="t.ex. 2316537"
                class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 font-mono focus:outline-none focus:border-zinc-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-zinc-300 mb-1">Datum (YYYY-MM-DD)</label>
              <input id="eg-field-date" type="date" required value="${escapeHtml(v.date)}"
                class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 font-mono focus:outline-none focus:border-zinc-400" />
            </div>
          </div>

          <div>
            <label class="block text-xs font-semibold text-zinc-300 mb-1">Status</label>
            <select id="eg-field-status" class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 focus:outline-none focus:border-zinc-400">
              ${WARRANTY_STATUSES.map(st => `<option value="${escapeHtml(st)}" ${v.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`).join('')}
            </select>
          </div>

          <div>
            <label class="block text-xs font-semibold text-zinc-300 mb-1">Beskrivning</label>
            <textarea id="eg-field-description" rows="3" placeholder="Felbeskrivning eller kommentar..."
              class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-sm text-zinc-100 focus:outline-none focus:border-zinc-400">${escapeHtml(v.description)}</textarea>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-[#27272c]">
            <button id="eg-modal-cancel" type="button" class="px-4 py-2 rounded-xl bg-[#111114] border border-[#27272c] text-sm text-zinc-300 hover:bg-[#1f1f24]">Avbryt</button>
            <button type="submit" ${m.saving ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-sm disabled:opacity-50">
              ${m.saving ? 'Sparar...' : (isEdit ? 'Spara ändringar' : 'Skapa ärende')}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function render() {
  const rootEl = document.getElementById('evondos-garanti-root');
  if (!rootEl) return;

  const activeEl = document.activeElement;
  const activeId = activeEl ? activeEl.id : null;
  const selStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;

  if (!state.authReady) {
    rootEl.innerHTML = `<div class="p-8 text-center text-sm text-zinc-400">Ansluter till Evondos Garantiflöde...</div>`;
    return;
  }

  if (!state.user) {
    rootEl.innerHTML = renderLoginView();
    bindEvents();
    return;
  }

  const statusCounts = {};
  WARRANTY_STATUSES.forEach(s => { statusCounts[s] = 0; });
  state.cases.forEach(c => {
    if (statusCounts[c.status] !== undefined) statusCounts[c.status] += 1;
  });

  let filtered = state.cases;
  if (state.activeStatusFilter !== 'ALL') {
    filtered = filtered.filter(c => c.status === state.activeStatusFilter);
  }
  const q = state.searchQuery.trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(c => {
      const fields = [c.prefix, c.serialNumber, (c.prefix || '') + (c.serialNumber || ''), c.individualNumber, c.status, c.description, c.date];
      if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
        return window.portalLiveFilter.matches(fields, q);
      }
      const hay = fields.join(' ').toLowerCase();
      return q.split(/\s+/).filter(Boolean).every(tok => hay.includes(tok));
    });
  }

  const pageSize = window.portalPagination ? window.portalPagination.getPageSize('evondosGaranti', 25) : 25;
  const paged = window.portalPagination
    ? window.portalPagination.paginate(filtered, state.currentPage, pageSize)
    : { slice: filtered, page: 1, totalPages: 1, start: 1, end: filtered.length, total: filtered.length };
  state.currentPage = paged.page;

  const pagHtml = window.portalPagination
    ? `<div class="px-4 py-3 border-t border-[#27272c] bg-[#111114]">
        ${window.portalPagination.renderBarHtml({
          total: paged.total,
          page: paged.page,
          totalPages: paged.totalPages,
          start: paged.start,
          end: paged.end,
          pageSize,
          onPage: 'window.portalEvondosGaranti.setPage',
          onSize: 'window.portalEvondosGaranti.setPageSize'
        })}
      </div>`
    : '';

  rootEl.innerHTML = `
    <div class="space-y-4">
      <!-- Top Header -->
      <div class="p-4 rounded-2xl bg-[#151519] border border-[#27272c] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-xs text-zinc-400">Realtidssynk · <span class="text-emerald-300 font-medium">${escapeHtml(state.user.email || state.user.uid)}</span></div>
          <h2 class="text-lg font-bold text-zinc-100">Evondos Garantiflöde (${state.cases.length} ärenden)</h2>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="eg-btn-new-case" type="button" class="px-3.5 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-xs">
            <i class="fa-solid fa-plus mr-1.5"></i>Nytt ärende
          </button>
          <button id="eg-btn-export" type="button" class="px-3.5 py-2 rounded-xl bg-[#111114] border border-[#27272c] hover:bg-[#1f1f24] text-zinc-200 font-semibold text-xs">
            <i class="fa-solid fa-file-excel mr-1.5"></i>Exportera Excel
          </button>
          <button id="eg-btn-reconcile" type="button" class="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 hover:bg-emerald-500/25 text-emerald-200 font-semibold text-xs">
            <i class="fa-solid fa-arrows-rotate mr-1.5"></i>Stäm av mot Excel
          </button>
          <button id="eg-btn-logout" type="button" class="px-3 py-2 rounded-xl bg-[#111114] border border-[#27272c] hover:bg-rose-500/15 hover:border-rose-500/40 text-zinc-300 hover:text-rose-200 text-xs font-semibold">
            Logga ut
          </button>
        </div>
      </div>

      ${state.dbError ? `<div class="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">${escapeHtml(state.dbError)}</div>` : ''}

      <!-- Status KPIs -->
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
        <button type="button" class="eg-status-filter p-3 rounded-xl border text-left transition ${state.activeStatusFilter === 'ALL' ? 'bg-[#1f1f24] border-zinc-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-status="ALL">
          <div class="text-[11px] font-semibold text-zinc-400">Alla ärenden</div>
          <div class="text-xl font-bold font-mono text-zinc-100 mt-1">${state.cases.length}</div>
        </button>
        ${WARRANTY_STATUSES.map(st => `
          <button type="button" class="eg-status-filter p-3 rounded-xl border text-left transition ${state.activeStatusFilter === st ? 'bg-[#1f1f24] border-zinc-400' : 'bg-[#151519] border-[#27272c] hover:bg-[#1f1f24]'}" data-status="${escapeHtml(st)}">
            <div class="text-[11px] font-semibold text-zinc-400 truncate" title="${escapeHtml(st)}">${escapeHtml(st)}</div>
            <div class="text-xl font-bold font-mono text-zinc-100 mt-1">${statusCounts[st]}</div>
          </button>
        `).join('')}
      </div>

      <!-- Scanning Panel -->
      ${renderScannerPanel()}

      <!-- Table Card -->
      <div class="rounded-2xl bg-[#151519] border border-[#27272c] overflow-hidden">
        <div class="p-3.5 bg-[#111114] border-b border-[#27272c] flex flex-wrap items-center justify-between gap-3">
          <div class="text-xs font-semibold text-zinc-300">
            Visar <span class="font-mono text-zinc-100">${filtered.length}</span> av <span class="font-mono">${state.cases.length}</span> ärenden
            ${state.activeStatusFilter !== 'ALL' ? ` · Filter: <span class="text-zinc-100">${escapeHtml(state.activeStatusFilter)}</span>` : ''}
          </div>
          <div class="relative w-full sm:w-80">
            <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 text-xs"></i>
            <input id="eg-table-search" type="text" value="${escapeHtml(state.searchQuery)}" placeholder="Live-sök serienr, individnr, beskrivning..."
              class="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100 focus:outline-none focus:border-zinc-400" />
          </div>
        </div>

        <div class="overflow-x-auto max-h-[58vh] custom-scrollbar">
          ${state.dbLoading
            ? '<div class="p-8 text-center text-sm text-zinc-400">Laddar garantiärenden...</div>'
            : paged.slice.length === 0
            ? '<div class="p-8 text-center text-sm text-zinc-500">Inga garantiärenden matchar filtret.</div>'
            : `<table class="w-full text-left border-collapse">
                <thead class="sticky top-0 bg-[#111114] border-b border-[#27272c] text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                  <tr>
                    <th class="px-4 py-2.5">Prefix + Serienr</th>
                    <th class="px-4 py-2.5">Individnr</th>
                    <th class="px-4 py-2.5">Status</th>
                    <th class="px-4 py-2.5">Beskrivning</th>
                    <th class="px-4 py-2.5">Datum</th>
                    <th class="px-4 py-2.5">Uppdaterad</th>
                    <th class="px-4 py-2.5 text-right">Åtgärd</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[#27272c]/70 text-xs">
                  ${paged.slice.map(c => {
                    const fullSerial = String((c.prefix || '') + (c.serialNumber || '')).trim();
                    const indNr = String(c.individualNumber || '').trim();
                    const inLager81 = c.status === 'Inväntar från kund' &&
                      window.portalAktivitetKorskoll?.isInLager81?.(c.individualNumber, c.serialNumber, fullSerial);
                    return `
                    <tr class="${inLager81 ? 'bg-[rgba(245,158,11,0.08)] hover:bg-[rgba(245,158,11,0.14)]' : 'hover:bg-[#1f1f24]/60'}">
                      <td class="px-4 py-2.5 align-top font-mono font-bold text-zinc-100 whitespace-nowrap" ${inLager81 ? 'style="border-left: 3px solid #f59e0b;"' : ''}>
                        <div class="inline-flex items-center gap-1.5 min-h-[24px]">
                          <span>${escapeHtml(fullSerial) || '–'}</span>
                          ${fullSerial && fullSerial !== '-' ? `
                            <button type="button" class="eg-btn-copy w-6 h-6 rounded-lg bg-[#111114] border border-[#27272c] text-zinc-400 hover:bg-blue-600 hover:border-blue-500 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition" data-copy="${escapeHtml(fullSerial)}" title="Kopiera serienummer">
                              <i class="fa-regular fa-copy text-[11px]"></i>
                            </button>
                          ` : ''}
                        </div>
                      </td>
                      <td class="px-4 py-2.5 align-top font-mono text-zinc-300 whitespace-nowrap">
                        <div class="inline-flex items-center gap-1.5 min-h-[24px]">
                          <span>${escapeHtml(indNr) || '–'}</span>
                          ${indNr && indNr !== '-' ? `
                            <button type="button" class="eg-btn-copy w-6 h-6 rounded-lg bg-[#111114] border border-[#27272c] text-zinc-400 hover:bg-blue-600 hover:border-blue-500 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition" data-copy="${escapeHtml(indNr)}" title="Kopiera individnummer">
                              <i class="fa-regular fa-copy text-[11px]"></i>
                            </button>
                          ` : ''}
                        </div>
                        ${inLager81 ? '<div class="mt-1"><span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-rose-500/15 text-rose-300 border border-rose-500/35">📍 Finns på Lager 81</span></div>' : ''}
                      </td>
                      <td class="px-4 py-2.5 align-top"><div class="inline-flex items-center min-h-[24px]">${renderStatusBadge(c.status)}</div></td>
                      <td class="px-4 py-2.5 align-top text-zinc-300 max-w-xs truncate" title="${escapeHtml(c.description || '')}"><div class="leading-6 truncate">${escapeHtml(c.description || '–')}</div></td>
                      <td class="px-4 py-2.5 align-top font-mono text-zinc-400 whitespace-nowrap"><div class="inline-flex items-center min-h-[24px]">${escapeHtml(c.date || '–')}</div></td>
                      <td class="px-4 py-2.5 align-top font-mono text-zinc-500 whitespace-nowrap"><div class="inline-flex items-center min-h-[24px]">${escapeHtml(formatTs(c.updatedAt))}</div></td>
                      <td class="px-4 py-2.5 align-top text-right whitespace-nowrap">
                        <button type="button" class="eg-btn-edit px-2.5 h-6 rounded-lg bg-[#111114] border border-[#27272c] hover:bg-[#1f1f24] text-zinc-200 font-semibold text-xs inline-flex items-center cursor-pointer" data-id="${escapeHtml(c.id)}">
                          Redigera
                        </button>
                      </td>
                    </tr>
                  `;
                  }).join('')}
                </tbody>
              </table>`
          }
        </div>
        ${pagHtml}
      </div>
    </div>
    ${renderModal()}
    ${renderReconcileModal()}
  `;

  bindEvents();

  if (window.portalLiveFilter && typeof window.portalLiveFilter.enhanceInput === 'function') {
    const searchEl = document.getElementById('eg-table-search');
    if (searchEl) window.portalLiveFilter.enhanceInput(searchEl);
  }

  if (isViewVisible() && activeId) {
    const el = document.getElementById(activeId);
    if (el && (activeId === 'eg-table-search' || activeId === 'eg-single-scan-input' || activeId === 'eg-batch-scan-input')) {
      el.focus();
      if (selStart !== null && typeof el.setSelectionRange === 'function') {
        el.setSelectionRange(selStart, selStart);
      }
    }
  }
}

// ==================== EVENT BINDING ====================
function bindEvents() {
  const rootEl = document.getElementById('evondos-garanti-root');
  if (!rootEl) return;

  const loginForm = document.getElementById('eg-login-form');
  if (loginForm) {
    loginForm.onsubmit = async e => {
      e.preventDefault();
      const email = document.getElementById('eg-login-email')?.value.trim() || '';
      const pass = document.getElementById('eg-login-password')?.value || '';
      state.authBusy = true;
      state.authError = null;
      render();
      try {
        await signInWithEmailAndPassword(evondosAuth, email, pass);
      } catch (err) {
        state.authBusy = false;
        state.authError = err?.message || 'Inloggningen misslyckades.';
        render();
      }
    };
  }

  const logoutBtn = document.getElementById('eg-btn-logout');
  if (logoutBtn) {
    logoutBtn.onclick = async () => {
      await signOut(evondosAuth);
    };
  }

  const newBtn = document.getElementById('eg-btn-new-case');
  if (newBtn) newBtn.onclick = () => openCreateModal('');

  const exportBtn = document.getElementById('eg-btn-export');
  if (exportBtn) {
    exportBtn.onclick = () => {
      const list = state.activeStatusFilter === 'ALL'
        ? state.cases
        : state.cases.filter(c => c.status === state.activeStatusFilter);
      exportWarrantyCasesToExcel(list);
    };
  }

  rootEl.querySelectorAll('.eg-status-filter').forEach(btn => {
    btn.onclick = () => {
      state.activeStatusFilter = btn.getAttribute('data-status') || 'ALL';
      state.currentPage = 1;
      render();
    };
  });

  const searchInput = document.getElementById('eg-table-search');
  if (searchInput) {
    searchInput.oninput = e => {
      state.searchQuery = e.target.value;
      state.currentPage = 1;
      render();
    };
  }

  const tabSingle = document.getElementById('eg-scan-tab-single');
  if (tabSingle) tabSingle.onclick = () => { state.scanTab = 'SINGLE'; render(); };

  const tabBatch = document.getElementById('eg-scan-tab-batch');
  if (tabBatch) tabBatch.onclick = () => { state.scanTab = 'BATCH'; render(); };

  const singleInput = document.getElementById('eg-single-scan-input');
  if (singleInput) {
    singleInput.oninput = e => { state.singleScanInput = e.target.value; };
  }

  const singleForm = document.getElementById('eg-single-scan-form');
  if (singleForm) {
    singleForm.onsubmit = e => {
      e.preventDefault();
      const code = state.singleScanInput.trim();
      if (!code) return;
      state.singleScanResult = {
        code,
        match: findCaseByCode(state.cases, code)
      };
      render();
    };
  }

  const singleClear = document.getElementById('eg-single-scan-clear');
  if (singleClear) {
    singleClear.onclick = () => {
      state.singleScanInput = '';
      state.singleScanResult = null;
      render();
    };
  }

  const batchInput = document.getElementById('eg-batch-scan-input');
  if (batchInput) {
    batchInput.oninput = e => { state.batchScanInput = e.target.value; };
  }

  const batchRun = document.getElementById('eg-batch-scan-run');
  if (batchRun) {
    batchRun.onclick = () => {
      state.batchScanResult = evaluateBatchScan(state.cases, state.batchScanInput);
      render();
    };
  }

  const batchClear = document.getElementById('eg-batch-scan-clear');
  if (batchClear) {
    batchClear.onclick = () => {
      state.batchScanInput = '';
      state.batchScanResult = null;
      render();
    };
  }

  rootEl.querySelectorAll('.eg-btn-copy').forEach(btn => {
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

  rootEl.querySelectorAll('.eg-btn-edit').forEach(btn => {
    btn.onclick = () => {
      const id = btn.getAttribute('data-id');
      if (id) openEditModal(id);
    };
  });

  rootEl.querySelectorAll('.eg-btn-create-prefill').forEach(btn => {
    btn.onclick = () => {
      const code = btn.getAttribute('data-code') || '';
      openCreateModal(code);
    };
  });

  // Modal bindings
  const modalBackdrop = document.getElementById('eg-modal-backdrop');
  if (modalBackdrop) {
    modalBackdrop.onclick = e => {
      if (e.target === modalBackdrop) closeModal();
    };
  }
  const modalClose = document.getElementById('eg-modal-close');
  if (modalClose) modalClose.onclick = closeModal;
  const modalCancel = document.getElementById('eg-modal-cancel');
  if (modalCancel) modalCancel.onclick = closeModal;

  const bindField = (id, key) => {
    const el = document.getElementById(id);
    if (el) {
      el.oninput = e => { state.modal.values[key] = e.target.value; };
      el.onchange = e => { state.modal.values[key] = e.target.value; };
    }
  };
  bindField('eg-field-prefix', 'prefix');
  bindField('eg-field-serial', 'serialNumber');
  bindField('eg-field-individual', 'individualNumber');
  bindField('eg-field-date', 'date');
  bindField('eg-field-status', 'status');
  bindField('eg-field-description', 'description');

  const caseForm = document.getElementById('eg-case-form');
  if (caseForm) {
    caseForm.onsubmit = e => {
      e.preventDefault();
      submitCaseModal();
    };
  }

  // Reconcile modal bindings
  const reconcileBtn = document.getElementById('eg-btn-reconcile');
  if (reconcileBtn) reconcileBtn.onclick = openReconcileModal;

  const recBackdrop = document.getElementById('eg-rec-backdrop');
  if (recBackdrop) {
    recBackdrop.onclick = e => {
      if (e.target === recBackdrop && !state.reconcile.syncing) closeReconcileModal();
    };
  }
  const recClose = document.getElementById('eg-rec-close');
  if (recClose) recClose.onclick = () => { if (!state.reconcile.syncing) closeReconcileModal(); };
  const recCancel = document.getElementById('eg-rec-cancel');
  if (recCancel) recCancel.onclick = () => { if (!state.reconcile.syncing) closeReconcileModal(); };

  const recFileInput = document.getElementById('eg-rec-file-input');
  if (recFileInput) {
    recFileInput.onchange = e => {
      if (e.target.files && e.target.files[0]) {
        handleReconcileFile(e.target.files[0]);
        e.target.value = '';
      }
    };
  }

  const recSheetSel = document.getElementById('eg-rec-sheet');
  if (recSheetSel) {
    recSheetSel.onchange = e => loadReconcileSheet(e.target.value);
  }

  const bindRecCol = (id, key) => {
    const el = document.getElementById(id);
    if (el) {
      el.onchange = e => {
        state.reconcile.colConfig[key] = parseInt(e.target.value, 10);
        recomputeReconcilePreview();
        render();
      };
    }
  };
  bindRecCol('eg-rec-col-serial', 'serialCol');
  bindRecCol('eg-rec-col-prefix', 'prefixCol');
  bindRecCol('eg-rec-col-individual', 'individualCol');

  rootEl.querySelectorAll('.eg-rec-add-action').forEach(sel => {
    sel.onchange = e => {
      const id = sel.getAttribute('data-id');
      const item = state.reconcile.preview?.toAdd.find(x => x.id === id);
      if (item) {
        item.action = e.target.value;
        render();
      }
    };
  });

  rootEl.querySelectorAll('.eg-rec-close-cb').forEach(cb => {
    cb.onchange = e => {
      const id = cb.getAttribute('data-id');
      const item = state.reconcile.preview?.toClose.find(x => x.id === id);
      if (item) {
        item.checked = Boolean(e.target.checked);
        render();
      }
    };
  });

  const recExecuteBtn = document.getElementById('eg-rec-execute');
  if (recExecuteBtn) {
    recExecuteBtn.onclick = executeReconcileSync;
  }
}

// ==================== STÄM AV MOT EXCEL (UI & SYNKNING) ====================
function openReconcileModal() {
  state.reconcile = {
    open: true,
    fileName: '',
    sheetName: '',
    availableSheets: [],
    workbook: null,
    parsedSheet: null,
    colConfig: { serialCol: 0, prefixCol: -1, individualCol: -1 },
    preview: null,
    syncing: false,
    syncResult: null,
    error: null
  };
  render();
}

function closeReconcileModal() {
  state.reconcile.open = false;
  render();
}

function recomputeReconcilePreview() {
  const rec = state.reconcile;
  if (!rec.parsedSheet) {
    rec.preview = null;
    return;
  }
  const entries = buildExcelReconcileEntries(rec.parsedSheet.dataRows, rec.colConfig);
  rec.preview = computeExcelReconciliation(entries, state.cases);
  rec.syncResult = null;
}

function loadReconcileSheet(sheetName) {
  const rec = state.reconcile;
  if (!rec.workbook || !sheetName) return;
  try {
    const sheet = rec.workbook.Sheets[sheetName];
    const rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
    const parsed = detectReconcileColumns(rows);
    rec.sheetName = sheetName;
    rec.parsedSheet = parsed;
    rec.colConfig = { ...parsed.guessed };
    rec.error = null;
    recomputeReconcilePreview();
    render();
  } catch (err) {
    rec.error = err?.message || 'Kunde inte läsa kalkylbladet.';
    render();
  }
}

async function handleReconcileFile(file) {
  const rec = state.reconcile;
  rec.error = null;
  rec.syncResult = null;
  try {
    if (typeof window.XLSX === 'undefined') {
      throw new Error('Excel-biblioteket (XLSX) är inte laddat.');
    }
    const buffer = await file.arrayBuffer();
    const wb = window.XLSX.read(buffer, { type: 'array', codepage: 65001 });
    if (!wb.SheetNames || wb.SheetNames.length === 0) {
      throw new Error('Excel-filen innehåller inga kalkylblad.');
    }
    rec.workbook = wb;
    rec.fileName = file.name;
    rec.availableSheets = wb.SheetNames;
    loadReconcileSheet(wb.SheetNames[0]);
  } catch (err) {
    rec.error = err?.message || 'Kunde inte läsa in Excel-filen.';
    render();
  }
}

async function executeReconcileSync() {
  const rec = state.reconcile;
  if (!state.user || !rec.preview || rec.syncing) return;

  rec.syncing = true;
  rec.error = null;
  render();

  const today = getTodayYmd();
  let createdCount = 0;
  let updatedToHmcCount = 0;
  let closedCount = 0;

  try {
    // 1. Lägg till nya eller uppdatera befintliga med annan status till "Tillbakalämnad till Hmc"
    for (const item of rec.preview.toAdd) {
      if (item.action === 'SKIP') continue;
      if (item.action === 'UPDATE_EXISTING' && item.otherStatusCase) {
        await updateDoc(doc(evondosDb, WARRANTY_COLLECTION, item.otherStatusCase.id), {
          status: HMC_STATUS,
          updatedAt: serverTimestamp(),
          updatedBy: state.user.uid
        });
        updatedToHmcCount += 1;
      } else if (item.action === 'CREATE_NEW') {
        const payload = buildCreatePayload(
          {
            prefix: item.entry.prefix,
            serialNumber: item.entry.serialNumber,
            individualNumber: item.entry.individualNumber,
            status: HMC_STATUS,
            description: '',
            date: today
          },
          state.user.uid,
          serverTimestamp()
        );
        await addDoc(collection(evondosDb, WARRANTY_COLLECTION), payload);
        createdCount += 1;
      }
    }

    // 2. Ändra ärenden som saknas i Excel till "Avslutad ärende"
    for (const item of rec.preview.toClose) {
      if (!item.checked) continue;
      await updateDoc(doc(evondosDb, WARRANTY_COLLECTION, item.existingCase.id), {
        status: CLOSED_STATUS,
        updatedAt: serverTimestamp(),
        updatedBy: state.user.uid
      });
      closedCount += 1;
    }

    // Räkna ut förväntat/aktuellt antal i "Tillbakalämnad till Hmc"
    const expectedHmcCount = rec.preview.alreadyMatched.length + createdCount + updatedToHmcCount + rec.preview.toClose.filter(x => !x.checked).length;
    const liveHmcCount = state.cases.filter(c => c.status === HMC_STATUS).length;
    const actualHmcCount = Math.max(liveHmcCount, expectedHmcCount);

    rec.syncing = false;
    rec.syncResult = {
      createdCount,
      updatedToHmcCount,
      closedCount,
      excelCount: rec.preview.excelCount,
      actualHmcCount,
      exactMatch: actualHmcCount === rec.preview.excelCount
    };

    if (typeof window.showToast === 'function') {
      window.showToast('Synkning klar!');
    }
    render();
  } catch (err) {
    rec.syncing = false;
    rec.error = err?.message || 'Ett fel uppstod vid synkning mot Firestore.';
    render();
  }
}

function renderReconcileModal() {
  const rec = state.reconcile;
  if (!rec.open) return '';

  const p = rec.preview;
  const headers = rec.parsedSheet ? rec.parsedSheet.headers : [];

  const colSelectorsHtml = rec.parsedSheet ? `
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#111114] border border-[#27272c]">
      <div>
        <label for="eg-rec-col-serial" class="block text-[11px] font-semibold text-zinc-400 mb-1">Prefix+Serienummer / Serienr</label>
        <select id="eg-rec-col-serial" class="w-full px-2.5 py-1.5 rounded-lg bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
          ${headers.map(h => `<option value="${h.index}" ${rec.colConfig.serialCol === h.index ? 'selected' : ''}>${escapeHtml(h.label)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label for="eg-rec-col-prefix" class="block text-[11px] font-semibold text-zinc-400 mb-1">Separat Prefix (valfri)</label>
        <select id="eg-rec-col-prefix" class="w-full px-2.5 py-1.5 rounded-lg bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
          <option value="-1" ${rec.colConfig.prefixCol === -1 ? 'selected' : ''}>(Ingår i serienr / ingen)</option>
          ${headers.map(h => `<option value="${h.index}" ${rec.colConfig.prefixCol === h.index ? 'selected' : ''}>${escapeHtml(h.label)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label for="eg-rec-col-individual" class="block text-[11px] font-semibold text-zinc-400 mb-1">Individnummer (valfri)</label>
        <select id="eg-rec-col-individual" class="w-full px-2.5 py-1.5 rounded-lg bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
          <option value="-1" ${rec.colConfig.individualCol === -1 ? 'selected' : ''}>(Ingen)</option>
          ${headers.map(h => `<option value="${h.index}" ${rec.colConfig.individualCol === h.index ? 'selected' : ''}>${escapeHtml(h.label)}</option>`).join('')}
        </select>
      </div>
    </div>
  ` : '';

  const previewHtml = p ? `
    <div class="space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
          <div class="text-[11px] font-semibold text-emerald-300">Redan matchar</div>
          <div class="text-xl font-bold font-mono text-zinc-100 mt-0.5">${p.alreadyMatched.length} st</div>
        </div>
        <div class="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30">
          <div class="text-[11px] font-semibold text-sky-300">Saknas i "${escapeHtml(HMC_STATUS)}"</div>
          <div class="text-xl font-bold font-mono text-zinc-100 mt-0.5">${p.toAdd.length} st</div>
        </div>
        <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
          <div class="text-[11px] font-semibold text-amber-300">Saknas i Excel → Avslutad</div>
          <div class="text-xl font-bold font-mono text-zinc-100 mt-0.5">${p.toClose.length} st</div>
        </div>
      </div>

      <!-- Lista 1: Redan matchar -->
      <div class="rounded-xl bg-[#111114] border border-emerald-500/25 overflow-hidden">
        <div class="px-3.5 py-2 bg-emerald-500/10 border-b border-emerald-500/20 text-xs font-bold text-emerald-300">
          1. Redan matchar (${p.alreadyMatched.length})
        </div>
        <div class="max-h-36 overflow-y-auto custom-scrollbar divide-y divide-[#27272c]/60 text-xs">
          ${p.alreadyMatched.length === 0
            ? '<div class="p-3 text-zinc-500">Inga matchande ärenden.</div>'
            : p.alreadyMatched.map(x => `
                <div class="px-3.5 py-1.5 flex items-center justify-between gap-2">
                  <span class="font-mono text-zinc-200">${escapeHtml(x.entry.displayCode)}</span>
                  <span class="text-zinc-400 font-mono">${escapeHtml(x.entry.individualNumber || x.existingCase.individualNumber || '–')}</span>
                </div>
              `).join('')}
        </div>
      </div>

      <!-- Lista 2: Saknas i Tillbakalämnad till Hmc – ska läggas till -->
      <div class="rounded-xl bg-[#111114] border border-sky-500/30 overflow-hidden">
        <div class="px-3.5 py-2 bg-sky-500/10 border-b border-sky-500/20 text-xs font-bold text-sky-300">
          2. Saknas i "${escapeHtml(HMC_STATUS)}" – ska läggas till (${p.toAdd.length})
        </div>
        <div class="max-h-56 overflow-y-auto custom-scrollbar divide-y divide-[#27272c]/60 text-xs">
          ${p.toAdd.length === 0
            ? '<div class="p-3 text-zinc-500">Alla rader i Excel finns redan i denna status.</div>'
            : p.toAdd.map(x => `
                <div class="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 ${x.otherStatusCase ? 'bg-amber-500/5' : ''}">
                  <div class="space-y-0.5 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="font-mono font-bold text-zinc-100">${escapeHtml(x.entry.displayCode)}</span>
                      ${x.entry.individualNumber ? `<span class="font-mono text-zinc-400">Ind: ${escapeHtml(x.entry.individualNumber)}</span>` : ''}
                      ${x.otherStatusCase ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40">⚠ Finns redan med status: ${escapeHtml(x.otherStatusCase.status)}</span>` : ''}
                    </div>
                  </div>
                  <select class="eg-rec-add-action px-2.5 py-1 rounded-lg bg-[#070708] border border-[#27272c] text-xs text-zinc-100" data-id="${escapeHtml(x.id)}">
                    ${x.otherStatusCase ? `<option value="UPDATE_EXISTING" ${x.action === 'UPDATE_EXISTING' ? 'selected' : ''}>Uppdatera befintligt ärende (undvik dubblett)</option>` : ''}
                    <option value="CREATE_NEW" ${x.action === 'CREATE_NEW' ? 'selected' : ''}>Skapa nytt ärende (addDoc)</option>
                    <option value="SKIP" ${x.action === 'SKIP' ? 'selected' : ''}>Hoppa över</option>
                  </select>
                </div>
              `).join('')}
        </div>
      </div>

      <!-- Lista 3: Saknas i Excel – ska ändras till Avslutad ärende -->
      <div class="rounded-xl bg-[#111114] border border-amber-500/30 overflow-hidden">
        <div class="px-3.5 py-2 bg-amber-500/10 border-b border-amber-500/20 text-xs font-bold text-amber-300">
          3. Saknas i Excel – ska ändras till "${escapeHtml(CLOSED_STATUS)}" (${p.toClose.length})
        </div>
        <div class="max-h-48 overflow-y-auto custom-scrollbar divide-y divide-[#27272c]/60 text-xs">
          ${p.toClose.length === 0
            ? '<div class="p-3 text-zinc-500">Inga övertaliga ärenden att avsluta.</div>'
            : p.toClose.map(x => `
                <label class="px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-[#1f1f24]/60">
                  <span class="flex items-center gap-2.5">
                    <input type="checkbox" class="eg-rec-close-cb rounded" data-id="${escapeHtml(x.id)}" ${x.checked ? 'checked' : ''} />
                    <span class="font-mono font-bold text-zinc-100">${escapeHtml((x.existingCase.prefix || '') + (x.existingCase.serialNumber || ''))}</span>
                    ${x.existingCase.individualNumber ? `<span class="font-mono text-zinc-400">Ind: ${escapeHtml(x.existingCase.individualNumber)}</span>` : ''}
                  </span>
                  <span class="text-zinc-500 font-mono">${escapeHtml(x.existingCase.date || '')}</span>
                </label>
              `).join('')}
        </div>
      </div>
    </div>
  ` : '';

  const syncResultHtml = rec.syncResult ? `
    <div class="p-4 rounded-xl border ${rec.syncResult.exactMatch ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200' : 'bg-amber-500/15 border-amber-500/40 text-amber-200'} space-y-1.5 text-xs">
      <div class="font-bold text-sm">
        ${rec.syncResult.exactMatch
          ? `✅ Bekräftat: Antalet i "${escapeHtml(HMC_STATUS)}" (${rec.syncResult.actualHmcCount} st) matchar antalet rader i Excel (${rec.syncResult.excelCount} st) exakt!`
          : `⚠️ Synkning utförd: "${escapeHtml(HMC_STATUS)}" har nu ${rec.syncResult.actualHmcCount} st (Excel har ${rec.syncResult.excelCount} st).`}
      </div>
      <div>
        Tillagda (addDoc): <strong>${rec.syncResult.createdCount}</strong> ·
        Uppdaterade till Hmc (updateDoc): <strong>${rec.syncResult.updatedToHmcCount}</strong> ·
        Avslutade (updateDoc): <strong>${rec.syncResult.closedCount}</strong>
      </div>
    </div>
  ` : '';

  return `
    <div id="eg-rec-backdrop" class="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-[#151519] border border-[#27272c] shadow-2xl overflow-hidden" role="dialog" aria-modal="true">
        <div class="px-5 py-4 bg-[#111114] border-b border-[#27272c] flex items-center justify-between shrink-0">
          <div>
            <h3 class="text-base font-bold text-zinc-100">Stäm av mot Excel (${escapeHtml(HMC_STATUS)})</h3>
            <p class="text-xs text-zinc-400">Excel-filen är facit. Inget skrivs till Firestore förrän du klickar på "Verkställ synkning".</p>
          </div>
          <button id="eg-rec-close" type="button" class="w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f24] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="p-5 overflow-y-auto custom-scrollbar space-y-4 flex-1">
          ${rec.error ? `<div class="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">${escapeHtml(rec.error)}</div>` : ''}

          <div class="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-[#111114] border border-[#27272c]">
            <label class="px-3.5 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-xs cursor-pointer">
              <i class="fa-solid fa-upload mr-1.5"></i>Välj Excel-fil (.xlsx / .csv)
              <input id="eg-rec-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" />
            </label>
            ${rec.fileName ? `<span class="text-xs font-mono text-emerald-300 font-semibold">${escapeHtml(rec.fileName)} (${p ? p.excelCount : 0} rader)</span>` : '<span class="text-xs text-zinc-400">Ingen fil vald ännu</span>'}
            ${rec.availableSheets.length > 1 ? `
              <div class="flex items-center gap-1.5 ml-auto">
                <label for="eg-rec-sheet" class="text-xs text-zinc-400">Blad:</label>
                <select id="eg-rec-sheet" class="px-2.5 py-1 rounded-lg bg-[#070708] border border-[#27272c] text-xs text-zinc-100">
                  ${rec.availableSheets.map(s => `<option value="${escapeHtml(s)}" ${s === rec.sheetName ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
                </select>
              </div>
            ` : ''}
          </div>

          ${colSelectorsHtml}
          ${syncResultHtml}
          ${previewHtml}
        </div>

        <div class="px-5 py-3.5 bg-[#111114] border-t border-[#27272c] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div class="text-xs text-zinc-400">
            ${p ? `Excel: <strong class="font-mono text-zinc-200">${p.excelCount}</strong> rader · Nuvarande "${escapeHtml(HMC_STATUS)}": <strong class="font-mono text-zinc-200">${p.hmcCount}</strong> st` : ''}
          </div>
          <div class="flex items-center gap-2">
            <button id="eg-rec-cancel" type="button" ${rec.syncing ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-[#151519] border border-[#27272c] text-xs text-zinc-300 hover:bg-[#1f1f24]">Stäng</button>
            <button id="eg-rec-execute" type="button" ${(!p || rec.syncing || Boolean(rec.syncResult)) ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs disabled:opacity-40">
              ${rec.syncing ? 'Synkar till Firestore...' : 'Verkställ synkning'}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function setPage(p) {
  state.currentPage = Math.max(1, Number(p) || 1);
  render();
}

function setPageSize(val) {
  if (window.portalPagination) window.portalPagination.setPageSize('evondosGaranti', val);
  state.currentPage = 1;
  render();
}

function onTabActivated() {
  render();
}

window.portalEvondosGaranti = {
  render,
  onTabActivated,
  setPage,
  setPageSize
};

window.portalEvondosGarantiBridge = {
  getWaitingCustomerCases() {
    return state.cases.filter(c => c && c.status === 'Inväntar från kund');
  },
  getStatus() {
    return {
      authReady: Boolean(state.authReady),
      signedIn: Boolean(state.user),
      loading: Boolean(state.dbLoading),
      error: state.dbError || null
    };
  }
};

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', render);
} else {
  render();
}
