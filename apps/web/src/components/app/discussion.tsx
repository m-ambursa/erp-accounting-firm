'use client';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { person, stamp } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Comment, DirectoryUser } from '@/lib/types';
import { Load } from './bits';
import { Combo } from './form';
import { Face } from './shell';

/** Comments with mentions. Only people picked from the list are notified, and only if they can open the record. */
export function Discussion({ path }: { path: string }) {
  const r = useGet<Comment[]>(path); const people = useGet<DirectoryUser[]>('/users/directory');
  const [body, setBody] = useState(''); const [mentions, setMentions] = useState<string[]>([]);
  const send = useSend('Comment added');
  const nameOf = (id: string) => people.data?.find((p) => p.id === id)?.name ?? '';
  const post = () => send.mutate({ path, body: { body, mentions } }, { onSuccess: () => { setBody(''); setMentions([]); } });
  return (
    <div className="space-y-5">
      <Load of={r} rows={2}>{(list) => !list.length ? <p className="py-4 text-center text-sm text-muted-foreground">No comments yet.</p> : (
        <ul className="space-y-4">{list.map((c) => <li key={c.id} className="flex gap-3"><Face name={person(c.user)} className="size-8" /><div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-strip px-4 py-3"><p className="text-xs text-muted-foreground"><b className="font-medium text-foreground">{person(c.user)}</b> · {stamp(c.createdAt)}</p><p className="mt-1 text-sm break-words whitespace-pre-wrap">{c.body}</p></div></li>)}</ul>)}</Load>
      <form className="space-y-3 border-t pt-4" onSubmit={(e) => { e.preventDefault(); if (body.trim()) post(); }}>
        <Label htmlFor="comment">Add a comment</Label>
        <Textarea id="comment" rows={3} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          <Combo className="w-full sm:w-56" ariaLabel="Mention someone" placeholder="Mention someone" value="" onChange={(v) => { if (v) setMentions((m) => [...new Set([...m, v])]); }} source="users" />
          {mentions.map((m) => <button type="button" key={m} onClick={() => setMentions(mentions.filter((x) => x !== m))} aria-label={`Remove mention of ${nameOf(m)}`} className="rounded-full bg-secondary px-3 py-1.5 text-xs">@{nameOf(m)} ×</button>)}
          <Button type="submit" className="ml-auto" disabled={!body.trim() || send.isPending}>{send.isPending && <Loader2 className="animate-spin" />}Comment</Button>
        </div>
      </form>
    </div>
  );
}
