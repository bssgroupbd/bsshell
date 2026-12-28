import dotenv from 'dotenv';
dotenv.config();

import express, { type Request, type Response } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
  'video/mpeg',
  'video/3gpp',
]);

const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB binary cap for inline multimodal request

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(norm.slice(7));
    }
    if (norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80')) return true;
    return false;
  }
  return true;
}

async function validatePublicHttpsUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only public https:// URLs are permitted.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { ok: false, error: 'Requests to local or internal hostnames are blocked.' };
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { ok: false, error: 'Requests to private or reserved IP addresses are blocked.' };
    }
    return { ok: true, url: parsed };
  }
  try {
    const addresses = await dns.lookup(hostname, { all: true });
    if (!addresses.length) {
      return { ok: false, error: 'Could not resolve destination host.' };
    }
    for (const addr of addresses) {
      if (isPrivateOrReservedIp(addr.address)) {
        return { ok: false, error: 'Destination resolves to a private or reserved network address.' };
      }
    }
  } catch {
    return { ok: false, error: 'DNS lookup failed for destination host.' };
  }
  return { ok: true, url: parsed };
}

const VIDEO_PRESET_PROMPTS: Record<string, string> = {
  bug_repro:
    'Analyze this screen recording as a senior software engineer. Identify any visible bugs, broken states, error messages, layout glitches, failed network calls, or UX friction. Provide chronological timestamps and concrete reproduction/fix steps.',
  ui_review:
    'Conduct a senior UI/UX audit of this video walkthrough. Evaluate visual hierarchy, spacing, typography, Light/Dark contrast, responsive layout, motion polish, and accessibility concerns. Cite exact timestamps.',
  demo_summary:
    'Summarize this technical video or product demo. Extract the core purpose, key workflow moments with timestamps, notable features or endpoints shown, and actionable follow-up items.',
  custom: 'Analyze the video carefully and answer the user question with timestamped observations and clear takeaways.',
};

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch = raw.match(/\b(400|401|403|404|429|500|503)\b/);
  const statusCode = statusMatch ? Number(statusMatch[1]) : 500;

  if (statusCode === 403 || /PERMISSION_DENIED|API_KEY_INVALID|invalid api key/i.test(raw)) {
    return {
      status: 403,
      message:
        'Gemini Neon requires a valid, billing-enabled API key. Check your key in Settings > Secrets and try again.',
    };
  }
  if (statusCode === 429 || /RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return {
      status: 429,
      message:
        'Rate limit or quota reached for Gemini Neon (gemini-4-neon). A billing-enabled API key in Settings > Secrets increases your quota.',
    };
  }
  if (statusCode === 404 || /NOT_FOUND/i.test(raw)) {
    return {
      status: 404,
      message: 'Model gemini-4-neon was not found or is unavailable for the current API key.',
    };
  }
  return {
    status: statusCode >= 400 && statusCode < 600 ? statusCode : 500,
    message: raw.slice(0, 400) || 'Failed to analyze video with Gemini Neon.',
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  app.use('/api/video/analyze', express.raw({ type: ['video/*', 'application/octet-stream'], limit: '25mb' }));
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/video/analyze', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(403).json({
          ok: false,
          error:
            'Gemini API key is not configured for video analysis. Add a billing-enabled key in Settings > Secrets to use gemini-4-neon.',
        });
        return;
      }

      const rawMime = String(req.headers['x-video-mime'] || '').split(';')[0].trim().toLowerCase();
      const presetKey = String(req.headers['x-video-preset'] || 'bug_repro').trim();
      const encodedPrompt = String(req.headers['x-video-prompt'] || '').trim();
      const userPrompt = encodedPrompt ? decodeURIComponent(encodedPrompt).slice(0, 2000) : '';
      const encodedName = String(req.headers['x-video-name'] || 'recording.mp4').trim();
      const fileName = encodedName ? decodeURIComponent(encodedName).slice(0, 120) : 'recording.mp4';

      if (!ALLOWED_VIDEO_MIMES.has(rawMime)) {
        res.status(400).json({
          ok: false,
          error: `Unsupported video format (${rawMime || 'unknown'}). Upload MP4, WebM, MOV, MKV, MPEG, or 3GP.`,
        });
        return;
      }

      const videoBuffer = req.body as Buffer;
      if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length === 0) {
        res.status(400).json({ ok: false, error: 'Uploaded video payload is empty.' });
        return;
      }
      if (videoBuffer.length > MAX_VIDEO_BYTES) {
        res.status(413).json({
          ok: false,
          error: 'Video exceeds the 20 MB analysis limit. Trim or compress the clip and retry.',
        });
        return;
      }

      const basePrompt = VIDEO_PRESET_PROMPTS[presetKey] || VIDEO_PRESET_PROMPTS.bug_repro;
      const combinedPrompt = userPrompt
        ? `${basePrompt}\n\nAdditional focus from user:\n${userPrompt}\n\nVideo filename: ${fileName}`
        : `${basePrompt}\n\nVideo filename: ${fileName}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-neon',
        system_instruction:
          'You are a precise senior software engineer and product reviewer analyzing video recordings. Return structured, timestamped findings without inventing details not visible or audible in the video.',
        input: [
          {
            type: 'video',
            mime_type: rawMime,
            data: videoBuffer.toString('base64'),
          },
          {
            type: 'text',
            text: combinedPrompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string', description: 'Concise 2-3 sentence executive summary of the video.' },
              highlights: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    timestamp: { type: 'string', description: 'MM:SS timestamp' },
                    title: { type: 'string' },
                    detail: { type: 'string' },
                    category: {
                      type: 'string',
                      description: 'One of: bug, ui, workflow, performance, audio',
                    },
                  },
                  required: ['timestamp', 'title', 'detail', 'category'],
                },
              },
              actionItems: {
                type: 'array',
                items: { type: 'string' },
                description: 'Concrete engineering or UX next steps.',
              },
              detectedIssues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    severity: { type: 'string', description: 'critical, error, or warning' },
                    title: { type: 'string' },
                    detail: { type: 'string' },
                    timestamp: { type: 'string' },
                  },
                  required: ['severity', 'title', 'detail', 'timestamp'],
                },
              },
            },
            required: ['summary', 'highlights', 'actionItems', 'detectedIssues'],
          },
        },
        store: false,
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ ok: false, error: 'Gemini Neon returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawOutput);
      res.json({
        ok: true,
        model: 'gemini-4-neon',
        fileName,
        preset: presetKey,
        analyzedAt: new Date().toISOString(),
        analysis: parsed,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ ok: false, error: mapped.message });
    }
  });

  app.post('/api/proxy-request', async (req: Request, res: Response) => {
    const start = Date.now();
    try {
      const { url, method = 'GET', headers = {}, body = null } = req.body ?? {};
      if (typeof url !== 'string' || !url.trim()) {
        res.status(400).json({ ok: false, error: 'Destination URL is required.' });
        return;
      }
      const allowedMethods = new Set(['GET', 'POST', 'HEAD', 'OPTIONS']);
      const upperMethod = String(method).toUpperCase();
      if (!allowedMethods.has(upperMethod)) {
        res.status(400).json({ ok: false, error: `Method ${upperMethod} is not allowed.` });
        return;
      }

      const validated = await validatePublicHttpsUrl(url.trim());
      if (!validated.ok) {
        res.status(400).json({ ok: false, error: validated.error });
        return;
      }

      const safeHeaders: Record<string, string> = {};
      if (headers && typeof headers === 'object') {
        for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
          const lower = k.toLowerCase();
          if (['host', 'content-length', 'connection', 'cookie'].includes(lower)) continue;
          if (typeof v === 'string') safeHeaders[k] = v.slice(0, 1024);
        }
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const fetchOpts: RequestInit = {
          method: upperMethod,
          headers: safeHeaders,
          signal: controller.signal,
          redirect: 'manual',
        };
        if (upperMethod !== 'GET' && upperMethod !== 'HEAD' && upperMethod !== 'OPTIONS' && typeof body === 'string') {
          fetchOpts.body = body;
          if (!Object.keys(safeHeaders).some(k => k.toLowerCase() === 'content-type')) {
            safeHeaders['Content-Type'] = 'application/json';
          }
        }
        const upstream = await fetch(validated.url.toString(), fetchOpts);
        const text = await upstream.text();
        res.json({
          ok: true,
          status: upstream.status,
          statusText: upstream.statusText,
          latencyMs: Date.now() - start,
          responseText: text.slice(0, 65536),
        });
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      res.status(502).json({
        ok: false,
        status: 0,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Upstream request failed.',
      });
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BSSShell server running at http://localhost:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
