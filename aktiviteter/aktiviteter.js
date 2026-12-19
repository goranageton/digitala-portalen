// ==================== PÅGÅENDE AKTIVITETER & KORSKOLL (LAGER 81 / EVONDOS) ====================
(function () {
  'use strict';

  const CACHE_KEY = 'portal_ongoing_activities_cache_v1';
  const SUPABASE_ROW_ID = 'ongoing_activities';
  const HJALPMEDEL_CUSTOM_VAL = '__CUSTOM__';
  const HJALPMEDEL_OPTIONS = [
    '81549 – Blodtrycksmätare Omron M7 Intelli IT-AFIB inklusive manschett (22-42 cm) och nätadapter',
    '82469 – Personvåg trådlös dubbelsidig medicinsk golvvåg, Bluetooth',
    '82730 – A&D 656 automatisk blodtrycksmätare komplett med manschett S, M+L',
    '83322 – Läkemedelsautomat Evondos E300 med administrationstjänst',
    '86390 – Mobilt trygghetslarm Pico Pro med halsband',
    '86391 – Mobilt trygghetslarm Nano 4G bärbar/förberedd för fästanordning',
    '86392 – Mobilt trygghetslarm Active med armband',
    '86983 – Digital tillsyn NattUgla Enkel (kamera) inkl fäste, extern antenn',
    '86991 – Digital tillsyn NattUgla Avancerad (kamera samt sensor) inkl fäste, extern antenn',
    '87613 – Läkemedelsautomat Evondos Anna med administrationstjänst',
    '88046 – Mobilt trygghetslarm Active med armband gen 2 med hemmafyr',
    '89514 – Läkemedelsautomat Dosell version 3.0 med administrationstjänst',
    '89515 – Läkemedelsautomat Dosell version 3,0',
    '90341 – Blodtrycksmätare Omron M7 Intelli IT-AFib inklusive manschett (22-42cm) och nätadapter'
  ];

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Gemensam normalisering för korskoll mellan Pågående Aktiviteter, Lager 81 och Evondos Garantiflöde.
   * Tar bort mellanslag, bindestreck och gör till gemener.
   */
  function normalizeMatchKey(val) {
    return String(val ?? '')
      .replace(/[\s-]+/g, '')
      .trim()
      .toLowerCase();
  }

  function extractKeysFromObject(obj, fields) {
    const keys = [];
    if (!obj) return keys;
    for (let i = 0; i < fields.length; i++) {
      const k = normalizeMatchKey(obj[fields[i]]);
      if (k && k !== '-') keys.push(k);
    }
    return keys;
  }

  // ==================== TILLSTÅND ====================
  const state = {
    items: [],
    updatedAt: '',
    search: '',
    loading: false,
    supabaseStatus: 'idle', // 'idle' | 'ok' | 'offline' | 'error'
    supabaseError: '',
    lastSyncLabel: '',
    undoStack: null, // { item, timerId }
    editingId: null,
    formOpen: false,
    form: {
      aktivitetsnummer: '',
      individnummer: '',
      serienummer: '',
      hjalpmedelSelect: '',
      hjalpmedel: '',
      atgard: '',
      status: 'Påbörjad'
    }
  };

  function loadLocalCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.items)) {
        state.items = parsed.items;
        state.updatedAt = String(parsed.updatedAt || '');
      }
    } catch (_) {}
  }

  function saveLocalCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        items: state.items,
        updatedAt: state.updatedAt
      }));
    } catch (_) {}
  }

  function updateNavBadge() {
    const badge = document.getElementById('aktiviteter-nav-badge');
    if (!badge) return;
    const activeCount = state.items.filter(x => x.status !== 'Avslutad').length;
    if (activeCount > 0) {
      badge.textContent = String(activeCount);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  function notifyCrossCheckListeners() {
    updateNavBadge();
    try {
      window.dispatchEvent(new CustomEvent('portal:crosscheck-updated'));
    } catch (_) {}
    if (typeof window.renderInventory === 'function') {
      try { window.renderInventory(); } catch (_) {}
    }
    if (window.portalEvondosGaranti && typeof window.portalEvondosGaranti.render === 'function') {
      try { window.portalEvondosGaranti.render(); } catch (_) {}
    }
  }

  // ==================== SUPABASE SYNK ====================
  function formatHHMM(d = new Date()) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async function loadFromSupabase(isManual = false) {
    const client = window.portalSupabaseClient;
    if (!client) {
      state.loading = false;
      state.supabaseStatus = 'offline';
      state.supabaseError = 'Supabase-klient ej initierad';
      state.lastSyncLabel = '';
      render();
      if (isManual) window.showToast?.('Supabase-klient ej initierad.', true);
      return false;
    }
    state.loading = true;
    state.supabaseError = '';
    render();
    try {
      const { data, error } = await client
        .from('inventory_state')
        .select('id, payload')
        .eq('id', SUPABASE_ROW_ID)
        .maybeSingle();
      state.loading = false;
      if (error) {
        state.supabaseStatus = 'error';
        state.supabaseError = error.message || 'Kunde inte läsa Pågående Aktiviteter från Supabase.';
        state.lastSyncLabel = '';
        render();
        notifyCrossCheckListeners();
        if (isManual) window.showToast?.('Synkfel: ' + state.supabaseError, true);
        return false;
      }
      state.supabaseStatus = 'ok';
      state.supabaseError = '';
      state.lastSyncLabel = `Synkad ${formatHHMM()}`;
      if (data && data.payload && Array.isArray(data.payload.items)) {
        const cloudTs = String(data.payload.updatedAt || '');
        if (!state.updatedAt || !cloudTs || cloudTs >= state.updatedAt) {
          state.items = data.payload.items;
          state.updatedAt = cloudTs;
          saveLocalCache();
        }
      }
      render();
      notifyCrossCheckListeners();
      if (isManual) window.showToast?.(state.lastSyncLabel);
      return true;
    } catch (err) {
      state.loading = false;
      state.supabaseStatus = 'error';
      state.supabaseError = err?.message || 'Nätverksfel mot Supabase.';
      state.lastSyncLabel = '';
      render();
      notifyCrossCheckListeners();
      if (isManual) window.showToast?.('Synkfel: ' + state.supabaseError, true);
      return false;
    }
  }

  async function saveToSupabase() {
    state.updatedAt = new Date().toISOString();
    saveLocalCache();
    notifyCrossCheckListeners();

    const client = window.portalSupabaseClient;
    if (!client) {
      state.supabaseStatus = 'offline';
      state.supabaseError = 'Sparad lokalt (Supabase ej ansluten)';
      render();
      return false;
    }
    try {
      const { error } = await client.from('inventory_state').upsert({
        id: SUPABASE_ROW_ID,
        payload: {
          items: state.items,
          updatedAt: state.updatedAt
        },
        updated_at: state.updatedAt
      });
      if (error) {
        state.supabaseStatus = 'error';
        state.supabaseError = error.message || 'Kunde inte spara till Supabase.';
        render();
        return false;
      }
      state.supabaseStatus = 'ok';
      state.supabaseError = '';
      render();
      return true;
    } catch (err) {
      state.supabaseStatus = 'error';
      state.supabaseError = err?.message || 'Nätverksfel vid sparning till Supabase.';
      render();
      return false;
    }
  }

  // ==================== KORSKOLL-MOTOR ====================
  function getLager81Items() {
    if (typeof window.getPortalLager81Items === 'function') {
      return window.getPortalLager81Items() || [];
    }
    return [];
  }

  function getLager81KeyMap() {
    const items = getLager81Items();
    const map = new Map();
    items.forEach(item => {
      const keys = extractKeysFromObject(item, ['individ', 'serienummer']);
      keys.forEach(k => {
        if (!map.has(k)) map.set(k, item);
      });
    });
    return map;
  }

  function isInLager81(...codes) {
    const map = getLager81KeyMap();
    if (!map.size) return false;
    for (let i = 0; i < codes.length; i++) {
      const k = normalizeMatchKey(codes[i]);
      if (k && k !== '-' && map.has(k)) return true;
    }
    return false;
  }

  function getActiveActivities() {
    return state.items.filter(x => x && x.status !== 'Avslutad');
  }

  function getEvondosWaitingCases() {
    const bridge = window.portalEvondosGarantiBridge;
    if (!bridge || typeof bridge.getWaitingCustomerCases !== 'function') return [];
    return bridge.getWaitingCustomerCases() || [];
  }

  function getCrossCheckStatus() {
    const evBridge = window.portalEvondosGarantiBridge;
    const evStatus = evBridge && typeof evBridge.getStatus === 'function'
      ? evBridge.getStatus()
      : { authReady: false, signedIn: false, loading: false, error: null };

    return {
      activitiesOk: state.supabaseStatus !== 'error',
      activitiesError: state.supabaseError || '',
      evondosOk: !evStatus.error && evStatus.signedIn,
      evondosSignedIn: Boolean(evStatus.signedIn),
      evondosAuthReady: Boolean(evStatus.authReady),
      evondosLoading: Boolean(evStatus.loading),
      evondosError: evStatus.error || ''
    };
  }

  /**
   * Matchar valfria koder (t.ex. individnr + serienr) mot:
   * - Pågående Aktiviteter (status Påbörjad)
   * - Evondos Garantiflöde (status "Inväntar från kund")
   */
  function matchCodes(...rawCodes) {
    const normSet = new Set();
    rawCodes.forEach(c => {
      const k = normalizeMatchKey(c);
      if (k && k !== '-') normSet.add(k);
    });
    if (!normSet.size) return { activities: [], evondosCases: [], hasMatch: false };

    const activities = getActiveActivities().filter(act => {
      const aKeys = extractKeysFromObject(act, ['individnummer', 'serienummer']);
      return aKeys.some(k => normSet.has(k));
    });

    const evondosCases = getEvondosWaitingCases().filter(c => {
      const combined = String(c.prefix || '') + String(c.serialNumber || '');
      const eKeys = [
        normalizeMatchKey(c.individualNumber),
        normalizeMatchKey(c.serialNumber),
        normalizeMatchKey(combined)
      ].filter(Boolean);
      return eKeys.some(k => normSet.has(k));
    });

    return {
      activities,
      evondosCases,
      hasMatch: activities.length > 0 || evondosCases.length > 0
    };
  }

  function getLager81CrossCheckSummary() {
    const sys = getLager81Items();
    const matchedIds = new Set();
    let activityMatches = 0;
    let evondosMatches = 0;

    sys.forEach(item => {
      const res = matchCodes(item.individ, item.serienummer);
      if (res.hasMatch) {
        matchedIds.add(item.id);
        if (res.activities.length) activityMatches++;
        if (res.evondosCases.length) evondosMatches++;
      }
    });

    return {
      totalMatchedItems: matchedIds.size,
      matchedItemIds: matchedIds,
      activityMatches,
      evondosMatches,
      status: getCrossCheckStatus()
    };
  }

  // ==================== CRUD & ÅNGRA-SPÄRR ====================
  function clearUndoTimer() {
    if (state.undoStack && state.undoStack.timerId) {
      clearTimeout(state.undoStack.timerId);
    }
    state.undoStack = null;
  }

  async function saveFormActivity(e) {
    if (e) e.preventDefault();
    const aktNr = String(state.form.aktivitetsnummer || '').trim();
    const indNr = String(state.form.individnummer || '').trim();
    if (!aktNr || !indNr) {
      window.showToast?.('Aktivitetsnummer och Individnummer är obligatoriska.', true);
      return;
    }

    const serNr = String(state.form.serienummer || '').trim();
    const hjalp = String(state.form.hjalpmedel || '').trim();
    const atgard = String(state.form.atgard || '').trim();
    const status = state.form.status === 'Avslutad' ? 'Avslutad' : 'Påbörjad';

    if (status === 'Avslutad' && state.editingId) {
      const ok = window.confirm(`Avsluta och ta bort aktivitet ${aktNr}?`);
      if (!ok) return;
      const existing = state.items.find(x => x.id === state.editingId);
      if (existing) {
        removeActivityWithUndo(existing.id, true);
      }
      resetForm();
      return;
    }

    if (state.editingId) {
      const idx = state.items.findIndex(x => x.id === state.editingId);
      if (idx !== -1) {
        state.items[idx] = {
          ...state.items[idx],
          aktivitetsnummer: aktNr,
          individnummer: indNr,
          serienummer: serNr,
          hjalpmedel: hjalp,
          atgard,
          status: 'Påbörjad',
          updatedAt: new Date().toISOString()
        };
      }
      window.showToast?.(`Aktivitet ${aktNr} uppdaterad.`);
    } else {
      const now = new Date();
      const createdDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      state.items.unshift({
        id: `akt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        aktivitetsnummer: aktNr,
        individnummer: indNr,
        serienummer: serNr,
        hjalpmedel: hjalp,
        atgard,
        status: 'Påbörjad',
        createdAt: createdDate,
        updatedAt: now.toISOString()
      });
      window.showToast?.(`Aktivitet ${aktNr} registrerad.`);
    }

    resetForm();
    await saveToSupabase();
  }

  function removeActivityWithUndo(id, skipConfirm = false) {
    const idx = state.items.findIndex(x => x.id === id);
    if (idx === -1) return;
    const target = state.items[idx];

    if (!skipConfirm) {
      const ok = window.confirm(`Avsluta och ta bort aktivitet ${target.aktivitetsnummer}?`);
      if (!ok) return;
    }

    clearUndoTimer();
    state.items.splice(idx, 1);
    const timerId = setTimeout(() => {
      state.undoStack = null;
      render();
    }, 10000);
    state.undoStack = { item: target, timerId };

    saveToSupabase();
  }

  function undoRemoveActivity() {
    if (!state.undoStack || !state.undoStack.item) return;
    const restored = state.undoStack.item;
    clearUndoTimer();
    state.items.unshift(restored);
    saveToSupabase();
    window.showToast?.(`Återställde aktivitet ${restored.aktivitetsnummer}.`);
  }

  function resetForm() {
    state.editingId = null;
    state.formOpen = false;
    state.form = {
      aktivitetsnummer: '',
      individnummer: '',
      serienummer: '',
      hjalpmedelSelect: '',
      hjalpmedel: '',
      atgard: '',
      status: 'Påbörjad'
    };
  }

  function startEdit(id) {
    const item = state.items.find(x => x.id === id);
    if (!item) return;
    const hjalpVal = String(item.hjalpmedel || '').trim();
    const hjalpSelect = !hjalpVal
      ? ''
      : (HJALPMEDEL_OPTIONS.includes(hjalpVal) ? hjalpVal : HJALPMEDEL_CUSTOM_VAL);
    state.editingId = id;
    state.formOpen = true;
    state.form = {
      aktivitetsnummer: item.aktivitetsnummer || '',
      individnummer: item.individnummer || '',
      serienummer: item.serienummer || '',
      hjalpmedelSelect: hjalpSelect,
      hjalpmedel: item.hjalpmedel || '',
      atgard: item.atgard || '',
      status: item.status || 'Påbörjad'
    };
    render();
    setTimeout(() => document.getElementById('akt-input-nr')?.focus(), 50);
  }

  // ==================== RENDERING ====================
  function render() {
    const root = document.getElementById('aktiviteter-root');
    if (!root) return;

    const activeEl = document.activeElement;
    const activeId = activeEl ? activeEl.id : null;
    const selStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;

    const activeList = getActiveActivities();
    const q = state.search.trim().toLowerCase();
    const filtered = activeList.filter(item => {
      if (!q) return true;
      const fields = [item.aktivitetsnummer, item.individnummer, item.serienummer, item.hjalpmedel, item.atgard, item.createdAt];
      if (window.portalLiveFilter && typeof window.portalLiveFilter.matches === 'function') {
        return window.portalLiveFilter.matches(fields, q);
      }
      return fields.join(' ').toLowerCase().includes(q);
    });

    const lager81HitsCount = activeList.filter(item => isInLager81(item.individnummer, item.serienummer)).length;

    root.innerHTML = `
      <div class="space-y-4">
        <!-- Toppkort -->
        <div class="p-4 sm:p-5 rounded-2xl bg-[#151519] border border-[#27272c] flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center justify-center shrink-0">
              <i class="fa-solid fa-clipboard-list text-lg"></i>
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-base sm:text-lg font-extrabold text-zinc-100">Pågående Aktiviteter</h2>
                <span class="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  ${activeList.length} pågående
                </span>
                ${lager81HitsCount > 0 ? `
                  <span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    📍 ${lager81HitsCount} finns på Lager 81
                  </span>
                ` : ''}
              </div>
              <p class="text-xs text-zinc-400">
                Service- och garantiaktiviteter med automatisk korskoll mot Lager 81 (Rekond).
                ${state.loading
                  ? '<span class="text-amber-300 ml-1">· <i class="fa-solid fa-spinner fa-spin mr-1"></i>Synkar...</span>'
                  : (state.supabaseStatus === 'error' || state.supabaseStatus === 'offline')
                    ? `<span class="text-rose-300 ml-1">· ⚠️ ${esc(state.supabaseError)}</span>`
                    : state.lastSyncLabel
                      ? `<span class="text-emerald-300 ml-1">· ✓ ${esc(state.lastSyncLabel)}</span>`
                      : ''}
              </p>
            </div>
          </div>
          <div class="relative z-10 flex flex-wrap items-center gap-2 pointer-events-auto">
            <button id="akt-btn-sync" type="button" onclick="window.portalAktiviteter.syncNow()" ${state.loading ? 'disabled' : ''}
              class="px-3 py-2 rounded-xl bg-[#111114] border border-[#27272c] hover:bg-[#1f1f24] disabled:opacity-60 text-zinc-200 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
              <i class="fa-solid fa-arrows-rotate ${state.loading ? 'fa-spin text-amber-300' : ''}"></i>
              <span>${state.loading ? 'Synkar...' : (state.lastSyncLabel || 'Synka')}</span>
            </button>
            <button id="akt-btn-new" type="button" class="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs cursor-pointer">
              <i class="fa-solid fa-plus mr-1.5"></i>Ny aktivitet
            </button>
          </div>
        </div>

        <!-- Ångra-banner efter avslut -->
        ${state.undoStack ? `
          <div class="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="text-amber-200 font-semibold">
              <i class="fa-solid fa-circle-info mr-1.5"></i>
              Aktivitet <strong class="font-mono">${esc(state.undoStack.item.aktivitetsnummer)}</strong> (individ ${esc(state.undoStack.item.individnummer)}) avslutades och togs bort.
            </div>
            <button id="akt-btn-undo" type="button" class="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold cursor-pointer">
              Ångra
            </button>
          </div>
        ` : ''}

        <!-- Registrerings-/Redigeringsformulär -->
        ${state.formOpen ? `
          <form id="akt-form" class="p-4 sm:p-5 rounded-2xl bg-[#151519] border border-amber-500/35 space-y-3">
            <div class="flex items-center justify-between gap-2 border-b border-[#27272c] pb-2.5">
              <h3 class="text-sm font-bold text-zinc-100">
                ${state.editingId ? 'Redigera aktivitet' : 'Registrera ny aktivitet'}
              </h3>
              <button id="akt-form-cancel" type="button" class="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer">Avbryt</button>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label class="block text-zinc-400 font-semibold mb-1">Aktivitetsnummer *</label>
                <input id="akt-input-nr" type="text" required value="${esc(state.form.aktivitetsnummer)}" placeholder="t.ex. 26512550"
                  class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-zinc-100 font-mono focus:outline-none focus:border-amber-400" />
              </div>
              <div>
                <label class="block text-zinc-400 font-semibold mb-1">Individnummer *</label>
                <input id="akt-input-ind" type="text" required value="${esc(state.form.individnummer)}" placeholder="t.ex. 2331984"
                  class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-zinc-100 font-mono focus:outline-none focus:border-amber-400" />
              </div>
              <div>
                <label class="block text-zinc-400 font-semibold mb-1">Serienummer (valfritt)</label>
                <input id="akt-input-ser" type="text" value="${esc(state.form.serienummer)}" placeholder="t.ex. 00004083"
                  class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-zinc-100 font-mono focus:outline-none focus:border-amber-400" />
              </div>
              <div>
                <label class="block text-zinc-400 font-semibold mb-1">Status</label>
                <select id="akt-input-status" class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-zinc-100 focus:outline-none focus:border-amber-400">
                  <option value="Påbörjad" ${state.form.status !== 'Avslutad' ? 'selected' : ''}>Påbörjad</option>
                  ${state.editingId ? `<option value="Avslutad" ${state.form.status === 'Avslutad' ? 'selected' : ''}>Avslutad (tar bort ur listan)</option>` : ''}
                </select>
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label class="block text-zinc-400 font-semibold mb-1">Hjälpmedel / rubrik</label>
                <select id="akt-input-hjalp-select" class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-zinc-100 focus:outline-none focus:border-amber-400">
                  <option value="" ${!state.form.hjalpmedelSelect ? 'selected' : ''}>Välj hjälpmedel...</option>
                  ${HJALPMEDEL_OPTIONS.map(opt => `<option value="${esc(opt)}" ${state.form.hjalpmedelSelect === opt ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
                  <option value="${HJALPMEDEL_CUSTOM_VAL}" ${state.form.hjalpmedelSelect === HJALPMEDEL_CUSTOM_VAL ? 'selected' : ''}>Annat (skriv själv)...</option>
                </select>
                ${state.form.hjalpmedelSelect === HJALPMEDEL_CUSTOM_VAL ? `
                  <input id="akt-input-hjalp-custom" type="text" value="${esc(state.form.hjalpmedel)}" placeholder="Skriv hjälpmedel / rubrik..."
                    class="mt-2 w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-zinc-100 focus:outline-none focus:border-amber-400" />
                ` : ''}
              </div>
              <div>
                <label class="block text-zinc-400 font-semibold mb-1">Efterfrågad åtgärd (inkl. ev. ärendenummer)</label>
                <input id="akt-input-atgard" type="text" value="${esc(state.form.atgard)}" placeholder="t.ex. DS-1427 – Inväntar retur / kontroll"
                  class="w-full px-3 py-2 rounded-xl bg-[#070708] border border-[#27272c] text-zinc-100 focus:outline-none focus:border-amber-400" />
              </div>
            </div>
            <div class="flex justify-end gap-2 pt-1">
              <button type="submit" class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs cursor-pointer">
                <i class="fa-solid fa-floppy-disk mr-1.5"></i>${state.editingId ? 'Spara ändringar' : 'Spara aktivitet'}
              </button>
            </div>
          </form>
        ` : ''}

        <!-- Sök & tabell -->
        <div class="rounded-2xl bg-[#151519] border border-[#27272c] overflow-hidden">
          <div class="p-3.5 bg-[#111114] border-b border-[#27272c] flex flex-wrap items-center justify-between gap-2">
            <div class="relative flex-1 min-w-[220px] max-w-md">
              <input id="akt-search" type="text" data-live-search="1" value="${esc(state.search)}"
                placeholder="Sök aktivitetsnr, individnr, serienr, hjälpmedel, åtgärd..."
                class="w-full px-3 py-1.5 rounded-xl bg-[#070708] border border-[#27272c] text-xs text-zinc-100 focus:outline-none focus:border-amber-400" />
            </div>
            <div class="text-xs text-zinc-400">
              Visar <strong class="font-mono text-zinc-100">${filtered.length}</strong> av <strong class="font-mono text-zinc-100">${activeList.length}</strong> pågående
            </div>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead class="bg-[#111114] border-b border-[#27272c] text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                <tr>
                  <th class="px-4 py-2.5">Aktivitetsnr</th>
                  <th class="px-4 py-2.5">Individnr</th>
                  <th class="px-4 py-2.5">Serienr</th>
                  <th class="px-4 py-2.5">Hjälpmedel</th>
                  <th class="px-4 py-2.5">Efterfrågad åtgärd</th>
                  <th class="px-4 py-2.5">Skapad</th>
                  <th class="px-4 py-2.5 text-right">Åtgärd</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#27272c]/70">
                ${filtered.length === 0
                  ? `<tr><td colspan="7" class="p-8 text-center text-zinc-500">${activeList.length === 0 ? 'Inga pågående aktiviteter registrerade. Klicka på "Ny aktivitet" för att lägga till.' : 'Inga aktiviteter matchar sökningen.'}</td></tr>`
                  : filtered.map(item => {
                      const inLager81 = isInLager81(item.individnummer, item.serienummer);
                      return `
                        <tr class="hover:bg-[#1f1f24]/60 ${inLager81 ? 'bg-amber-500/5' : ''}">
                          <td class="px-4 py-2.5 font-mono font-bold text-amber-300 whitespace-nowrap">
                            ${esc(item.aktivitetsnummer)}
                          </td>
                          <td class="px-4 py-2.5 font-mono font-semibold text-zinc-100 whitespace-nowrap">
                            <div>${esc(item.individnummer)}</div>
                            ${inLager81 ? '<span class="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-rose-500/15 text-rose-300 border border-rose-500/35">📍 Finns på Lager 81</span>' : ''}
                          </td>
                          <td class="px-4 py-2.5 font-mono text-zinc-300 whitespace-nowrap">${esc(item.serienummer || '–')}</td>
                          <td class="px-4 py-2.5 text-zinc-200 max-w-[240px] truncate" title="${esc(item.hjalpmedel)}">${esc(item.hjalpmedel || '–')}</td>
                          <td class="px-4 py-2.5 text-zinc-300 max-w-[280px]" title="${esc(item.atgard)}">${esc(item.atgard || '–')}</td>
                          <td class="px-4 py-2.5 font-mono text-zinc-400 whitespace-nowrap">${esc(item.createdAt || '–')}</td>
                          <td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                            <button type="button" class="akt-btn-edit px-2.5 py-1 rounded-lg bg-[#111114] border border-[#27272c] hover:bg-[#1f1f24] text-zinc-200 font-semibold cursor-pointer" data-id="${esc(item.id)}">
                              Redigera
                            </button>
                            <button type="button" class="akt-btn-finish px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-semibold cursor-pointer" data-id="${esc(item.id)}">
                              Avsluta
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
    `;

    bindEvents();

    if (window.portalLiveFilter && typeof window.portalLiveFilter.enhanceInput === 'function') {
      const sEl = document.getElementById('akt-search');
      if (sEl) window.portalLiveFilter.enhanceInput(sEl);
    }

    if (activeId === 'akt-search') {
      const el = document.getElementById('akt-search');
      if (el) {
        el.focus();
        if (selStart !== null) el.setSelectionRange(selStart, selStart);
      }
    }
  }

  function bindEvents() {
    const newBtn = document.getElementById('akt-btn-new');
    if (newBtn) {
      newBtn.onclick = () => {
        if (state.formOpen && !state.editingId) {
          resetForm();
        } else {
          resetForm();
          state.formOpen = true;
        }
        render();
        if (state.formOpen) setTimeout(() => document.getElementById('akt-input-nr')?.focus(), 40);
      };
    }

    // #akt-btn-sync använder onclick="window.portalAktiviteter.syncNow()" direkt i HTML

    const undoBtn = document.getElementById('akt-btn-undo');
    if (undoBtn) undoBtn.onclick = undoRemoveActivity;

    const cancelBtn = document.getElementById('akt-form-cancel');
    if (cancelBtn) cancelBtn.onclick = () => { resetForm(); render(); };

    const form = document.getElementById('akt-form');
    if (form) {
      const bindField = (id, key) => {
        const el = document.getElementById(id);
        if (el) el.oninput = e => { state.form[key] = e.target.value; };
      };
      bindField('akt-input-nr', 'aktivitetsnummer');
      bindField('akt-input-ind', 'individnummer');
      bindField('akt-input-ser', 'serienummer');
      bindField('akt-input-hjalp-custom', 'hjalpmedel');
      bindField('akt-input-atgard', 'atgard');
      const hjalpSelEl = document.getElementById('akt-input-hjalp-select');
      if (hjalpSelEl) {
        hjalpSelEl.onchange = e => {
          const val = e.target.value;
          state.form.hjalpmedelSelect = val;
          if (val === HJALPMEDEL_CUSTOM_VAL) {
            if (HJALPMEDEL_OPTIONS.includes(state.form.hjalpmedel)) {
              state.form.hjalpmedel = '';
            }
            render();
            setTimeout(() => document.getElementById('akt-input-hjalp-custom')?.focus(), 20);
          } else {
            state.form.hjalpmedel = val;
            render();
          }
        };
      }
      const stEl = document.getElementById('akt-input-status');
      if (stEl) stEl.onchange = e => { state.form.status = e.target.value; };
      form.onsubmit = saveFormActivity;
    }

    const searchEl = document.getElementById('akt-search');
    if (searchEl) {
      searchEl.oninput = e => {
        state.search = e.target.value;
        render();
      };
    }

    document.querySelectorAll('.akt-btn-edit').forEach(btn => {
      btn.onclick = () => startEdit(btn.getAttribute('data-id'));
    });

    document.querySelectorAll('.akt-btn-finish').forEach(btn => {
      btn.onclick = () => removeActivityWithUndo(btn.getAttribute('data-id'), false);
    });
  }

  function init() {
    loadLocalCache();
    updateNavBadge();
    if (window.portalSupabaseClient) {
      loadFromSupabase();
    }
  }

  window.portalAktiviteter = {
    init,
    render,
    syncNow() {
      return loadFromSupabase(true);
    },
    onTabActivated() {
      render();
      loadFromSupabase(false);
    },
    onCloudInventoryChange() {
      loadFromSupabase();
    },
    getActiveActivities,
    _test: {
      normalizeMatchKey,
      matchCodes,
      state
    }
  };

  window.portalAktivitetKorskoll = {
    normalizeMatchKey,
    matchCodes,
    isInLager81,
    getLager81CrossCheckSummary,
    getCrossCheckStatus,
    notifyUpdated: notifyCrossCheckListeners
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
