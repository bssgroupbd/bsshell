import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { VideoAnalysisRecord, VideoAnalysisResult, VideoDetectedIssue } from '../types';
import { uid } from '../utils/bssLogic';
import { fmtDateTime } from '../utils/formatters';

interface VideoAnalyzerViewProps {
  history: VideoAnalysisRecord[];
  onSaveAnalysis: (record: VideoAnalysisRecord) => void;
  onDeleteRecord: (id: string) => void;
  onLogIssueToInbox: (issue: VideoDetectedIssue, fileName: string) => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

const PRESETS = [
  { id: 'bug_repro', label: 'Bug reproduction' },
  { id: 'ui_review', label: 'UI/UX walkthrough' },
  { id: 'demo_summary', label: 'Demo summary' },
  { id: 'custom', label: 'Custom prompt' },
] as const;

const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPTED_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska', 'video/mpeg', 'video/3gpp'];

export function VideoAnalyzerView({
  history,
  onSaveAnalysis,
  onDeleteRecord,
  onLogIssueToInbox,
  onToast,
}: VideoAnalyzerViewProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [preset, setPreset] = useState<string>('bug_repro');
  const [customPrompt, setCustomPrompt] = useState('');
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeResult, setActiveResult] = useState<VideoAnalysisRecord | null>(history[0] ?? null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const acceptFile = (file: File) => {
    setErrorMsg(null);
    const mime = file.type.split(';')[0].trim().toLowerCase();
    if (!ACCEPTED_TYPES.includes(mime)) {
      setErrorMsg(`Unsupported format (${mime || 'unknown'}). Please choose MP4, WebM, MOV, MKV, MPEG, or 3GP.`);
      return;
    }
    if (file.size > MAX_BYTES) {
      setErrorMsg(`File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Maximum supported size is 20 MB.`);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) acceptFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) acceptFile(file);
  };

