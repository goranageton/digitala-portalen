(function () {
  'use strict';

  const STORAGE_KEYS = {
    favorites: 'portal_excel_favorites',
    customFormulas: 'portal_excel_custom_formulas',
    aiKey: 'portal_excel_ai_key',
    aiProvider: 'portal_excel_ai_provider'
  };

  const CATEGORIES = [
    'Alla',
    '★ Favoriter',
    'Rensa text',
    'Dela & slå ihop',
    'Hitta & jämföra',
    'Räkna & summera',
    'Datum & felhantering'
  ];

  const FORMULA_CATEGORIES = [
    'Rensa text',
    'Dela & slå ihop',
    'Hitta & jämföra',
    'Räkna & summera',
    'Datum & felhantering'
  ];

  const CATEGORY_META = {
    'Rensa text': { icon: 'fa-broom', badge: 'bg-sky-500/15 text-sky-400 border-sky-500/30' },
    'Dela & slå ihop': { icon: 'fa-object-group', badge: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30' },
    'Hitta & jämföra': { icon: 'fa-magnifying-glass-chart', badge: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
    'Räkna & summera': { icon: 'fa-calculator', badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
    'Datum & felhantering': { icon: 'fa-calendar-check', badge: 'bg-purple-500/15 text-purple-400 border-purple-500/30' }
  };

  const TRANSFORMS = [
    {
      id: 'numbers',
      label: 'Endast siffror (en per rad)',
      shortLabel: 'Endast siffror',
      icon: 'fa-hashtag',
      desc: 'Plockar ut alla sifferföljder (t.ex. 2195909, 12, 13) en per rad',
      apply(text) {
        const matches = String(text || '').match(/\d+/g);
        return matches ? matches.join('\n') : '';
      }
    },
    {
      id: 'ids',
      label: 'Endast ID & serienummer',
      shortLabel: 'ID & serienr',
      icon: 'fa-barcode',
      desc: 'Fångar både koder som PP020300 / TT107586 och siffer-ID:n',
      apply(text) {
        const matches = String(text || '').match(/\b(?:[A-Za-zÅÄÖåäö]{1,4}[-]?\d{3,}|\d{3,})\b/g);
        return matches ? matches.map(m => m.trim()).join('\n') : '';
      }
    },
    {
      id: 'clean',
      label: 'Rensa skräp & tomrader',
      shortLabel: 'Rensa skräp',
      icon: 'fa-sparkles',
      desc: 'Tar bort osynliga mejltecken, tomma rader och dubbla mellanslag',
      apply(text) {
        return String(text || '')
          .replace(/\r\n?/g, '\n')
          .replace(/\u00A0/g, ' ')
          .replace(/[\u200B-\u200D\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
          .split('\n')
          .map(line => line.replace(/[ \t]+/g, ' ').trim())
          .filter(Boolean)
          .join('\n');
      }
    },
    {
      id: 'dedupe',
      label: 'Ta bort dubbletter',
      shortLabel: 'Unika rader',
      icon: 'fa-filter',
      desc: 'Behåller bara unika rader i exakt samma ordning',
      apply(text) {
        const lines = String(text || '')
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean);
        const seen = new Set();
        const unique = [];
        for (const line of lines) {
          if (!seen.has(line)) {
            seen.add(line);
            unique.push(line);
          }
        }
        return unique.join('\n');
      }
    },
    {
      id: 'semicolon',
      label: 'Lägg på en rad (semikolon)',
      shortLabel: 'En rad (; )',
      icon: 'fa-grip-lines',
      desc: 'Slår ihop alla rader till en rad med "; " emellan',
      apply(text) {
        return String(text || '')
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean)
          .join('; ');
      }
    },
    {
      id: 'sort',
      label: 'Sortera A–Ö (valfri)',
      shortLabel: 'Sortera A–Ö',
      icon: 'fa-arrow-down-a-z',
      desc: 'Sorterar rader i bokstavs-/nummerordning (rör ej ordningen annars)',
      apply(text) {
        return String(text || '')
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b, 'sv', { numeric: true, sensitivity: 'base' }))
          .join('\n');
      }
    }
  ];

  const AI_SYSTEM_PROMPT = [
    'Du är en hjälpsam, rak och tydlig svensk Excel-specialist.',
    'REGLER SOM DU ALLTID MÅSTE FÖLJA:',
    '1. Svara alltid kort, enkelt och pedagogiskt på svenska.',
    '2. Använd ALLTID svenska Excel-funktionsnamn (t.ex. XLETAUPP, DELA.TEXT, OM, OMFEL, ANTAL.OM, ANTALV, SUMMA.OM, RENSA, STÄDA, BYT.UT, VERSALER, LÄNGD, VÄNSTER, HÖGER, TEXTJOIN, UNIK, FILTER, IDAG, NETTOARBETSDAGAR, ÄRTAL, SÖK, TECKEN, SANT, FALSKT). Använd ALDRIG engelska funktionsnamn som VLOOKUP, IF, IFERROR, TEXTSPLIT, TRUE/FALSE.',
    '3. Använd ALLTID semikolon (;) som argumentavgränsare i alla formler — ALDRIG kommatecken (,).',
    '4. Skriv alltid färdiga formler på en egen kodrad i markdown-kodblock (```excel ... ```) som börjar med =, så att användaren kan kopiera dem direkt med ett klick.',
    '5. Ge gärna ett mycket kort FÖRE / EFTER-exempel när det hjälper förståelsen.'
  ].join('\n');

  const AI_QUICK_PROMPTS = [
    {
      label: 'Dela upp nummer till egna celler',
      icon: 'fa-scissors',
      prompt: 'Jag har flera nummer separerade med mellanslag i cell A1 (t.ex. "12 13 14 15 15") och vill att varje unikt nummer ska hamna i en egen cell nedåt. Vilken svensk formel använder jag?'
    },
    {
      label: 'Fixa #SAKNAS! / #VÄRDE!',
      icon: 'fa-wrench',
      prompt: 'Varför får jag #SAKNAS! på min XLETAUPP-formel och hur gör jag för att visa en tom cell i stället?'
    },
    {
      label: 'Förklara min formel',
      icon: 'fa-magnifying-glass',
      prompt: 'Förklara på enkel svenska vad den här formeln gör: =OM(ANTAL.OM(A:A; A2)>1; "Dubblett"; "OK")'
    },
    {
      label: 'Skapa en ny formel',
      icon: 'fa-wand-magic-sparkles',
      prompt: 'Skriv en svensk Excel-formel som kollar om datumet i A2 är äldre än 14 dagar och då skriver "Försenad", annars "OK".'
    }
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

  function lettersToCol(letters) {
    let col = 0;
    const upper = String(letters || '').toUpperCase();
    for (let i = 0; i < upper.length; i++) {
      col = col * 26 + (upper.charCodeAt(i) - 64);
    }
    return col - 1;
  }

  function colToLetters(colIndex) {
    let n = Math.max(0, Math.floor(colIndex)) + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function parseCellRef(ref) {
    const m = String(ref || '').trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/);
    if (!m) return null;
    const row = parseInt(m[2], 10);
    if (!row || row < 1) return null;
    return { col: lettersToCol(m[1]), row };
  }

  /**
   * Skiftar relativa cell- och kolumnreferenser i en svensk Excel-formel
   * från baseCell (t.ex. "A1") till targetCell (t.ex. "C5").
   * Lämnar strängar ("...") och andra blad (Blad2!A:A) orörda.
   */
  function shiftFormulaReferences(formula, baseCell, targetCell) {
    if (!formula || !baseCell || !targetCell) return formula || '';
    const base = parseCellRef(baseCell);
    const target = parseCellRef(targetCell);
    if (!base || !target) return formula;

    const dCol = target.col - base.col;
    const dRow = target.row - base.row;
    if (dCol === 0 && dRow === 0) return formula;

    const tokenRegex = /("(?:""|[^"])*")|((?:'[^']+'|[A-Za-zÅÄÖåäö0-9_]+)!(?:\$?[A-Z]{1,3}\$?\d*(?::\$?[A-Z]{1,3}\$?\d*)?))|((?<![A-Za-zÅÄÖåäö0-9_])(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})(?![A-Za-zÅÄÖåäö0-9_(]))|((?<![A-Za-zÅÄÖåäö0-9_])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-zÅÄÖåäö0-9_(]))/g;

    return formula.replace(tokenRegex, (match, strLit, sheetRef, _colRange, c1Abs, c1, c2Abs, c2, _cellRef, colAbs, colLetters, rowAbs, rowDigits) => {
      if (strLit) return strLit;
      if (sheetRef) return sheetRef;
      if (c1 && c2) {
        const nextC1 = c1Abs ? c1 : colToLetters(Math.max(0, lettersToCol(c1) + dCol));
        const nextC2 = c2Abs ? c2 : colToLetters(Math.max(0, lettersToCol(c2) + dCol));
        return `${c1Abs}${nextC1}:${c2Abs}${nextC2}`;
      }
      if (colLetters && rowDigits) {
        const nextCol = colAbs ? colLetters : colToLetters(Math.max(0, lettersToCol(colLetters) + dCol));
        const nextRow = rowAbs ? rowDigits : String(Math.max(1, parseInt(rowDigits, 10) + dRow));
        return `${colAbs}${nextCol}${rowAbs}${nextRow}`;
      }
      return match;
    });
  }

  function extractFormulasFromMarkdown(text) {
    const found = [];
    const seen = new Set();
    const raw = String(text || '');

    // 1) Kodblock ```...```
    const blockRe = /```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/g;
    let m;
    while ((m = blockRe.exec(raw)) !== null) {
      const lines = m[1].split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        if (line.startsWith('=') && line.length > 2 && !seen.has(line)) {
          seen.add(line);
          found.push(line);
        }
      }
    }

    // 2) Inline-kod `=...`
    const inlineRe = /`(=[^`\n]{2,})`/g;
    while ((m = inlineRe.exec(raw)) !== null) {
      const f = m[1].trim();
      if (!seen.has(f)) {
        seen.add(f);
        found.push(f);
      }
    }

    return found;
  }

  function renderSimpleMarkdown(text) {
    // Säker rendering: escapa allt först, lägg sedan till enkel fetstil, inline-kod och kodblock
    let html = esc(text || '');
    html = html.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, (_m, code) => {
      return `<pre class="my-2 px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700/80 overflow-x-auto text-sky-300 font-mono text-xs font-semibold whitespace-pre">${code.trim()}</pre>`;
    });
    html = html.replace(/`([^`\n]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700/70 text-sky-300 font-mono text-[11px] font-semibold">$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-bold text-slate-900 dark:text-white">$1</strong>');
    html = html.replace(/\n/g, '<br>');
    return html;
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
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function runTransformPipeline(rawText, steps) {
    let result = String(rawText || '');
    for (const stepId of steps) {
      const def = TRANSFORMS.find(t => t.id === stepId);
      if (def) result = def.apply(result);
    }
    return result;
  }

  function buildExcelClipboardPayload(output, direction) {
    if (!output) return '';
    if (direction === 'right') {
      return output.split('\n').join('\t');
    }
    return output;
  }

  // ==================== TILLSTÅND ====================
  const state = {
    activeSubTab: 'clean', // 'clean' | 'formulas' | 'ai'
    // Tvätta text
    rawText: '',
    steps: [],
    copyDirection: 'down', // 'down' | 'right'
    // Formelbanken
    searchQuery: '',
    activeCategory: 'Alla',
    cellOverrides: {},
    paramOverrides: {},
    favorites: new Set(safeReadJSON(STORAGE_KEYS.favorites, [])),
    customFormulas: safeReadJSON(STORAGE_KEYS.customFormulas, []),
    showAddFormulaForm: false,
    // AI Excel-expert
    aiProvider: (function () {
      try { return localStorage.getItem(STORAGE_KEYS.aiProvider) || 'gemini'; } catch (e) { return 'gemini'; }
    })(),
    aiKey: (function () {
      try { return localStorage.getItem(STORAGE_KEYS.aiKey) || ''; } catch (e) { return ''; }
    })(),
    aiShowKey: false,
    aiMessages: [], // { role: 'user' | 'assistant', text: string, formulas?: string[], error?: boolean }
    aiLoading: false,
    initialized: false
  };

  function getAllFormulas() {
    const base = Array.isArray(window.EXCEL_FORMULAS) ? window.EXCEL_FORMULAS : [];
    const custom = Array.isArray(state.customFormulas) ? state.customFormulas : [];
    return [...custom, ...base];
  }

  function getEffectiveFormula(item) {
    let formula = item.templateFormula || item.formula || '';
    if (item.param && item.templateFormula) {
      const rawParam = state.paramOverrides[item.id] !== undefined
        ? state.paramOverrides[item.id]
        : item.param.defaultValue;
      const safeVal = item.param.numeric
        ? (String(rawParam).replace(/[^\d]/g, '') || item.param.defaultValue)
        : String(rawParam).replace(/"/g, '""');
      formula = formula.replace(/\{PARAM\}/g, safeVal);
    }
    if (!item.defaultCell) return formula;
    const customCell = state.cellOverrides[item.id];
    if (!customCell) return formula;
    return shiftFormulaReferences(formula, item.defaultCell, customCell);
  }

  function getFilteredFormulas() {
    const q = state.searchQuery.trim().toLowerCase();
    const list = getAllFormulas().filter(item => {
      if (state.activeCategory === '★ Favoriter') {
        if (!state.favorites.has(item.id)) return false;
      } else if (state.activeCategory !== 'Alla' && item.category !== state.activeCategory) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.title,
        item.description,
        item.formula,
        item.category,
        item.keywords || ''
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });

    // Favoriter visas överst när man tittar på "Alla"
    if (state.activeCategory === 'Alla') {
      list.sort((a, b) => {
        const fa = state.favorites.has(a.id) ? 0 : 1;
        const fb = state.favorites.has(b.id) ? 0 : 1;
        return fa - fb;
      });
    }
    return list;
  }

  // ==================== RENDERING: HUVUDSKAL ====================
  function renderShell() {
    const root = document.getElementById('excel-hjalpen-root');
    if (!root) return;

    const cleanActive = state.activeSubTab === 'clean';
    const formulasActive = state.activeSubTab === 'formulas';
    const aiActive = state.activeSubTab === 'ai';
    const analyzeActive = state.activeSubTab === 'analyze';

    const btnBase = 'h-9 px-3.5 rounded-xl text-xs sm:text-[13px] font-semibold transition flex items-center gap-2';
    const btnOn = 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30';
    const btnOff = 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800';

    root.innerHTML = `
      <div class="bg-white dark:bg-slate-800/95 p-5 sm:p-6 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 space-y-5">
        <!-- Rubrik + 4 underflikar -->
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-700 pb-4">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/25 shrink-0">
              <i class="fa-solid fa-file-excel text-lg"></i>
            </div>
            <div>
              <h2 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">Excel-hjälpen</h2>
              <p class="text-xs text-slate-500 dark:text-slate-400">Tvätta mejltext, kopiera svenska formler, fråga AI-experten och analysera Excel-filer för Lager, Rekond, Inköp &amp; Statistik.</p>
            </div>
          </div>

          <div class="inline-flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-900/90 p-1 rounded-2xl border border-slate-200 dark:border-slate-700/80">
            <button type="button" onclick="window.portalExcelHjalpen.setSubTab('clean')" class="${btnBase} ${cleanActive ? btnOn : btnOff}">
              <i class="fa-solid fa-wand-magic-sparkles"></i>
              <span>Tvätta text</span>
            </button>
            <button type="button" onclick="window.portalExcelHjalpen.setSubTab('formulas')" class="${btnBase} ${formulasActive ? btnOn : btnOff}">
              <i class="fa-solid fa-square-root-variable"></i>
              <span>Formelbanken</span>
              <span class="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${formulasActive ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'}">${getAllFormulas().length}</span>
            </button>
            <button type="button" onclick="window.portalExcelHjalpen.setSubTab('ai')" class="${btnBase} ${aiActive ? btnOn : btnOff}">
              <i class="fa-solid fa-robot ${aiActive ? 'text-emerald-300' : 'text-emerald-400'}"></i>
              <span>AI Excel-expert</span>
            </button>
            <button type="button" onclick="window.portalExcelHjalpen.setSubTab('analyze')" class="${btnBase} ${analyzeActive ? btnOn : btnOff}">
              <i class="fa-solid fa-chart-line ${analyzeActive ? 'text-sky-300' : 'text-sky-400'}"></i>
              <span>Analysera fil</span>
            </button>
          </div>
        </div>

        <div id="eh-subview-clean" class="${cleanActive ? '' : 'hidden'}"></div>
        <div id="eh-subview-formulas" class="${formulasActive ? '' : 'hidden'}"></div>
        <div id="eh-subview-ai" class="${aiActive ? '' : 'hidden'}"></div>
        <div id="eh-subview-analyze" class="${analyzeActive ? '' : 'hidden'}"></div>
      </div>
    `;

    if (cleanActive) renderCleanTab();
    if (formulasActive) renderFormulasTab();
    if (aiActive) renderAiTab();
    if (analyzeActive) window.portalExcelAnalyzer?.render();
  }

  // ==================== FLIK 1: TVÄTTA TEXT ====================
  function renderCleanTab() {
    const container = document.getElementById('eh-subview-clean');
    if (!container) return;

    const dirDown = state.copyDirection === 'down';

    container.innerHTML = `
      <div class="space-y-4">
        <!-- Snabbknappar -->
        <div class="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <i class="fa-solid fa-bolt text-amber-400"></i>
              <span>Snabbknappar (kan kombineras i valfri ordning)</span>
            </span>
            <div class="flex items-center gap-2">
              <button type="button" id="eh-btn-undo" onclick="window.portalExcelHjalpen.undoStep()"
                class="hidden h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition inline-flex items-center gap-1.5">
                <i class="fa-solid fa-rotate-left"></i>
                <span>Ångra steg</span>
              </button>
              <button type="button" id="eh-btn-reset-steps" onclick="window.portalExcelHjalpen.resetSteps()"
                class="hidden h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 dark:text-amber-300 border border-amber-500/30 transition inline-flex items-center gap-1.5">
                <i class="fa-solid fa-arrow-rotate-left"></i>
                <span>Återställ</span>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            ${TRANSFORMS.map(t => `
              <button type="button" data-eh-transform="${t.id}" onclick="window.portalExcelHjalpen.applyTransform('${t.id}')"
                title="${esc(t.desc)}"
                class="group text-left px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800/90 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500/70 transition flex items-center gap-2.5">
                <span class="w-8 h-8 rounded-lg bg-indigo-500/15 text-indigo-500 dark:text-indigo-400 group-hover:bg-indigo-600 group-hover:text-white flex items-center justify-center shrink-0 transition">
                  <i class="fa-solid ${t.icon} text-xs"></i>
                </span>
                <span class="min-w-0">
                  <span class="block text-xs font-bold text-slate-800 dark:text-slate-100 truncate">${esc(t.label)}</span>
                  <span class="block text-[11px] text-slate-500 dark:text-slate-400 truncate">${esc(t.desc)}</span>
                </span>
              </button>
            `).join('')}
          </div>

          <div id="eh-active-steps" class="hidden flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80 dark:border-slate-700/60"></div>
        </div>

        <!-- Två kolumner: Klistra in + Förhandsvisning -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="flex flex-col rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div class="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700/80 bg-white/60 dark:bg-slate-900/80">
              <div class="flex items-center gap-2">
                <i class="fa-solid fa-paste text-sky-400 text-xs"></i>
                <span class="text-xs font-bold text-slate-800 dark:text-slate-100">Klistra in text från mejl</span>
                <span id="eh-input-count" class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">0 rader</span>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="window.portalExcelHjalpen.insertExampleText()"
                  class="h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition">
                  Testexempel
                </button>
                <button type="button" onclick="window.portalExcelHjalpen.clearInput()"
                  class="h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 dark:text-rose-400 transition">
                  Rensa
                </button>
              </div>
            </div>
            <textarea id="eh-clean-input" rows="12"
              placeholder="Klistra in rörig text, nummer (t.ex. 12 13 14 15), individnr eller serienummer här..."
              class="w-full flex-1 min-h-[280px] p-4 bg-transparent text-xs sm:text-[13px] font-mono leading-relaxed text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none resize-y"></textarea>
          </div>

          <div class="flex flex-col rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700/80 bg-white/60 dark:bg-slate-900/80">
              <div class="flex items-center gap-2">
                <i class="fa-solid fa-table-cells text-emerald-400 text-xs"></i>
                <span class="text-xs font-bold text-slate-800 dark:text-slate-100">Förhandsvisning</span>
                <span id="eh-output-count" class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border border-emerald-500/30 tabular-nums">0 rader</span>
              </div>
              <div class="flex items-center gap-1.5">
                <div class="inline-flex items-center rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5 border border-slate-300/60 dark:border-slate-700 text-[11px]">
                  <button type="button" id="eh-dir-down" onclick="window.portalExcelHjalpen.setCopyDirection('down')"
                    class="h-7 px-2 rounded-lg font-semibold transition ${dirDown ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:text-white'}"
                    title="Klistra in nedåt (en cell per rad)">
                    ↓ Rader
                  </button>
                  <button type="button" id="eh-dir-right" onclick="window.portalExcelHjalpen.setCopyDirection('right')"
                    class="h-7 px-2 rounded-lg font-semibold transition ${!dirDown ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:text-white'}"
                    title="Klistra in åt höger (en cell per kolumn)">
                    → Kolumner
                  </button>
                </div>
                <button type="button" id="eh-btn-copy-excel" onclick="window.portalExcelHjalpen.copyCleanOutput()"
                  class="h-8 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow-sm shadow-emerald-600/25 transition inline-flex items-center gap-1.5">
                  <i class="fa-solid fa-copy"></i>
                  <span>Kopiera för Excel</span>
                </button>
              </div>
            </div>
            <div id="eh-clean-preview" class="flex-1 min-h-[280px] max-h-[420px] overflow-auto p-3 font-mono text-xs sm:text-[13px] tabular-nums"></div>
          </div>
        </div>
      </div>
    `;

    const textarea = document.getElementById('eh-clean-input');
    if (textarea) {
      textarea.value = state.rawText;
      textarea.addEventListener('input', () => {
        state.rawText = textarea.value;
        updateCleanPreview();
      });
    }

    updateCleanPreview();
  }

  function updateCleanPreview() {
    const raw = state.rawText || '';
    const output = runTransformPipeline(raw, state.steps);

    const rawLines = raw.trim() ? raw.replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim() !== '') : [];
    const outLines = output ? output.split('\n') : [];

    const inputCountEl = document.getElementById('eh-input-count');
    if (inputCountEl) {
      inputCountEl.textContent = `${rawLines.length} ${rawLines.length === 1 ? 'rad' : 'rader'}`;
    }

    const outputCountEl = document.getElementById('eh-output-count');
    if (outputCountEl) {
      const hasSemicolon = state.steps.includes('semicolon');
      if (!output) {
        outputCountEl.textContent = '0 rader';
      } else if (hasSemicolon && outLines.length === 1) {
        const parts = output.split('; ').filter(Boolean).length;
        outputCountEl.textContent = `1 rad (${parts} värden)`;
      } else if (state.copyDirection === 'right') {
        outputCountEl.textContent = `${outLines.length} ${outLines.length === 1 ? 'kolumn' : 'kolumner'}`;
      } else {
        outputCountEl.textContent = `${outLines.length} ${outLines.length === 1 ? 'rad' : 'rader'}`;
      }
    }

    const copyBtn = document.getElementById('eh-btn-copy-excel');
    if (copyBtn) copyBtn.disabled = !output;

    const undoBtn = document.getElementById('eh-btn-undo');
    const resetBtn = document.getElementById('eh-btn-reset-steps');
    const stepsWrap = document.getElementById('eh-active-steps');
    if (undoBtn && resetBtn && stepsWrap) {
      if (state.steps.length > 0) {
        undoBtn.classList.remove('hidden');
        resetBtn.classList.remove('hidden');
        stepsWrap.classList.remove('hidden');
        stepsWrap.classList.add('flex');
        stepsWrap.innerHTML = `
          <span class="text-[11px] text-slate-500 dark:text-slate-400 mr-1">Aktiva steg:</span>
          ${state.steps.map((stepId, idx) => {
            const def = TRANSFORMS.find(t => t.id === stepId);
            return `
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                <span>${idx + 1}. ${esc(def ? def.shortLabel : stepId)}</span>
                <button type="button" onclick="window.portalExcelHjalpen.removeStep(${idx})" class="hover:text-white transition" title="Ta bort steg">
                  <i class="fa-solid fa-xmark text-[10px]"></i>
                </button>
              </span>
            `;
          }).join('<i class="fa-solid fa-chevron-right text-[9px] text-slate-500"></i>')}
        `;
      } else {
        undoBtn.classList.add('hidden');
        resetBtn.classList.add('hidden');
        stepsWrap.classList.add('hidden');
        stepsWrap.classList.remove('flex');
        stepsWrap.innerHTML = '';
      }
    }

    document.querySelectorAll('[data-eh-transform]').forEach(btn => {
      const id = btn.getAttribute('data-eh-transform');
      const active = state.steps.includes(id);
      btn.classList.toggle('ring-1', active);
      btn.classList.toggle('ring-indigo-500/70', active);
      btn.classList.toggle('border-indigo-500/60', active);
    });

    const previewEl = document.getElementById('eh-clean-preview');
    if (!previewEl) return;

    if (!output) {
      previewEl.innerHTML = `
        <div class="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-slate-400 dark:text-slate-500 p-6">
          <i class="fa-solid fa-table-list text-2xl mb-2 opacity-50"></i>
          <div class="text-xs font-semibold">${raw.trim() ? 'Inga träffar för valt filter.' : 'Klistra in text till vänster och klicka på en snabbknapp ovan.'}</div>
          <div class="text-[11px] mt-1 opacity-80">Välj ↓ Rader eller → Kolumner och tryck Ctrl+V direkt i Excel.</div>
        </div>
      `;
      return;
    }

    if (state.copyDirection === 'right') {
      previewEl.innerHTML = `
        <div class="flex flex-wrap gap-1.5 p-1">
          ${outLines.map((line, i) => `
            <div class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-700/70 bg-white dark:bg-slate-950/70">
              <span class="text-[10px] font-bold text-slate-400 dark:text-slate-500 select-none">${colToLetters(i)}1</span>
              <span class="text-slate-800 dark:text-emerald-300 font-semibold">${esc(line)}</span>
            </div>
          `).join('')}
        </div>
      `;
      return;
    }

    previewEl.innerHTML = `
      <div class="divide-y divide-slate-200/60 dark:divide-slate-800/80 border border-slate-200/80 dark:border-slate-700/60 rounded-xl overflow-hidden bg-white dark:bg-slate-950/60">
        ${outLines.map((line, i) => `
          <div class="flex items-start hover:bg-slate-50 dark:hover:bg-slate-900/80">
            <span class="w-10 shrink-0 px-2 py-1.5 text-right text-[11px] text-slate-400 dark:text-slate-500 bg-slate-100/80 dark:bg-slate-900/90 border-r border-slate-200/80 dark:border-slate-800 select-none">${i + 1}</span>
            <span class="px-3 py-1.5 text-slate-800 dark:text-emerald-300 break-all whitespace-pre-wrap flex-1">${esc(line)}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  // ==================== FLIK 2: FORMELBANKEN ====================
  function renderFormulasTab() {
    const container = document.getElementById('eh-subview-formulas');
    if (!container) return;

    const allFormulas = getAllFormulas();
    const counts = {
      Alla: allFormulas.length,
      '★ Favoriter': allFormulas.filter(f => state.favorites.has(f.id)).length
    };
    for (const f of allFormulas) {
      counts[f.category] = (counts[f.category] || 0) + 1;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <!-- Sökfält + Lägg till egen formel -->
        <div class="space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="relative flex-1 min-w-[240px]">
              <i class="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
              <input id="eh-formula-search" type="text" value="${esc(state.searchQuery)}"
                placeholder="Sök på vad du vill göra, t.ex. dubbletter, XLETAUPP, mellanslag, datum, filter..."
                class="w-full h-11 pl-11 pr-24 rounded-2xl bg-slate-100/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/60 focus:border-indigo-500 transition" />
              <div class="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                <span id="eh-formula-hit-count" class="text-[11px] font-semibold text-slate-400 tabular-nums"></span>
                <button type="button" id="eh-formula-search-clear" onclick="window.portalExcelHjalpen.clearSearch()"
                  class="${state.searchQuery ? '' : 'hidden'} w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center transition" title="Rensa sökning">
                  <i class="fa-solid fa-xmark text-xs"></i>
                </button>
              </div>
            </div>
            <button type="button" onclick="window.portalExcelHjalpen.toggleAddFormulaForm()"
              class="h-11 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm shadow-emerald-600/25 transition inline-flex items-center gap-1.5 shrink-0">
              <i class="fa-solid ${state.showAddFormulaForm ? 'fa-xmark' : 'fa-plus'}"></i>
              <span>${state.showAddFormulaForm ? 'Stäng' : 'Lägg till egen formel'}</span>
            </button>
          </div>

          <!-- Formulär för egen formel -->
          ${state.showAddFormulaForm ? `
            <form onsubmit="window.portalExcelHjalpen.saveCustomFormula(event)"
              class="rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-emerald-500/40 p-4 space-y-3">
              <div class="text-xs font-extrabold text-emerald-500 dark:text-emerald-400 flex items-center gap-1.5">
                <i class="fa-solid fa-plus-circle"></i>
                <span>Lägg till egen svensk Excel-formel (sparas lokalt &amp; i din Backup-JSON)</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <input id="eh-new-title" required type="text" placeholder="Rubrik (t.ex. Flagga gammal enhet)"
                  class="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/50" />
                <select id="eh-new-cat"
                  class="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none">
                  ${FORMULA_CATEGORIES.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
                </select>
                <input id="eh-new-cell" type="text" value="A1" placeholder="Startcell (t.ex. A1 eller lämna tom)"
                  class="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono uppercase text-slate-900 dark:text-white focus:outline-none" />
              </div>
              <input id="eh-new-formula" required type="text" placeholder='Formel på svenska med semikolon, t.ex. =OM(A1>10; "Ja"; "Nej")'
                class="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono text-sky-600 dark:text-sky-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/50" />
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input id="eh-new-desc" type="text" placeholder="Kort förklaring (1–2 meningar)"
                  class="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none" />
                <input id="eh-new-before" type="text" placeholder="FÖRE-exempel (valfritt)"
                  class="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none" />
                <input id="eh-new-after" type="text" placeholder="EFTER-exempel (valfritt)"
                  class="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none" />
              </div>
              <div class="flex justify-end gap-2">
                <button type="button" onclick="window.portalExcelHjalpen.toggleAddFormulaForm()"
                  class="h-8 px-3 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold">Avbryt</button>
                <button type="submit"
                  class="h-8 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">Spara formel</button>
              </div>
            </form>
          ` : ''}

          <!-- Kategorifilter -->
          <div class="flex flex-wrap items-center gap-1.5">
            ${CATEGORIES.map(cat => {
              const active = state.activeCategory === cat;
              const meta = CATEGORY_META[cat];
              const isFav = cat === '★ Favoriter';
              return `
                <button type="button" onclick="window.portalExcelHjalpen.setCategory('${esc(cat)}')"
                  class="h-8 px-3 rounded-xl text-xs font-semibold transition inline-flex items-center gap-1.5 border ${active
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm shadow-indigo-600/30'
                    : 'bg-slate-100/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:border-indigo-400 dark:hover:border-indigo-500/60'}">
                  ${isFav
                    ? `<i class="fa-solid fa-star text-[11px] ${active ? 'text-amber-300' : 'text-amber-400'}"></i>`
                    : meta
                      ? `<i class="fa-solid ${meta.icon} text-[11px] opacity-85"></i>`
                      : `<i class="fa-solid fa-layer-group text-[11px] opacity-85"></i>`}
                  <span>${esc(isFav ? 'Favoriter' : cat)}</span>
                  <span class="text-[10px] px-1.5 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'} tabular-nums">${counts[cat] || 0}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Kortlista -->
        <div id="eh-formula-grid" class="grid grid-cols-1 xl:grid-cols-2 gap-4"></div>
      </div>
    `;

    const searchInput = document.getElementById('eh-formula-search');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        state.searchQuery = searchInput.value;
        const clearBtn = document.getElementById('eh-formula-search-clear');
        if (clearBtn) clearBtn.classList.toggle('hidden', !state.searchQuery);
        renderFormulaCards();
      });
    }

    renderFormulaCards();
  }

  function renderFormulaCards() {
    const grid = document.getElementById('eh-formula-grid');
    const hitCountEl = document.getElementById('eh-formula-hit-count');
    if (!grid) return;

    const total = getAllFormulas().length;
    const items = getFilteredFormulas();

    if (hitCountEl) {
      hitCountEl.textContent = `${items.length} av ${total}`;
    }

    if (!items.length) {
      grid.innerHTML = `
        <div class="xl:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-slate-500 dark:text-slate-400">
          <i class="fa-solid fa-magnifying-glass text-2xl mb-2 opacity-50"></i>
          <div class="text-sm font-bold text-slate-700 dark:text-slate-200">${state.activeCategory === '★ Favoriter' ? 'Inga favoriter ännu' : 'Inga formler matchade din sökning'}</div>
          <div class="text-xs mt-1">${state.activeCategory === '★ Favoriter' ? 'Klicka på stjärnan ★ på dina vanligaste formler så samlas de här.' : 'Prova ett annat sökord eller välj kategorin "Alla".'}</div>
        </div>
      `;
      return;
    }

    grid.innerHTML = items.map(item => {
      const meta = CATEGORY_META[item.category] || { icon: 'fa-function', badge: 'bg-slate-500/15 text-slate-300 border-slate-500/30' };
      const isFav = state.favorites.has(item.id);
      const currentCell = item.defaultCell ? (state.cellOverrides[item.id] ?? item.defaultCell) : null;
      const currentParam = item.param ? (state.paramOverrides[item.id] ?? item.param.defaultValue) : null;
      const liveFormula = getEffectiveFormula(item);
      const ex = item.example;

      return `
        <article class="flex flex-col justify-between rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-400/70 dark:hover:border-indigo-500/50 p-4 space-y-3.5 transition">
          <div class="space-y-2.5">
            <!-- Topprad: Stjärna + Kategori + Startcell/Param -->
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="window.portalExcelHjalpen.toggleFavorite('${esc(item.id)}')"
                  title="${isFav ? 'Ta bort från favoriter' : 'Lägg till som favorit'}"
                  class="w-7 h-7 rounded-lg flex items-center justify-center transition ${isFav ? 'bg-amber-500/15 text-amber-400' : 'text-slate-400 hover:text-amber-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'}">
                  <i class="fa-${isFav ? 'solid' : 'regular'} fa-star text-xs"></i>
                </button>
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.badge}">
                  <i class="fa-solid ${meta.icon} text-[10px]"></i>
                  <span>${esc(item.category)}</span>
                </span>
                ${item.isCustom ? `
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">Egen</span>
                ` : ''}
              </div>

              <div class="flex flex-wrap items-center gap-2">
                ${item.defaultCell ? `
                  <label class="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>Startcell:</span>
                    <input type="text" value="${esc(currentCell)}" maxlength="6"
                      oninput="window.portalExcelHjalpen.updateCardCell('${esc(item.id)}', this.value)"
                      placeholder="${esc(item.defaultCell)}"
                      title="Ändra startcell (t.ex. B2 eller C5) för att uppdatera formeln live"
                      class="w-14 h-7 px-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-xs font-mono font-bold uppercase text-center text-indigo-600 dark:text-sky-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/60" />
                  </label>
                ` : ''}
                ${item.param ? `
                  <label class="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>${esc(item.param.label)}:</span>
                    <input type="text" value="${esc(currentParam)}" maxlength="24"
                      oninput="window.portalExcelHjalpen.updateCardParam('${esc(item.id)}', this.value)"
                      placeholder="${esc(item.param.defaultValue)}"
                      class="${item.param.numeric ? 'w-12' : 'w-20'} h-7 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-xs font-mono text-center text-emerald-600 dark:text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/60" />
                  </label>
                ` : ''}
                ${item.isCustom ? `
                  <button type="button" onclick="window.portalExcelHjalpen.deleteCustomFormula('${esc(item.id)}')"
                    title="Ta bort egen formel"
                    class="w-7 h-7 rounded-lg text-rose-400 hover:bg-rose-500/15 flex items-center justify-center transition">
                    <i class="fa-solid fa-trash-can text-xs"></i>
                  </button>
                ` : ''}
              </div>
            </div>

            <!-- Rubrik & förklaring -->
            <div>
              <h3 class="text-sm sm:text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug">${esc(item.title)}</h3>
              ${item.description ? `<p class="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">${esc(item.description)}</p>` : ''}
            </div>

            <!-- Visuellt FÖRE / EFTER-exempel -->
            ${ex && Array.isArray(ex.rows) && ex.rows.length ? `
              <div class="rounded-xl overflow-hidden border border-slate-200/90 dark:border-slate-700/70 bg-white dark:bg-slate-950/60">
                <div class="grid grid-cols-2 text-[10px] font-bold uppercase tracking-wider bg-slate-100/90 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700/70">
                  <div class="px-3 py-1.5 text-slate-500 dark:text-slate-400 border-r border-slate-200 dark:border-slate-700/70">${esc(ex.beforeLabel || 'FÖRE')}</div>
                  <div class="px-3 py-1.5 text-emerald-600 dark:text-emerald-400">${esc(ex.afterLabel || 'EFTER')}</div>
                </div>
                <div class="divide-y divide-slate-200/70 dark:divide-slate-800/80 text-xs font-mono">
                  ${ex.rows.map(r => `
                    <div class="grid grid-cols-2">
                      <div class="px-3 py-1.5 text-slate-600 dark:text-slate-300 border-r border-slate-200/70 dark:border-slate-800/80 whitespace-pre-wrap break-words">${esc(r.before)}</div>
                      <div class="px-3 py-1.5 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-pre-wrap break-words">${esc(r.after)}</div>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>

          <!-- Formelruta + Kopiera-knapp -->
          <div class="flex items-center gap-2 pt-1">
            <div class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-950 border border-slate-700/80 overflow-x-auto">
              <code id="eh-formula-code-${esc(item.id)}" class="text-xs sm:text-[13px] font-mono font-semibold text-sky-300 whitespace-nowrap">${esc(liveFormula)}</code>
            </div>
            <button type="button" id="eh-copy-btn-${esc(item.id)}" onclick="window.portalExcelHjalpen.copyFormula('${esc(item.id)}')"
              class="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shrink-0 transition inline-flex items-center gap-1.5 shadow-sm shadow-indigo-600/20">
              <i class="fa-solid fa-copy"></i>
              <span>Kopiera</span>
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ==================== FLIK 3: AI EXCEL-EXPERT ====================
  function renderAiTab() {
    const container = document.getElementById('eh-subview-ai');
    if (!container) return;

    const hasKey = Boolean(state.aiKey && state.aiKey.trim());

    container.innerHTML = `
      <div class="space-y-4">
        <!-- API-inställningsrad -->
        <div class="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <i class="fa-solid fa-key text-amber-400"></i>
                <span>Din API-koppling</span>
              </span>
              <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${hasKey
                ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-500 dark:text-amber-300 border-amber-500/30'}">
                <span class="w-1.5 h-1.5 rounded-full ${hasKey ? 'bg-emerald-400' : 'bg-amber-400'}"></span>
                <span>${hasKey ? 'Lokal nyckel sparad (sparas aldrig i GitHub eller backup)' : 'Lägg in din API-nyckel nedan för att börja fråga'}</span>
              </span>
            </div>
            <span class="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <i class="fa-solid fa-shield-halved text-sky-400"></i>
              <span>Klistra ej in känsliga personuppgifter</span>
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <select id="eh-ai-provider" onchange="window.portalExcelHjalpen.setAiProvider(this.value)"
              class="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50">
              <option value="gemini" ${state.aiProvider === 'gemini' ? 'selected' : ''}>Google Gemini (Rekommenderat)</option>
              <option value="openai" ${state.aiProvider === 'openai' ? 'selected' : ''}>OpenAI (ChatGPT)</option>
            </select>

            <div class="relative flex-1 min-w-[220px]">
              <input id="eh-ai-key-input" type="${state.aiShowKey ? 'text' : 'password'}" value="${esc(state.aiKey)}"
                placeholder="${state.aiProvider === 'gemini' ? 'Klistra in din Gemini API-nyckel (AIza...)...' : 'Klistra in din OpenAI API-nyckel (sk-...)...'}"
                class="w-full h-9 pl-3 pr-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50" />
              <button type="button" onclick="window.portalExcelHjalpen.toggleShowAiKey()"
                class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 transition" title="${state.aiShowKey ? 'Dölj nyckel' : 'Visa nyckel'}">
                <i class="fa-solid ${state.aiShowKey ? 'fa-eye-slash' : 'fa-eye'} text-xs"></i>
              </button>
            </div>

            <button type="button" id="eh-btn-save-key" onclick="window.portalExcelHjalpen.saveAiKey()"
              class="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition">
              Spara nyckel
            </button>
            ${hasKey ? `
              <button type="button" onclick="window.portalExcelHjalpen.clearAiKey()"
                class="h-9 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 dark:text-rose-400 text-xs font-semibold transition" title="Ta bort sparad nyckel från webbläsaren">
                Ta bort
              </button>
            ` : ''}
          </div>
        </div>

        <!-- Snabbfrågor -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">Snabbstart:</span>
            ${AI_QUICK_PROMPTS.map((qp, idx) => `
              <button type="button" onclick="window.portalExcelHjalpen.useQuickPrompt(${idx})"
                class="h-8 px-3 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-900/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-400 dark:hover:border-indigo-500/60 transition inline-flex items-center gap-1.5">
                <i class="fa-solid ${qp.icon} text-[11px] text-indigo-400"></i>
                <span>${esc(qp.label)}</span>
              </button>
            `).join('')}
          </div>
          ${state.aiMessages.length ? `
            <button type="button" onclick="window.portalExcelHjalpen.clearAiChat()"
              class="h-8 px-3 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-900/70 hover:bg-rose-500/15 text-slate-500 dark:text-slate-400 hover:text-rose-400 border border-slate-200 dark:border-slate-700/80 transition inline-flex items-center gap-1.5">
              <i class="fa-solid fa-trash-can text-[11px]"></i>
              <span>Rensa chatt</span>
            </button>
          ` : ''}
        </div>

        <!-- Chattfönster -->
        <div id="eh-ai-chat" class="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 p-4 min-h-[260px] max-h-[480px] overflow-y-auto space-y-4">
          ${renderAiMessagesHtml()}
        </div>

        <!-- Inmatning -->
        <form onsubmit="window.portalExcelHjalpen.sendAiMessage(event)" class="flex items-center gap-2">
          <input id="eh-ai-prompt" type="text" autocomplete="off"
            placeholder="Fråga vad som helst om Excel på svenska (t.ex. hur matchar jag två blad eller fixar #SAKNAS!?)..."
            class="flex-1 h-11 px-4 rounded-2xl bg-slate-100/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/60 focus:border-indigo-500 transition" />
          <button type="submit" id="eh-ai-send-btn" ${state.aiLoading ? 'disabled' : ''}
            class="h-11 px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-sm shadow-indigo-600/25 transition inline-flex items-center gap-2 shrink-0">
            <i class="fa-solid ${state.aiLoading ? 'fa-spinner fa-spin' : 'fa-paper-plane'}"></i>
            <span>${state.aiLoading ? 'Tänker...' : 'Fråga AI'}</span>
          </button>
        </form>
      </div>
    `;

    const chatEl = document.getElementById('eh-ai-chat');
    if (chatEl) chatEl.scrollTop = chatEl.scrollHeight;
  }

  function renderAiMessagesHtml() {
    if (!state.aiMessages.length && !state.aiLoading) {
      return `
        <div class="h-full min-h-[220px] flex flex-col items-center justify-center text-center p-6 text-slate-500 dark:text-slate-400">
          <div class="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-xl mb-3">
            <i class="fa-solid fa-robot"></i>
          </div>
          <div class="text-sm font-extrabold text-slate-800 dark:text-slate-100">Fråga din svenska Excel-specialist</div>
          <div class="text-xs mt-1 max-w-md">
            Svarar alltid på enkel svenska med <strong>svenska funktionsnamn</strong> och <strong>semikolon (;)</strong>. Varje formel får direkt en <strong>Kopiera</strong>-knapp och kan sparas i din Formelbank med ett klick.
          </div>
        </div>
      `;
    }

    const itemsHtml = state.aiMessages.map((msg, msgIdx) => {
      if (msg.role === 'user') {
        return `
          <div class="flex justify-end">
            <div class="max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-2.5 bg-indigo-600 text-white text-xs sm:text-[13px] leading-relaxed shadow-sm">
              ${esc(msg.text).replace(/\n/g, '<br>')}
            </div>
          </div>
        `;
      }

      const formulas = Array.isArray(msg.formulas) ? msg.formulas : [];
      return `
        <div class="flex items-start gap-3">
          <div class="w-8 h-8 rounded-xl ${msg.error ? 'bg-rose-500/20 text-rose-400' : 'bg-emerald-600 text-white'} flex items-center justify-center text-xs shrink-0 mt-0.5">
            <i class="fa-solid ${msg.error ? 'fa-triangle-exclamation' : 'fa-robot'}"></i>
          </div>
          <div class="flex-1 min-w-0 rounded-2xl rounded-tl-sm ${msg.error ? 'bg-rose-500/10 border-rose-500/30 text-rose-300' : 'bg-white dark:bg-slate-800/95 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'} border p-4 space-y-3 text-xs sm:text-[13px] leading-relaxed">
            <div>${renderSimpleMarkdown(msg.text)}</div>
            ${formulas.length ? `
              <div class="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700/70">
                <div class="text-[11px] font-bold uppercase tracking-wider text-emerald-500 dark:text-emerald-400">Hittade formler – klara att använda:</div>
                ${formulas.map((f, fIdx) => `
                  <div class="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-900 dark:bg-slate-950 border border-slate-700/80">
                    <code class="text-xs font-mono font-semibold text-sky-300 break-all">${esc(f)}</code>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <button type="button" id="eh-ai-copy-${msgIdx}-${fIdx}" onclick="window.portalExcelHjalpen.copyAiFormula(${msgIdx}, ${fIdx})"
                        class="h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold transition inline-flex items-center gap-1">
                        <i class="fa-solid fa-copy"></i>
                        <span>Kopiera</span>
                      </button>
                      <button type="button" id="eh-ai-save-${msgIdx}-${fIdx}" onclick="window.portalExcelHjalpen.saveAiFormulaToBank(${msgIdx}, ${fIdx})"
                        class="h-7 px-2.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold transition inline-flex items-center gap-1">
                        <i class="fa-solid fa-bookmark"></i>
                        <span>Spara i Formelbanken</span>
                      </button>
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    const loadingHtml = state.aiLoading ? `
      <div class="flex items-start gap-3">
        <div class="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-xs shrink-0">
          <i class="fa-solid fa-spinner fa-spin"></i>
        </div>
        <div class="rounded-2xl rounded-tl-sm bg-white dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700/80 px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
          Excel-specialisten tänker ut en svensk formel...
        </div>
      </div>
    ` : '';

    return itemsHtml + loadingHtml;
  }

  let cachedGeminiModel = '';

  async function discoverGeminiModels(apiKey) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
      if (!res.ok) return [];
      const data = await res.json();
      const models = (data.models || [])
        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .filter(name => /gemini/i.test(name) && !/(embedding|tts|audio|image|robotics|computer-use)/i.test(name));

      // Sortera så nyaste flash-modell kommer först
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

  async function callGeminiApi(apiKey, messages) {
    const contents = messages
      .filter(m => !m.error)
      .map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }]
      }));

    const payload = {
      systemInstruction: { parts: [{ text: AI_SYSTEM_PROMPT }] },
      contents,
      generationConfig: { temperature: 0.2, maxOutputTokens: 1200 }
    };

    const initialCandidates = cachedGeminiModel
      ? [cachedGeminiModel]
      : ['gemini-flash-latest', 'gemini-2.5-flash'];

    const tried = new Set();
    let lastErr = null;

    async function tryList(modelList) {
      for (const model of modelList) {
        if (!model || tried.has(model)) continue;
        tried.add(model);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          cachedGeminiModel = model;
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
          if (!text) throw new Error('Gemini returnerade ett tomt svar.');
          return text;
        }
        const errBody = await res.json().catch(() => ({}));
        const msg = errBody?.error?.message || `HTTP ${res.status}`;
        lastErr = new Error(msg);
        const isModelMissing = res.status === 404 || /no longer available|not found|not supported/i.test(msg);
        if (!isModelMissing) throw lastErr;
      }
      return null;
    }

    const firstTry = await tryList(initialCandidates);
    if (firstTry !== null) return firstTry;

    // Upptäck nyaste tillgängliga modeller dynamiskt för denna API-nyckel
    const discovered = await discoverGeminiModels(apiKey);
    const secondTry = await tryList(discovered);
    if (secondTry !== null) return secondTry;

    throw lastErr || new Error('Kunde inte kontakta Gemini API.');
  }

  async function callOpenAiApi(apiKey, messages) {
    const payloadMessages = [
      { role: 'system', content: AI_SYSTEM_PROMPT },
      ...messages.filter(m => !m.error).map(m => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.text
      }))
    ];

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.2,
        messages: payloadMessages
      })
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `HTTP ${res.status}`);
    }

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('OpenAI returnerade ett tomt svar.');
    return text;
  }

  // ==================== PUBLIKT API ====================
  const api = {
    init() {
      if (!state.initialized) {
        state.initialized = true;
        renderShell();
      }
    },

    onTabActivated() {
      this.init();
    },

    setSubTab(tab) {
      if (tab !== 'clean' && tab !== 'formulas' && tab !== 'ai' && tab !== 'analyze') return;
      state.activeSubTab = tab;
      renderShell();
      if (tab === 'formulas') {
        setTimeout(() => document.getElementById('eh-formula-search')?.focus(), 40);
      } else if (tab === 'ai') {
        setTimeout(() => document.getElementById('eh-ai-prompt')?.focus(), 40);
      } else if (tab === 'clean') {
        setTimeout(() => document.getElementById('eh-clean-input')?.focus(), 40);
      }
    },

    // --- Tvätta text ---
    applyTransform(transformId) {
      if (!TRANSFORMS.some(t => t.id === transformId)) return;
      if (state.steps[state.steps.length - 1] !== transformId) {
        state.steps.push(transformId);
      }
      updateCleanPreview();
    },

    undoStep() {
      state.steps.pop();
      updateCleanPreview();
    },

    removeStep(index) {
      state.steps.splice(index, 1);
      updateCleanPreview();
    },

    resetSteps() {
      state.steps = [];
      updateCleanPreview();
    },

    setCopyDirection(dir) {
      if (dir !== 'down' && dir !== 'right') return;
      state.copyDirection = dir;
      renderCleanTab();
    },

    clearInput() {
      state.rawText = '';
      state.steps = [];
      const textarea = document.getElementById('eh-clean-input');
      if (textarea) {
        textarea.value = '';
        textarea.focus();
      }
      updateCleanPreview();
    },

    insertExampleText() {
      state.rawText = [
        'Hej!',
        '',
        'Kan   du   kolla   dessa   enheter:',
        '  Individnr 2195909  (Serienr: PP020300)',
        '  Individnr 2232667  (Serienr: TT107586)',
        '  Individnr 2195909  (dubblett)',
        '',
        'Nummerserie: 12 13 14 15 16 17 17'
      ].join('\n');
      const textarea = document.getElementById('eh-clean-input');
      if (textarea) textarea.value = state.rawText;
      updateCleanPreview();
    },

    async copyCleanOutput() {
      const output = runTransformPipeline(state.rawText, state.steps);
      if (!output) return;
      const payload = buildExcelClipboardPayload(output, state.copyDirection);
      const ok = await copyToClipboard(payload);
      const btn = document.getElementById('eh-btn-copy-excel');
      if (ok && btn) {
        const origHtml = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-check"></i><span>Kopierad!</span>';
        btn.classList.remove('bg-emerald-600', 'hover:bg-emerald-500');
        btn.classList.add('bg-emerald-500', 'ring-2', 'ring-emerald-300/60');
        setTimeout(() => {
          btn.innerHTML = origHtml;
          btn.classList.add('bg-emerald-600', 'hover:bg-emerald-500');
          btn.classList.remove('bg-emerald-500', 'ring-2', 'ring-emerald-300/60');
        }, 1800);
      }
    },

    // --- Formelbanken ---
    setCategory(category) {
      state.activeCategory = category;
      renderFormulasTab();
    },

    clearSearch() {
      state.searchQuery = '';
      renderFormulasTab();
      setTimeout(() => document.getElementById('eh-formula-search')?.focus(), 20);
    },

    toggleFavorite(formulaId) {
      if (state.favorites.has(formulaId)) state.favorites.delete(formulaId);
      else state.favorites.add(formulaId);
      safeWriteJSON(STORAGE_KEYS.favorites, Array.from(state.favorites));
      renderFormulasTab();
    },

    toggleAddFormulaForm() {
      state.showAddFormulaForm = !state.showAddFormulaForm;
      renderFormulasTab();
      if (state.showAddFormulaForm) {
        setTimeout(() => document.getElementById('eh-new-title')?.focus(), 30);
      }
    },

    saveCustomFormula(event) {
      if (event) event.preventDefault();
      const title = document.getElementById('eh-new-title')?.value.trim();
      const category = document.getElementById('eh-new-cat')?.value || 'Rensa text';
      const defaultCellRaw = document.getElementById('eh-new-cell')?.value.trim().toUpperCase();
      const formula = document.getElementById('eh-new-formula')?.value.trim();
      const description = document.getElementById('eh-new-desc')?.value.trim() || '';
      const before = document.getElementById('eh-new-before')?.value.trim() || '';
      const after = document.getElementById('eh-new-after')?.value.trim() || '';

      if (!title || !formula) return;

      const newCard = {
        id: 'custom-' + Date.now(),
        category,
        title,
        description,
        formula: formula.startsWith('=') ? formula : '=' + formula,
        defaultCell: parseCellRef(defaultCellRaw) ? defaultCellRaw : null,
        isCustom: true,
        example: (before || after)
          ? { beforeLabel: 'FÖRE', afterLabel: 'EFTER', rows: [{ before, after }] }
          : null
      };

      state.customFormulas.unshift(newCard);
      safeWriteJSON(STORAGE_KEYS.customFormulas, state.customFormulas);
      state.showAddFormulaForm = false;
      renderShell();
      if (typeof window.showToast === 'function') window.showToast('Egen formel sparad i Formelbanken!');
    },

    deleteCustomFormula(formulaId) {
      state.customFormulas = state.customFormulas.filter(f => f.id !== formulaId);
      state.favorites.delete(formulaId);
      safeWriteJSON(STORAGE_KEYS.customFormulas, state.customFormulas);
      safeWriteJSON(STORAGE_KEYS.favorites, Array.from(state.favorites));
      renderShell();
    },

    updateCardCell(formulaId, rawValue) {
      state.cellOverrides[formulaId] = String(rawValue || '').trim().toUpperCase();
      const item = getAllFormulas().find(f => f.id === formulaId);
      if (!item) return;
      const codeEl = document.getElementById(`eh-formula-code-${formulaId}`);
      if (codeEl) codeEl.textContent = getEffectiveFormula(item);
    },

    updateCardParam(formulaId, rawValue) {
      state.paramOverrides[formulaId] = String(rawValue ?? '');
      const item = getAllFormulas().find(f => f.id === formulaId);
      if (!item) return;
      const codeEl = document.getElementById(`eh-formula-code-${formulaId}`);
      if (codeEl) codeEl.textContent = getEffectiveFormula(item);
    },

    async copyFormula(formulaId) {
      const item = getAllFormulas().find(f => f.id === formulaId);
      if (!item) return;
      const ok = await copyToClipboard(getEffectiveFormula(item));
      const btn = document.getElementById(`eh-copy-btn-${formulaId}`);
      if (ok && btn) {
        btn.innerHTML = '<i class="fa-solid fa-check"></i><span>Kopierad!</span>';
        btn.classList.remove('bg-indigo-600', 'hover:bg-indigo-500');
        btn.classList.add('bg-emerald-600', 'hover:bg-emerald-500');
        setTimeout(() => {
          btn.innerHTML = '<i class="fa-solid fa-copy"></i><span>Kopiera</span>';
          btn.classList.add('bg-indigo-600', 'hover:bg-indigo-500');
          btn.classList.remove('bg-emerald-600', 'hover:bg-emerald-500');
        }, 1800);
      }
    },

    // --- AI Excel-expert ---
    setAiProvider(provider) {
      state.aiProvider = provider === 'openai' ? 'openai' : 'gemini';
      try { localStorage.setItem(STORAGE_KEYS.aiProvider, state.aiProvider); } catch (e) {}
      renderAiTab();
    },

    toggleShowAiKey() {
      state.aiShowKey = !state.aiShowKey;
      renderAiTab();
    },

    saveAiKey() {
      const inp = document.getElementById('eh-ai-key-input');
      const val = inp ? inp.value.trim() : '';
      state.aiKey = val;
      try {
        if (val) localStorage.setItem(STORAGE_KEYS.aiKey, val);
        else localStorage.removeItem(STORAGE_KEYS.aiKey);
      } catch (e) {}
      renderAiTab();
      const btn = document.getElementById('eh-btn-save-key');
      if (btn) {
        btn.textContent = '✓ Sparad!';
        setTimeout(() => { btn.textContent = 'Spara nyckel'; }, 1600);
      }
    },

    clearAiKey() {
      state.aiKey = '';
      try { localStorage.removeItem(STORAGE_KEYS.aiKey); } catch (e) {}
      renderAiTab();
    },

    useQuickPrompt(index) {
      const qp = AI_QUICK_PROMPTS[index];
      if (!qp) return;
      const inp = document.getElementById('eh-ai-prompt');
      if (inp) {
        inp.value = qp.prompt;
        inp.focus();
      }
    },

    clearAiChat() {
      state.aiMessages = [];
      renderAiTab();
    },

    async sendAiMessage(event) {
      if (event) event.preventDefault();
      if (state.aiLoading) return;

      const inp = document.getElementById('eh-ai-prompt');
      const prompt = inp ? inp.value.trim() : '';
      if (!prompt) return;

      // Spara även om användaren klistrat in nyckeln men glömde klicka "Spara nyckel"
      const keyInp = document.getElementById('eh-ai-key-input');
      if (keyInp && keyInp.value.trim() && keyInp.value.trim() !== state.aiKey) {
        state.aiKey = keyInp.value.trim();
        try { localStorage.setItem(STORAGE_KEYS.aiKey, state.aiKey); } catch (e) {}
      }

      if (!state.aiKey) {
        state.aiMessages.push({
          role: 'assistant',
          error: true,
          text: 'Lägg in din Gemini- eller OpenAI-nyckel i rutan längst upp först (den sparas bara lokalt i din egen webbläsare).'
        });
        renderAiTab();
        document.getElementById('eh-ai-key-input')?.focus();
        return;
      }

      state.aiMessages.push({ role: 'user', text: prompt });
      if (inp) inp.value = '';
      state.aiLoading = true;
      renderAiTab();

      try {
        const reply = state.aiProvider === 'openai'
          ? await callOpenAiApi(state.aiKey, state.aiMessages)
          : await callGeminiApi(state.aiKey, state.aiMessages);

        state.aiMessages.push({
          role: 'assistant',
          text: reply,
          formulas: extractFormulasFromMarkdown(reply)
        });
      } catch (err) {
        state.aiMessages.push({
          role: 'assistant',
          error: true,
          text: `Kunde inte få svar från ${state.aiProvider === 'openai' ? 'OpenAI' : 'Gemini'}: ${err?.message || 'Okänt fel'}. Kontrollera att din API-nyckel är rätt inklistrad och har behörighet.`
        });
      } finally {
        state.aiLoading = false;
        renderAiTab();
        setTimeout(() => document.getElementById('eh-ai-prompt')?.focus(), 40);
      }
    },

    async copyAiFormula(msgIdx, formulaIdx) {
      const f = state.aiMessages[msgIdx]?.formulas?.[formulaIdx];
      if (!f) return;
      const ok = await copyToClipboard(f);
      const btn = document.getElementById(`eh-ai-copy-${msgIdx}-${formulaIdx}`);
      if (ok && btn) {
        btn.innerHTML = '<i class="fa-solid fa-check"></i><span>Kopierad!</span>';
        setTimeout(() => {
          btn.innerHTML = '<i class="fa-solid fa-copy"></i><span>Kopiera</span>';
        }, 1600);
      }
    },

    saveAiFormulaToBank(msgIdx, formulaIdx) {
      const f = state.aiMessages[msgIdx]?.formulas?.[formulaIdx];
      if (!f) return;

      // Hitta föregående användarfråga som kort titel
      let prevUserText = 'Sparad AI-formel';
      for (let i = msgIdx - 1; i >= 0; i--) {
        if (state.aiMessages[i].role === 'user') {
          prevUserText = state.aiMessages[i].text.slice(0, 72);
          if (state.aiMessages[i].text.length > 72) prevUserText += '…';
          break;
        }
      }

      const cellMatch = f.match(/(?<![A-Za-zÅÄÖåäö0-9_!])([A-Z]{1,3}\d+)(?![A-Za-zÅÄÖåäö0-9_(])/);
      const newCard = {
        id: 'ai-' + Date.now(),
        category: 'Hitta & jämföra',
        title: prevUserText,
        description: 'Sparad direkt från AI Excel-expert.',
        formula: f,
        defaultCell: cellMatch ? cellMatch[1] : null,
        isCustom: true,
        example: null
      };

      state.customFormulas.unshift(newCard);
      state.favorites.add(newCard.id);
      safeWriteJSON(STORAGE_KEYS.customFormulas, state.customFormulas);
      safeWriteJSON(STORAGE_KEYS.favorites, Array.from(state.favorites));

      const btn = document.getElementById(`eh-ai-save-${msgIdx}-${formulaIdx}`);
      if (btn) {
        btn.innerHTML = '<i class="fa-solid fa-check"></i><span>Sparad!</span>';
        btn.disabled = true;
      }
      if (typeof window.showToast === 'function') window.showToast('Formeln sparades i Formelbanken!');
    },

    // --- Backup (EXKLUDERAR alltid API-nyckeln av säkerhetsskäl!) ---
    getBackupData() {
      return {
        favorites: Array.from(state.favorites),
        customFormulas: Array.isArray(state.customFormulas) ? state.customFormulas : []
      };
    },

    restoreBackupData(data) {
      if (!data || typeof data !== 'object') return;
      if (Array.isArray(data.favorites)) {
        state.favorites = new Set(data.favorites);
        safeWriteJSON(STORAGE_KEYS.favorites, Array.from(state.favorites));
      }
      if (Array.isArray(data.customFormulas)) {
        state.customFormulas = data.customFormulas;
        safeWriteJSON(STORAGE_KEYS.customFormulas, state.customFormulas);
      }
      if (state.initialized) renderShell();
    },

    // Exponerade hjälpfunktioner för automatiska tester
    _test: {
      shiftFormulaReferences,
      runTransformPipeline,
      buildExcelClipboardPayload,
      extractFormulasFromMarkdown,
      TRANSFORMS
    }
  };

  window.portalExcelHjalpen = api;
})();
