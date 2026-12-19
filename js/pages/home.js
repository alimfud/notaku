// pages/home.js

import { getAllSaleSummaries, getProcessStatus, PROCESS_STATUS, PROCESS_STATUS_LABEL } from '../services/saleService.js';
import { rupiah, dateShort, initials, escapeHtml, todayDbDate, dbDate } from '../format.js';
import { STATUS_LABEL } from '../services/saleCalculation.js';
import { navigate, setTopbarActions, setPageTitle } from '../app.js';

let _search = '';
let _dateFilter = 'all';   // all | today | week | month
let _sortBy = 'pickup';    // pickup (tgl pengambilan) | created (tgl nota dibuat)
let _dashboardFilter = ''; // pickup | unpaid ketika datang dari Dashboard
let _processFilter = 'running'; // all | running | ready | unpaid | completed

export async function render(root, params = []) {
  await renderNotesPanel(root, params);
}

export async function renderNotesPanel(root, params = [], { compact = false } = {}) {
  _dashboardFilter = ['pickup', 'unpaid'].includes(params[0]) ? params[0] : '';
  const requestedStatus = params[0] === 'status' ? params[1] : '';
  if (_dashboardFilter) {
    _search = '';
    _dateFilter = 'all';
    _sortBy = 'pickup';
    _processFilter = 'all';
  } else if (['all', 'running', 'ready', 'unpaid', 'completed'].includes(requestedStatus)) {
    _search = '';
    _dateFilter = 'all';
    _sortBy = 'pickup';
    _processFilter = requestedStatus;
  }
  if (!compact) {
    setPageTitle(_dashboardFilter === 'pickup' ? 'Jadwal Pickup' : _dashboardFilter === 'unpaid' ? 'Nota Belum Lunas' : 'Daftar Nota');
    setTopbarActions([]);
  }
  const searchControls = `
    <div class="search-row">
      <input class="search-input" id="searchInput" placeholder="Cari nama pelanggan / no. nota" value="${escapeHtml(_search)}">
    </div>
    <div class="home-process-tabs" role="tablist" aria-label="Filter status nota">
      ${[['running', 'Berjalan'], ['ready', 'Siap'], ['unpaid', 'Piutang'], ['completed', 'Selesai'], ['all', 'All']].map(([value, label]) => `<button type="button" class="home-process-tab${_processFilter === value ? ' active' : ''}" data-process-filter="${value}" role="tab" aria-selected="${_processFilter === value}">${label}</button>`).join('')}
    </div>
    <details class="home-more-filters">
      <summary>Filter tanggal & urutan</summary>
      <div class="chip-scroll">
        <button class="chip" data-f="all">Semua tanggal</button>
        <button class="chip" data-f="today">Hari Ini</button>
        <button class="chip" data-f="week">Minggu Ini</button>
        <button class="chip" data-f="month">Bulan Ini</button>
      </div>
      <div class="home-layout-1">
        <label class="home-sort-label" for="sortSelect">Urutkan</label>
        <select class="home-layout-3" id="sortSelect" aria-label="Urutkan nota">
          <option value="pickup" ${_sortBy === 'pickup' ? 'selected' : ''}>Tgl Ambil</option>
          <option value="created" ${_sortBy === 'created' ? 'selected' : ''}>Tgl Dibuat</option>
        </select>
      </div>
    </details>
  `;
  root.innerHTML = `
    ${compact ? '' : `<div class="summary-card ${_dashboardFilter === 'pickup' ? 'summary-card-pickup' : ''}" id="summaryCard"></div>`}
    ${searchControls}
    ${_dashboardFilter ? `<div class="home-dashboard-filter"><span>${_dashboardFilter === 'pickup' ? 'Jadwal pengambilan 7 hari terdekat' : 'Nota belum lunas dalam 7 hari ke depan'}</span><button type="button" id="clearDashboardFilter">Lihat semua</button></div>` : ''}
    <div id="notaList" class="list"></div>
    ${compact ? '' : '<button class="fab" id="fabNew" aria-label="Buat nota baru">+</button>'}
  `;

  root.querySelectorAll('.chip').forEach((c) => {
    c.classList.toggle('active', !_dashboardFilter && c.dataset.f === _dateFilter);
    c.onclick = () => {
      _dashboardFilter = '';
      _dateFilter = c.dataset.f;
      root.querySelectorAll('.chip').forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.f === _dateFilter);
      });
      renderList(root);
    };
  });
  root.querySelectorAll('[data-process-filter]').forEach((button) => {
    button.onclick = () => {
      _dashboardFilter = '';
      _processFilter = button.dataset.processFilter;
      root.querySelectorAll('[data-process-filter]').forEach((tab) => {
        const active = tab === button;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
      });
      renderList(root);
    };
  });

  let debounce;
  root.querySelector('#searchInput').oninput = (e) => {
    _search = e.target.value;
    clearTimeout(debounce);
    debounce = setTimeout(() => renderList(root), 150);
  };

  root.querySelector('#sortSelect').onchange = (e) => { _dashboardFilter = ''; _sortBy = e.target.value; renderList(root); };
  root.querySelector('#clearDashboardFilter')?.addEventListener('click', () => navigate('home'));
  root.querySelector('#fabNew')?.addEventListener('click', () => navigate('sale/new'));

  await renderList(root);
}

