import { dateShort, rupiah } from '../format.js';

const NOTIFICATION_ID_MIN = 1500000000;
const NOTIFICATION_ID_RANGE = 400000000;

function normalizeDays(days) {
  const list = Array.isArray(days) ? days : [7, 3];
  return [...new Set(list.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 60))];
}

function formatDbDate(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function shiftDbDate(dateString, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateString || ''))) return null;
  const [year, month, day] = dateString.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  date.setDate(date.getDate() + days);
  return formatDbDate(date);
}

function atLocalTime(dateString, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateString || ''))) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  const [year, month, day] = dateString.split('-').map(Number);
  const date = new Date(year, month - 1, day, Number(match[1]), Number(match[2]), 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

function notificationId(key) {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 16777619);
  }
  return NOTIFICATION_ID_MIN + ((hash >>> 0) % NOTIFICATION_ID_RANGE);
}

export function buildLocalReminderNotifications({ sales, payments, notifications, now = new Date() }) {
  const config = notifications || {};
  if (config.enabled === false || !config.systemEnabled) return [];

  const days = normalizeDays(config.pickupDays);
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.test(config.reminderTime || '') ? config.reminderTime : '05:00';
  const paidBySale = new Map();
  for (const payment of payments) {
    paidBySale.set(payment.saleId, (paidBySale.get(payment.saleId) || 0) + Number(payment.amount || 0));
  }

  const result = [];
  const usedIds = new Set();
  const add = (key, sale, date, title, body) => {
    const at = atLocalTime(date, time);
    if (!at || at <= now) return;
    const id = notificationId(key);
    if (usedIds.has(id)) throw new Error('ID pengingat lokal bertabrakan. Ubah data nota atau laporkan masalah ini.');
    usedIds.add(id);
    result.push({
      id,
      title,
      body,
      schedule: { at, allowWhileIdle: true },
      channelId: 'default',
      extra: { notakuReminder: true, saleId: sale.id, reminderKey: key },
    });
  };

  for (const sale of sales) {
    if (sale.isDeleted || sale.completed || sale.processStatus === 'PICKED_UP') continue;
    const paid = paidBySale.get(sale.id) || 0;
    const remaining = Number(sale.total || 0) - paid;
    const daysLabel = (day) => day === 0 ? 'Pengambilan hari ini' : `Pengambilan H-${day}`;

    if (config.notifyPickupDue !== false) {
      for (const day of days) {
        add(
          `pickup:${sale.id}:${sale.saleDate}:${day}`,
          sale,
          shiftDbDate(sale.saleDate, -day),
          daysLabel(day),
          `${sale.customerName} (${sale.invoiceNumber}) dijadwalkan diambil ${dateShort(sale.saleDate)}.`,
        );
      }
      add(
        `pickup-overdue:${sale.id}:${sale.saleDate}`,
        sale,
        shiftDbDate(sale.saleDate, 1),
        'Pengambilan terlewat',
        `${sale.customerName} (${sale.invoiceNumber}) seharusnya diambil ${dateShort(sale.saleDate)}.`,
      );
    }

    if (config.notifyPaymentDue !== false && remaining > 0.01) {
      for (const day of days) {
        add(
          `payment:${sale.id}:${sale.saleDate}:${day}`,
          sale,
          shiftDbDate(sale.saleDate, -day),
          day === 0 ? 'Tagihan jatuh tempo hari ini' : `Pengingat pembayaran H-${day}`,
          `${sale.customerName} (${sale.invoiceNumber}) masih memiliki sisa ${rupiah(remaining)}.`,
        );
      }
      add(
        `payment-overdue:${sale.id}:${sale.saleDate}`,
        sale,
        shiftDbDate(sale.saleDate, 1),
        'Pembayaran belum lunas',
        `${sale.customerName} (${sale.invoiceNumber}) masih memiliki sisa ${rupiah(remaining)}.`,
      );
    }
  }

  return result.sort((a, b) => a.schedule.at - b.schedule.at || a.id - b.id);
}
