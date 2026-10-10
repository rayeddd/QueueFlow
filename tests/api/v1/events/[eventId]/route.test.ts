import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from '@/app/api/v1/events/[eventId]/route';
import { NextRequest } from 'next/server';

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
    expect(json.data.createdAt).toBe('2026-10-10T10:00:00.000Z');
  });

  it('should return 500 on server errors', async () => {
    mockDocGet.mockRejectedValueOnce(new Error('Firestore error'));

    const req = createRequest('/api/v1/events/error_id');
    const res = await GET(req, { params: Promise.resolve({ eventId: 'error_id' }) });
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe('Internal server error');
  });
});
