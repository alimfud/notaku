import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalReminderNotifications } from '../js/services/localReminderSchedule.js';

const now = new Date(2026, 11, 11, 12, 0);
const settings = {
  enabled: true,
  systemEnabled: true,
  pickupDays: [7, 3, 0],
  notifyPickupDue: true,
  notifyPaymentDue: true,
  reminderTime: '05:00',
};
const sale = (extra = {}) => ({
  id: 'sale-1',
  customerName: 'Mbak Fatimah',
  invoiceNumber: 'INV-01',
  saleDate: '2026-12-19',
  total: 100000,
  completed: 0,
  processStatus: 'NEW',
  isDeleted: 0,
  ...extra,
});

test('builds future pickup and unpaid reminders at the selected local time', () => {
  const reminders = buildLocalReminderNotifications({
    sales: [sale()],
    payments: [{ id: 'payment-1', saleId: 'sale-1', amount: 25000 }],
    notifications: settings,
    now,
  });

  assert.equal(reminders.length, 8);
  const pickup = reminders.find((item) => item.title === 'Pengambilan H-7');
  assert.equal(pickup.schedule.at.getFullYear(), 2026);
  assert.equal(pickup.schedule.at.getMonth(), 11);
  assert.equal(pickup.schedule.at.getDate(), 12);
  assert.equal(pickup.schedule.at.getHours(), 5);
  assert.match(pickup.body, /Mbak Fatimah.*19 Des 2026/);
  assert.equal(pickup.schedule.allowWhileIdle, true);
  assert.equal(pickup.channelId, 'default');
});

test('does not schedule reminders for deleted, picked-up, or already-paid sales', () => {
  const reminders = buildLocalReminderNotifications({
    sales: [
      sale({ id: 'deleted', isDeleted: 1 }),
      sale({ id: 'picked-up', completed: 1 }),
      sale({ id: 'paid', total: 25000 }),
    ],
    payments: [{ id: 'payment-1', saleId: 'paid', amount: 25000 }],
    notifications: settings,
    now,
  });

  assert.equal(reminders.length, 4);
  assert.ok(reminders.every((item) => item.extra.saleId === 'paid'));
  assert.ok(reminders.every((item) => !item.title.startsWith('Pengingat pembayaran') && item.title !== 'Tagihan jatuh tempo hari ini' && item.title !== 'Pembayaran belum lunas'));
});

test('returns no reminders when device notifications are disabled', () => {
  assert.deepEqual(buildLocalReminderNotifications({
    sales: [sale()],
    payments: [],
    notifications: { ...settings, systemEnabled: false },
    now,
  }), []);
});
