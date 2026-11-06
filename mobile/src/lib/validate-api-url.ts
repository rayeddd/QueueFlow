export interface ApiUrlValidationResult {
  valid: boolean;
  error?: string;
  normalizedUrl?: string;
}

/**
 * Authoritative validator for QueueFlow mobile API base URL.
 * Enforces production security rules at build time and provides runtime diagnostics.
 */
export function validateApiUrl(
  url: string | undefined | null,
  isProduction: boolean
): ApiUrlValidationResult {
  if (!url || typeof url !== 'string' || url.trim() === '') {
    if (isProduction) {
      return {
        valid: false,
        error:
          'VITE_API_BASE_URL is required for production builds. Specify a valid HTTPS production API URL (e.g. VITE_API_BASE_URL=https://api.queueflow.com).',
      };
    }
    return {
      valid: false,
      error: 'VITE_API_BASE_URL is not configured. Set VITE_API_BASE_URL in mobile/.env.local',
    };
  }

  const trimmed = url.trim();

  // Validate URL syntax
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: `VITE_API_BASE_URL is malformed: "${trimmed}". Must be a valid URL with protocol and host.`,
    };
  }

  if (isProduction) {
    // 1. Mandatory HTTPS in production
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        error: `Production builds strictly require HTTPS for VITE_API_BASE_URL. Insecure protocol "${parsed.protocol}" is rejected.`,
      };
    }

    const hostname = parsed.hostname.toLowerCase();

    // 2. Reject localhost and loopback addresses
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname.endsWith('.localhost')
    ) {
      return {
        valid: false,
        error: `Production builds cannot use localhost or loopback address "${hostname}" for VITE_API_BASE_URL. Native Android release builds require a reachable HTTPS API endpoint.`,
      };
    }

    // 3. Reject Android emulator host loopback aliases
    if (hostname === '10.0.2.2') {
      return {
        valid: false,
        error: `Production builds cannot use Android emulator alias "${hostname}" for VITE_API_BASE_URL.`,
      };
    }
  } else {
    // In development mode, allow http: or https:
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        error: `VITE_API_BASE_URL must use HTTP or HTTPS protocol. Received "${parsed.protocol}".`,
      };
    }
  }

  const cleanUrl = trimmed.replace(/\/+$/, '');
  return {
    valid: true,
    normalizedUrl: cleanUrl,
  };
}