  const handleSeek = (timestamp: string) => {
    const video = videoRef.current;
    if (!video || !previewUrl) return;
    const parts = timestamp.split(':').map(Number);
    if (parts.some(Number.isNaN)) return;
    const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + (parts[1] || 0);
    if (Number.isFinite(seconds)) {
      video.currentTime = seconds;
      video.play().catch(() => {});
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFile) {
      setErrorMsg('Upload a video clip before running analysis.');
      return;
    }
    setErrorMsg(null);
    setAnalyzing(true);
    try {
      const response = await fetch('/api/video/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': selectedFile.type || 'video/mp4',
          'x-video-mime': selectedFile.type || 'video/mp4',
          'x-video-name': encodeURIComponent(selectedFile.name),
          'x-video-preset': preset,
          'x-video-prompt': encodeURIComponent(customPrompt.trim()),
        },
        body: selectedFile,
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        model?: string;
        fileName?: string;
        preset?: string;
        analyzedAt?: string;
        analysis?: VideoAnalysisResult;
      };

      if (!response.ok || !data.ok || !data.analysis) {
        const message = data.error || `Analysis request failed (HTTP ${response.status}).`;
        setErrorMsg(message);
        onToast(message, 'error');
        return;
      }

      const record: VideoAnalysisRecord = {
        id: uid('vid'),
        fileName: data.fileName || selectedFile.name,
        preset: data.preset || preset,
        model: data.model || 'gemini-4-neon',
        analyzedAt: data.analyzedAt || new Date().toISOString(),
        analysis: data.analysis,
      };
      onSaveAnalysis(record);
      setActiveResult(record);
      onToast('Video analysis complete', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error while sending video for analysis.';
      setErrorMsg(msg);
      onToast(msg, 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const sevColor = (sev: string) => {
    const s = sev.toLowerCase();
    if (s === 'critical') return 'var(--danger)';
    if (s === 'error') return 'var(--warning)';
    return 'var(--info)';
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          Video analyzer
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Upload screen recordings or technical demos to extract timestamped bugs, UI feedback, and key moments with
          Gemini Neon (<code className="font-mono-tabular text-[13px]">gemini-4-neon</code>).
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Upload & Controls */}
        <section className="xl:col-span-5 surface-card rounded-xl p-5 flex flex-col gap-4">
          <div
            onDragOver={e => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`rounded-xl border border-dashed p-5 text-center transition-colors ${
              dragging
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/mpeg,video/3gpp"
              onChange={handleFileChange}
              className="sr-only"
              id="bss-video-upload"
            />
            <Film className="w-7 h-7 mx-auto text-[var(--accent)] mb-2" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {selectedFile ? selectedFile.name : 'Drop a video file here or browse'}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
              {selectedFile
                ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · ${selectedFile.type || 'video'}`
                : 'MP4, WebM, MOV, MKV, MPEG, or 3GP up to 20 MB'}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary rounded-lg px-3.5 py-2 text-xs font-medium inline-flex items-center gap-1.5 mt-3 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {selectedFile ? 'Choose another video' : 'Select video file'}
            </button>
          </div>

          {previewUrl && (
            <div className="rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-black">
              <video ref={videoRef} src={previewUrl} controls className="w-full max-h-56 object-contain" />
            </div>
          )}

          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">Analysis focus</div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Video analysis preset">
              {PRESETS.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    preset === p.id
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/40'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="vid-prompt" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              {preset === 'custom' ? 'Question or prompt' : 'Additional instructions (optional)'}
            </label>
            <textarea
              id="vid-prompt"
              rows={3}
              value={customPrompt}
              onChange={e => setCustomPrompt(e.target.value)}
              placeholder={
                preset === 'custom'
                  ? 'Ask about specific frames, spoken details, or errors shown...'
                  : 'e.g. Pay attention to the webhook submission at 00:15...'
              }
              className="input-base rounded-lg px-3 py-2 text-xs w-full"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg p-3 text-xs flex items-start gap-2 border"
              style={{
                background: 'var(--danger-soft)',
                borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)',
                color: 'var(--text-primary)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-[var(--danger)] mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            disabled={analyzing}
            onClick={handleAnalyze}
            className="btn-primary rounded-lg px-4 py-2.5 text-sm font-medium inline-flex items-center justify-center gap-2 touch-target whitespace-nowrap"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Analyzing video...
              </>
            ) : (
              'Analyze with Gemini Neon'
            )}
          </button>
        </section>

        {/* Results Panel */}
        <section className="xl:col-span-7 surface-card rounded-xl p-5 flex flex-col gap-5">
          {activeResult ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">
                    {activeResult.fileName}
                  </h2>
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] mt-1 tabular-nums">
                    <span className="font-mono-tabular text-[var(--text-secondary)]">{activeResult.model}</span>
                    <span aria-hidden="true">·</span>
                    <span>{PRESETS.find(p => p.id === activeResult.preset)?.label || activeResult.preset}</span>
                    <span aria-hidden="true">·</span>
                    <span>{fmtDateTime(activeResult.analyzedAt)}</span>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-[var(--text-muted)] mb-1.5">Summary</h3>
                <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                  {activeResult.analysis.summary}
                </p>
              </div>

              {activeResult.analysis.detectedIssues.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--text-muted)]">Detected issues</h3>
                  <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
                    {activeResult.analysis.detectedIssues.map((issue, idx) => (
                      <div key={idx} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs mb-0.5 tabular-nums">
                            <span className="font-semibold capitalize" style={{ color: sevColor(issue.severity) }}>
                              {issue.severity}
                            </span>
                            <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => handleSeek(issue.timestamp)}
                              className="font-mono-tabular text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                            >
                              <Clock className="w-3 h-3" />
                              {issue.timestamp}
                            </button>
                          </div>
                          <div className="text-sm font-medium text-[var(--text-primary)]">{issue.title}</div>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                            {issue.detail}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onLogIssueToInbox(issue, activeResult.fileName)}
                          className="btn-secondary rounded-lg px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                        >
                          <Bug className="w-3.5 h-3.5" />
                          Log to inbox
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeResult.analysis.highlights.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--text-muted)]">Key moments</h3>
                  <div className="space-y-2">
                    {activeResult.analysis.highlights.map((h, idx) => (
                      <div key={idx} className="surface-elevated rounded-lg p-3 flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => handleSeek(h.timestamp)}
                          className="font-mono-tabular text-xs font-medium text-[var(--accent-text)] hover:underline shrink-0 pt-0.5"
                        >
                          {h.timestamp}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-[var(--text-primary)]">{h.title}</span>
                            <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                            <span className="text-[var(--text-muted)] capitalize">{h.category}</span>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                            {h.detail}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeResult.analysis.actionItems.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--text-muted)]">Recommended next steps</h3>
                  <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                    {activeResult.analysis.actionItems.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-14 space-y-2">
              <Film className="w-9 h-9 text-[var(--text-muted)]" />
              <div className="font-semibold text-[var(--text-primary)]">No video analyzed yet</div>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm leading-relaxed">
                Select an MP4, WebM, or MOV recording and click Analyze with Gemini Neon to inspect timestamped
                highlights, UI feedback, and detected issues.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Saved Video Analysis History */}
      {history.length > 0 && (
        <section className="surface-card rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent video analyses</h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">{history.length} saved</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {history.map(rec => (
              <div
                key={rec.id}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-elevated)]/60"
              >
                <button
                  type="button"
                  onClick={() => setActiveResult(rec)}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="text-sm font-medium text-[var(--text-primary)] truncate">{rec.fileName}</div>
                  <div className="text-xs text-[var(--text-muted)] tabular-nums">
                    {PRESETS.find(p => p.id === rec.preset)?.label || rec.preset} ·{' '}
                    {rec.analysis.detectedIssues.length} issue
                    {rec.analysis.detectedIssues.length === 1 ? '' : 's'} · {fmtDateTime(rec.analyzedAt)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteRecord(rec.id);
                    if (activeResult?.id === rec.id) setActiveResult(null);
                  }}
                  className="btn-ghost p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)]"
                  aria-label={`Delete analysis for ${rec.fileName}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
