// pages/home.js

import { getAllSaleSummaries, getProcessStatus, PROCESS_STATUS, PROCESS_STATUS_LABEL } from '../services/saleService.js';
import { rupiah, dateShort, escapeHtml, todayDbDate, dbDate, parseDbDate } from '../format.js';
import { STATUS_LABEL } from '../services/saleCalculation.js';
import { navigate, setTopbarActions, setPageTitle } from '../app.js';
import { getReminderItems, reminderWhatsAppUrl } from '../services/reminderService.js';
import { getSettings } from '../services/settingsService.js';

let _search = '';
let _dateFilter = 'all';   // all | today | week | month
let _sortBy = 'pickup';    // pickup (tgl pengambilan) | created (tgl nota dibuat)
let _sortDir = 'asc';      // asc | desc
let _dashboardFilter = ''; // pickup | unpaid ketika datang dari Dashboard
let _processFilter = 'running'; // all | running | ready | unpaid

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
    _sortDir = 'asc';
    _processFilter = 'all';
  } else if (['all', 'running', 'ready', 'unpaid', 'completed'].includes(requestedStatus)) {
    _search = '';
    _dateFilter = 'all';
    _sortBy = 'pickup';
    _sortDir = 'asc';
    _processFilter = requestedStatus;
  }
  if (!compact) {
    setPageTitle(_dashboardFilter === 'pickup' ? 'Jadwal Pickup' : _dashboardFilter === 'unpaid' ? 'Nota Belum Lunas' : 'Daftar Nota');
    setTopbarActions([]);
  }
  const allLabel = _processFilter === 'all' ? (_sortDir === 'desc' ? 'All ↓' : 'All ↑') : 'All';
  const isReminderMode = _processFilter === 'ready' && !_dashboardFilter;
  const searchControls = `
    <div class="search-row">
      <input class="search-input" id="searchInput" placeholder="Cari nama pelanggan / no. nota" value="${escapeHtml(_search)}">
    </div>
    <div class="home-process-tabs" role="tablist" aria-label="Filter status nota">
      ${[['running', 'Berjalan'], ['ready', 'Siap'], ['unpaid', 'Piutang'], ['all', allLabel]].map(([value, label]) => `<button type="button" class="home-process-tab${_processFilter === value ? ' active' : ''}" data-process-filter="${value}" role="tab" aria-selected="${_processFilter === value}">${label}</button>`).join('')}
    </div>
    ${isReminderMode ? '' : `<details class="home-more-filters">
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
    </details>`}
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
      const next = button.dataset.processFilter;
      if (next === 'all' && _processFilter === 'all') {
        _sortDir = _sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        _processFilter = next;
        if (next === 'all') _sortDir = 'desc';
      }
      const allBtn = root.querySelector('[data-process-filter="all"]');
      if (allBtn) allBtn.textContent = _processFilter === 'all' ? (_sortDir === 'desc' ? 'All ↓' : 'All ↑') : 'All';
      root.querySelectorAll('[data-process-filter]').forEach((tab) => {
        const active = tab.dataset.processFilter === _processFilter;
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

  root.querySelector('#sortSelect')?.addEventListener('change', (e) => { _dashboardFilter = ''; _sortBy = e.target.value; renderList(root); });
  root.querySelector('#clearDashboardFilter')?.addEventListener('click', () => navigate('home'));
  root.querySelector('#fabNew')?.addEventListener('click', () => navigate('sale/new'));

  await renderList(root);
}

function noteDateIcon(dateValue) {
  const date = parseDbDate(dateValue);
  const valid = !Number.isNaN(date.getTime());
  const month = valid ? date.toLocaleDateString('id-ID', { month: 'short' }).replace('.', '').toUpperCase() : '--';
  const day = valid ? String(date.getDate()) : '-';
  return `<span class="nota-date-icon" aria-hidden="true"><small>${escapeHtml(month)}</small><b>${escapeHtml(day)}</b></span>`;
}

function reminderCard(item) {
  const address = item.sale.customerAddress?.trim()
    ? `<div class="nota-address">${escapeHtml(item.sale.customerAddress.trim())}</div>`
    : '';
  const reminderMeta = [item.pickupLabel, item.paymentLabel].filter(Boolean).join(' · ');
  const whatsapp = item.phone
    ? `<a class="home-reminder-wa" href="${escapeHtml(reminderWhatsAppUrl(item))}" target="_blank" rel="noopener" aria-label="Kirim pengingat WhatsApp ke ${escapeHtml(item.sale.customerName)}">WA</a>`
    : '';
  return `
    <div class="row home-reminder-row" data-go="sale/${escapeHtml(encodeURIComponent(item.sale.id))}" role="button" tabindex="0">
      <div class="avatar nota-avatar-date">${noteDateIcon(item.sale.saleDate)}</div>
      <div class="row-body">
        <div class="row-title">${escapeHtml(item.sale.customerName)} <span class="home-layout-6">${escapeHtml(item.processLabel)}</span></div>
        ${address}
        <div class="row-meta"><span class="nota-date">${dateShort(item.sale.saleDate)} • ${escapeHtml(item.sale.saleTime || '')}</span> <span class="nota-invoice">• ${escapeHtml(item.sale.invoiceNumber)}</span></div>
        <div class="home-reminder-line">${escapeHtml([item.pickupLabel, item.paymentLabel].filter(Boolean).join(' · ') || item.processLabel || '')}</div>
      </div>
      <div class="row-trailing">
        <div class="row-money">${rupiah(item.sale.total)}</div>
        <div class="payment-badge" data-status="${item.displayStatus}">${STATUS_LABEL[item.displayStatus] || ''}</div>
        ${whatsapp}
      </div>
    </div>`;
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
  }).sort((a, b) => {
    if (_dashboardFilter) {
      return (a.sale.saleDate + a.sale.saleTime).localeCompare(b.sale.saleDate + b.sale.saleTime);
    }
    if (_processFilter === 'all') {
      const aKey = _sortBy === 'created' ? a.sale.createdAt : (a.sale.saleDate + (a.sale.saleTime || ''));
      const bKey = _sortBy === 'created' ? b.sale.createdAt : (b.sale.saleDate + (b.sale.saleTime || ''));
      const cmp = String(aKey).localeCompare(String(bKey));
      return _sortDir === 'asc' ? cmp : -cmp;
    }
    return 0;
  });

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

  // Mode "Siap" dipakai sebagai menu Jadwal & Pengingat agar tidak ada dua
  // tampilan terpisah. Isi utama memakai daftar pengingat yang sama.
  if (_processFilter === 'ready' && !_dashboardFilter) {
    const settings = await getSettings().catch(() => ({}));
    const q = _search.trim().toLowerCase();
    const reminders = getReminderItems(allMonthlySummaries, {
      storeName: settings.storeName,
      reminderTemplates: {
        both: settings.whatsappReminderBothTemplate,
        pickup: settings.whatsappReminderPickupTemplate,
        payment: settings.whatsappReminderPaymentTemplate,
      },
    }).filter((item) => {
      if (!q) return true;
      return [item.sale.customerName, item.sale.invoiceNumber, item.sale.customerPhone, item.sale.saleDate]
        .some((value) => String(value || '').toLowerCase().includes(q));
    }).slice(0, 6);
    if (!reminders.length) {
      const reminderEmpty = q
        ? 'Tidak ada jadwal/pengingat yang cocok dengan pencarian.'
        : 'Belum ada tagihan atau jadwal pickup yang perlu diingatkan.';
      listEl.innerHTML = `
        <div class="empty-state">
          <svg viewBox="0 0 24 24"><path d="M5 3h14v18l-3.5-2.2L12 21l-3.5-2.2L5 21V3z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
          <p>${escapeHtml(reminderEmpty)}</p>
        </div>`;
      return;
    }
    listEl.innerHTML = reminders.map(reminderCard).join('');
    listEl.querySelectorAll('[data-go]').forEach((el) => {
      const go = () => {
        const route = el.dataset.go;
        if (route) navigate(route);
      };
      el.onclick = (e) => {
        if (e.target.closest('a')) return;
        go();
      };
      el.onkeydown = (e) => {
        if (e.target.closest('a')) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
      };
    });
    return;
  }

  if (!summaries.length) {
    const emptyMessage = _dashboardFilter === 'pickup'
      ? 'Tidak ada jadwal pengambilan dalam 7 hari ke depan. 🎉'
      : _dashboardFilter === 'unpaid'
        ? 'Tidak ada nota belum lunas dalam periode ini. 🎉'
        : _processFilter === 'ready'
          ? 'Belum ada nota yang siap diambil.'
          : _processFilter === 'unpaid'
            ? 'Tidak ada nota yang belum lunas.'
            : _processFilter === 'completed'
              ? 'Belum ada nota yang selesai.'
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
    // Baris "SELESAI/SUDAH DIAMBIL" dibedakan lewat tint halus, bukan opacity —
    // nama, tanggal, status, dan harga harus tetap terbaca jelas.
    return `
      <button class="row${pickedUp ? ' row-done' : ''}" data-id="${escapeHtml(s.sale.id)}">
        <div class="avatar nota-avatar-date">${noteDateIcon(s.sale.saleDate)}</div>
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
