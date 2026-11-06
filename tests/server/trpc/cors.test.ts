import { describe, it, expect, vi } from 'vitest';
import { OPTIONS, GET } from '@/app/api/trpc/[trpc]/route';

describe('tRPC Route Handler CORS Policy', () => {
  it('allows OPTIONS preflight for mobile dev origin (http://localhost:5173)', async () => {
    const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(res.headers.get('access-control-allow-methods')).toContain('GET');
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    expect(res.headers.get('access-control-allow-headers')).toContain('Authorization');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('allows OPTIONS preflight for Capacitor Android scheme (https://localhost)', async () => {
    const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://localhost',
        'access-control-request-method': 'POST',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('allows OPTIONS preflight for Capacitor custom scheme (capacitor://localhost)', async () => {
    const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
      method: 'OPTIONS',
      headers: {
        origin: 'capacitor://localhost',
        'access-control-request-method': 'POST',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
  });

  it('rejects CORS for unauthorized arbitrary origins without fallback reflection', async () => {
    const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://malicious-website.com',
        'access-control-request-method': 'GET',
      },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('attaches CORS headers on actual GET/POST requests for allowed origins', async () => {
    const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
      method: 'GET',
      headers: {
        origin: 'http://localhost:5173',
      },
    });

    const res = await GET(req);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('does not emit Access-Control-Allow-Origin on actual requests from unauthorized origins', async () => {
    const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
      method: 'GET',
      headers: {
        origin: 'https://attacker.com',
      },
    });

    const res = await GET(req);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects Vite dev origins in production environment', async () => {
    try {
      vi.stubEnv('NODE_ENV', 'production');
      const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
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

  it('preserves Capacitor Android origins in production environment', async () => {
    try {
      vi.stubEnv('NODE_ENV', 'production');
      const req = new Request('http://localhost:3000/api/trpc/healthCheck', {
        method: 'OPTIONS',
        headers: {
          origin: 'https://localhost',
        },
      });

      const res = await OPTIONS(req);
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
      expect(res.headers.get('vary')).toBe('Origin');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

