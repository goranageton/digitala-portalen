// ==================== GEMENSAM SIDINDELNING & "VISA RADER" (SESAM-INSPIRERAD) ====================
(function () {
  const ALLOWED_SIZES = [10, 15, 25, 50, 100, 'all'];

  function getPageSize(tableKey, fallback) {
    const def = fallback || 25;
    try {
      const saved = localStorage.getItem('portal_page_size_' + tableKey);
      if (saved === 'all') return 'all';
      const num = Number(saved);
      if ([10, 15, 25, 50, 100].includes(num)) return num;
    } catch (e) {}
    return def;
  }

  function setPageSize(tableKey, value) {
    const clean = value === 'all' ? 'all' : Number(value);
    const finalVal = ALLOWED_SIZES.includes(clean) ? clean : 25;
    try {
      localStorage.setItem('portal_page_size_' + tableKey, String(finalVal));
    } catch (e) {}
    return finalVal;
  }

  function paginate(items, currentPage, pageSize) {
    const list = Array.isArray(items) ? items : [];
    const total = list.length;
    if (!total) {
      return { slice: [], page: 1, totalPages: 1, start: 0, end: 0, total: 0 };
    }
    const size = pageSize === 'all' ? total : Math.max(1, Number(pageSize) || 25);
    const totalPages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(Math.max(1, Number(currentPage) || 1), totalPages);
    const startIdx = (page - 1) * size;
    const slice = list.slice(startIdx, startIdx + size);
    return {
      slice: slice,
      page: page,
      totalPages: totalPages,
      start: startIdx + 1,
      end: startIdx + slice.length,
      total: total
    };
  }

  function buildPageNumbers(page, totalPages) {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, function (_, i) { return i + 1; });
    }
    const pages = [1];
    if (page > 3) pages.push('...');
    const from = Math.max(2, page - 1);
    const to = Math.min(totalPages - 1, page + 1);
    for (let p = from; p <= to; p++) pages.push(p);
    if (page < totalPages - 2) pages.push('...');
    pages.push(totalPages);
    return pages;
  }

  function renderBarHtml(opts) {
    const total = opts.total || 0;
    const page = opts.page || 1;
    const totalPages = opts.totalPages || 1;
    const start = opts.start || 0;
    const end = opts.end || 0;
    const pageSize = opts.pageSize === 'all' ? 'all' : (Number(opts.pageSize) || 25);
    const onPage = opts.onPage; // e.g. "setInvPage" -> called as setInvPage(p)
    const onSize = opts.onSize; // e.g. "setInvPageSize" -> called as setInvPageSize(this.value)

    const pageNums = buildPageNumbers(page, totalPages);
    const prevDisabled = page <= 1 ? 'disabled' : '';
    const nextDisabled = page >= totalPages ? 'disabled' : '';

    const pageButtonsHtml =
      '<div class="flex flex-wrap items-center gap-1">' +
        '<button type="button" ' + prevDisabled + ' onclick="' + onPage + '(' + (page - 1) + ')" class="h-8 px-2.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 text-xs font-semibold transition" title="Föregående sida">‹</button>' +
        pageNums.map(function (item) {
          if (item === '...') {
            return '<span class="px-1.5 text-xs text-slate-400 select-none">…</span>';
          }
          const isActive = item === page;
          const cls = isActive
            ? 'bg-brand-600 text-white shadow-sm'
            : 'bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700';
          return '<button type="button" onclick="' + onPage + '(' + item + ')" class="h-8 min-w-[32px] px-2 rounded-lg text-xs font-semibold tabular-nums transition ' + cls + '">' + item + '</button>';
        }).join('') +
        '<button type="button" ' + nextDisabled + ' onclick="' + onPage + '(' + (page + 1) + ')" class="h-8 px-2.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 text-xs font-semibold transition" title="Nästa sida">›</button>' +
      '</div>';

    const rangeText = total > 0
      ? 'Visar ' + start + '–' + end + ' av ' + total
      : 'Visar 0 av 0';

    const sizeOptionsHtml = [
      { v: '10', label: '10' },
      { v: '15', label: '15' },
      { v: '25', label: '25' },
      { v: '50', label: '50' },
      { v: '100', label: '100' },
      { v: 'all', label: 'Alla' }
    ].map(function (o) {
      const sel = String(pageSize) === o.v ? 'selected' : '';
      return '<option value="' + o.v + '" ' + sel + '>' + o.label + '</option>';
    }).join('');

    return (
      '<div class="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-950/75 border border-slate-200/80 dark:border-slate-800">' +
        pageButtonsHtml +
        '<div class="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">' +
          '<span class="tabular-nums text-slate-500 dark:text-slate-400">' + rangeText + '</span>' +
          '<label class="inline-flex items-center gap-1.5">' +
            '<span class="text-slate-500 dark:text-slate-400 font-medium">Visa rader:</span>' +
            '<select onchange="' + onSize + '(this.value)" class="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 tabular-nums cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-500">' +
              sizeOptionsHtml +
            '</select>' +
          '</label>' +
        '</div>' +
      '</div>'
    );
  }

  window.portalPagination = {
    getPageSize: getPageSize,
    setPageSize: setPageSize,
    paginate: paginate,
    renderBarHtml: renderBarHtml
  };
})();
