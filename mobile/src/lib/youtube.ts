const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export interface ParsedYouTubeUrl {
  valid: boolean;
  videoId: string | null;
  watchUrl: string | null;
  embedUrl: string | null;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let candidateId: string | null = null;
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    if (segments.length === 1) {
      candidateId = segments[0];
    }
  } else if (segments[0] === 'watch' && segments.length === 1) {
    candidateId = parsed.searchParams.get('v');
  } else if (
    (segments[0] === 'embed' || segments[0] === 'shorts') &&
    segments.length === 2
  ) {
    candidateId = segments[1];
  }

  if (!candidateId || !YOUTUBE_VIDEO_ID_REGEX.test(candidateId)) {
    return null;
  }

  return candidateId;
}

export function parseYouTubeUrl(url: string | null | undefined): ParsedYouTubeUrl {
  if (url === null || url === undefined) {
    return { valid: true, videoId: null, watchUrl: null, embedUrl: null };
  }

  const trimmed = url.trim();
  if (!trimmed) {
    return { valid: true, videoId: null, watchUrl: null, embedUrl: null };
  }

  const videoId = extractYouTubeVideoId(trimmed);
  if (!videoId) {
    return { valid: false, videoId: null, watchUrl: null, embedUrl: null };
  }

  return {
    valid: true,
    videoId,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`,
  };
}

