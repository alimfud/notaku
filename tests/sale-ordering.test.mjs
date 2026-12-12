import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const saleServiceSource = (await readFile(new URL('../js/services/saleService.js', import.meta.url), 'utf8'))
  .replace(/^import .*;$/gm, '')
  .replace(/^export /gm, '');
const reminderServiceSource = (await readFile(new URL('../js/services/reminderService.js', import.meta.url), 'utf8'))
  .replace(/import \{[\s\S]*?\} from '\.\/whatsappTemplateService\.js';/, '')
  .replace(/^import .*;$/gm, '')
  .replace(/^export /gm, '');

function saleSummaryFixture(sales) {
  const context = vm.createContext({
    db: {
      getAll: async (store) => store === 'sales' ? sales : [],
      salePaymentRevision: () => 0,
      mutateSettlementBatch: async () => 0,
    },
    resolveStatus: (_total, paidAmount) => paidAmount > 0 ? 'PARTIAL' : 'UNPAID',
  });
  vm.runInContext(`${saleServiceSource}
    globalThis.getSummaries = getAllSaleSummaries;
    globalThis.applyAutomaticStatusRules = () => Promise.resolve(0);
  `, context);
  return context.getSummaries;
}

function reminderFixture() {
  const context = vm.createContext({
    dateShort: (date) => date,
    toWhatsAppNumber: () => '',
    rupiah: () => 'Rp0',
    getProcessStatus: (sale) => sale.processStatus,
    PROCESS_STATUS_LABEL: { NEW: 'BARU' },
    renderWhatsAppTemplate: () => '',
    DEFAULT_WHATSAPP_REMINDER_BOTH_TEMPLATE: '',
    DEFAULT_WHATSAPP_REMINDER_PICKUP_TEMPLATE: '',
    DEFAULT_WHATSAPP_REMINDER_PAYMENT_TEMPLATE: '',
  });
  vm.runInContext(`${reminderServiceSource}
    globalThis.getReminderItems = getReminderItems;
  `, context);
  return context.getReminderItems;
}

test('pickup sort puts the nearest date and time first while created sort stays newest first', async () => {
  const getSummaries = saleSummaryFixture([
    { id: 'later', saleDate: '2026-12-20', saleTime: '10:00', createdAt: '2026-12-03T10:00:00Z' },
    { id: 'near-late', saleDate: '2026-12-13', saleTime: '16:00', createdAt: '2026-12-02T10:00:00Z' },
    { id: 'near-early', saleDate: '2026-12-13', saleTime: '09:00', createdAt: '2026-12-01T10:00:00Z' },
  ]);

  const byPickup = await getSummaries();
  assert.deepEqual(Array.from(byPickup, ({ sale }) => sale.id), ['near-early', 'near-late', 'later']);

  const byCreated = await getSummaries({ sortBy: 'created' });
  assert.deepEqual(Array.from(byCreated, ({ sale }) => sale.id), ['later', 'near-late', 'near-early']);
});

test('dashboard reminders order by pickup date rather than payment priority', () => {
  const dateAt = (offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const summary = (id, saleDate, displayStatus, remaining) => ({
    sale: {
      id,
      customerName: id,
      invoiceNumber: id,
      saleDate,
      saleTime: '10:00',
      total: 100,
      completed: 0,
      processStatus: 'NEW',
      customerPhone: '',
    },
    remaining,
    displayStatus,
  });
  const reminders = reminderFixture()([
    summary('unpaid-later', dateAt(3), 'UNPAID', 100),
    summary('paid-sooner', dateAt(1), 'PAID', 0),
  ]);

  assert.deepEqual(Array.from(reminders, ({ sale }) => sale.id), ['paid-sooner', 'unpaid-later']);
});
