'use client';

/** Tasks, each opening its own page: a table on a computer, cards on a phone. Used by Open tasks, a client and a staff member. */

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { FirmDot, TaskStatus, useRowNav } from './ui';
import { days, dueTone, go, isOpen, left, taskRef, uk, type Task, type View } from './model';

export function TaskTable({ tasks, view, here, showStaff = true, showClient = true, empty = 'No open tasks.' }:
  { tasks: Task[]; view: View; here: string; showStaff?: boolean; showClient?: boolean; empty?: string }) {
  const row = useRowNav();
  if (!tasks.length) return <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-2xl px-4 py-6 text-center">{empty}</p>;
  const toTask = (t: Task) => go(`task:${taskRef(t)}`, view, here);
  const toClient = (t: Task) => go(`client:${t.clientKey}`, view, here);
  const toStaff = (s: string) => go(`person:${s}`, view, here);
  const due = (t: Task) => {
    const n = days(t.dueDate);
    return <span className={isOpen(t) ? dueTone(n, view.w) : 'text-gray-500'}>{uk(t.dueDate)}{isOpen(t) && n !== null && <span className="block font-normal text-gray-600">{left(n)}</span>}</span>;
  };
  return (
    <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-600"><tr>
            <th scope="col" className="text-left font-medium px-4 py-2">Task</th>
            {showClient && <th scope="col" className="text-left font-medium px-2 py-2">Client</th>}
            {showStaff && <th scope="col" className="text-left font-medium px-2 py-2">Staff</th>}
            <th scope="col" className="text-left font-medium px-2 py-2">Due</th>
            <th scope="col" className="text-left font-medium px-2 py-2">Status</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-100">
            {tasks.map((t) => (
              <tr key={taskRef(t)} {...row(toTask(t))}>
                <td className="px-4 py-2"><Link href={toTask(t)} prefetch={false} className="font-medium text-[#1e3a8a] hover:underline inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{t.title}<ChevronRight size={13} className="text-gray-400" aria-hidden /></Link></td>
                {showClient && <td className="px-2 py-2 text-xs"><Link href={toClient(t)} prefetch={false} className="hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{t.clientName}</Link> <FirmDot f={t.firm} /></td>}
                {showStaff && <td className="px-2 py-2 text-xs">{t.staff ? <Link href={toStaff(t.staff.trim())} prefetch={false} className="hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{t.staff}</Link> : <span className="text-gray-500">unassigned</span>}</td>}
                <td className="px-2 py-2 text-xs whitespace-nowrap">{due(t)}</td>
                <td className="px-2 py-2"><TaskStatus s={t.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden divide-y divide-gray-100">
        {tasks.map((t) => (
          <li key={taskRef(t)}>
            <Link href={toTask(t)} prefetch={false} className="block px-4 py-3 focus-visible:outline-none focus-visible:bg-blue-50">
              <div className="flex items-start justify-between gap-2"><p className="font-medium text-[#1e3a8a]">{t.title}</p><TaskStatus s={t.status} /></div>
              <p className="text-xs text-gray-600 mt-0.5">{[showClient && t.clientName, showStaff && (t.staff ?? 'unassigned')].filter(Boolean).join(' · ')}</p>
              <p className="text-xs mt-0.5">{due(t)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Soonest due first; tasks without a date last. */
export const byDue = (a: Task, b: Task) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
