import { getAllSaleSummaries } from './saleService.js';
import { getSettings, saveSettings } from './settingsService.js';
import { todayDbDate, dateShort, rupiah } from '../format.js';

function daysUntil(dateStr, todayStr) {
  const a = Date.parse(`${todayStr}T00:00:00Z`);
  const b = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function normalizeDays(days) {
  const list = Array.isArray(days) ? days : [7, 3];
  return [...new Set(list.map((d) => Number(d)).filter((d) => Number.isFinite(d) && d >= 0 && d <= 60))]
    .sort((a, b) => b - a);
}

function makeItem({ id, type, title, message, saleId, date, priority = 2 }) {
  return { id, type, title, message, saleId, date, priority };
}

export function getNotificationConfig(settings) {
  return {
    enabled: true,
    pickupDays: [7, 3],
    notifyAutoPaid: true,
    notifyPickupDue: true,
    notifyPaymentDue: true,
    systemEnabled: false,
    voiceEnabled: false,
    reminderTime: '05:00',
    lastNotified: {},
    lastSystemNotified: {},
    ...(settings?.notifications || {}),
  };
}

export async function getAppNotifications() {
  const settings = await getSettings();
  const config = getNotificationConfig(settings);
  if (!config.enabled) return { items: [], unread: [], pendingSystem: [], config };

  const today = todayDbDate();
  const pickupDays = normalizeDays(config.pickupDays);
  const summaries = await getAllSaleSummaries({ sortBy: 'pickup' });
  const items = [];

  for (const summary of summaries) {
    const { sale, remaining, displayStatus } = summary;
    if (sale.isDeleted) continue;
    const pickedUp = Boolean(sale.completed) || sale.processStatus === 'PICKED_UP';
    const diff = daysUntil(sale.saleDate, today);

    if (config.notifyPickupDue && !pickedUp && diff !== null) {
      if (diff < 0) {
        items.push(makeItem({
          id: `pickup-overdue:${sale.id}:${sale.saleDate}`,
          type: 'pickup-overdue',
          priority: 0,
          saleId: sale.id,
          date: sale.saleDate,
          title: 'Pengambilan terlewat',
          message: `${sale.customerName} (${sale.invoiceNumber}) seharusnya diambil ${dateShort(sale.saleDate)}.`,
        }));
      } else if (pickupDays.includes(diff)) {
        items.push(makeItem({
          id: `pickup-h${diff}:${sale.id}:${sale.saleDate}`,
          type: 'pickup-reminder',
          priority: diff === 0 ? 0 : 1,
          saleId: sale.id,
          date: sale.saleDate,
          title: diff === 0 ? 'Pengambilan hari ini' : `Pengambilan H-${diff}`,
          message: `${sale.customerName} (${sale.invoiceNumber}) dijadwalkan diambil ${dateShort(sale.saleDate)}.`,
        }));
      }
    }

    if (config.notifyPaymentDue && !['PAID', 'OVERPAID'].includes(displayStatus) && remaining > 0.01 && diff !== null) {
      if (diff < 0) {
        items.push(makeItem({
          id: `payment-overdue:${sale.id}:${sale.saleDate}`,
          type: 'payment-overdue',
          priority: 1,
          saleId: sale.id,
          date: sale.saleDate,
          title: 'Pembayaran belum lunas',
          message: `${sale.customerName} (${sale.invoiceNumber}) masih memiliki sisa ${rupiah(remaining)}.`,
        }));
      } else if (pickupDays.includes(diff) || diff === 0) {
        items.push(makeItem({
          id: `payment-h${diff}:${sale.id}:${sale.saleDate}`,
          type: 'payment-reminder',
          priority: 2,
          saleId: sale.id,
          date: sale.saleDate,
          title: diff === 0 ? 'Tagihan jatuh tempo hari ini' : `Pengingat pembayaran H-${diff}`,
          message: `${sale.customerName} (${sale.invoiceNumber}) masih memiliki sisa ${rupiah(remaining)}.`,
        }));
      }
    }

    if (config.notifyAutoPaid && sale.autoMarkedPaid) {
      items.push(makeItem({
        id: `auto-paid:${sale.id}:${sale.updatedAt || sale.saleDate}`,
        type: 'auto-paid',
        priority: 2,
        saleId: sale.id,
        date: sale.updatedAt || sale.saleDate,
        title: 'Status lunas otomatis',
        message: `${sale.customerName} (${sale.invoiceNumber}) ditandai LUNAS otomatis.`,
      }));
    }
  }

  const lastNotified = config.lastNotified || {};
  const lastSystemNotified = config.lastSystemNotified || {};
  const unread = items.filter((item) => !lastNotified[item.id]);
  const pendingSystem = items.filter((item) => !lastSystemNotified[item.id]);
  items.sort((a, b) => a.priority - b.priority || String(a.date).localeCompare(String(b.date)));
  unread.sort((a, b) => a.priority - b.priority || String(a.date).localeCompare(String(b.date)));
  pendingSystem.sort((a, b) => a.priority - b.priority || String(a.date).localeCompare(String(b.date)));
  return { items, unread, pendingSystem, config, today };
}

function pruneMap(map, limit = 500) {
  return Object.fromEntries(Object.entries(map || {}).sort((a, b) => String(b[1]).localeCompare(String(a[1]))).slice(0, limit));
}

export async function markNotificationsRead(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  const settings = await getSettings();
  const current = getNotificationConfig(settings);
  const lastNotified = { ...(current.lastNotified || {}) };
  const stamp = new Date().toISOString();
  for (const id of ids) lastNotified[id] = stamp;
  await saveSettings({ notifications: { ...current, lastNotified: pruneMap(lastNotified) } });
}

export async function markSystemNotificationsShown(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  const settings = await getSettings();
  const current = getNotificationConfig(settings);
  const lastSystemNotified = { ...(current.lastSystemNotified || {}) };
  const stamp = new Date().toISOString();
  for (const id of ids) lastSystemNotified[id] = stamp;
  await saveSettings({ notifications: { ...current, lastSystemNotified: pruneMap(lastSystemNotified) } });
}

export async function clearNotificationHistory() {
  const settings = await getSettings();
  const current = getNotificationConfig(settings);
  await saveSettings({ notifications: { ...current, lastNotified: {}, lastSystemNotified: {} } });
}
