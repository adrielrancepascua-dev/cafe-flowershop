/**
 * Daily count: fillers are marked out / low / well-stocked; staff inventory locks at 5 PM Manila.
 * Run: npx tsx scripts/test-daily-count-levels.ts
 */
import assert from 'node:assert/strict';
import {
  buildDailyInventoryWorksheet,
  isDailyCountByLevelProduct,
  summarizeDailyInventoryVariances,
} from '../src/modules/flowers/shared/utils/flower-daily-inventory';
import { isStaffInventoryLockTime } from '../src/modules/flowers/shared/utils/flower-inventory-lock';
import type { FlowerInventoryStockRow } from '../src/modules/flowers/shared/types/flower-inventory';
import type { FlowerDailyInventoryCount } from '../src/modules/flowers/shared/types/flower-daily-inventory';

// Owner's list matches every product name in the live catalog.
for (const name of [
  'Aster', "Baby's Breath", 'Baby’s Breath', 'Berries', 'Chamomile', 'Dried Flower Bouquet', 'Eucalyptus', 'Fossilized Rose',
  'Golden Rod', 'Jaguar', 'Lepidium', 'Malaysian Mums Assorted', 'Misty', 'Parvi', 'Radus',
  'Statice (imported)', 'Statice (local)',
]) {
  assert.equal(isDailyCountByLevelProduct(name), true, name);
}
for (const name of ['Local Rose', 'Ecuadorian Rose', 'Tulip', 'Carnation', 'Gerbera', 'Sunlight Mums', 'Toblerone']) {
  assert.equal(isDailyCountByLevelProduct(name), false, name);
}

const row = (id: string, name: string, onHand: number): FlowerInventoryStockRow => ({
  branch_id: 'b1',
  branch_name: 'Dagupan',
  product_id: id,
  product_name: name,
  product_kind: 'flower',
  product_color: 'White',
  product_flower_type: name,
  product_is_active: true,
  on_hand: onHand,
  last_updated: null,
});

const stockRows = [row('aster-w', 'Aster', 40), row('rose-w', 'Local Rose', 20)];
const fresh = buildDailyInventoryWorksheet({
  branchId: 'b1', branchName: 'Dagupan', countDate: '2026-12-20', stockRows, orders: [], submitted: null,
});
assert.equal(fresh.lines.find((l) => l.product_id === 'aster-w')?.counted_by_level, true);
assert.equal(fresh.lines.find((l) => l.product_id === 'rose-w')?.counted_by_level, false);

const base = { system_on_hand: 0, sold_pending_deduction: 0, product_kind: 'flower', product_color: 'White' };
const submitted: FlowerDailyInventoryCount = {
  id: 'c1', branch_id: 'b1', branch_name: 'Dagupan', count_date: '2026-12-20', status: 'submitted',
  submitted_by_id: 'u', submitted_by_name: 'Staff', submitted_at: '', created_at: '',
  lines: [
    { ...base, id: 'l1', product_id: 'aster-w', product_name: 'Aster', product_flower_type: 'Aster',
      expected_on_hand: 40, actual_count: null, variance: null, stock_level: 'low' },
    { ...base, id: 'l2', product_id: 'rose-w', product_name: 'Local Rose', product_flower_type: 'Local Rose',
      expected_on_hand: 20, actual_count: 18, variance: -2, stock_level: null },
  ],
};
const done = buildDailyInventoryWorksheet({
  branchId: 'b1', branchName: 'Dagupan', countDate: '2026-12-20', stockRows, orders: [], submitted,
});
const aster = done.lines.find((l) => l.product_id === 'aster-w')!;
assert.equal(aster.stock_level, 'low');
assert.equal(aster.variance, null);
assert.equal(done.lines.find((l) => l.product_id === 'rose-w')?.variance, -2);

// Level lines are left out of match / short / extra, counted separately.
assert.deepEqual(summarizeDailyInventoryVariances(submitted.lines), {
  match_count: 0, short_count: 1, extra_count: 0, short_units: 2, extra_units: 0, out_count: 0, low_count: 1,
});

// Old counts (a number for Aster) still show that number.
const old = buildDailyInventoryWorksheet({
  branchId: 'b1', branchName: 'Dagupan', countDate: '2026-12-20', stockRows, orders: [],
  submitted: { ...submitted, lines: [{ ...submitted.lines[0], actual_count: 35, variance: -5, stock_level: null }] },
});
assert.equal(old.lines.find((l) => l.product_id === 'aster-w')?.actual_count, 35);

// Lock: 5:00 PM to 11:59 PM Manila (UTC+8).
assert.equal(isStaffInventoryLockTime(new Date('2026-12-20T08:59:00Z')), false); // 4:59 PM
assert.equal(isStaffInventoryLockTime(new Date('2026-12-20T09:00:00Z')), true); // 5:00 PM
assert.equal(isStaffInventoryLockTime(new Date('2026-12-20T15:59:00Z')), true); // 11:59 PM
assert.equal(isStaffInventoryLockTime(new Date('2026-12-20T16:00:00Z')), false); // 12:00 AM
assert.equal(isStaffInventoryLockTime(new Date('2026-12-20T00:30:00Z')), false); // 8:30 AM

console.log('daily count levels + inventory lock: ok');
