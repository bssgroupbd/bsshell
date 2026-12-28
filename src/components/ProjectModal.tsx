import { useState, useEffect, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { CloudflareAccountProfile, Project, ProjectEnv } from '../types';
import { GATEWAY_BASE, slugify } from '../utils/bssLogic';
import { getUrlHost, resolveCommandTargetUrl } from '../utils/orchestrator';
import { Modal } from './Modal';

interface ProjectModalProps {
  open: boolean;
  project: Project | null;
  existingProjects: Project[];
  cloudflareAccounts: CloudflareAccountProfile[];
  defaultCloudflareAccountId: string;
  onClose: () => void;
  onSave: (data: Omit<Project, 'id' | 'status' | 'archived' | 'lastPingAt' | 'lastLatencyMs' | 'lastStatus'>, existingId: string | null) => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function ProjectModal({
  open,
  project,
  existingProjects,
  cloudflareAccounts,
  defaultCloudflareAccountId,
  onClose,
  onSave,
  onToast,
}: ProjectModalProps) {
  const isEdit = Boolean(project);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [gatewayUrl, setGatewayUrl] = useState('');
  const [env, setEnv] = useState<ProjectEnv>('prod');
  const [fallbackWorkerUrl, setFallbackWorkerUrl] = useState('');
  const [erpTargetUrl, setErpTargetUrl] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [githubRepo, setGithubRepo] = useState('');
  const [defaultWorkflow, setDefaultWorkflow] = useState('deploy.yml');
  const [cloudflareAccountId, setCloudflareAccountId] = useState(defaultCloudflareAccountId);
  const [notes, setNotes] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [gwTouched, setGwTouched] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(project?.name ?? '');
    setSlug(project?.slug ?? '');
    setGatewayUrl(project?.gatewayUrl ?? '');
    setEnv(project?.env ?? 'prod');
    setFallbackWorkerUrl(project?.fallbackWorkerUrl ?? '');
    setErpTargetUrl(project?.erpTargetUrl ?? '');
    setVerifyToken(project?.verifyToken ?? '');
    setWebhookSecret(project?.webhookSecret ?? '');
    setGithubUrl(project?.githubUrl ?? '');
    setGithubRepo(project?.githubRepo ?? '');
    setDefaultWorkflow(project?.defaultWorkflow ?? 'deploy.yml');
    const validAccount =
      project?.cloudflareAccountId && cloudflareAccounts.some(a => a.id === project.cloudflareAccountId)
        ? project.cloudflareAccountId
        : defaultCloudflareAccountId;
    setCloudflareAccountId(validAccount);
    setNotes(project?.notes ?? '');
    setSlugTouched(Boolean(project));
    setGwTouched(Boolean(project?.gatewayUrl));
    setShowVerify(false);
    setShowSecret(false);
  }, [open, project, cloudflareAccounts, defaultCloudflareAccountId]);

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) {
      const nextSlug = value.trim() ? slugify(value) : '';
      setSlug(nextSlug);
      if (!gwTouched) {
        setGatewayUrl(nextSlug ? `${GATEWAY_BASE}/${nextSlug}/webhook` : '');
      }
    }
  };

  const handleSlugChange = (value: string) => {
    setSlugTouched(true);
    setSlug(value);
    if (!gwTouched) {
      setGatewayUrl(value.trim() ? `${GATEWAY_BASE}/${slugify(value)}/webhook` : '');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      onToast('Project name is required', 'error');
      return;
    }
    const normalizedSlug = slugify(slug || trimmedName);
    const duplicate = existingProjects.find(p => p.slug === normalizedSlug && p.id !== project?.id);
    if (duplicate) {
      onToast(`Slug "${normalizedSlug}" is already used`, 'error');
      return;
    }
    onSave(
      {
        name: trimmedName,
        slug: normalizedSlug,
        gatewayUrl: gatewayUrl.trim() || `${GATEWAY_BASE}/${normalizedSlug}/webhook`,
        fallbackWorkerUrl: fallbackWorkerUrl.trim(),
        erpTargetUrl: erpTargetUrl.trim(),
        verifyToken: verifyToken.trim(),
        webhookSecret: webhookSecret.trim(),
        githubUrl: githubUrl.trim(),
        githubRepo: githubRepo.trim(),
        defaultWorkflow: defaultWorkflow.trim() || 'deploy.yml',
        cloudflareAccountId: cloudflareAccountId || defaultCloudflareAccountId,
        env,
        notes: notes.trim(),
      },
      project?.id ?? null,
    );
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit project — ${project?.name}` : 'Create new project'}
      maxWidth="max-w-2xl"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium">
            Cancel
          </button>
          <button type="submit" form="bss-project-form" className="btn-primary rounded-lg px-4 py-2 text-sm font-medium">
            {isEdit ? 'Save changes' : 'Create project'}
          </button>
        </>
      }
    >
      <form id="bss-project-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="proj-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Project name *
            </label>
            <input
              id="proj-name"
              required
              value={name}
              onChange={e => handleNameChange(e.target.value)}
              placeholder="e.g. BSS Inventory"
              className="input-base rounded-lg px-3 py-2 text-sm w-full"
            />
          </div>
          <div>
            <label htmlFor="proj-slug" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Slug (route key) *
            </label>
            <input
              id="proj-slug"
              required
              value={slug}
              onChange={e => handleSlugChange(e.target.value)}
              placeholder="e.g. inventory"
              className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="sm:col-span-2">
            <label htmlFor="proj-gw" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Gateway webhook URL
            </label>
            <input
              id="proj-gw"
              value={gatewayUrl}
              onChange={e => {
                setGwTouched(true);
                setGatewayUrl(e.target.value);
              }}
              placeholder="https://api.bssgroupbd.com/<slug>/webhook"
              className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
            />
          </div>
          <div>
            <label htmlFor="proj-env" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Environment
            </label>
            <select
              id="proj-env"
              value={env}
              onChange={e => setEnv(e.target.value as ProjectEnv)}
              className="input-base rounded-lg px-3 py-2 text-sm w-full"
            >
              <option value="prod">prod</option>
              <option value="staging">staging</option>
              <option value="dev">dev</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="proj-cf-account" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Cloudflare account profile
            </label>
            <select
              id="proj-cf-account"
              value={cloudflareAccountId}
              onChange={e => setCloudflareAccountId(e.target.value)}
              className="input-base rounded-lg px-3 py-2 text-sm w-full"
            >
              {cloudflareAccounts.map(acc => (
                <option key={acc.id} value={acc.id}>
                  {acc.label}
                  {acc.id === defaultCloudflareAccountId ? ' (Default)' : ''}
                  {acc.gatewayUrl ? ` — ${getUrlHost(acc.gatewayUrl)}` : ''}
                </option>
              ))}
            </select>
            {(() => {
              const selectedAcc =
                cloudflareAccounts.find(a => a.id === cloudflareAccountId) ||
                cloudflareAccounts.find(a => a.id === defaultCloudflareAccountId);
              if (!selectedAcc) return null;
              return (
                <p className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-1 truncate">
                  Commands route to: {resolveCommandTargetUrl(selectedAcc)}
                </p>
              );
            })()}
          </div>
          <div>
            <label htmlFor="proj-fallback" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Fallback worker URL
            </label>
            <input
              id="proj-fallback"
              value={fallbackWorkerUrl}
              onChange={e => setFallbackWorkerUrl(e.target.value)}
              placeholder="https://your-worker.workers.dev"
              className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
            />
          </div>
        </div>

        <div>
          <label htmlFor="proj-erp" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            ERP / target forwarding URL
          </label>
          <input
            id="proj-erp"
            value={erpTargetUrl}
            onChange={e => setErpTargetUrl(e.target.value)}
            placeholder="https://erp.example.com/hook"
            className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="proj-verify" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Verify token (local test only)
            </label>
            <div className="relative">
              <input
                id="proj-verify"
                type={showVerify ? 'text' : 'password'}
                value={verifyToken}
                onChange={e => setVerifyToken(e.target.value)}
                placeholder="hub.verify_token"
                className="input-base rounded-lg pl-3 pr-9 py-2 text-sm font-mono-tabular w-full"
              />
              <button
                type="button"
                onClick={() => setShowVerify(v => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label={showVerify ? 'Hide verify token' : 'Show verify token'}
              >
                {showVerify ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="proj-secret" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Webhook secret (local test only)
            </label>
            <div className="relative">
              <input
                id="proj-secret"
                type={showSecret ? 'text' : 'password'}
                value={webhookSecret}
                onChange={e => setWebhookSecret(e.target.value)}
                placeholder="x-webhook-secret"
                className="input-base rounded-lg pl-3 pr-9 py-2 text-sm font-mono-tabular w-full"
              />
              <button
                type="button"
                onClick={() => setShowSecret(v => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label={showSecret ? 'Hide webhook secret' : 'Show webhook secret'}
              >
                {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="proj-gh-repo" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              GitHub Repo (owner/repo)
            </label>
            <input
              id="proj-gh-repo"
              value={githubRepo}
              onChange={e => setGithubRepo(e.target.value)}
              placeholder="e.g. bssgroupbd/minmax-family"
              className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
            />
          </div>
          <div>
            <label htmlFor="proj-workflow" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Default Workflow File
            </label>
            <input
              id="proj-workflow"
              value={defaultWorkflow}
              onChange={e => setDefaultWorkflow(e.target.value)}
              placeholder="deploy.yml"
              className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
            />
          </div>
        </div>

        <div>
          <label htmlFor="proj-github" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            GitHub repository URL
          </label>
          <input
            id="proj-github"
            value={githubUrl}
            onChange={e => setGithubUrl(e.target.value)}
            placeholder="https://github.com/org/repo"
            className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
          />
        </div>

        <div>
          <label htmlFor="proj-notes" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Notes
          </label>
          <textarea
            id="proj-notes"
            rows={2}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Deployment notes, owner, or integration details..."
            className="input-base rounded-lg px-3 py-2 text-sm w-full"
          />
        </div>
      </form>
    </Modal>
  );
}
