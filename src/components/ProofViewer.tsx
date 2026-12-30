import { useState } from 'react';
import { ExternalLink, Eye, FileText, Image as ImageIcon, Loader2 } from 'lucide-react';
import { Alert, Badge, Button, Modal } from './ui';
import { api, errorMessage } from '../lib/api';
import { fileSize } from '../lib/format';
import type { ProofSummary } from '../shared/types';

export function ProofViewerButton({ proof, label, variant = 'secondary', size = 'sm' }: { proof: ProofSummary; label?: string; variant?: 'secondary' | 'ghost' | 'outline'; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isPdf = proof.mimeType === 'application/pdf';

  const openViewer = async () => {
    setOpen(true);
    setError(null);
    if (url) return;
    setLoading(true);
    try {
      const data = await api<{ url: string; expiresAt: string }>(`/api/proofs/${proof.id}/signed`);
      setUrl(data.url);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button variant={variant} size={size} icon={isPdf ? FileText : ImageIcon} onClick={() => void openViewer()}>
        {label || 'View proof'}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={proof.fileName}
        subtitle={`${proof.kind === 'invoice' ? 'Invoice / receipt' : 'Proof attachment'} · ${proof.mimeType === 'application/pdf' ? 'PDF' : proof.mimeType === 'image/png' ? 'PNG' : 'JPG'} · ${fileSize(proof.size)} · private signed link expires in 5 minutes`}
        size="xl"
        footer={
          <>
            {url && (
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3 text-[12.5px] font-medium text-[var(--text)] transition hover:border-[var(--purple)]">
                Open in new tab <ExternalLink size={13} />
              </a>
            )}
            <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
          </>
        }
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-2)]">
            <Loader2 size={22} className="animate-spin text-[var(--violet)]" />
            <p className="text-sm">Creating a short-lived secure link...</p>
          </div>
        ) : error ? (
          <Alert tone="danger" title="Could not open this proof">{error}</Alert>
        ) : url ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="purple" dot>Private proof view</Badge>
              <span className="text-[11px] text-[var(--muted)]">This access is recorded in the audit log. Do not download or share another member&apos;s proof.</span>
            </div>
            {isPdf ? (
              <iframe src={url} title={`Proof: ${proof.fileName}`} className="h-[64vh] w-full rounded-2xl border border-[var(--border)] bg-white" />
            ) : (
              <div className="flex max-h-[64vh] items-center justify-center overflow-auto rounded-2xl border border-[var(--border)] bg-black/25 p-3">
                <img src={url} alt={`Proof: ${proof.fileName}`} className="max-h-[60vh] w-auto max-w-full rounded-xl object-contain" />
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </>
  );
}

export function ProofList({ proofs, emptyText = 'No proof attached.' }: { proofs?: ProofSummary[]; emptyText?: string }) {
  if (!proofs || proofs.length === 0) {
    return <p className="text-xs text-[var(--muted)]">{emptyText}</p>;
  }
  return (
    <div className="space-y-2">
      {proofs.map((proof) => (
        <div key={proof.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--purple-soft)] text-[var(--violet)]">
              {proof.mimeType === 'application/pdf' ? <FileText size={15} /> : <ImageIcon size={15} />}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{proof.fileName}</p>
              <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{proof.kind === 'invoice' ? 'Invoice / receipt' : 'Primary proof'} · {fileSize(proof.size)}</p>
            </div>
          </div>
          <ProofViewerButton proof={proof} />
        </div>
      ))}
    </div>
  );
}
