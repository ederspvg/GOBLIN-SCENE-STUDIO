import { useEffect, useState } from 'react';
import { X, Copy, Check, Download, ShieldCheck } from 'lucide-react';
import { fetchAgentKit, type AgentKitResponse } from '../lib/studioApi';

interface AgentIntegrationModalProps {
  open: boolean;
  onClose: () => void;
}

type ModalTab = 'skill' | 'python' | 'opencode' | 'planb';

export function AgentIntegrationModal({ open, onClose }: AgentIntegrationModalProps) {
  const [tab, setTab] = useState<ModalTab>('skill');
  const [kit, setKit] = useState<AgentKitResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    fetchAgentKit()
      .then(setKit)
      .catch((err) =>
        setErrorMsg(err instanceof Error ? err.message : 'Could not load agent kit.'),
      );
  }, [open]);

  if (!open) return null;

  const activeText =
    tab === 'skill'
      ? kit?.skillMd ?? ''
      : tab === 'python'
        ? kit?.pythonClient ?? ''
        : tab === 'opencode'
          ? kit?.opencodeJson ?? ''
          : '';

  const activeFilename =
    tab === 'skill'
      ? 'SKILL.md'
      : tab === 'python'
        ? 'goblin_studio_client.py'
        : 'opencode.json';

  const handleCopy = async () => {
    if (!activeText) return;
    await navigator.clipboard.writeText(activeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!activeText) return;
    const blob = new Blob([activeText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-lg border border-white/12 bg-[#12161F] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Agent Integration & Plan B Setup
            </h2>
            <p className="mt-0.5 text-xs text-[#9BA3B0]">
              Zero idle token overhead for OpenCode via REST CLI or subagent-scoped stateless MCP (/mcp · 4 tools).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-[#9BA3B0] hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-2.5">
          <div className="flex items-center gap-1">
            {(
              [
                ['skill', 'OpenCode SKILL.md'],
                ['python', 'goblin_studio_client.py'],
                ['opencode', 'opencode.json (Zero-Idle)'],
                ['planb', 'Plan B & Auth Status'],
              ] as [ModalTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === id
                    ? 'bg-[#E89B3C] text-[#0B0D11]'
                    : 'text-[#9BA3B0] hover:text-white hover:bg-white/5'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab !== 'planb' && activeText && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 rounded border border-white/12 bg-[#191E28] px-2.5 py-1.5 text-xs text-white hover:bg-[#232B3A]"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#E89B3C]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="flex items-center gap-1.5 rounded border border-white/12 bg-[#191E28] px-2.5 py-1.5 text-xs text-white hover:bg-[#232B3A]"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-5">
          {errorMsg && (
            <div className="rounded border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {tab !== 'planb' ? (
            <pre className="rounded-md border border-white/10 bg-[#0B0D11] p-4 font-mono-tabular text-xs leading-relaxed text-[#D5DCE6] overflow-x-auto whitespace-pre">
              {activeText || 'Loading agent template...'}
            </pre>
          ) : (
            <div className="space-y-4 text-xs text-[#C5CBD6]">
              <div className="rounded-md border border-white/10 bg-[#0B0D11] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <ShieldCheck className="w-4 h-4 text-[#E89B3C]" />
                  Live Server Security & Plan B Readiness
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1 font-mono-tabular text-[11px]">
                  <div>
                    <span className="text-[#8D96A6]">Protected /api/v1 & /mcp: </span>
                    <span className="text-white">
                      {kit?.authState.protectedApiEnabled ? 'Enabled (Bearer Auth)' : 'Locked (Set GOBLIN_API_TOKEN)'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8D96A6]">Strong Token (≥32 chars): </span>
                    <span className="text-white">{kit?.authState.hasStrongToken ? 'Yes' : 'Not set'}</span>
                  </div>
                  <div>
                    <span className="text-[#8D96A6]">Gemini AI Backend: </span>
                    <span className="text-white">{kit?.authState.geminiConfigured ? 'Configured' : 'Missing GEMINI_API_KEY'}</span>
                  </div>
                  <div>
                    <span className="text-[#8D96A6]">Local Blender 5.3 (BLENDER_BIN): </span>
                    <span className="text-white">{kit?.authState.blenderBinConfigured ? 'Detected' : 'Online Cloud Mode (.zip)'}</span>
                  </div>
                  <div>
                    <span className="text-[#8D96A6]">Local Repo (UUH_TAPERA_DIR): </span>
                    <span className="text-white">{kit?.authState.uuhTaperaDirConfigured ? 'Configured' : 'Download .zip'}</span>
                  </div>
                  <div>
                    <span className="text-[#8D96A6]">MCP Endpoint: </span>
                    <span className="text-white">POST {kit?.baseUrl}/mcp</span>
                  </div>
                </div>
              </div>

              <div className="rounded-md border border-white/10 bg-[#0B0D11] p-4 space-y-2">
                <h3 className="font-medium text-white">Plan B Local Machine Quickstart</h3>
                <p className="text-[#9BA3B0] leading-relaxed">
                  Copy <span className="font-mono-tabular text-white">.env.example</span> to{' '}
                  <span className="font-mono-tabular text-white">.env</span>, set a 32+ character{' '}
                  <span className="font-mono-tabular text-white">GOBLIN_API_TOKEN</span>, optional{' '}
                  <span className="font-mono-tabular text-white">BLENDER_BIN</span> and{' '}
                  <span className="font-mono-tabular text-white">UUH_TAPERA_DIR</span>, then run{' '}
                  <span className="font-mono-tabular text-[#E89B3C]">npm run dev</span>.
                </p>
                <pre className="rounded bg-[#07090D] p-3 font-mono-tabular text-[11px] text-[#9BA3B0] overflow-x-auto">
{`# Generate strong Bearer token for /api/v1/* and /mcp
openssl rand -hex 32

# Verify public health endpoint (zero secrets exposed)
curl -s ${kit?.baseUrl ?? 'http://localhost:3000'}/api/v1/health | jq .

# Run Plan B headless Blender rebuild on any exported package
blender -b --python-exit-code 1 -P tools/blender_jobs/build_<scene_id>.py`}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
