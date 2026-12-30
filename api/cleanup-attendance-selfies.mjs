import { createClient } from '@supabase/supabase-js';

/**
 * Daily cleanup of attendance selfies older than 20 days (agreed with the shop).
 * Only the photos go: names, dates and times stay. Which files qualify is decided
 * in the database: see supabase/add_attendance_selfie_cleanup.sql.
 *
 * Called by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`.
 */

const BUCKET = 'attendance-selfies';
const BATCH = 100;
const TIME_BUDGET_MS = 45_000;

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || (req.headers.authorization || '') !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const started = Date.now();
  let filesRemoved = 0;
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Server is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

    while (Date.now() - started < TIME_BUDGET_MS) {
      const { data, error } = await supabase.rpc('flower_attendance_selfies_due', { p_limit: BATCH });
      if (error) throw error;
      if (!data?.length) break;
      const { data: removed, error: removeError } = await supabase.storage
        .from(BUCKET)
        .remove(data.map((row) => row.object_name));
      if (removeError) throw removeError;
      // Nothing could be removed: stop rather than loop forever.
      if (!removed?.length) break;
      filesRemoved += removed.length;
    }

    const { data: linksCleared, error } = await supabase.rpc('flower_attendance_clear_missing_selfies');
    if (error) throw error;
    return res.status(200).json({ filesRemoved, linksCleared });
  } catch (error) {
    return res.status(500).json({ filesRemoved, error: error?.message || String(error) });
  }
}
