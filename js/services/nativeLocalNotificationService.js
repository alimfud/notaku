import * as db from '../db.js';
import { getSettings } from './settingsService.js';
import { buildLocalReminderNotifications } from './localReminderSchedule.js';

const NOTIFICATION_ID_MIN = 1500000000;
const NOTIFICATION_ID_MAX = 1900000000;
const MAX_SCHEDULED_NOTIFICATIONS = 450;

let syncInFlight = null;
let syncAgain = false;
let lastScheduleSignature = '';

function isNativeApp() {
  return typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
}

function getLocalNotifications() {
  const plugin = window.Capacitor?.Plugins?.LocalNotifications;
  if (!plugin) throw new Error('Plugin notifikasi lokal belum tersedia. Pasang ulang APK NotaKu terbaru.');
  return plugin;
}

export async function getLocalNotificationPermission() {
  if (!isNativeApp()) return { display: 'unsupported' };
  return getLocalNotifications().checkPermissions();
}

export async function requestLocalNotificationPermission() {
  if (!isNativeApp()) return { display: 'unsupported' };
  const plugin = getLocalNotifications();
  const current = await plugin.checkPermissions();
  return current.display === 'granted' ? current : plugin.requestPermissions();
}

export async function getExactAlarmPermission() {
  if (!isNativeApp()) return { exact_alarm: 'unsupported' };
  return getLocalNotifications().checkExactNotificationSetting();
}

export async function openExactAlarmSettings() {
  if (!isNativeApp()) throw new Error('Pengaturan alarm akurat hanya tersedia di APK Android.');
  return getLocalNotifications().changeExactNotificationSetting();
}

export async function scheduleTestLocalNotification() {
  if (!isNativeApp()) throw new Error('Tes popup lokal hanya tersedia di APK Android.');
  const plugin = getLocalNotifications();
  const permission = await requestLocalNotificationPermission();
  if (permission.display !== 'granted') throw new Error('Izin notifikasi NotaKu belum diberikan.');
  await plugin.schedule({
    notifications: [{
      id: 9080100,
      title: 'Notifikasi NotaKu aktif',
      body: 'Ini tes popup pengingat. Bunyi mengikuti pengaturan notifikasi perangkat.',
      schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
      channelId: 'default',
      autoCancel: true,
    }],
  });
}

function scheduleSignature(sales, payments, config, permission, exactAlarmGranted) {
  return JSON.stringify({
    config: {
      enabled: config.enabled,
      systemEnabled: config.systemEnabled,
      pickupDays: config.pickupDays,
      notifyPickupDue: config.notifyPickupDue,
      notifyPaymentDue: config.notifyPaymentDue,
      reminderTime: config.reminderTime,
    },
    permission,
    exactAlarmGranted,
    sales: sales.map((sale) => [
      sale.id, sale.saleDate, sale.customerName, sale.invoiceNumber, sale.total,
      sale.completed, sale.processStatus, sale.isDeleted,
    ]),
    payments: payments.map((payment) => [payment.id, payment.saleId, payment.amount]),
  });
}

async function syncNativeReminderNotificationsNow(force) {
  const plugin = getLocalNotifications();
  const [sales, payments, settings, permission, exactPermission] = await Promise.all([
    db.getAll('sales'),
    db.getAll('payments'),
    getSettings(),
    plugin.checkPermissions(),
    plugin.checkExactNotificationSetting(),
  ]);
  const config = settings.notifications || {};
  const exactAlarmGranted = exactPermission.exact_alarm === 'granted';
  const signature = scheduleSignature(sales, payments, config, permission.display, exactAlarmGranted);
  if (!force && signature === lastScheduleSignature) return { unchanged: true, scheduled: 0 };

  let desired = [];
  if (config.enabled !== false && config.systemEnabled && permission.display === 'granted') {
    desired = buildLocalReminderNotifications({ sales, payments, notifications: config });
  }
  const requestedCount = desired.length;
  if (desired.length > MAX_SCHEDULED_NOTIFICATIONS) {
    desired = desired.slice(0, MAX_SCHEDULED_NOTIFICATIONS);
  }

  const pending = await plugin.getPending();
  const managed = (pending.notifications || [])
    .filter((notification) => notification.id >= NOTIFICATION_ID_MIN && notification.id < NOTIFICATION_ID_MAX);
  if (managed.length) {
    await plugin.cancel({ notifications: managed.map(({ id }) => ({ id })) });
  }
  if (desired.length) {
    const scheduled = desired.map((notification) => ({
      ...notification,
      isExactNotification: exactAlarmGranted,
    }));
    await plugin.schedule({ notifications: scheduled });
  }
  lastScheduleSignature = signature;

  const warnings = [];
  const remindersEnabled = config.enabled !== false && Boolean(config.systemEnabled);
  if (remindersEnabled && permission.display !== 'granted') warnings.push('Izin notifikasi belum diberikan.');
  if (requestedCount && !exactAlarmGranted) warnings.push('Alarm tepat waktu belum diizinkan Android; notifikasi mungkin terlambat.');
  if (requestedCount > MAX_SCHEDULED_NOTIFICATIONS) warnings.push('Jumlah pengingat melebihi batas jadwal perangkat; sebagian pengingat tidak dijadwalkan.');

  return {
    scheduled: desired.length,
    omitted: Math.max(0, requestedCount - desired.length),
    permission: permission.display,
    exactAlarmGranted,
    warning: warnings.join(' '),
  };
}

export function syncNativeReminderNotifications({ force = false } = {}) {
  if (!isNativeApp()) return Promise.resolve({ scheduled: 0, unsupported: true });
  if (syncInFlight) {
    syncAgain = true;
    return syncInFlight;
  }
  syncInFlight = (async () => {
    let rerun = force;
    let result;
    do {
      syncAgain = false;
      result = await syncNativeReminderNotificationsNow(rerun);
      rerun = false;
    } while (syncAgain);
    return result;
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
}

export async function addLocalNotificationActionListener(onSaleSelected) {
  if (!isNativeApp()) return;
  const plugin = getLocalNotifications();
  await plugin.addListener('localNotificationActionPerformed', ({ notification }) => {
    const saleId = notification?.extra?.saleId;
    if (saleId) onSaleSelected(saleId);
  });
}
