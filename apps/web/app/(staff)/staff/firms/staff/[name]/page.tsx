'use client';

/** One member of staff: their open tasks (each opening its own page) and the clients they cover. */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useView } from '../../_lib/data';
import { ComingWithCrm, Crumbs, Gate, Page } from '../../_lib/ui';
import { TaskTable, byDue } from '../../_lib/task-table';
import { allTasks, go, isOpen, plural, safeDecode, taskLate } from '../../_lib/model';

export default function StaffMemberPage() {
  const view = useView();
  const { name: raw } = useParams<{ name: string }>();
  const name = safeDecode(raw).trim();
  return (
    <Gate kind="detail">{(data) => {
      const mine = allTasks(data.clients.filter((c) => view.firm === 'all' || c.firm === view.firm)).filter((t) => t.staff?.trim() === name);
      const open = mine.filter(isOpen).sort(byDue);
      const clients = [...new Map(open.map((t) => [t.clientKey, t.clientName])).entries()];
      const here = `person:${name}`;
      return (
        <Page title={name}>
          <Crumbs view={view} here={name} />
          <header>
            <h1 className="text-2xl font-bold text-gray-900">{name}</h1>
            {data.sources.tasks && <p className="text-sm text-gray-600 mt-1">{plural(open.length, 'open task')} · {plural(open.filter(taskLate).length, 'task')} past due · {plural(clients.length, 'client')}{!data.sources.hours && ' · hours come with timesheets'}</p>}
          </header>
          {!data.sources.tasks ? <ComingWithCrm what={`${name}'s tasks, clients and hours`} /> : (
            <>
              <section>
                <h2 className="text-lg font-bold text-gray-900 mb-2">Their tasks</h2>
                <TaskTable tasks={open} view={view} here={here} showStaff={false} />
              </section>
              {clients.length > 0 && (
                <section>
                  <h2 className="text-lg font-bold text-gray-900 mb-2">Clients they are working on</h2>
                  <ul className="flex flex-wrap gap-2">
                    {clients.map(([key, cn]) => (
                      <li key={key}><Link href={go(`client:${key}`, view, here)} className="inline-flex items-center min-h-[44px] px-3 rounded-xl border border-gray-200 bg-white text-sm text-[#1e3a8a] hover:border-[#1e3a8a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{cn}</Link></li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </Page>
      );
    }}</Gate>
  );
}
