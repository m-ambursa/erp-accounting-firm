'use client';
import { E } from '@ap/shared';
import { useState } from 'react';
import { Alert, Empty, Failed, Figure, Figures, Load, Loading, PageHeader, Panel, Pill } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { opts, Pick } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { date, person, time, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { AttendanceRow } from '@/lib/types';

function MyDay() {
  const r = useGet<{ clockIn: string | null; clockOut: string | null } | null>('/employees/attendance/me'); const send = useSend('Recorded'); const a = r.data;
  if (r.error) return r.error instanceof ApiError && r.error.code === 'NO_STAFF_RECORD' ? <Alert tone="info" className="mb-5">{r.error.message}</Alert> : <Failed error={r.error} retry={() => void r.refetch()} />;
  return <Panel className="mb-5" title="My day" description={date(today())}>{r.isPending ? <Loading rows={1} /> : <div className="flex flex-wrap items-center gap-x-10 gap-y-4"><div><p className="text-xs text-muted-foreground">In</p><p className="text-lg font-semibold">{a?.clockIn ? time(a.clockIn) : '–'}</p></div><div><p className="text-xs text-muted-foreground">Out</p><p className="text-lg font-semibold">{a?.clockOut ? time(a.clockOut) : '–'}</p></div>{a?.clockOut ? <Pill tone="good" text="Day complete" /> : <Button disabled={send.isPending} onClick={() => send.mutate({ path: '/employees/attendance/clock' })}>{a?.clockIn ? 'Clock out' : 'Clock in'}</Button>}</div>}</Panel>;
}
function Register() {
  const { can } = useUser(); const [day, setDay] = useState(today()); const r = useGet<AttendanceRow[]>(day ? '/employees/attendance' : null, { date: day }); const send = useSend('Attendance saved'); const edit = can('hr.write');
  return (
    <Load of={r} card rows={8}>{(rows) => { const n = (...s: string[]) => rows.filter((x) => x.record && s.includes(x.record.status)).length; return <>
      <Figures><Figure label="In the office" value={n('PRESENT', 'LATE')} /><Figure label="Remote" value={n('REMOTE')} /><Figure label="On leave" value={rows.filter((x) => x.onLeave).length} /><Figure label="Not recorded" value={rows.filter((x) => !x.record && !x.onLeave).length} /></Figures>
      <Panel title="Register" actions={<Input type="date" aria-label="Date" max={today()} className="w-auto" value={day} onChange={(e) => setDay(e.target.value)} />}>{!rows.length ? <Empty title="No staff" /> : <MiniTable caption={`Attendance on ${date(day)}`} rows={rows} keyOf={(x) => x.id} columns={[{ key: 'n', label: 'Person', cell: (x) => person(x) }, { key: 'd', label: 'Department', cell: (x) => x.department?.name ?? '—' }, { key: 'i', label: 'In', cell: (x) => (x.record?.clockIn ? time(x.record.clockIn) : '–') }, { key: 'o', label: 'Out', cell: (x) => (x.record?.clockOut ? time(x.record.clockOut) : '–') },
        { key: 's', label: 'Status', cell: (x) => (x.onLeave && !x.record ? <Pill tone="info" text={`${x.onLeave} leave`} /> : edit ? <Pick ariaLabel={`Attendance of ${person(x)}`} className="w-36" value={x.record?.status ?? ''} placeholder="Not recorded" options={opts(E.attendanceStatus)} onChange={(status) => send.mutate({ method: 'PUT', path: '/employees/attendance', body: { employeeId: x.id, date: day, status } })} /> : x.record ? <Pill value={x.record.status} /> : 'Not recorded') }]} />}</Panel></>; }}</Load>
  );
}
export default function Attendance() { const { can } = useUser(); return <><PageHeader title="Attendance" description="Clock in when you start and out when you finish." /><MyDay />{can('hr.read') && <Register />}</>; }
