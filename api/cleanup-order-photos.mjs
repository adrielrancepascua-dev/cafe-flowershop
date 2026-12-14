import { createClient } from '@supabase/supabase-js';

/**
 * Daily cleanup of order photos (agreed with the shop).
 *
 * Removes the photos of orders that are finished (picked up, delivered or
 * completed) and were finished at least 30 days ago. Unfinished orders keep
 * their photos however old the files are. Which files qualify is decided in
 * the database: see supabase/add_order_photo_cleanup.sql.
 *
 * Called by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`.
 * Add `?dry=1` to only report what would be removed.
 */

const BUCKET = 'order-attachments';
const MIN_AGE = '30 days';
const BATCH = 100;
const TIME_BUDGET_MS = 50_000;

function adminClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Server is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || '';
  if (!secret || auth !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const dryRun = req.query?.dry === '1';
  const started = Date.now();
  const supabase = adminClient();
  const summary = { dryRun, filesRemoved: 0, bytesRemoved: 0, ordersTouched: 0, linksMarkedExpired: 0, complete: false, errors: [] };
  const touched = new Set();

  try {
    for (;;) {
      if (Date.now() - started > TIME_BUDGET_MS) break;

      const { data, error } = await supabase.rpc('flower_order_photos_due_for_cleanup', {
        p_min_age: MIN_AGE,
        p_limit: dryRun ? 5000 : 500,
      });
      if (error) throw error;
      const rows = data ?? [];

      if (dryRun) {
        summary.filesRemoved = rows.length;
        summary.bytesRemoved = rows.reduce((sum, row) => sum + Number(row.bytes || 0), 0);
        summary.ordersTouched = new Set(rows.map((row) => row.order_id)).size;
        summary.complete = rows.length < 5000;
        break;
      }

      if (rows.length === 0) {
        summary.complete = true;
        break;
      }

      let removedThisRound = 0;
      for (let index = 0; index < rows.length; index += BATCH) {
        const chunk = rows.slice(index, index + BATCH);
        const { data: removed, error: removeError } = await supabase.storage
          .from(BUCKET)
          .remove(chunk.map((row) => row.object_name));
        if (removeError) {
          summary.errors.push(removeError.message);
          continue;
        }
        const removedList = removed ?? [];
        const removedNames = new Set(removedList.map((item) => item.name));
        const matched = chunk.filter((row) => removedNames.has(row.object_name));
        // The API echoes the deleted objects; if names come back in another form,
        // fall back to the count it reports.
        const counted = matched.length > 0 || removedList.length === 0 ? matched : chunk.slice(0, removedList.length);
        removedThisRound += removedList.length;
        summary.filesRemoved += removedList.length;
        for (const row of counted) summary.bytesRemoved += Number(row.bytes || 0);
        // Links are only marked expired when the file is really gone (checked in SQL),
        // so it is safe to pass every order from the chunk.
        for (const row of chunk) touched.add(row.order_id);
      }

      // Nothing could be removed this round: stop rather than loop forever.
      if (removedThisRound === 0) break;
    }

    if (!dryRun && touched.size > 0) {
      const ids = [...touched];
      for (let index = 0; index < ids.length; index += 500) {
        const { data, error } = await supabase.rpc('flower_order_clear_missing_photo_links', {
          p_order_ids: ids.slice(index, index + 500),
        });
        if (error) summary.errors.push(error.message);
        else summary.linksMarkedExpired += Number(data || 0);
      }
    }
    summary.ordersTouched = dryRun ? summary.ordersTouched : touched.size;
    summary.megabytesRemoved = Math.round((summary.bytesRemoved / 1024 / 1024) * 10) / 10;
    return res.status(summary.errors.length ? 207 : 200).json(summary);
  } catch (error) {
    summary.errors.push(error instanceof Error ? error.message : String(error));
    return res.status(500).json(summary);
  }
}
