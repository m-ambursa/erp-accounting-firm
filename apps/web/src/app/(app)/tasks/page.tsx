'use client';
import { PageHeader } from '@/components/app/bits';
import { NewTask, TasksTable } from '@/components/app/tasks';

export default function Tasks() {
  return <><PageHeader title="Tasks" description="Work assigned across your engagements." actions={<NewTask />} /><div className="card p-5 md:p-6"><TasksTable /></div></>;
}
