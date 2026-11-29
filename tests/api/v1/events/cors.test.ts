import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { OPTIONS, GET } from '@/app/api/v1/events/route';
import { _resetAllRateLimitsForTesting, RATE_LIMIT_POLICIES } from '@/server/rate-limit';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

import { getFirebaseAdmin } from '@/lib/firebase/admin';

describe('REST /api/v1/events CORS Policy', () => {
  let mockGet: ReturnType<typeof vi.fn>;
  let mockCollection: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    _resetAllRateLimitsForTesting(RATE_LIMIT_POLICIES.eventsList.namespace);

    mockGet = vi.fn().mockResolvedValue({
      docs: [],
    });

    const chainable = {
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      get: mockGet,
    };

    mockCollection = vi.fn().mockReturnValue(chainable);

    (getFirebaseAdmin as ReturnType<typeof vi.fn>).mockReturnValue({
      adminFirestore: {
        collection: mockCollection,
      },
    });
  });

  it('handles OPTIONS preflight for Capacitor Android origin (https://localhost)', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://localhost',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS');
    expect(res.headers.get('access-control-allow-headers')).toBe('Authorization, Content-Type');
    expect(res.headers.get('access-control-max-age')).toBe('86400');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('handles OPTIONS preflight for Capacitor custom scheme (capacitor://localhost)', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events', {
      method: 'OPTIONS',
      headers: {
        origin: 'capacitor://localhost',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('handles OPTIONS preflight for Vite dev origin in development', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events', {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:5173',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('rejects OPTIONS preflight for unauthorized origin without reflecting header', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://unauthorized-site.com',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('rejects Vite dev origins in production environment', async () => {
    try {
      vi.stubEnv('NODE_ENV', 'production');
      const req = new NextRequest('http://localhost:3000/api/v1/events', {
        method: 'OPTIONS',
        headers: {
          origin: 'http://localhost:5173',
        },
      });

      const res = await OPTIONS(req);
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(res.headers.get('vary')).toBe('Origin');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('attaches CORS headers on successful 200 GET requests from allowed origin', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events?limit=5', {
      method: 'GET',
      headers: {
        origin: 'https://localhost',
      },
    });

    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('preserves CORS headers on 400 Bad Request error responses', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events?limit=invalid_number', {
      method: 'GET',
      headers: {
        origin: 'https://localhost',
      },
    });

    const res = await GET(req);
    expect(res.status).toBe(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(res.headers.get('vary')).toBe('Origin');
    const body = await res.json();
    expect(body.error).toBe('Invalid query parameters');
  });

  it('preserves CORS headers on 500 Internal Server Error responses', async () => {
    mockGet.mockRejectedValueOnce(new Error('Firestore connection failure'));

    const req = new NextRequest('http://localhost:3000/api/v1/events', {
      method: 'GET',
      headers: {
        origin: 'https://localhost',
      },
    });

    const res = await GET(req);
    expect(res.status).toBe(500);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(res.headers.get('vary')).toBe('Origin');
    const body = await res.json();
    expect(body.error).toBe('Internal server error');
  });

  it('does not attach Access-Control-Allow-Origin for unauthorized origin on GET', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events', {
      method: 'GET',
      headers: {
        origin: 'https://malicious-site.com',
      },
    });

    const res = await GET(req);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('supports same-origin requests without origin header without crashing', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/events', {
      method: 'GET',
    });

    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });
});