/**
 * PERFORMANCE FIX #3: Reduce redundant database queries
 * Sebelumnya: 2x getAllSaleSummaries() → 2x database query
 * Sesudah: 1x query, filter di memory → instant!
 * 
 * HOTFIX: Fetch semua data tanpa filter tanggal ketat untuk tidak menghilangkan data di masa depan
 */
async function renderList(root) {
  const today = todayDbDate();
  const monthStart = today.slice(0, 8) + '01';
  const nextWeek = new Date();
  nextWeek.setDate(nextWeek.getDate() + 6);
  const nextWeekEnd = dbDate(nextWeek);
  
  // ✅ Query SEKALI - ambil SEMUA nota (tanpa filter tanggal di level query)
  // Ini penting karena ada data di masa depan yang tidak boleh hilang
  const allMonthlySummaries = await getAllSaleSummaries({ 
    sortBy: _sortBy 
  });

  // Filter untuk display (status, tanggal, dan pencarian).
  const summaries = allMonthlySummaries.filter(s => {
    if (_dashboardFilter === 'pickup') {
      if (s.sale.completed || s.sale.saleDate < today || s.sale.saleDate > nextWeekEnd) return false;
    } else if (_dashboardFilter === 'unpaid') {
      if (!['UNPAID', 'PARTIAL'].includes(s.displayStatus) || s.sale.saleDate < today || s.sale.saleDate > nextWeekEnd) return false;
    }

    if (!_dashboardFilter) {
      const processStatus = getProcessStatus(s.sale);
      if (_processFilter === 'running' && (s.sale.completed || processStatus === PROCESS_STATUS.READY)) return false;
      if (_processFilter === 'ready' && processStatus !== PROCESS_STATUS.READY) return false;
      if (_processFilter === 'unpaid' && !['UNPAID', 'PARTIAL'].includes(s.displayStatus)) return false;
      if (_processFilter === 'completed' && !s.sale.completed) return false;
    }
    
    // Filter 2: Search
    if (_search.trim()) {
      const q = _search.trim().toLowerCase();
      const nameMatch = s.sale.customerName.toLowerCase().includes(q);
      const invoiceMatch = s.sale.invoiceNumber.toLowerCase().includes(q);
      if (!nameMatch && !invoiceMatch) {
        return false;
      }
    }
    
    // Filter 3: Date range based on _dateFilter
    if (_dashboardFilter) {
      return true;
    } else if (_dateFilter === 'today') {
      return s.sale.saleDate === today;
    } else if (_dateFilter === 'week') {
      const now = new Date();
      const day = now.getDay() === 0 ? 7 : now.getDay();
      const monday = new Date(now);
      monday.setDate(now.getDate() - (day - 1));
      const weekStart = monday.toISOString().slice(0, 10);
      return s.sale.saleDate >= weekStart && s.sale.saleDate <= today;
    } else if (_dateFilter === 'month') {
      return s.sale.saleDate >= monthStart && s.sale.saleDate <= today;
    }
    
    // 'all' filter - show ALL data tanpa batasan tanggal (PENTING: jangan hapus data masa depan)
    return true;
  }).sort((a, b) => _dashboardFilter
    ? (a.sale.saleDate + a.sale.saleTime).localeCompare(b.sale.saleDate + b.sale.saleTime)
    : 0);

  // Filter untuk summary bulan (lebih sederhana karena sudah dalam range)
  const monthSummaries = allMonthlySummaries.filter(s =>
    s.sale.saleDate >= monthStart && s.sale.saleDate <= today
  );
  const monthRevenue = monthSummaries.reduce((s, x) => s + x.sale.total, 0);
  const monthCount = monthSummaries.length;

  const filteredValue = summaries.reduce((total, summary) => total + (_dashboardFilter === 'unpaid' ? Math.max(0, summary.remaining) : summary.sale.total), 0);
  const summaryCard = root.querySelector('#summaryCard');
  if (summaryCard) summaryCard.innerHTML = _dashboardFilter ? `
    <div class="summary-block">
      <div class="summary-label">${_dashboardFilter === 'pickup' ? 'Jadwal Terdekat' : 'Total Piutang'}</div>
      <div class="summary-value">${_dashboardFilter === 'pickup' ? `${summaries.length} nota` : rupiah(filteredValue)}</div>
    </div>
    <div class="summary-divider"></div>
    <div class="home-layout-4 summary-block">
      <div class="summary-label">${_dashboardFilter === 'pickup' ? 'Nilai Pesanan' : 'Jumlah Nota'}</div>
      <div class="summary-value">${_dashboardFilter === 'pickup' ? rupiah(filteredValue) : summaries.length}</div>
    </div>
  ` : `
    <div class="summary-block">
      <div class="summary-label">Omzet Bulan Ini</div>
      <div class="summary-value">${rupiah(monthRevenue)}</div>
    </div>
    <div class="summary-divider"></div>
    <div class="home-layout-4 summary-block">
      <div class="summary-label">Transaksi</div>
      <div class="summary-value">${monthCount}</div>
    </div>
  `;

  const listEl = root.querySelector('#notaList');
  if (!summaries.length) {
    const emptyMessage = _dashboardFilter === 'pickup'
      ? 'Tidak ada jadwal pengambilan dalam 7 hari ke depan. 🎉'
      : _dashboardFilter === 'unpaid'
        ? 'Tidak ada nota belum lunas dalam periode ini. 🎉'
        : _processFilter === 'ready'
          ? 'Belum ada nota yang siap diambil.'
          : _processFilter === 'completed'
            ? 'Belum ada nota yang selesai.'
            : _processFilter === 'unpaid'
              ? 'Tidak ada nota yang belum lunas.'
            : _processFilter === 'running'
              ? 'Tidak ada nota yang sedang berjalan. 🎉'
              : _search.trim() || _dateFilter !== 'all'
                ? 'Tidak ada nota yang cocok dengan filter.'
                : 'Belum ada nota.<br>Ketuk tombol + untuk membuat nota pertama.';
    listEl.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24"><path d="M5 3h14v18l-3.5-2.2L12 21l-3.5-2.2L5 21V3z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
        <p>${emptyMessage}</p>
      </div>`;
    return;
  }

  listEl.innerHTML = summaries.map((s) => {
    const status = s.displayStatus;
    const processStatus = getProcessStatus(s.sale);
    const processLabel = PROCESS_STATUS_LABEL[processStatus];
    const pickedUp = processStatus === PROCESS_STATUS.PICKED_UP;
    const autoTag = s.sale.autoMarkedPaid ? ' <span class="home-layout-5">(otomatis)</span>' : '';
    const dateLabel = _sortBy === 'created'
      ? new Date(s.sale.createdAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
      : `${dateShort(s.sale.saleDate)} • ${s.sale.saleTime}`;
    // Baris "SUDAH DIAMBIL" dibedakan lewat tint halus, bukan opacity —
    // nama, tanggal, status, dan harga harus tetap terbaca jelas.
    return `
      <button class="row${pickedUp ? ' row-done' : ''}" data-id="${escapeHtml(s.sale.id)}">
        <div class="avatar"><span>${initials(s.sale.customerName)}</span></div>
        <div class="row-body">
          <div class="row-title">${escapeHtml(s.sale.customerName)} <span class="home-layout-6">${processLabel}</span></div>
          ${s.sale.customerAddress?.trim() ? `<div class="nota-address">${escapeHtml(s.sale.customerAddress.trim())}</div>` : ''}
          <div class="row-meta"><span class="nota-date">${dateLabel}</span> <span class="nota-invoice">• ${escapeHtml(s.sale.invoiceNumber)}</span></div>
        </div>
        <div class="row-trailing">
          <div class="row-money">${rupiah(s.sale.total)}</div>
          <div class="payment-badge" data-status="${status}">${STATUS_LABEL[status]}${autoTag}</div>
        </div>
      </button>`;
  }).join('');

  listEl.querySelectorAll('.row').forEach((r) => {
    r.onclick = () => navigate(`sale/${encodeURIComponent(r.dataset.id)}`);
  });
}
