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

export function generateCloudflareWorkerCode(projects: Project[]): string {
  const active = projects.filter(p => !p.archived);
  const routeEntries = active
    .map(p => {
      const key = p.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
      return `  "${p.slug}": {\n    verifyTokenEnv: "${key}_VERIFY_TOKEN",\n    secretEnv: "${key}_WEBHOOK_SECRET",\n    targetUrlEnv: "${key}_TARGET_URL",\n    githubRepo: ${JSON.stringify(p.githubRepo || '')},\n    defaultWorkflow: ${JSON.stringify(p.defaultWorkflow || 'deploy.yml')}\n  }`;
    })
    .join(',\n');

  return `/**
 * BSSShell Command Orchestrator & Multi-Project Cloudflare Worker
 * Domain: https://api.bssgroupbd.com
 * Active projects (${active.length}): ${active.map(p => p.slug).join(', ')}
 *
 * Routes:
 *   GET  /health
 *   POST /errors
 *   GET|POST /<slug>/webhook
 *   POST /command        (Bearer env.COMMAND_TOKEN required)
 *   POST /ai/diagnose    (Bearer env.COMMAND_TOKEN required)
 */

const PROJECT_ROUTES = {
${routeEntries}
};

function corsHeaders(request, env) {
  const reqOrigin = request.headers.get("Origin") || "";
  const allowList = (env?.ALLOWED_ORIGINS || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
  const allowOrigin =
    allowList.length > 0
      ? (allowList.includes(reqOrigin) ? reqOrigin : allowList[0])
      : (reqOrigin || "*");
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-webhook-secret",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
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
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function requireCommandAuth(request, env) {
  if (!env.COMMAND_TOKEN) {
    return jsonResponse({ ok: false, error: "Server missing env.COMMAND_TOKEN secret" }, 500, request, env);
  }
  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ ok: false, error: "Missing Authorization: Bearer token" }, 401, request, env);
  }
  const token = authHeader.slice(7).trim();
  if (!timingSafeEqualStr(token, env.COMMAND_TOKEN)) {
    return jsonResponse({ ok: false, error: "Invalid COMMAND_TOKEN" }, 401, request, env);
  }
  return null;
}

function parseOwnerRepo(raw) {
  const cleaned = String(raw || "").trim().replace(/^https?:\\/\\/github\\.com\\//i, "").replace(/\\.git$/i, "").replace(/^\\/+|\\/+$/g, "");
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
    return { ok: false, skipped: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured" };
  }
  const res = await fetch(\`https://api.telegram.org/bot\${env.TELEGRAM_BOT_TOKEN}/sendMessage\`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text: String(text || "").slice(0, 3900),
      disable_web_page_preview: false
    })
  });
  return { ok: res.ok, status: res.status, mode: "live" };
}

async function sendWhatsAppAlert(env, text) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID || !env.WHATSAPP_TO) {
    return { ok: false, skipped: "WhatsApp Cloud API secrets not configured" };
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
    telegram: telegram.status === "fulfilled" ? telegram.value : { ok: false, error: telegram.reason?.message },
    whatsapp: whatsapp.status === "fulfilled" ? whatsapp.value : { ok: false, error: whatsapp.reason?.message }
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
  const authErr = requireCommandAuth(request, env);
  if (authErr) return authErr;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return jsonResponse({ ok: false, error: "Invalid JSON command body" }, 400, request, env);
  }

  const action = String(body.action || "").trim();
  const projectSlug = String(body.project || "").toLowerCase();
  const routeCfg = PROJECT_ROUTES[projectSlug] || {};
  const notify = Boolean(body.notify);
  const payload = body.payload && typeof body.payload === "object" ? body.payload : {};

  try {
    if (action === "alert") {
      const msg = String(payload.message || body.message || "").trim();
      if (!msg) return jsonResponse({ ok: false, error: "Alert message is required" }, 400, request, env);
      const delivered = await sendAutoAlert(env, \`[BSSShell\${projectSlug ? " · " + projectSlug : ""}] \${msg}\`);
      return jsonResponse({ ok: true, action, message: msg, delivered, sentAt: new Date().toISOString() }, 200, request, env);
    }

    if (!env.GITHUB_TOKEN) {
      return jsonResponse({ ok: false, error: "Missing env.GITHUB_TOKEN (use fine-grained PAT: issues:write, actions:write)" }, 500, request, env);
    }

    const repoObj = parseOwnerRepo(payload.repo || body.repo || routeCfg.githubRepo);
    if (!repoObj) {
      return jsonResponse({ ok: false, error: "Invalid or missing GitHub repo (expected owner/repo)" }, 400, request, env);
    }
    const repoFull = \`\${repoObj.owner}/\${repoObj.repo}\`;

    if (action === "gh-issue") {
      const title = String(payload.title || "").trim();
      if (!title) return jsonResponse({ ok: false, error: "Issue title is required" }, 400, request, env);
      const res = await fetch(\`https://api.github.com/repos/\${repoObj.owner}/\${repoObj.repo}/issues\`, {
        method: "POST",
        headers: githubHeaders(env),
        body: JSON.stringify({ title, body: String(payload.body || "") })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (notify) await sendAutoAlert(env, \`[BSSShell ERROR] gh-issue failed on \${repoFull} (HTTP \${res.status})\`);
        return jsonResponse({ ok: false, error: data.message || "GitHub issue creation failed", status: res.status }, res.status, request, env);
      }
      const alertResult = notify
        ? await sendAutoAlert(env, \`[BSSShell] Issue #\${data.number} created on \${repoFull}: \${data.html_url}\`)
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
      if (!res.ok) {
        if (notify) await sendAutoAlert(env, \`[BSSShell ERROR] gh-runs failed on \${repoFull} (HTTP \${res.status})\`);
        return jsonResponse({ ok: false, error: data.message || "Failed to fetch GitHub Actions runs", status: res.status }, res.status, request, env);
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
        return jsonResponse({ ok: false, error: "Invalid workflow filename (expected e.g. deploy.yml)" }, 400, request, env);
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
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (notify) await sendAutoAlert(env, \`[BSSShell ERROR] Dispatch \${workflow}@\${ref} failed on \${repoFull} (HTTP \${res.status})\`);
        return jsonResponse({ ok: false, error: errData.message || "Workflow dispatch failed", status: res.status }, res.status, request, env);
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

    return jsonResponse({ ok: false, error: \`Unsupported action: \${action}\` }, 400, request, env);
  } catch (err) {
    await sendAutoAlert(env, \`[BSSShell ERROR] Command \${action} threw: \${err.message}\`).catch(() => null);
    return jsonResponse({ ok: false, error: "Command execution error", detail: err.message }, 502, request, env);
  }
}

async function handleAiDiagnose(request, env) {
  const authErr = requireCommandAuth(request, env);
  if (authErr) return authErr;

  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ ok: false, error: "Missing env.GEMINI_API_KEY secret in Cloudflare" }, 500, request, env);
  }

  const body = await request.json().catch(() => null);
  const errorLog = String(body?.errorLog || body?.error || "").trim();
  if (!errorLog) {
    return jsonResponse({ ok: false, error: "errorLog is required" }, 400, request, env);
  }

  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const prompt = [
    "You are a senior software engineer diagnosing a production bug.",
    \`Project: \${body?.project || "BSSShell"}\`,
    \`Issue type: \${body?.issueType || "Runtime Bug"}\`,
    \`Stack: \${body?.stack || "Web/API"}\`,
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
      return jsonResponse({ ok: false, error: data?.error?.message || "Gemini API request failed" }, geminiRes.status, request, env);
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const diagnosis = JSON.parse(rawText);
    return jsonResponse({ ok: true, model, diagnosis }, 200, request, env);
  } catch (err) {
    return jsonResponse({ ok: false, error: "AI diagnosis failed", detail: err.message }, 502, request, env);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (path === "/health" && request.method === "GET") {
      return jsonResponse({
        ok: true,
        gateway: "api.bssgroupbd.com",
        orchestrator: true,
        projects: Object.keys(PROJECT_ROUTES),
        timestamp: new Date().toISOString()
      }, 200, request, env);
    }

    if (path === "/command" && request.method === "POST") {
      return handleCommand(request, env);
    }

    if (path === "/ai/diagnose" && request.method === "POST") {
      return handleAiDiagnose(request, env);
    }

    if (path === "/errors" && request.method === "POST") {
      try {
        const errPayload = await request.json();
        console.error("[BSS-ERRORS]", JSON.stringify(errPayload));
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
        return jsonResponse({ ok: false, error: \`Unknown project slug: \${slug}\` }, 404, request, env);
      }

      if (request.method === "GET") {
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge") || "ok";
        const expected = env[route.verifyTokenEnv];
        if (!expected) {
          return jsonResponse({ ok: false, error: \`Missing env var \${route.verifyTokenEnv}\` }, 500, request, env);
        }
        if (token === expected) {
          return new Response(challenge, { status: 200, headers: corsHeaders(request, env) });
        }
        return jsonResponse({ ok: false, error: "Invalid hub.verify_token" }, 403, request, env);
      }

      if (request.method === "POST") {
        const expectedSecret = env[route.secretEnv];
        const receivedSecret = request.headers.get("x-webhook-secret");
        if (expectedSecret && !timingSafeEqualStr(receivedSecret, expectedSecret)) {
          return jsonResponse({ ok: false, error: "Unauthorized: invalid x-webhook-secret" }, 401, request, env);
        }

        const rawBody = await request.text();
        const targetUrl = env[route.targetUrlEnv];
        if (!targetUrl) {
          return jsonResponse({
            ok: true,
            received: true,
            slug,
            note: \`Set \${route.targetUrlEnv} to enable upstream forwarding.\`
          }, 200, request, env);
        }

        try {
          const upstream = await fetch(targetUrl, {
            method: "POST",
            headers: {
              "Content-Type": request.headers.get("Content-Type") || "application/json",
              "x-bss-project": slug
            },
            body: rawBody
          });
          const upstreamText = await upstream.text();
          if (!upstream.ok) {
            await sendAutoAlert(env, \`[BSSShell ERROR] Webhook forward \${slug} failed (HTTP \${upstream.status})\`).catch(() => null);
          }
          return jsonResponse({
            ok: upstream.ok,
            slug,
            upstreamStatus: upstream.status,
            upstreamBody: upstreamText.slice(0, 1000)
          }, upstream.status, request, env);
        } catch (err) {
          await sendAutoAlert(env, \`[BSSShell ERROR] Webhook \${slug} upstream error: \${err.message}\`).catch(() => null);
          return jsonResponse({ ok: false, slug, error: "Upstream forward failed", detail: err.message }, 502, request, env);
        }
      }
    }

    return jsonResponse({ ok: false, error: "Route not found" }, 404, request, env);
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
  }
  return clone;
}
