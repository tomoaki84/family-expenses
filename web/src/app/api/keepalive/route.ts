import { NextRequest, NextResponse } from 'next/server';
import { isSupabaseConfigured, supabase } from '../../../lib/supabase';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const KEEPALIVE_TARGETS = [
  { table: 'app_settings', column: 'key' },
  { table: 'expenses', column: 'id' },
  { table: 'settlement_history', column: 'id' },
] as const;

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = request.headers.get('authorization');
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Supabase is not configured' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const results = await Promise.all(
    KEEPALIVE_TARGETS.map(async ({ table, column }) => {
      const { error } = await supabase
        .from(table)
        .select(column, { count: 'exact', head: true });
      return { table, error };
    })
  );

  const failed = results.find((result) => result.error !== null);
  if (failed && failed.error) {
    console.error(`Supabase keepalive failed on ${failed.table}:`, failed.error.message);
    return NextResponse.json(
      { ok: false, error: 'Database query failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      checkedAt: new Date().toISOString(),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
