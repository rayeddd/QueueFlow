import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET, OPTIONS } from '@/app/api/v1/events/[eventId]/route';
import { NextRequest } from 'next/server';
import { _resetAllRateLimitsForTesting, RATE_LIMIT_POLICIES } from '@/server/rate-limit';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

import { getFirebaseAdmin } from '@/lib/firebase/admin';

describe('GET /api/v1/events/[eventId]', () => {
  let mockDoc: ReturnType<typeof vi.fn>;
  let mockDocGet: ReturnType<typeof vi.fn>;
  let mockCollection: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    _resetAllRateLimitsForTesting(RATE_LIMIT_POLICIES.eventDetail.namespace);

    mockDocGet = vi.fn();
    mockDoc = vi.fn().mockReturnValue({ get: mockDocGet });

    mockCollection = vi.fn().mockReturnValue({
      doc: mockDoc,
    });

    (getFirebaseAdmin as ReturnType<typeof vi.fn>).mockReturnValue({
      adminFirestore: {
        collection: mockCollection,
      },
    });
  });

  const createRequest = (url: string) => new NextRequest(new URL(url, 'http://localhost'));

  it('should return 400 if eventId is missing (though route segment handles this usually)', async () => {
    const req = createRequest('/api/v1/events/some_id');
    const res = await GET(req, { params: Promise.resolve({ eventId: '' }) });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Event ID is required');
  });

  it('should return 404 if event does not exist', async () => {
    mockDocGet.mockResolvedValueOnce({ exists: false });

    const req = createRequest('/api/v1/events/missing_id');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'missing_id' }) });
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error).toBe('Event not found');
  });

  it('should return 404 for non-public event (DRAFT)', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: 'DRAFT', title: 'Draft Event' })
    });

    const req = createRequest('/api/v1/events/draft_id');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'draft_id' }) });
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error).toBe('Event not found'); // Should disguise as 404
  });

  it('should return 404 for non-public event (ARCHIVED)', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: 'ARCHIVED', title: 'Archived Event' })
    });

    const req = createRequest('/api/v1/events/archived_id');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'archived_id' }) });
    expect(res.status).toBe(404);
  });

  it('should return public event successfully, omitting private fields', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'active_id',
      data: () => ({
        title: 'Active Event',
        status: 'ACTIVE',
        category: 'RETAIL',
        hostDisplayName: 'Test Host',
        privateHostData: 'secret',
        createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') }
      })
    });

    const req = createRequest('/api/v1/events/active_id');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'active_id' }) });
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data.id).toBe('active_id');
    expect(json.data.title).toBe('Active Event');
    expect(json.data.category).toBe('RETAIL');
    expect(json.data.status).toBe('ACTIVE');
    expect(json.data.privateHostData).toBeUndefined(); // private data should not be present
    expect(json.data.intakeSchema).toEqual([]); // legacy fallback to empty array
    expect(json.data.createdAt).toBe('2026-10-10T10:00:00.000Z');
  });

  it('should expose configured intakeSchema for active event', async () => {
    const mockSchema = [
      { id: 'q1', type: 'TEXT', label: 'Reason for visit', required: true },
      { id: 'q2', type: 'DROPDOWN', label: 'Urgency', required: false, options: ['Low', 'High'] },
    ];

    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'active_with_intake',
      data: () => ({
        title: 'Event With Intake',
        status: 'ACTIVE',
        category: 'CLINIC',
        hostDisplayName: 'Dr. Smith',
        intakeSchema: mockSchema,
        createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
      }),
    });

    const req = createRequest('/api/v1/events/active_with_intake');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'active_with_intake' }) });
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data.intakeSchema).toEqual(mockSchema);
  });

  it('never exposes attendee responses, tickets, or PII on public event-detail endpoint', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'active_intake_event',
      data: () => ({
        title: 'Public Event',
        status: 'ACTIVE',
        category: 'CONFERENCE',
        hostDisplayName: 'Event Team',
        intakeSchema: [
          { id: 'q1', type: 'TEXT', label: 'Company Name', required: true },
        ],
        // Even if private/ticket fields somehow existed on the document
        intakeResponses: [{ questionId: 'q1', answer: 'Secret Corp' }],
        tickets: [{ attendeeName: 'Secret Attendee' }],
        createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
      }),
    });

    const req = createRequest('/api/v1/events/active_intake_event');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'active_intake_event' }) });
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data.intakeSchema).toHaveLength(1);
    expect(json.data.intakeResponses).toBeUndefined();
    expect(json.data.tickets).toBeUndefined();
  });

  it('should expose coordinates when event location contains valid lat and lng', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'active_with_coords',
      data: () => ({
        title: 'Geocoded Event',
        status: 'ACTIVE',
        category: 'RETAIL',
        hostDisplayName: 'Shop Owner',
        location: {
          placeName: 'Downtown Store',
          address: '500 Broadway',
          lat: 40.7128,
          lng: -74.006,
        },
        createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
      }),
    });

    const req = createRequest('/api/v1/events/active_with_coords');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'active_with_coords' }) });
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data.location).toEqual({
      placeName: 'Downtown Store',
      address: '500 Broadway',
      lat: 40.7128,
      lng: -74.006,
    });
  });

  it('should safely expose location without coordinates for legacy events', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'active_legacy_location',
      data: () => ({
        title: 'Legacy Event',
        status: 'ACTIVE',
        category: 'EDUCATION',
        hostDisplayName: 'Professor',
        location: {
          placeName: 'Campus Hall Room 101',
          address: 'University Way',
        },
        createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
      }),
    });

    const req = createRequest('/api/v1/events/active_legacy_location');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'active_legacy_location' }) });
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.data.location).toEqual({
      placeName: 'Campus Hall Room 101',
      address: 'University Way',
    });
    expect(json.data.location.lat).toBeUndefined();
    expect(json.data.location.lng).toBeUndefined();
    expect(json.data.youtubeVideoUrl).toBeNull();
  });

  it('should normalize valid youtubeVideoUrl and sanitize invalid URLs to null', async () => {
    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'active_with_video',
      data: () => ({
        title: 'Event With Video',
        status: 'ACTIVE',
        category: 'CLINIC',
        hostDisplayName: 'Clinic Host',
        youtubeVideoUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
        createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
      }),
    });

    const validRes = await GET(createRequest('/api/v1/events/active_with_video'), {
      params: Promise.resolve({ eventId: 'active_with_video' }),
    });
    expect(validRes.status).toBe(200);
    const validJson = await validRes.json();
    expect(validJson.data.youtubeVideoUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'active_bad_video',
      data: () => ({
        title: 'Legacy Invalid Video',
        status: 'ACTIVE',
        category: 'CLINIC',
        hostDisplayName: 'Clinic Host',
        youtubeVideoUrl: 'https://evil.com/watch?v=dQw4w9WgXcQ',
        createdAt: { toDate: () => new Date('2026-10-10T10:00:00Z') },
      }),
    });

    const badRes = await GET(createRequest('/api/v1/events/active_bad_video'), {
      params: Promise.resolve({ eventId: 'active_bad_video' }),
    });
    expect(badRes.status).toBe(200);
    const badJson = await badRes.json();
    expect(badJson.data.youtubeVideoUrl).toBeNull();
  });

  it('should return 500 on server errors', async () => {
    mockDocGet.mockRejectedValueOnce(new Error('Firestore error'));

    const req = createRequest('/api/v1/events/error_id');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'error_id' }) });
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe('Internal server error');
  });

  it('returns Capacitor CORS headers for allowed origin on OPTIONS and GET, and omits for disallowed origins', async () => {
    const optReq = new NextRequest(new URL('/api/v1/events/evt_1', 'http://localhost'), {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost' },
    });
    const optRes = await OPTIONS(optReq);
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');

    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: 'evt_1',
      data: () => ({
        title: 'CORS Event',
        status: 'ACTIVE',
        category: 'CLINIC',
        hostDisplayName: 'Host',
      }),
    });
    const getReq = new NextRequest(new URL('/api/v1/events/evt_1', 'http://localhost'), {
      headers: { Origin: 'https://localhost' },
    });
    const getRes = await GET(getReq, { params: Promise.resolve({ eventId: 'evt_1' }) });
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');

    const badReq = new NextRequest(new URL('/api/v1/events/evt_1', 'http://localhost'), {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' },
    });
    const badRes = await OPTIONS(badReq);
    expect(badRes.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('enforces rate limiting with 429, Retry-After, CORS headers, and leaves OPTIONS unthrottled', async () => {
    vi.stubEnv('VERCEL', '1');
    const ip = '198.51.100.201';
    for (let i = 0; i < RATE_LIMIT_POLICIES.eventDetail.ipLimit; i++) {
      mockDocGet.mockResolvedValueOnce({
        exists: true,
        id: 'evt_rl',
        data: () => ({ title: 'RL Event', status: 'ACTIVE', category: 'CLINIC', hostDisplayName: 'Host' }),
      });
      const res = await GET(
        new NextRequest(new URL('/api/v1/events/evt_rl', 'http://localhost'), {
          headers: { origin: 'https://localhost', 'x-vercel-forwarded-for': ip },
        }),
        { params: Promise.resolve({ eventId: 'evt_rl' }) }
      );
      expect(res.status).toBe(200);
    }

    const blocked = await GET(
      new NextRequest(new URL('/api/v1/events/evt_rl', 'http://localhost'), {
        headers: {
          origin: 'https://localhost',
          'x-vercel-forwarded-for': ip,
          'x-forwarded-for': '203.0.113.55',
        },
      }),
      { params: Promise.resolve({ eventId: 'evt_rl' }) }
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(blocked.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');

    const preflight = await OPTIONS(
      new NextRequest(new URL('/api/v1/events/evt_rl', 'http://localhost'), {
        method: 'OPTIONS',
        headers: { origin: 'https://localhost', 'x-vercel-forwarded-for': ip },
      })
    );
    expect(preflight.status).toBe(204);
    vi.unstubAllEnvs();
  });
});
