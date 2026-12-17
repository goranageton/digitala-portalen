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
    },
    err => {
      state.dbLoading = false;
      state.dbError = err?.message || 'Kunde inte läsa från Firestore (warranty_cases).';
      render();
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
                  ${paged.slice.map(c => `
                    <tr class="hover:bg-[#1f1f24]/60">
                      <td class="px-4 py-2.5 font-mono font-bold text-zinc-100 whitespace-nowrap">
                        ${escapeHtml((c.prefix || '') + (c.serialNumber || '')) || '–'}
                      </td>
                      <td class="px-4 py-2.5 font-mono text-zinc-300 whitespace-nowrap">${escapeHtml(c.individualNumber || '–')}</td>
                      <td class="px-4 py-2.5">${renderStatusBadge(c.status)}</td>
                      <td class="px-4 py-2.5 text-zinc-300 max-w-xs truncate" title="${escapeHtml(c.description || '')}">${escapeHtml(c.description || '–')}</td>
                      <td class="px-4 py-2.5 font-mono text-zinc-400 whitespace-nowrap">${escapeHtml(c.date || '–')}</td>
                      <td class="px-4 py-2.5 font-mono text-zinc-500 whitespace-nowrap">${escapeHtml(formatTs(c.updatedAt))}</td>
                      <td class="px-4 py-2.5 text-right whitespace-nowrap">
                        <button type="button" class="eg-btn-edit px-2.5 py-1 rounded-lg bg-[#111114] border border-[#27272c] hover:bg-[#1f1f24] text-zinc-200 font-semibold text-xs" data-id="${escapeHtml(c.id)}">
                          Redigera
                        </button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>`
          }
        </div>
        ${pagHtml}
      </div>
    </div>
    ${renderModal()}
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

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', render);
} else {
  render();
}
