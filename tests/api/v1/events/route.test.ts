import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET, OPTIONS } from '@/app/api/v1/events/route';
import { NextRequest } from 'next/server';
import { _resetAllRateLimitsForTesting, RATE_LIMIT_POLICIES } from '@/server/rate-limit';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

import { getFirebaseAdmin } from '@/lib/firebase/admin';

describe('GET /api/v1/events', () => {
  let mockGet: ReturnType<typeof vi.fn>;
  let mockLimit: ReturnType<typeof vi.fn>;
  let mockOrderBy: ReturnType<typeof vi.fn>;
  let mockWhere: ReturnType<typeof vi.fn>;
  let mockStartAfter: ReturnType<typeof vi.fn>;
  let mockCollection: ReturnType<typeof vi.fn>;
  let mockDoc: ReturnType<typeof vi.fn>;
  let mockDocGet: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    _resetAllRateLimitsForTesting(RATE_LIMIT_POLICIES.eventsList.namespace);

    mockGet = vi.fn();
    mockLimit = vi.fn().mockReturnValue({ get: mockGet });
    mockStartAfter = vi.fn().mockReturnValue({ limit: mockLimit });
    mockOrderBy = vi.fn().mockReturnValue({ limit: mockLimit, startAfter: mockStartAfter, orderBy: vi.fn().mockReturnThis() });

    const chainableInstance: Record<string, ReturnType<typeof vi.fn> | ReturnType<typeof vi.fn>['mockReturnValue']> = {
      get: mockGet,
    };

    mockWhere = vi.fn().mockReturnValue(chainableInstance);
    mockOrderBy = vi.fn().mockReturnValue(chainableInstance);
    mockLimit = vi.fn().mockReturnValue(chainableInstance);
    mockStartAfter = vi.fn().mockReturnValue(chainableInstance);

    chainableInstance.where = mockWhere;
    chainableInstance.orderBy = mockOrderBy;
    chainableInstance.limit = mockLimit;
    chainableInstance.startAfter = mockStartAfter;

    mockDocGet = vi.fn();
    mockDoc = vi.fn().mockReturnValue({ get: mockDocGet });

    mockCollection = vi.fn().mockReturnValue({
      where: mockWhere,
      orderBy: mockOrderBy,
      limit: mockLimit,
      doc: mockDoc,
    });

    (getFirebaseAdmin as ReturnType<typeof vi.fn>).mockReturnValue({
      adminFirestore: {
        collection: mockCollection,
      },
    });
  });

  const createRequest = (url: string) => new NextRequest(new URL(url, 'http://localhost'));

  it('should return 400 for invalid limit (non-integer)', async () => {
    const req = createRequest('/api/v1/events?limit=10.5');
    const res = await GET(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Invalid query parameters');
  });

  it('should return 400 for invalid limit (too large)', async () => {
    const req = createRequest('/api/v1/events?limit=100');
    const res = await GET(req);
    expect(res.status).toBe(400);
  });

  it('should reject non-public status requests (DRAFT)', async () => {
    const req = createRequest('/api/v1/events?status=DRAFT');
    const res = await GET(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Invalid query parameters');
  });

  it('should reject non-public status requests (ARCHIVED)', async () => {
    const req = createRequest('/api/v1/events?status=ARCHIVED');
    const res = await GET(req);
    expect(res.status).toBe(400);
  });

  it('should gracefully handle empty database', async () => {
    mockGet.mockResolvedValueOnce({ docs: [] });

    const req = createRequest('/api/v1/events');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.data).toEqual([]);
    expect(json.metadata.count).toBe(0);
    expect(json.metadata.nextCursor).toBeNull();
  });

  it('should return events successfully and serialize timestamps', async () => {
    mockGet.mockResolvedValueOnce({
      docs: [
        {
          id: 'event1',
          data: () => ({
            title: 'Test Event 1',
            status: 'ACTIVE',
            category: 'CLINIC',
            createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
            privateHostData: 'should_not_expose' // Private field
          })
        }
      ]
    });

    const req = createRequest('/api/v1/events');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.data).toHaveLength(1);
    expect(json.data[0].title).toBe('Test Event 1');
    expect(json.data[0].createdAt).toBe('2026-10-10T10:00:00.000Z');
    expect(json.data[0].privateHostData).toBeUndefined(); // Ensure private field is absent
    expect(json.metadata.count).toBe(1);
    expect(json.metadata.nextCursor).toBeNull(); // Less than limit
  });

  it('should apply category filter', async () => {
    mockGet.mockResolvedValueOnce({ docs: [] });
    const req = createRequest('/api/v1/events?category=CLINIC');
    await GET(req);

    // Verify where clause was called with both filters
    expect(mockWhere).toHaveBeenCalledWith('status', '==', 'ACTIVE');
    expect(mockWhere).toHaveBeenCalledWith('category', '==', 'CLINIC');
  });

  it('should order by createdAt and __name__', async () => {
    mockGet.mockResolvedValueOnce({ docs: [] });
    const req = createRequest('/api/v1/events');
    await GET(req);

    expect(mockOrderBy).toHaveBeenCalledWith('createdAt', 'desc');
    expect(mockOrderBy).toHaveBeenCalledWith('__name__', 'desc');
  });

  it('should handle invalid cursor', async () => {
    mockDocGet.mockResolvedValueOnce({ exists: false });

    const req = createRequest('/api/v1/events?cursor=invalid_id');
    const res = await GET(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Invalid cursor');
  });

  it('should handle incompatible cursor (not active)', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: 'DRAFT' })
    });

    const req = createRequest('/api/v1/events?cursor=draft_id');
    const res = await GET(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Incompatible cursor: event is not ACTIVE');
  });

  it('should handle incompatible cursor (category mismatch)', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: 'ACTIVE', category: 'RETAIL' })
    });

    const req = createRequest('/api/v1/events?category=CLINIC&cursor=retail_id');
    const res = await GET(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Incompatible cursor: category mismatch');
  });

  it('should return nextCursor when more results exist', async () => {
    const limit = 2;
    // Mock returning limit + 1 items
    mockGet.mockResolvedValueOnce({
      docs: [
        { id: '1', data: () => ({ status: 'ACTIVE' }) },
        { id: '2', data: () => ({ status: 'ACTIVE' }) },
        { id: '3', data: () => ({ status: 'ACTIVE' }) }, // The extra one
      ]
    });

    const req = createRequest(`/api/v1/events?limit=${limit}`);
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.data).toHaveLength(2); // Should only return limit items
    expect(json.metadata.count).toBe(2);
    expect(json.metadata.nextCursor).toBe('2'); // ID of the last returned item
  });

  it('should return nextCursor null when page is exactly full but no more results', async () => {
    const limit = 2;
    // Mock returning exactly limit items (no extra)
    mockGet.mockResolvedValueOnce({
      docs: [
        { id: '1', data: () => ({ status: 'ACTIVE' }) },
        { id: '2', data: () => ({ status: 'ACTIVE' }) },
      ]
    });

    const req = createRequest(`/api/v1/events?limit=${limit}`);
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.data).toHaveLength(2);
    expect(json.metadata.count).toBe(2);
    expect(json.metadata.nextCursor).toBeNull(); // No more results
  });

  it('should expose location coordinates in event list when present', async () => {
    mockGet.mockResolvedValueOnce({
      docs: [
        {
          id: 'ev_with_coords',
          data: () => ({
            title: 'Geocoded Festival',
            status: 'ACTIVE',
            location: {
              placeName: 'Civic Center Plaza',
              address: '335 McAllister St',
              lat: 37.7793,
              lng: -122.4193,
            },
            createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
          }),
        },
      ],
    });

    const req = createRequest('/api/v1/events');
    const res = await GET(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data[0].location).toEqual({
      placeName: 'Civic Center Plaza',
      address: '335 McAllister St',
      lat: 37.7793,
      lng: -122.4193,
    });
  });

  it('should safely expose legacy events without coordinates in event list', async () => {
    mockGet.mockResolvedValueOnce({
      docs: [
        {
          id: 'ev_legacy',
          data: () => ({
            title: 'Legacy Community Hall',
            status: 'ACTIVE',
            location: {
              placeName: 'Town Hall',
            },
            createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
          }),
        },
      ],
    });

    const req = createRequest('/api/v1/events');
    const res = await GET(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data[0].location).toEqual({
      placeName: 'Town Hall',
    });
    expect(json.data[0].location.lat).toBeUndefined();
    expect(json.data[0].location.lng).toBeUndefined();
    expect(json.data[0].youtubeVideoUrl).toBeNull();
  });

  it('should normalize valid youtubeVideoUrl and sanitize malformed values to null', async () => {
    mockGet.mockResolvedValueOnce({
      docs: [
        {
          id: 'ev_with_video',
          data: () => ({
            title: 'Clinic Showcase',
            status: 'ACTIVE',
            youtubeVideoUrl: 'https://youtu.be/dQw4w9WgXcQ?si=test',
            createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
          }),
        },
        {
          id: 'ev_bad_video',
          data: () => ({
            title: 'Legacy Invalid Video',
            status: 'ACTIVE',
            youtubeVideoUrl: 'javascript:alert(1)',
            createdAt: { toDate: () => new Date('2026-10-09T10:00:00Z') },
          }),
        },
      ],
    });

    const req = createRequest('/api/v1/events');
    const res = await GET(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data[0].youtubeVideoUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(json.data[1].youtubeVideoUrl).toBeNull();
  });

  it('should handle server errors gracefully', async () => {
    mockGet.mockRejectedValueOnce(new Error('Firestore error'));

    const req = createRequest('/api/v1/events');
    const res = await GET(req);

    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe('Internal server error');
  });

  it('enforces generous shared-NAT rate limit with 429, Retry-After, CORS headers, and never throttles OPTIONS', async () => {
    vi.stubEnv('VERCEL', '1');
    const ip = '198.51.100.200';
    for (let i = 0; i < RATE_LIMIT_POLICIES.eventsList.ipLimit; i++) {
      mockGet.mockResolvedValueOnce({ docs: [] });
      const res = await GET(
        new NextRequest(new URL('/api/v1/events', 'http://localhost'), {
          headers: { origin: 'https://localhost', 'x-vercel-forwarded-for': ip },
        })
      );
      expect(res.status).toBe(200);
    }

    // Spoofing a different x-forwarded-for must NOT bypass Vercel client IP throttling
    const blocked = await GET(
      new NextRequest(new URL('/api/v1/events', 'http://localhost'), {
        headers: {
          origin: 'https://localhost',
          'x-vercel-forwarded-for': ip,
          'x-forwarded-for': '203.0.113.199',
        },
      })
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(blocked.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');
    expect(blocked.headers.get('Vary')).toBe('Origin');

    // OPTIONS preflight must remain unthrottled even after IP is limited
    const preflight = await OPTIONS(
      new NextRequest(new URL('/api/v1/events', 'http://localhost'), {
        method: 'OPTIONS',
        headers: { origin: 'https://localhost', 'x-vercel-forwarded-for': ip },
      })
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');

    // Different verified IP stays unaffected
    mockGet.mockResolvedValueOnce({ docs: [] });
    const otherIp = await GET(
      new NextRequest(new URL('/api/v1/events', 'http://localhost'), {
        headers: { 'x-vercel-forwarded-for': '203.0.113.77' },
      })
    );
    expect(otherIp.status).toBe(200);

    // Non-Vercel standalone mode without trusted proxy uses shared 'unknown' bucket so public REST stays throttled
    vi.unstubAllEnvs();
    for (let j = 0; j < RATE_LIMIT_POLICIES.eventsList.ipLimit; j++) {
      mockGet.mockResolvedValueOnce({ docs: [] });
      const ok = await GET(
        new NextRequest(new URL('/api/v1/events', 'http://localhost'), {
          headers: { 'x-forwarded-for': `203.0.113.${(j % 250) + 1}` },
        })
      );
      expect(ok.status).toBe(200);
    }
    const unknownBlocked = await GET(
      new NextRequest(new URL('/api/v1/events', 'http://localhost'), {
        headers: { 'x-forwarded-for': '192.0.2.55' },
      })
    );
    expect(unknownBlocked.status).toBe(429);
  });
});
