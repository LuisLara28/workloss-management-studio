import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Paperclip, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TextArea } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { addComment, deleteComment, listAttachments, listComments, listHistory, type EntityType } from '@/repositories/entity.repo';
import { attachFile, attachmentsAvailable, attachmentStorageLabel, openAttachment, removeAttachment } from '@/services/attachments';
import { date } from '@/utils/format';
import { errorMessage } from '@/utils/errors';

const msg = errorMessage;

export function Comments({ type, id }: { type: EntityType; id: number }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['comments', type, id];
  const comments = useQuery({ queryKey: key, queryFn: async () => listComments(await getDb(), type, id) });
  const [body, setBody] = useState('');
  const [author, setAuthor] = useState(() => localStorage.getItem('wms.author') ?? '');
  const submit = async () => {
    try {
      await addComment(await getDb(), type, id, author, body);
      localStorage.setItem('wms.author', author);
      setBody('');
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ['history', type, id] });
    } catch (e) {
      toast.error('Comment not added', msg(e));
    }
  };
  return (
    <div className="space-y-3">
      {(comments.data ?? []).length === 0 ? <p className="text-xs text-ink-3">No comments yet.</p> : null}
      <ul className="space-y-2.5">
        {(comments.data ?? []).map((c) => (
          <li key={c.id} className="group rounded-lg border border-line bg-surface-2 px-3 py-2">
            <div className="flex items-center gap-2 text-2xs text-ink-3">
              <span className="font-medium text-ink-2">{c.author ?? 'Unknown'}</span>
              <span>{date(c.createdAt.slice(0, 10), 'MMM d, yyyy')}</span>
              <button
                type="button"
                aria-label="Delete comment"
                className="ml-auto opacity-0 group-hover:opacity-100 hover:text-ink"
                onClick={async () => {
                  await deleteComment(await getDb(), c.id);
                  await qc.invalidateQueries({ queryKey: key });
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
            <p className="mt-1 text-xs whitespace-pre-wrap">{c.body}</p>
          </li>
        ))}
      </ul>
      <div className="space-y-2">
        <TextArea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a comment" onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void submit()} />
        <div className="flex items-center gap-2">
          <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Your name" aria-label="Your name" className="h-7 w-40 rounded-md border border-line bg-surface-2 px-2 text-xs" />
          <span className="text-2xs text-ink-3">Ctrl Enter to post</span>
          <Button size="sm" variant="primary" className="ml-auto" disabled={!body.trim()} onClick={() => void submit()}>
            Post comment
          </Button>
        </div>
      </div>
    </div>
  );
}

export function Attachments({ type, id }: { type: EntityType; id: number }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['attachments', type, id];
  const files = useQuery({ queryKey: key, queryFn: async () => listAttachments(await getDb(), type, id) });
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const available = attachmentsAvailable();
  const add = async (list: FileList | null) => {
    if (!list?.length || busy) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) await attachFile(await getDb(), type, id, f);
      toast.success(`${list.length} file(s) attached`);
    } catch (e) {
      toast.error('Attachment failed', msg(e));
    } finally {
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ['history', type, id] });
      setBusy(false);
    }
  };
  return (
    <div
      className="space-y-2"
      onDragOver={(e) => available && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!available || busy) return;
        void add(e.dataTransfer.files);
      }}
    >
      {(files.data ?? []).map((f) => (
        <div key={f.id} className="flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-xs">
          <Paperclip size={12} className="text-ink-3" />
          <span className="min-w-0 flex-1 truncate">{f.fileName}</span>
          <span className="text-2xs text-ink-3">{(f.sizeBytes / 1024).toFixed(0)} KB</span>
          <button type="button" aria-label={`Open ${f.fileName}`} className="text-ink-3 hover:text-ink" onClick={() => openAttachment(f.storedPath,f.fileName).catch((e) => toast.error('Cannot open file', msg(e)))}>
            <ExternalLink size={12} />
          </button>
          <button
            type="button"
            aria-label={`Remove ${f.fileName}`}
            className="text-ink-3 hover:text-bad-ink"
            onClick={async () => {
              try { await removeAttachment(await getDb(), f.id); } catch(e){toast.error('Cannot remove file',msg(e));} finally { await qc.invalidateQueries({ queryKey:key }); await qc.invalidateQueries({ queryKey:['history',type,id] }); }
            }}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}
      {available ? (
        <>
          <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>
            <Paperclip size={12} /> {busy ? 'Attaching…' : 'Attach files'}
          </Button>
          <span className="ml-2 text-2xs text-ink-3">or drop files here. {attachmentStorageLabel()}</span>
          <input ref={input} type="file" multiple className="hidden" onChange={(e) => void add(e.target.files).then(() => (e.target.value = ''))} />
        </>
      ) : (
        <p className="text-xs text-ink-3">Local evidence storage is unavailable in this browser. Use the desktop app.</p>
      )}
    </div>
  );
}

export function History({ type, id }: { type: EntityType | 'performance_target'; id: number }) {
  const history = useQuery({ queryKey: ['history', type, id], queryFn: async () => listHistory(await getDb(), type, id) });
  return (
    <ol className="space-y-2.5">
      {(history.data ?? []).map((h) => (
        <li key={h.id} className="border-l-2 border-line pl-3">
          <p className="text-xs">
            <span className="font-medium">{h.summary ?? h.operation}</span> <span className="text-2xs text-ink-3">{h.createdAt.replace('T', ' ').slice(0, 16)}</span>
          </p>
          {h.changes.length ? (
            <ul className="mt-0.5 space-y-0.5 text-2xs text-ink-3">
              {h.changes.slice(0, 12).map((c, i) => (
                <li key={i}>
                  {c.field}: <span className="line-through">{String(c.from ?? '—').slice(0, 60)}</span> → <span className="text-ink-2">{String(c.to ?? '—').slice(0, 60)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
      {history.data?.length === 0 ? <p className="text-xs text-ink-3">No changes recorded yet.</p> : null}
    </ol>
  );
}
