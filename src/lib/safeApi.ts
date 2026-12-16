export async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    throw new Error(
      res.status === 502 || res.status === 504
        ? `Server timed out or function failed (HTTP ${res.status}). On Netlify, deploy the latest repo (with netlify/functions/api.ts), confirm GEMINI_API_KEY is set, and try 1–2 photos.`
        : `Server returned an empty response (HTTP ${res.status}). Make sure the latest code is deployed and GEMINI_API_KEY is configured.`,
    );
  }

  if (
    !contentType.includes('application/json') &&
    (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<!doctype') || trimmed.startsWith('<html'))
  ) {
    throw new Error(
      'AI backend server (/api) is not active on this host. Push the latest repo (with netlify.toml & netlify/functions/api.ts) and redeploy.',
    );
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error(
      res.ok
        ? 'Received an unexpected non-JSON response from the server.'
        : `Server error (${res.status}): ${trimmed.slice(0, 140)}`,
    );
  }
}
