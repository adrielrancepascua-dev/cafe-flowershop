/**
 * Spoilage entries: ₱0, excluded from sales, but their flower cost stays in COGS.
 * Run: npx tsx scripts/test-spoilage-financials.ts
 */
import assert from 'node:assert/strict';
import {
  buildFlowerReportFinancialSummary,
  buildStaffFlowerReportFinancialSummary,
  type FlowerReportOrderSnapshot,
} from '../src/modules/flowers/shared/utils/flower-report-financials';
import { assertValidSpoilageInput, buildSpoilageOrderFields } from '../src/modules/flowers/shared/utils/flower-spoilage';

const date = '2026-12-12';
const sale: FlowerReportOrderSnapshot = {
  branch_id: 'branch-dagupan',
  scheduled_for: '2026-12-12T02:00:00.000Z',
  status: 'picked_up',
  total_amount: 1000,
  downpayment: 1000,
  balance: 0,
  balance_paid: true,
  payment_mode: 'gcash',
  balance_payment_mode: '',
  items: [{ product_id: 'rose', item_name: 'Rose', quantity: 10 }],
};
const spoilage: FlowerReportOrderSnapshot = {
  ...sale,
  scheduled_for: '2026-12-12T10:00:00.000Z',
  status: 'completed',
  total_amount: 0,
  downpayment: 0,
  payment_mode: 'spoilage',
  items: [{ product_id: 'rose', item_name: 'Rose', quantity: 4 }],
};

const summary = buildFlowerReportFinancialSummary({
  orders: [sale, spoilage],
  reportDate: date,
  staffExpenses: 0,
  staffExpensesCash: 0,
  staffExpensesGcash: 0,
  supplierCosts: 0,
  unitCostByProductId: new Map([['rose', 25]]),
});

assert.equal(summary.total_sales, 1000, 'spoilage adds nothing to sales');
assert.equal(summary.cogs, 14 * 25, 'spoilage flower cost counts in COGS');
assert.equal(summary.spoilage_cost, 4 * 25);
assert.deepEqual(summary.sales_by_payment.map((row) => row.payment_mode), ['gcash'], 'no Spoilage row in sales by payment');
assert.equal(buildStaffFlowerReportFinancialSummary(summary).spoilage_cost, 0, 'staff never see spoilage cost');

const fields = buildSpoilageOrderFields(
  { branch_id: 'b', date, notes: ' wilted ', created_by_id: 'u', created_by_name: 'Admin', items: [] },
  '2026-12-12T00:00:00.000Z',
);
assert.equal(fields.total_amount, 0);
assert.equal(fields.status, 'completed');
assert.equal(fields.notes, 'wilted');

const base = { branch_id: 'b', notes: '', created_by_id: 'u', created_by_name: 'A', items: [{ product_id: 'rose', item_name: 'Rose', quantity: 2 }] };
assert.throws(() => assertValidSpoilageInput({ ...base, date: '2099-01-01' }), /today or earlier/);
assert.throws(() => assertValidSpoilageInput({ ...base, date, items: [] }), /at least one/);
assert.doesNotThrow(() => assertValidSpoilageInput({ ...base, date }, new Date('2026-12-12T08:00:00+08:00')));

console.log('spoilage financials: ok');
