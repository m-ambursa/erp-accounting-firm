'use client';
import { Empty } from '@/components/app/bits';
import { Button } from '@/components/ui/button';

export default function PageError({ reset }: { reset: () => void }) {
  return <div className="card"><Empty title="This page hit a problem" body="Your work on the server is safe. Try again, or go back and retry." action={<Button onClick={reset}>Try again</Button>} /></div>;
}
