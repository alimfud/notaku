import { getAllSaleSummaries, getProcessStatus, PROCESS_STATUS } from '../services/saleService.js';
import { rupiah, dateShort, escapeHtml } from '../format.js';
import { getSettings } from '../services/settingsService.js';
import { navigate, setPageTitle, setTopbarActions } from '../app.js';
import { renderNotesPanel } from './home.js';
import { getReminderItems, reminderWhatsAppUrl } from '../services/reminderService.js';

export async function render(root, params = []) {
  setPageTitle('Beranda');
  setTopbarActions([]);

  const [summaries, settings] = await Promise.all([getAllSaleSummaries(), getSettings()]);
  if (root.dataset.pendingPage && root.dataset.pendingPage !== 'dashboard' && root.dataset.page !== 'dashboard') return;

  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthSales = summaries.filter(({ sale }) => sale.saleDate.startsWith(monthPrefix));
  const monthRevenue = monthSales.reduce((total, { sale }) => total + sale.total, 0);
  const reminders = getReminderItems(summaries, {
    storeName: settings.storeName,
    reminderTemplates: {
      both: settings.whatsappReminderBothTemplate,
      pickup: settings.whatsappReminderPickupTemplate,
      payment: settings.whatsappReminderPaymentTemplate,
    },
  }).slice(0, 4);
  const counts = {
    running: summaries.filter(({ sale }) => !sale.completed && getProcessStatus(sale) !== PROCESS_STATUS.READY).length,
    ready: summaries.filter(({ sale }) => !sale.completed && getProcessStatus(sale) === PROCESS_STATUS.READY).length,
    unpaid: summaries.filter(({ displayStatus }) => ['UNPAID', 'PARTIAL'].includes(displayStatus)).length,
    completed: summaries.filter(({ sale }) => sale.completed).length,
  };
  const greeting = now.getHours() < 11 ? 'Selamat pagi' : now.getHours() < 15 ? 'Selamat siang' : now.getHours() < 18 ? 'Selamat sore' : 'Selamat malam';
  const dateLabel = now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  root.innerHTML = `
    <div class="dashboard-home">
      <header class="dashboard-heading">
        <div>
          <p class="dashboard-kicker">${escapeHtml(settings.storeName || 'NotaKu')}</p>
          <h2>${greeting}</h2>
          <p class="dashboard-date">${dateLabel}</p>
        </div>
        <button class="dashboard-primary-action" data-go="sale/new"><span aria-hidden="true">+</span> Nota baru</button>
      </header>
      <section class="dashboard-hero">
        <div class="dashboard-label">Omzet bulan ini</div>
        <div class="dashboard-revenue">${rupiah(monthRevenue)}</div>
        <div class="dashboard-hero-bottom">
          <div><span>Transaksi</span><strong>${monthSales.length} nota</strong></div>
          <div><span>Periode</span><strong>${now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}</strong></div>
        </div>
      </section>
      <section class="dashboard-stats" aria-label="Ringkasan nota">
        ${[
          ['running', 'Berjalan', counts.running, 'home/status/running'],
          ['ready', 'Siap diambil', counts.ready, 'home/status/ready'],
          ['unpaid', 'Belum lunas', counts.unpaid, 'home/status/unpaid'],
          ['completed', 'Selesai', counts.completed, 'home/status/completed'],
        ].map(([kind, label, count, route]) => `<button class="dashboard-stat dashboard-stat--${kind}" data-go="${route}"><span class="dashboard-stat-icon" aria-hidden="true">${statIcon(kind)}</span><strong>${count}</strong><small>${label}</small></button>`).join('')}
      </section>
      <section class="dashboard-note-section">
        <div class="dashboard-note-heading"><div><p>KELOLA TRANSAKSI</p></div></div>
        <div class="dashboard-notes" id="dashboardNotes"></div>
      </section>
      <details class="dashboard-extras">
        <summary>Pengingat & akses cepat</summary>
        <div class="dashboard-extra-links">
          ${[['customers', 'Pelanggan'], ['expenses', 'Pengeluaran'], ['reports', 'Laporan'], ['settings/backup', 'Cadangan']].map(([route, label]) => `<button type="button" data-go="${route}">${label}</button>`).join('')}
        </div>
        <h3>Jadwal & pengingat</h3>
        ${reminders.length
          ? `<div class="dashboard-extra-reminders">${reminders.map(reminderCard).join('')}</div>`
          : '<p class="dashboard-extra-empty">Belum ada tagihan atau jadwal pickup yang perlu diingatkan.</p>'}
      </details>
    </div>
  `;

  root.querySelectorAll('[data-go]').forEach((button) => {
    button.onclick = () => navigate(button.dataset.go);
  });
  await renderNotesPanel(root.querySelector('#dashboardNotes'), params, { compact: true });
}

function reminderCard(item) {
  const saleRoute = `sale/${encodeURIComponent(item.sale.id)}`;
  const whatsapp = item.phone
    ? `<a href="${escapeHtml(reminderWhatsAppUrl(item))}" target="_blank" rel="noopener" aria-label="Kirim pengingat WhatsApp ke ${escapeHtml(item.sale.customerName)}">WA</a>`
    : '';
  return `<div class="dashboard-extra-reminder"><button type="button" data-go="${escapeHtml(saleRoute)}"><span><b>${escapeHtml(item.sale.customerName)}</b><small>${dateShort(item.sale.saleDate)} · ${escapeHtml(item.sale.invoiceNumber)}</small></span><strong>${rupiah(item.sale.total)}</strong></button>${whatsapp}</div>`;
}

function statIcon(kind) {
  const paths = {
    running: '<path d="M5 12h14M12 5l7 7-7 7"/>',
    ready: '<path d="M5 12h14M12 5l7 7-7 7"/><path d="m8 12 2.5 2.5L16 9"/>',
    unpaid: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 9h18M7 14h4"/>',
    completed: '<path d="m5 12 4 4L19 6"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[kind]}</svg>`;
}
