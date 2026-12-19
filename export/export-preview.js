// ==================== GEMENSAM EXPORT-FÖRHANDSVISNING & KOLUMNVÄLJARE ====================
(function () {
  const MAX_PREVIEW_ROWS = 100;

  let modalState = {
    isOpen: false,
    title: 'Förhandsvisning inför export',
    fileName: 'export.xlsx',
    sheets: [],
    activeSheetIdx: 0,
    onExported: null,
    onClose: null
  };

  let _decodeTa = null;
  function decodeHtmlEntities(val) {
    const s = String(val == null ? '' : val);
    if (!s || s.indexOf('&') === -1) return s;
    if (typeof document === 'undefined') return s;
    if (!_decodeTa) _decodeTa = document.createElement('textarea');
    _decodeTa.innerHTML = s;
    return _decodeTa.value;
  }

  function escapeHtml(val) {
    return decodeHtmlEntities(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeSheetName(name, fallbackIdx) {
    let clean = String(name || ('Blad ' + (fallbackIdx + 1)))
      .replace(/[\[\]\*\?\/\\:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) clean = 'Blad ' + (fallbackIdx + 1);
    return clean.slice(0, 31);
  }

  function ensureModalRoot() {
    let root = document.getElementById('portal-export-preview-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'portal-export-preview-modal';
    root.className = 'hidden fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5';
    root.addEventListener('click', function (e) {
      if (e.target === root) close();
    });
    document.body.appendChild(root);
    return root;
  }

  function normalizeSheets(rawSheets) {
    return (rawSheets || []).map(function (sheet, idx) {
      const headers = Array.isArray(sheet.headers) ? sheet.headers.map(function (h, i) {
        return decodeHtmlEntities(h != null && h !== '' ? h : ('Kolumn ' + (i + 1)));
      }) : [];
      const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
      const colWidths = Array.isArray(sheet.colWidths) ? sheet.colWidths : [];
      const selectedCols = headers.map(function (_, i) { return i; });
      return {
        name: sanitizeSheetName(sheet.name, idx),
        headers: headers,
        rows: rows,
        colWidths: colWidths,
        selectedCols: selectedCols,
        included: sheet.included !== false
      };
    });
  }

  function getExportableSheets() {
    return modalState.sheets.filter(function (s) {
      return s.included && s.selectedCols.length > 0;
    });
  }

  function open(options) {
    if (!options || !Array.isArray(options.sheets) || !options.sheets.length) return;
    modalState = {
      isOpen: true,
      title: options.title || 'Förhandsvisning',
      fileName: options.fileName || ('export_' + new Date().toISOString().slice(0, 10) + '.xlsx'),
      sheets: normalizeSheets(options.sheets),
      activeSheetIdx: typeof options.activeSheetIdx === 'number' ? options.activeSheetIdx : 0,
      onExported: typeof options.onExported === 'function' ? options.onExported : null,
      onClose: typeof options.onClose === 'function' ? options.onClose : null
    };

    const root = ensureModalRoot();
    root.classList.remove('hidden');
    render();
  }

  function close() {
    if (!modalState.isOpen) return;
    modalState.isOpen = false;
    const root = document.getElementById('portal-export-preview-modal');
    if (root) {
      root.classList.add('hidden');
      root.innerHTML = '';
    }
    const cb = modalState.onClose;
    modalState.onClose = null;
    if (cb) cb();
  }

  function isOpen() {
    return modalState.isOpen;
  }

  function setActiveSheet(idx) {
    if (idx < 0 || idx >= modalState.sheets.length) return;
    modalState.activeSheetIdx = idx;
    render();
  }

  function toggleSheetIncluded(idx, checked) {
    const sheet = modalState.sheets[idx];
    if (!sheet) return;
    sheet.included = Boolean(checked);
    render();
  }

  function toggleColumn(colIdx) {
    const sheet = modalState.sheets[modalState.activeSheetIdx];
    if (!sheet) return;
    const pos = sheet.selectedCols.indexOf(colIdx);
    if (pos >= 0) {
      sheet.selectedCols.splice(pos, 1);
    } else {
      sheet.selectedCols.push(colIdx);
      sheet.selectedCols.sort(function (a, b) { return a - b; });
    }
    render();
  }

  function selectAllColumns(selectAll) {
    const sheet = modalState.sheets[modalState.activeSheetIdx];
    if (!sheet) return;
    sheet.selectedCols = selectAll
      ? sheet.headers.map(function (_, i) { return i; })
      : [];
    render();
  }

  function exportNow() {
    if (!window.XLSX) {
      if (typeof window.showToast === 'function') {
        window.showToast('Excel-biblioteket (SheetJS) kunde inte laddas.');
      }
      return;
    }

    const exportable = getExportableSheets();
    if (!exportable.length) {
      if (typeof window.showToast === 'function') {
        window.showToast('Välj minst ett blad och minst en kolumn att exportera.');
      }
      return;
    }

    const wb = window.XLSX.utils.book_new();
    const usedNames = new Set();

    exportable.forEach(function (sheet, idx) {
      const cols = sheet.selectedCols;
      const aoa = [
        cols.map(function (cIdx) { return sheet.headers[cIdx] || ('Kolumn ' + (cIdx + 1)); })
      ];
      sheet.rows.forEach(function (row) {
        aoa.push(cols.map(function (cIdx) {
          const val = row[cIdx];
          if (val == null) return '';
          return typeof val === 'string' ? decodeHtmlEntities(val) : val;
        }));
      });

      const ws = window.XLSX.utils.aoa_to_sheet(aoa);
      if (sheet.colWidths.length) {
        ws['!cols'] = cols.map(function (cIdx) {
          const w = sheet.colWidths[cIdx];
          if (typeof w === 'number') return { wch: w };
          if (w && typeof w === 'object') return w;
          return { wch: 18 };
        });
      }

      let sheetName = sanitizeSheetName(sheet.name, idx);
      let suffix = 2;
      while (usedNames.has(sheetName)) {
        const tag = ' ' + suffix;
        sheetName = sheetName.slice(0, 31 - tag.length) + tag;
        suffix += 1;
      }
      usedNames.add(sheetName);
      window.XLSX.utils.book_append_sheet(wb, ws, sheetName);
    });

    let fileName = String(modalState.fileName || 'export.xlsx').trim();
    if (!fileName) fileName = 'export.xlsx';
    if (!/\.xlsx$/i.test(fileName)) fileName += '.xlsx';

    window.XLSX.writeFile(wb, fileName);

    const onExported = modalState.onExported;
    const totalRows = exportable.reduce(function (sum, s) { return sum + s.rows.length; }, 0);
    close();

    if (onExported) {
      onExported({ fileName: fileName, sheetCount: exportable.length, totalRows: totalRows });
    } else if (typeof window.showToast === 'function') {
      window.showToast('Exporterade "' + fileName + '"!');
    }
  }

  function render() {
    const root = ensureModalRoot();
    if (!modalState.isOpen) return;

    const sheet = modalState.sheets[modalState.activeSheetIdx] || modalState.sheets[0];
    if (!sheet) return;

    const totalCols = sheet.headers.length;
    const selectedCols = sheet.selectedCols;
    const totalRows = sheet.rows.length;
    const extraRowsNote = totalRows > MAX_PREVIEW_ROWS ? ' • visar första ' + MAX_PREVIEW_ROWS + ' raderna' : '';
    const exportableCount = getExportableSheets().length;

    const sheetTabsHtml = modalState.sheets.length > 1
      ? '<div class="flex flex-wrap items-center gap-2 px-4 sm:px-5 py-2.5 bg-slate-900/70 border-b border-slate-800">' +
          '<span class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">Excel-blad:</span>' +
          modalState.sheets.map(function (s, idx) {
            const isActive = idx === modalState.activeSheetIdx;
            const activeCls = isActive
              ? 'bg-sky-500/20 border-sky-400/60 text-white shadow-sm'
              : 'bg-slate-800/70 border-slate-700/80 text-slate-300 hover:bg-slate-800';
            const dimCls = s.included ? '' : ' opacity-50';
            return (
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition' + dimCls + ' ' + activeCls + '">' +
                '<input type="checkbox" class="exp-sheet-toggle accent-emerald-500 rounded cursor-pointer" data-sheet-idx="' + idx + '" ' + (s.included ? 'checked' : '') + ' title="Inkludera bladet i Excel-filen" />' +
                '<button type="button" class="exp-sheet-tab inline-flex items-center gap-1.5 cursor-pointer" data-sheet-idx="' + idx + '">' +
                  '<span>' + escapeHtml(s.name) + '</span>' +
                  '<span class="px-1.5 py-0.5 rounded-md bg-slate-950/60 text-[11px] text-slate-300 tabular-nums">' + s.rows.length + '</span>' +
                '</button>' +
              '</div>'
            );
          }).join('') +
        '</div>'
      : '';

    const colPillsHtml = sheet.headers.map(function (header, idx) {
      const isChecked = selectedCols.indexOf(idx) >= 0;
      const cls = isChecked
        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
        : 'bg-slate-800 text-slate-400 border-slate-700 opacity-75';
      return (
        '<label class="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition select-none ' + cls + '">' +
          '<input type="checkbox" class="exp-col-toggle accent-emerald-500 rounded cursor-pointer" data-col-idx="' + idx + '" ' + (isChecked ? 'checked' : '') + ' />' +
          '<span class="max-w-[180px] truncate" title="' + escapeHtml(header) + '">' + escapeHtml(header) + '</span>' +
        '</label>'
      );
    }).join('');

    let tableHtml = '';
    if (!sheet.included) {
      tableHtml =
        '<div class="py-12 px-4 text-center text-sm font-medium text-amber-400">' +
          'Detta blad är avmarkerat och kommer inte att tas med i Excel-filen. Kryssa i bladet ovan för att inkludera det.' +
        '</div>';
    } else if (!selectedCols.length) {
      tableHtml =
        '<div class="py-12 px-4 text-center text-sm font-medium text-amber-400">' +
          'Inga kolumner är valda för detta blad. Markera minst en kolumn ovan för att förhandsgranska och exportera.' +
        '</div>';
    } else if (!totalRows) {
      tableHtml =
        '<div class="py-12 px-4 text-center text-sm font-medium text-slate-400">' +
          'Detta blad har inga rader (endast rubrikrad kommer exporteras).' +
        '</div>';
    } else {
      const slice = sheet.rows.slice(0, MAX_PREVIEW_ROWS);
      tableHtml =
        '<table class="w-full text-left border-collapse text-xs sm:text-sm">' +
          '<thead class="sticky top-0 z-10 bg-slate-950 text-sky-200 font-semibold border-b border-slate-700">' +
            '<tr>' +
              selectedCols.map(function (cIdx) {
                const label = sheet.headers[cIdx] || ('Kolumn ' + (cIdx + 1));
                return (
                  '<th class="py-2.5 px-3 border-r border-slate-800 whitespace-nowrap">' +
                    '<label class="inline-flex items-center gap-1.5 cursor-pointer">' +
                      '<input type="checkbox" checked class="exp-col-toggle accent-emerald-500 rounded cursor-pointer" data-col-idx="' + cIdx + '" />' +
                      '<span>' + escapeHtml(label) + '</span>' +
                    '</label>' +
                  '</th>'
                );
              }).join('') +
            '</tr>' +
          '</thead>' +
          '<tbody class="divide-y divide-slate-800">' +
            slice.map(function (row) {
              return (
                '<tr class="hover:bg-slate-800/50">' +
                  selectedCols.map(function (cIdx) {
                    const val = row[cIdx];
                    return '<td class="py-2 px-3 border-r border-slate-800/80 text-slate-200 whitespace-nowrap">' + escapeHtml(val == null ? '' : val) + '</td>';
                  }).join('') +
                '</tr>'
              );
            }).join('') +
          '</tbody>' +
        '</table>';
    }

    root.innerHTML =
      '<div class="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-6xl w-full max-h-[90vh] flex flex-col overflow-hidden text-slate-100" role="dialog" aria-modal="true" aria-labelledby="exp-preview-heading">' +
        '<!-- Header -->' +
        '<div class="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 bg-slate-950/90 border-b border-slate-800">' +
          '<div class="min-w-0">' +
            '<h3 id="exp-preview-heading" class="text-base font-semibold text-white truncate">' + escapeHtml(modalState.title) + '</h3>' +
            '<p class="text-xs text-slate-400 mt-0.5 tabular-nums">' +
              'Blad: ' + escapeHtml(sheet.name) + ' • ' + totalRows + ' rader • ' + selectedCols.length + ' av ' + totalCols + ' kolumner valda' + extraRowsNote +
            '</p>' +
          '</div>' +
          '<div class="flex flex-wrap items-center gap-2">' +
            '<div class="relative">' +
              '<input id="exp-preview-filename" type="text" value="' + escapeHtml(modalState.fileName) + '" class="h-10 w-56 sm:w-64 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs sm:text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500" title="Filnamn för Excel-export" />' +
            '</div>' +
            '<button id="exp-preview-save-btn" type="button" ' + (exportableCount === 0 ? 'disabled' : '') + ' class="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md shadow-emerald-600/20 transition cursor-pointer">' +
              '<i class="fa-solid fa-download"></i>' +
              '<span>Exportera / Spara fil</span>' +
            '</button>' +
            '<button id="exp-preview-close-btn" type="button" class="h-10 w-10 rounded-xl bg-slate-800 hover:bg-rose-500 text-slate-300 hover:text-white inline-flex items-center justify-center border border-slate-700 transition cursor-pointer" title="Stäng" aria-label="Stäng">' +
              '<i class="fa-solid fa-xmark"></i>' +
            '</button>' +
          '</div>' +
        '</div>' +

        sheetTabsHtml +

        '<!-- Column selector bar -->' +
        '<div class="px-4 sm:px-5 py-3 bg-slate-900/95 border-b border-slate-800 space-y-2.5">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
            '<span class="text-xs font-semibold text-slate-200">' +
              'Välj kolumner att exportera (' + selectedCols.length + ' av ' + totalCols + ' valda):' +
            '</span>' +
            '<div class="flex items-center gap-2">' +
              '<button id="exp-col-select-all" type="button" class="px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500 hover:text-white text-xs font-semibold transition cursor-pointer">Markera alla</button>' +
              '<button id="exp-col-deselect-all" type="button" class="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:bg-rose-500 hover:text-white text-xs font-semibold transition cursor-pointer">Avmarkera alla</button>' +
            '</div>' +
          '</div>' +
          '<div class="flex flex-wrap gap-1.5">' + colPillsHtml + '</div>' +
        '</div>' +

        '<!-- Preview table -->' +
        '<div class="flex-1 overflow-auto custom-scrollbar bg-slate-950/60 min-h-[260px]">' +
          tableHtml +
        '</div>' +
      '</div>';

    // Bind events
    const closeBtn = document.getElementById('exp-preview-close-btn');
    if (closeBtn) closeBtn.onclick = close;

    const saveBtn = document.getElementById('exp-preview-save-btn');
    if (saveBtn) saveBtn.onclick = exportNow;

    const fileNameInput = document.getElementById('exp-preview-filename');
    if (fileNameInput) {
      fileNameInput.oninput = function (e) {
        modalState.fileName = e.target.value;
      };
      fileNameInput.onkeydown = function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          exportNow();
        }
      };
    }

    const selAllBtn = document.getElementById('exp-col-select-all');
    if (selAllBtn) selAllBtn.onclick = function () { selectAllColumns(true); };

    const deselAllBtn = document.getElementById('exp-col-deselect-all');
    if (deselAllBtn) deselAllBtn.onclick = function () { selectAllColumns(false); };

    root.querySelectorAll('.exp-sheet-tab').forEach(function (btn) {
      btn.onclick = function () {
        setActiveSheet(Number(btn.getAttribute('data-sheet-idx')));
      };
    });

    root.querySelectorAll('.exp-sheet-toggle').forEach(function (cb) {
      cb.onchange = function (e) {
        toggleSheetIncluded(Number(cb.getAttribute('data-sheet-idx')), e.target.checked);
      };
    });

    root.querySelectorAll('.exp-col-toggle').forEach(function (cb) {
      cb.onchange = function () {
        toggleColumn(Number(cb.getAttribute('data-col-idx')));
      };
    });
  }

  window.addEventListener('keydown', function (e) {
    if (modalState.isOpen && e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  window.portalExportPreview = {
    open: open,
    close: close,
    isOpen: isOpen
  };
})();
