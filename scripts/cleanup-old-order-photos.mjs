/**
 * Free up Supabase storage by removing photos from old, finished orders.
 *
 * By default this only REPORTS what it would delete (dry run). Nothing is
 * changed until you pass --apply.
 *
 * Which orders: scheduled before --before (default 2026-11-01, i.e. October
 * and older) AND already finished (picked up, delivered, completed or
 * cancelled). Open orders are never touched.
 *
 * Which photos: inspo, order-form screenshot, ready photo and payment proofs.
 * Pass --keep-payment-proofs to keep downpayment/balance proofs for accounting.
 *
 * Requires env:
 *   VITE_SUPABASE_URL or SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Usage:
 *   node --env-file=.env scripts/cleanup-old-order-photos.mjs                 # dry run
 *   node --env-file=.env scripts/cleanup-old-order-photos.mjs --apply         # delete
 *   node --env-file=.env scripts/cleanup-old-order-photos.mjs --before=2026-10-01 --keep-payment-proofs --apply
 */

import { createClient } from '@supabase/supabase-js';

const BUCKET = 'order-attachments';
const FINISHED = ['picked_up', 'delivered', 'completed', 'cancelled'];
const PROOF_FIELDS = ['proof_dp_data_url', 'proof_balance_data_url'];
const OTHER_FIELDS = ['photo_inspo_data_url', 'order_form_ss_data_url', 'ready_photo_data_url'];
const PAGE = 500;

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const keepProofs = args.includes('--keep-payment-proofs');
const before = (args.find((arg) => arg.startsWith('--before=')) ?? '--before=2026-11-01').split('=')[1];

if (!/^\d{4}-\d{2}-\d{2}$/.test(before)) {
  console.error('--before must look like 2026-11-01');
  process.exit(1);
}

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing SUPABASE_URL/VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const fields = keepProofs ? OTHER_FIELDS : [...OTHER_FIELDS, ...PROOF_FIELDS];
const cutoffIso = new Date(`${before}T00:00:00+08:00`).toISOString();

/** Storage path inside the bucket for a public URL, or null for inline data / other hosts. */
function storagePath(value) {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const index = value.indexOf(marker);
  return index === -1 ? null : decodeURIComponent(value.slice(index + marker.length).split('?')[0]);
}

let orders = 0;
let files = 0;
let inlineBytes = 0;
const paths = [];
const updates = [];

for (let from = 0; ; from += PAGE) {
  const { data, error } = await db
    .from('flower_orders')
    .select(['id', 'status', 'scheduled_for', ...fields].join(', '))
    .lt('scheduled_for', cutoffIso)
    .in('status', FINISHED)
    .order('scheduled_for', { ascending: true })
    .range(from, from + PAGE - 1);
  if (error) {
    console.error('Could not read orders:', error.message);
    process.exit(1);
  }
  for (const row of data) {
    const patch = {};
    for (const field of fields) {
      const value = row[field];
      if (!value) continue;
      patch[field] = '';
      const path = storagePath(value);
      if (path) {
        paths.push(path);
        files += 1;
      } else if (value.startsWith('data:')) {
        inlineBytes += value.length;
      }
    }
    if (Object.keys(patch).length) {
      orders += 1;
      updates.push({ id: row.id, patch });
    }
  }
  if (data.length < PAGE) break;
}

console.log(`Orders scheduled before ${before} and finished: ${orders} with photos`);
console.log(`  Stored files to delete: ${files}`);
console.log(`  Inline (old-style) photos: ${(inlineBytes / 1024 / 1024).toFixed(1)} MB in the database`);
console.log(`  Payment proofs: ${keepProofs ? 'kept' : 'removed'}`);

if (!apply) {
  console.log('\nDry run only. Re-run with --apply to delete.');
  process.exit(0);
}

for (let index = 0; index < paths.length; index += 100) {
  const { error } = await db.storage.from(BUCKET).remove(paths.slice(index, index + 100));
  if (error) {
    console.error('Storage delete failed; stopping before touching the orders:', error.message);
    process.exit(1);
  }
}

let cleared = 0;
for (const { id, patch } of updates) {
  const { error } = await db.from('flower_orders').update(patch).eq('id', id);
  if (error) console.error(`  ${id}: ${error.message}`);
  else cleared += 1;
}

console.log(`\nDone. Deleted ${paths.length} files and cleared photos on ${cleared} orders.`);
