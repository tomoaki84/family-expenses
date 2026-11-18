import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockFrom, mockIsSupabaseConfigured } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockIsSupabaseConfigured: vi.fn(),
}));

vi.mock('../../../lib/supabase', () => ({
  supabase: { from: mockFrom },
  isSupabaseConfigured: mockIsSupabaseConfigured,
}));

import { GET } from './route';

function createRequest(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest('https://example.com/api/keepalive', { headers });
}

describe('GET /api/keepalive', () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.CRON_SECRET;
    mockIsSupabaseConfigured.mockReturnValue(true);
    mockFrom.mockImplementation(() => ({
      select: vi.fn().mockResolvedValue({ error: null }),
    }));
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  it('Supabase設定済みかつ全テーブルクエリ成功時に200を返し、機密情報を含まないこと', async () => {
    const res = await GET(createRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(body.ok).toBe(true);
    expect(typeof body.checkedAt).toBe('string');
    expect(Object.keys(body).sort()).toEqual(['checkedAt', 'ok']);
    expect(mockFrom).toHaveBeenCalledTimes(3);
    expect(mockFrom).toHaveBeenCalledWith('app_settings');
    expect(mockFrom).toHaveBeenCalledWith('expenses');
    expect(mockFrom).toHaveBeenCalledWith('settlement_history');
  });

  it('Supabase未設定時は503を返すこと', async () => {
    mockIsSupabaseConfigured.mockReturnValue(false);

    const res = await GET(createRequest());
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body).toEqual({ ok: false, error: 'Supabase is not configured' });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('DBクエリ失敗時は500を返すこと', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFrom.mockImplementation((table: string) => ({
      select: vi.fn().mockResolvedValue({
        error: table === 'expenses' ? { message: 'connection refused' } : null,
      }),
    }));

    const res = await GET(createRequest());
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body).toEqual({ ok: false, error: 'Database query failed' });
    consoleSpy.mockRestore();
  });

  it('CRON_SECRET設定時はAuthorizationヘッダを検証すること', async () => {
    process.env.CRON_SECRET = 'super-secret-token';

    const unauthorizedRes = await GET(createRequest());
    expect(unauthorizedRes.status).toBe(401);

    const wrongTokenRes = await GET(
      createRequest({ authorization: 'Bearer wrong-token' })
    );
    expect(wrongTokenRes.status).toBe(401);

    const validRes = await GET(
      createRequest({ authorization: 'Bearer super-secret-token' })
    );
    expect(validRes.status).toBe(200);
  });
});
