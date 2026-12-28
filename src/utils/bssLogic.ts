import type { AdvisorDraft, BugAnalysis, Project, WorkspaceState } from '../types';

export const GATEWAY_BASE = 'https://api.bssgroupbd.com';

export function slugify(str: string): string {
  return (
    String(str || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

export function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function sanitizeExternalUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function maskHeaders(headers: Record<string, string>): Record<string, string> {
  const masked: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const lower = k.toLowerCase();
    if (lower.includes('secret') || lower.includes('authorization') || lower.includes('token')) {
      masked[k] = v ? '••••••••' : '';
    } else {
      masked[k] = v;
    }
  }
  return masked;
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const h = String(hex || '').replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

export function luminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const fg = hexToRgb(fgHex);
  const bg = hexToRgb(bgHex);
  if (!fg || !bg) return 1;
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function evaluateWcag(ratio: number) {
  return {
    aaNormal: ratio >= 4.5,
    aaLarge: ratio >= 3.0,
    aaaNormal: ratio >= 7.0,
    aaaLarge: ratio >= 4.5,
  };
}

export function analyzeBug(draft: AdvisorDraft, project: Project | null): BugAnalysis {
  const text = `${draft.issueType} ${draft.stack} ${draft.errorLog} ${draft.codeSnippet}`.toLowerCase();
  const slug = project?.slug || 'core';
  const findings: string[] = [];
  const patchSteps: string[] = [];

  if (/cors|access-control-allow-origin|preflight|options/.test(text) || draft.issueType === 'CORS / Webhook Failure') {
    findings.push('Missing or incomplete CORS headers on the preflight (OPTIONS) or error response.');
    patchSteps.push(
      'Handle `if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });` at the top of your route.',
    );
    patchSteps.push(
      'Attach `corsHeaders` (`Access-Control-Allow-Origin`, `Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`) to both 2xx and 4xx/5xx responses.',
    );
  }
  if (/cannot read properties of undefined|cannot read properties of null|null check operator|nonetype/.test(text)) {
    findings.push('Unsafe nested property dereference before data is loaded or validated.');
    patchSteps.push(
      'Guard access with optional chaining (`data?.customer?.customer_id`) and return a clean fallback state when payload fields are absent.',
    );
    patchSteps.push('Validate incoming webhook JSON shape at the API boundary before passing it to UI components.');
  }
  if (/401|403|unauthorized|verify_token|webhook-secret|csrf|jwt/.test(text) || draft.issueType === 'Auth / Login Bug') {
    findings.push('Authentication token, Verify Token, or Webhook Secret mismatch between sender and server environment variable.');
    patchSteps.push(
      `Confirm \`${slug.toUpperCase()}_VERIFY_TOKEN\` and \`${slug.toUpperCase()}_WEBHOOK_SECRET\` match in Cloudflare/Vercel environment variables.`,
    );
    patchSteps.push('Trim stray whitespace/newlines on env values and compare secrets cleanly on the server.');
  }
  if (/hydration|mismatch|window is not defined|localstorage is not defined/.test(text)) {
    findings.push('Browser-only API (`window`, `localStorage`, `Date.now()`) ran during server rendering.');
    patchSteps.push('Defer reading browser state into `useEffect` with a mounted guard so server and client markup match.');
  }
  if (/typescript|ts\d{4}|type '.*' is not assignable|module not found/.test(text) || draft.issueType === 'Build/TypeScript Error') {
    findings.push('TypeScript contract mismatch or missing module/path alias during build.');
    patchSteps.push('Align the prop/response interface with runtime payloads and run `tsc --noEmit` before pushing.');
  }
  if (/slow|render|cls|lcp|re-render|loop|freeze/.test(text) || draft.issueType === 'Performance / Slow Render') {
    findings.push('Excessive re-renders, unmemoized derived data, or layout shift from unsized media.');
    patchSteps.push('Memoize expensive filters, stabilize effect dependencies, and set explicit dimensions on charts/media.');
  }
  if (!findings.length) {
    findings.push(
      `Likely ${draft.issueType.toLowerCase()} inside the ${draft.stack} path triggered by unexpected input or state transition.`,
    );
    patchSteps.push('Reproduce with a minimal failing payload and apply a narrow guard clause at the failing line.');
    patchSteps.push('Log structured context (status code, route, project slug) without printing secrets.');
  }

  const aiStudioPrompt = `You are a senior ${draft.stack} engineer fixing a ${draft.issueType} in project "${project?.name || 'BSSShell Project'}" (slug: ${slug}).

## Error Log
\`\`\`
${draft.errorLog.trim() || '(Paste exact error message & stack trace)'}
\`\`\`

## Relevant Code Snippet
\`\`\`
${draft.codeSnippet.trim() || '(Paste minimal failing snippet)'}
\`\`\`

## Diagnosis Hints
${findings.map(f => `- ${f}`).join('\n')}

## Instructions
1. Identify the exact root cause in 2 sentences.
2. Provide a minimal-diff patch (preserve Light/Dark modes and mobile 360px layout).
3. Keep all secrets in Cloudflare/Vercel environment variables.
4. Include a 2-step verification test.`;

  const githubIssue = `### [${draft.issueType}] ${project?.name || 'Project'} (${draft.stack})

**Summary**
${findings[0]}

**Error Log**
\`\`\`
${draft.errorLog.trim() || 'Attach log output here'}
\`\`\`

**Safe Minimal-Diff Fix Plan**
${patchSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}

**Acceptance Criteria**
- [ ] Root cause resolved with minimal diff
- [ ] Verified in Light & Dark modes and mobile 360px+
- [ ] No secrets committed to repo`;

  return {
    findings,
    patchSteps,
    aiStudioPrompt,
    githubIssue,
    analyzedAt: new Date().toISOString(),
  };
}

export function generateCloudflareWorkerCode(projects: Project[], domainHost = 'api.bssgroupbd.com'): string {
  const active = projects.filter(p => !p.archived);
  const host = String(domainHost || '').trim() || 'api.bssgroupbd.com';
  const routeEntries = active
    .map(p => {
      const key = p.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
      return `  "${p.slug}": {\n    verifyTokenEnv: "${key}_VERIFY_TOKEN",\n    secretEnv: "${key}_WEBHOOK_SECRET",\n    targetUrlEnv: "${key}_TARGET_URL",\n    githubRepo: ${JSON.stringify(p.githubRepo || '')},\n    defaultWorkflow: ${JSON.stringify(p.defaultWorkflow || 'deploy.yml')}\n  }`;
    })
    .join(',\n');

  return `/**
 * BSSShell Hardened Command Orchestrator & Multi-Project Cloudflare Worker
 * Host: https://${host}
 *
 * Security defaults:
 * - Zero project/route disclosure on public "/" and "/health"
 * - Strict CORS (explicit env.ALLOWED_ORIGINS allowlist, else same-origin only)
 * - Timing-safe Bearer auth on /command, /ai/diagnose, /logs, and /errors
 * - Fail-closed webhook secret verification (<SLUG>_WEBHOOK_SECRET required)
 * - 100 KB request body cap, SSRF-safe upstream forwarding, redirect: "manual"
 * - Security headers (nosniff, Referrer-Policy, noindex, no-store)
 * - Optional env.ASSETS serves BSSShell UI behind Cloudflare Zero Trust Access
 * - Optional env.LOGS_KV stores sanitized recent webhook/command/error events
 */

const MAX_BODY_BYTES = 100 * 1024;
const MAX_STORED_LOGS = 100;

const PROJECT_ROUTES = {
${routeEntries}
};

function baseSecurityHeaders() {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "no-store"
  };
}

function getAllowedOrigin(request, env) {
  const reqOrigin = request.headers.get("Origin") || "";
  if (!reqOrigin) return null;
  const sameOrigin = new URL(request.url).origin;
  if (reqOrigin === sameOrigin) return reqOrigin;
  const allowList = String(env?.ALLOWED_ORIGINS || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
  if (allowList.includes(reqOrigin)) return reqOrigin;
  return null;
}

function corsHeaders(request, env) {
  const allowed = getAllowedOrigin(request, env);
  const headers = {
    ...baseSecurityHeaders(),
    "Vary": "Origin"
  };
  if (allowed) {
    headers["Access-Control-Allow-Origin"] = allowed;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, x-webhook-secret";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function isDisallowedCrossOrigin(request, env) {
  const reqOrigin = request.headers.get("Origin") || "";
  if (!reqOrigin) return false;
  return !getAllowedOrigin(request, env);
}

function jsonResponse(body, status, request, env) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(request, env) }
  });
}

function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ""));
  const bb = enc.encode(String(b || ""));
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0;
}

function requireBearerSecret(request, env, secretNames) {
  const configured = secretNames.map(name => env[name]).filter(Boolean);
  if (configured.length === 0) {
    return jsonResponse({ ok: false, error: "Server auth secret is not configured" }, 500, request, env);
  }
  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ ok: false, error: "Unauthorized" }, 401, request, env);
  }
  const provided = authHeader.slice(7).trim();
  const matched = configured.some(expected => timingSafeEqualStr(provided, expected));
  if (!matched) {
    return jsonResponse({ ok: false, error: "Unauthorized" }, 401, request, env);
  }
  return null;
}

async function readBoundedText(request) {
  const contentLength = Number(request.headers.get("Content-Length") || "0");
  if (contentLength > MAX_BODY_BYTES) {
    return { ok: false, error: "Payload too large" };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { ok: false, error: "Payload too large" };
  }
  return { ok: true, text };
}

function isSafeExternalHttpsTarget(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "https:") return false;
    const h = parsed.hostname.toLowerCase();
    if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^(127\\.|10\\.|192\\.168\\.|169\\.254\\.|0\\.)/.test(h)) return false;
    if (/^172\\.(1[6-9]|2\\d|3[01])\\./.test(h)) return false;
    if (h === "[::1]" || h === "::1") return false;
    return true;
  } catch {
    return false;
  }
}

async function recordLog(env, key, entry) {
  if (!env?.LOGS_KV) return;
  try {
    const existingRaw = await env.LOGS_KV.get(key);
    const existing = existingRaw ? JSON.parse(existingRaw) : [];
    const safeEntry = {
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      ...entry
    };
    const next = [safeEntry, ...(Array.isArray(existing) ? existing : [])].slice(0, MAX_STORED_LOGS);
    await env.LOGS_KV.put(key, JSON.stringify(next));
  } catch (err) {
    console.error("[LOGS_KV] write failed:", err?.message || err);
  }
}

async function readLogs(env, key) {
  if (!env?.LOGS_KV) return { enabled: false, items: [] };
  try {
    const raw = await env.LOGS_KV.get(key);
    const items = raw ? JSON.parse(raw) : [];
    return { enabled: true, items: Array.isArray(items) ? items : [] };
  } catch {
    return { enabled: true, items: [] };
  }
}

function parseOwnerRepo(raw) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^https?:\\/\\/github\\.com\\//i, "")
    .replace(/\\.git$/i, "")
    .replace(/^\\/+|\\/+$/g, "");
  const parts = cleaned.split("/");
  if (parts.length !== 2) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(parts[0]) || !/^[a-zA-Z0-9._-]+$/.test(parts[1])) return null;
  return { owner: parts[0], repo: parts[1] };
}

function isSafeWorkflow(file) {
  return /^[a-zA-Z0-9._-]+\\.(ya?ml)$/i.test(String(file || "").trim());
}

function isSafeRef(ref) {
  const val = String(ref || "main").trim();
  return val.length <= 120 && !val.includes("..") && /^[a-zA-Z0-9._/-]+$/.test(val);
}

async function sendTelegramAlert(env, text) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return { ok: false, skipped: "Telegram secrets not configured" };
  }
  const res = await fetch(\`https://api.telegram.org/bot\${env.TELEGRAM_BOT_TOKEN}/sendMessage\`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text: String(text || "").slice(0, 3900),
      disable_web_page_preview: true
    })
  });
  return { ok: res.ok, status: res.status, mode: "live" };
}

async function sendWhatsAppAlert(env, text) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID || !env.WHATSAPP_TO) {
    return { ok: false, skipped: "WhatsApp secrets not configured" };
  }
  const res = await fetch(\`https://graph.facebook.com/v20.0/\${env.WHATSAPP_PHONE_ID}/messages\`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: \`Bearer \${env.WHATSAPP_TOKEN}\`
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: env.WHATSAPP_TO,
      type: "text",
      text: { body: String(text || "").slice(0, 3900) }
    })
  });
  return { ok: res.ok, status: res.status, mode: "live" };
}

async function sendAutoAlert(env, text) {
  const [telegram, whatsapp] = await Promise.allSettled([
    sendTelegramAlert(env, text),
    sendWhatsAppAlert(env, text)
  ]);
  return {
    telegram: telegram.status === "fulfilled" ? telegram.value : { ok: false, error: "Alert failed" },
    whatsapp: whatsapp.status === "fulfilled" ? whatsapp.value : { ok: false, error: "Alert failed" }
  };
}

function githubHeaders(env) {
  return {
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "BSSShell-Orchestrator/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
    Authorization: \`Bearer \${env.GITHUB_TOKEN}\`
  };
}

async function handleCommand(request, env) {
  if (isDisallowedCrossOrigin(request, env)) {
    return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, request, env);
  }
  const authErr = requireBearerSecret(request, env, ["COMMAND_TOKEN"]);
  if (authErr) return authErr;

  const raw = await readBoundedText(request);
  if (!raw.ok) return jsonResponse({ ok: false, error: raw.error }, 413, request, env);

  let body = null;
  try {
    body = JSON.parse(raw.text);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON command body" }, 400, request, env);
  }
  if (!body || typeof body !== "object") {
    return jsonResponse({ ok: false, error: "Invalid command body" }, 400, request, env);
  }

  const action = String(body.action || "").trim();
  const projectSlug = String(body.project || "").toLowerCase();
  const routeCfg = PROJECT_ROUTES[projectSlug] || {};
  const notify = Boolean(body.notify);
  const payload = body.payload && typeof body.payload === "object" ? body.payload : {};

  try {
    if (action === "alert") {
      const msg = String(payload.message || body.message || "").trim().slice(0, 1000);
      if (!msg) return jsonResponse({ ok: false, error: "Alert message is required" }, 400, request, env);
      const delivered = await sendAutoAlert(env, \`[BSSShell\${projectSlug ? " · " + projectSlug : ""}] \${msg}\`);
      await recordLog(env, "logs:requests", { type: "command", action, project: projectSlug, status: 200 });
      return jsonResponse({ ok: true, action, message: msg, delivered, sentAt: new Date().toISOString() }, 200, request, env);
    }

    if (!env.GITHUB_TOKEN) {
      return jsonResponse({ ok: false, error: "Server missing GITHUB_TOKEN secret" }, 500, request, env);
    }

    const repoObj = parseOwnerRepo(payload.repo || body.repo || routeCfg.githubRepo);
    if (!repoObj) {
      return jsonResponse({ ok: false, error: "Invalid or missing GitHub repo (owner/repo)" }, 400, request, env);
    }
    const repoFull = \`\${repoObj.owner}/\${repoObj.repo}\`;

    if (action === "gh-issue") {
      const title = String(payload.title || "").trim().slice(0, 200);
      if (!title) return jsonResponse({ ok: false, error: "Issue title is required" }, 400, request, env);
      const res = await fetch(\`https://api.github.com/repos/\${repoObj.owner}/\${repoObj.repo}/issues\`, {
        method: "POST",
        headers: githubHeaders(env),
        body: JSON.stringify({ title, body: String(payload.body || "").slice(0, 8000) })
      });
      const data = await res.json().catch(() => ({}));
      await recordLog(env, "logs:requests", { type: "command", action, project: projectSlug, repo: repoFull, status: res.status });
      if (!res.ok) {
        if (notify) await sendAutoAlert(env, \`[BSSShell ERROR] gh-issue failed on \${repoFull} (HTTP \${res.status})\`);
        return jsonResponse({ ok: false, error: "GitHub issue creation failed", status: res.status }, res.status, request, env);
      }
      const alertResult = notify
        ? await sendAutoAlert(env, \`[BSSShell] Issue #\${data.number} created on \${repoFull}\`)
        : null;
      return jsonResponse({
        ok: true,
        action,
        repo: repoFull,
        issue: { number: data.number, title: data.title, state: data.state, html_url: data.html_url, created_at: data.created_at },
        alertResult
      }, 201, request, env);
    }

    if (action === "gh-runs") {
      const res = await fetch(\`https://api.github.com/repos/\${repoObj.owner}/\${repoObj.repo}/actions/runs?per_page=5\`, {
        method: "GET",
        headers: githubHeaders(env)
      });
      const data = await res.json().catch(() => ({}));
      await recordLog(env, "logs:requests", { type: "command", action, project: projectSlug, repo: repoFull, status: res.status });
      if (!res.ok) {
        if (notify) await sendAutoAlert(env, \`[BSSShell ERROR] gh-runs failed on \${repoFull} (HTTP \${res.status})\`);
        return jsonResponse({ ok: false, error: "Failed to fetch GitHub Actions runs", status: res.status }, res.status, request, env);
      }
      const runs = (data.workflow_runs || []).slice(0, 5).map(r => ({
        id: r.id,
        name: r.name,
        status: r.status,
        conclusion: r.conclusion,
        branch: r.head_branch,
        commit: r.head_commit?.message?.split("\\n")[0] || "",
        updated_at: r.updated_at,
        html_url: r.html_url
      }));
      return jsonResponse({ ok: true, action, repo: repoFull, runs }, 200, request, env);
    }

    if (action === "gh-dispatch") {
      const workflow = String(payload.workflow || routeCfg.defaultWorkflow || "deploy.yml").trim();
      const ref = String(payload.ref || "main").trim();
      if (!isSafeWorkflow(workflow)) {
        return jsonResponse({ ok: false, error: "Invalid workflow filename" }, 400, request, env);
      }
      if (!isSafeRef(ref)) {
        return jsonResponse({ ok: false, error: "Invalid branch/ref name" }, 400, request, env);
      }
      const res = await fetch(
        \`https://api.github.com/repos/\${repoObj.owner}/\${repoObj.repo}/actions/workflows/\${encodeURIComponent(workflow)}/dispatches\`,
        {
          method: "POST",
          headers: githubHeaders(env),
          body: JSON.stringify({ ref })
        }
      );
      await recordLog(env, "logs:requests", { type: "command", action, project: projectSlug, repo: repoFull, workflow, ref, status: res.status });
      if (!res.ok) {
        if (notify) await sendAutoAlert(env, \`[BSSShell ERROR] Dispatch \${workflow}@\${ref} failed on \${repoFull} (HTTP \${res.status})\`);
        return jsonResponse({ ok: false, error: "Workflow dispatch failed", status: res.status }, res.status, request, env);
      }
      const alertResult = notify
        ? await sendAutoAlert(env, \`[BSSShell] Dispatched \${workflow} on \${repoFull} (\${ref})\`)
        : null;
      return jsonResponse({
        ok: true,
        action,
        repo: repoFull,
        workflow,
        ref,
        dispatchedAt: new Date().toISOString(),
        actions_url: \`https://github.com/\${repoFull}/actions/workflows/\${encodeURIComponent(workflow)}\`,
        alertResult
      }, 200, request, env);
    }

    return jsonResponse({ ok: false, error: "Unsupported action" }, 400, request, env);
  } catch (err) {
    console.error("[COMMAND_ERROR]", action, err?.message || err);
    await sendAutoAlert(env, \`[BSSShell ERROR] Command \${action} failed\`).catch(() => null);
    return jsonResponse({ ok: false, error: "Command execution failed" }, 502, request, env);
  }
}

async function handleAiDiagnose(request, env) {
  if (isDisallowedCrossOrigin(request, env)) {
    return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, request, env);
  }
  const authErr = requireBearerSecret(request, env, ["COMMAND_TOKEN"]);
  if (authErr) return authErr;

  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ ok: false, error: "Server missing GEMINI_API_KEY secret" }, 500, request, env);
  }

  const raw = await readBoundedText(request);
  if (!raw.ok) return jsonResponse({ ok: false, error: raw.error }, 413, request, env);

  let body = null;
  try {
    body = JSON.parse(raw.text);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400, request, env);
  }
  const errorLog = String(body?.errorLog || body?.error || "").trim();
  if (!errorLog) {
    return jsonResponse({ ok: false, error: "errorLog is required" }, 400, request, env);
  }

  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const prompt = [
    "You are a senior software engineer diagnosing a production bug.",
    \`Project: \${String(body?.project || "BSSShell").slice(0, 60)}\`,
    \`Issue type: \${String(body?.issueType || "Runtime Bug").slice(0, 80)}\`,
    \`Stack: \${String(body?.stack || "Web/API").slice(0, 80)}\`,
    \`Error log:\\n\${errorLog.slice(0, 6000)}\`,
    body?.codeSnippet ? \`Code snippet:\\n\${String(body.codeSnippet).slice(0, 4000)}\` : "",
    "Respond strictly as JSON matching the schema with concise, minimal-diff patch guidance."
  ].filter(Boolean).join("\\n\\n");

  try {
    const geminiRes = await fetch(
      \`https://generativelanguage.googleapis.com/v1beta/models/\${encodeURIComponent(model)}:generateContent?key=\${encodeURIComponent(env.GEMINI_API_KEY)}\`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                rootCause: { type: "STRING" },
                severity: { type: "STRING", enum: ["critical", "error", "warning", "info"] },
                patchStrategy: { type: "ARRAY", items: { type: "STRING" } },
                fixedSnippet: { type: "STRING" },
                aiStudioPrompt: { type: "STRING" }
              },
              required: ["rootCause", "severity", "patchStrategy", "fixedSnippet", "aiStudioPrompt"]
            }
          }
        })
      }
    );

    const data = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok) {
      if (body?.notify) await sendAutoAlert(env, \`[BSSShell ERROR] /ai/diagnose failed (HTTP \${geminiRes.status})\`);
      return jsonResponse({ ok: false, error: "AI diagnosis upstream error" }, geminiRes.status, request, env);
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const diagnosis = JSON.parse(rawText);
    await recordLog(env, "logs:requests", { type: "diagnose", project: String(body?.project || ""), status: 200 });
    return jsonResponse({ ok: true, model, diagnosis }, 200, request, env);
  } catch (err) {
    console.error("[AI_DIAGNOSE_ERROR]", err?.message || err);
    return jsonResponse({ ok: false, error: "AI diagnosis failed" }, 502, request, env);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      if (isDisallowedCrossOrigin(request, env)) {
        return new Response(null, { status: 403, headers: baseSecurityHeaders() });
      }
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    // Minimal public health probe — zero project names, routes, or version fingerprints
    if (path === "/health" && request.method === "GET") {
      return jsonResponse({ ok: true }, 200, request, env);
    }

    if (path === "/command" && request.method === "POST") {
      return handleCommand(request, env);
    }

    if (path === "/ai/diagnose" && request.method === "POST") {
      return handleAiDiagnose(request, env);
    }

    // Auth-protected live log & error readers (requires env.LOGS_KV binding + COMMAND_TOKEN)
    if (path === "/logs" && request.method === "GET") {
      if (isDisallowedCrossOrigin(request, env)) {
        return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, request, env);
      }
      const authErr = requireBearerSecret(request, env, ["COMMAND_TOKEN"]);
      if (authErr) return authErr;
      const result = await readLogs(env, "logs:requests");
      return jsonResponse({ ok: true, ...result }, 200, request, env);
    }

    if (path === "/errors" && request.method === "GET") {
      if (isDisallowedCrossOrigin(request, env)) {
        return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, request, env);
      }
      const authErr = requireBearerSecret(request, env, ["COMMAND_TOKEN"]);
      if (authErr) return authErr;
      const result = await readLogs(env, "logs:errors");
      return jsonResponse({ ok: true, ...result }, 200, request, env);
    }

    if (path === "/errors" && request.method === "POST") {
      if (isDisallowedCrossOrigin(request, env)) {
        return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, request, env);
      }
      const authErr = requireBearerSecret(request, env, ["ERROR_INGEST_TOKEN", "COMMAND_TOKEN"]);
      if (authErr) return authErr;
      const raw = await readBoundedText(request);
      if (!raw.ok) return jsonResponse({ ok: false, error: raw.error }, 413, request, env);
      try {
        const errPayload = JSON.parse(raw.text);
        const sanitized = {
          project: String(errPayload?.project || "core").slice(0, 60),
          severity: String(errPayload?.severity || "error").slice(0, 20),
          title: String(errPayload?.title || "Runtime error").slice(0, 200),
          message: String(errPayload?.message || "").slice(0, 1000)
        };
        console.error("[BSS-ERRORS]", JSON.stringify(sanitized));
        await recordLog(env, "logs:errors", sanitized);
        return jsonResponse({ ok: true, logged: true }, 202, request, env);
      } catch {
        return jsonResponse({ ok: false, error: "Invalid error JSON" }, 400, request, env);
      }
    }

    const match = path.match(/^\\/([a-z0-9-]+)\\/webhook$/i);
    if (match) {
      const slug = match[1].toLowerCase();
      const route = PROJECT_ROUTES[slug];
      if (!route) {
        return jsonResponse({ ok: false, error: "Not found" }, 404, request, env);
      }

      if (request.method === "GET") {
        const token = url.searchParams.get("hub.verify_token") || "";
        const challenge = url.searchParams.get("hub.challenge") || "ok";
        const expected = env[route.verifyTokenEnv];
        if (!expected) {
          return jsonResponse({ ok: false, error: "Webhook verification not configured" }, 500, request, env);
        }
        if (timingSafeEqualStr(token, expected)) {
          return new Response(challenge, { status: 200, headers: baseSecurityHeaders() });
        }
        return jsonResponse({ ok: false, error: "Forbidden" }, 403, request, env);
      }

      if (request.method === "POST") {
        const expectedSecret = env[route.secretEnv];
        const allowUnsigned = env.ALLOW_UNSIGNED_WEBHOOKS === "true";
        if (!expectedSecret && !allowUnsigned) {
          return jsonResponse({ ok: false, error: "Webhook secret not configured" }, 500, request, env);
        }
        if (expectedSecret) {
          const receivedSecret = request.headers.get("x-webhook-secret") || "";
          if (!timingSafeEqualStr(receivedSecret, expectedSecret)) {
            await recordLog(env, "logs:requests", { type: "webhook", project: slug, method: "POST", status: 401 });
            return jsonResponse({ ok: false, error: "Unauthorized" }, 401, request, env);
          }
        }

        const raw = await readBoundedText(request);
        if (!raw.ok) return jsonResponse({ ok: false, error: raw.error }, 413, request, env);

        const targetUrl = env[route.targetUrlEnv];
        if (!targetUrl) {
          await recordLog(env, "logs:requests", { type: "webhook", project: slug, method: "POST", status: 200 });
          return jsonResponse({ ok: true, received: true }, 200, request, env);
        }
        if (!isSafeExternalHttpsTarget(targetUrl)) {
          return jsonResponse({ ok: false, error: "Invalid upstream target configuration" }, 500, request, env);
        }

        try {
          const upstream = await fetch(targetUrl, {
            method: "POST",
            redirect: "manual",
            headers: {
              "Content-Type": request.headers.get("Content-Type") || "application/json",
              "x-bss-project": slug
            },
            body: raw.text
          });
          await recordLog(env, "logs:requests", { type: "webhook", project: slug, method: "POST", status: upstream.status });
          if (!upstream.ok) {
            await sendAutoAlert(env, \`[BSSShell ERROR] Webhook forward \${slug} failed (HTTP \${upstream.status})\`).catch(() => null);
          }
          return jsonResponse({
            ok: upstream.ok,
            upstreamStatus: upstream.status
          }, upstream.status >= 300 && upstream.status < 400 ? 502 : upstream.status, request, env);
        } catch (err) {
          console.error("[WEBHOOK_FORWARD_ERROR]", slug, err?.message || err);
          await recordLog(env, "logs:requests", { type: "webhook", project: slug, method: "POST", status: 502 });
          await sendAutoAlert(env, \`[BSSShell ERROR] Webhook \${slug} upstream error\`).catch(() => null);
          return jsonResponse({ ok: false, error: "Upstream forward failed" }, 502, request, env);
        }
      }
    }

    // Serve BSSShell panel static assets on "/" and SPA routes when env.ASSETS is bound (protect with Cloudflare Access!)
    if (request.method === "GET" && env?.ASSETS && typeof env.ASSETS.fetch === "function") {
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      Object.entries(baseSecurityHeaders()).forEach(([k, v]) => headers.set(k, v));
      if (url.pathname.startsWith("/assets/") && (assetRes.status === 200 || assetRes.status === 304)) {
        headers.set("Cache-Control", "private, max-age=31536000, immutable");
      }
      return new Response(assetRes.body, { status: assetRes.status, headers });
    }

    // Silent 404 — never leak service banner, project list, or internal routes
    return jsonResponse({ ok: false, error: "Not found" }, 404, request, env);
  }
};
`;
}

export function generateVercelWebhookCode(project: Project | null): string {
  const slug = project?.slug || 'bss';
  const key = slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  return `// Vercel Serverless Template: api/webhook.js
// Project: ${project?.name || 'BSS Project'} (slug: ${slug})
// Gateway: https://api.bssgroupbd.com/${slug}/webhook

export default async function handler(req, res) {
  const origin = req.headers.origin || "*";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-webhook-secret");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method === "GET") {
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"] || "ok";
    const expected = process.env.${key}_VERIFY_TOKEN;
    if (!expected) {
      return res.status(500).json({ ok: false, error: "Missing ${key}_VERIFY_TOKEN env var" });
    }
    if (token === expected) {
      return res.status(200).send(String(challenge));
    }
    return res.status(403).json({ ok: false, error: "Invalid hub.verify_token" });
  }

  if (req.method === "POST") {
    const expectedSecret = process.env.${key}_WEBHOOK_SECRET;
    const incomingSecret = req.headers["x-webhook-secret"];
    if (expectedSecret && incomingSecret !== expectedSecret) {
      return res.status(401).json({ ok: false, error: "Invalid x-webhook-secret" });
    }

    const targetUrl = process.env.${key}_TARGET_URL;
    if (!targetUrl) {
      return res.status(200).json({ ok: true, slug: "${slug}", received: true, forwarded: false });
    }

    try {
      const upstream = await fetch(targetUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-bss-project": "${slug}" },
        body: JSON.stringify(req.body)
      });
      const text = await upstream.text();
      return res.status(upstream.status).json({ ok: upstream.ok, upstreamStatus: upstream.status, body: text.slice(0, 1000) });
    } catch (err) {
      return res.status(502).json({ ok: false, error: "Upstream forwarding failed", detail: err.message });
    }
  }

  return res.status(405).json({ ok: false, error: "Method not allowed" });
}
`;
}

export function sanitizeBackup(state: WorkspaceState, stripSecrets: boolean): WorkspaceState {
  const clone = JSON.parse(JSON.stringify(state)) as WorkspaceState;
  if (stripSecrets) {
    clone.projects = clone.projects.map(p => ({ ...p, verifyToken: '', webhookSecret: '' }));
    clone.webhookBuilder.customHeaders = [];
    if (clone.commandGateway) {
      clone.commandGateway.token = '';
    }
    if (Array.isArray(clone.cloudflareAccounts)) {
      clone.cloudflareAccounts = clone.cloudflareAccounts.map(acc => ({
        ...acc,
        token: '',
        errorIngestToken: '',
      }));
    }
  }
  return clone;
}
