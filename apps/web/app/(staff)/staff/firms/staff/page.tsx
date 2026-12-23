'use client';

/** Who is working on what: one row per person with open tasks (cards on a phone). */

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useView } from '../_lib/data';
import { ComingWithCrm, Crumbs, Gate, Page, useRowNav } from '../_lib/ui';
import { allTasks, firmInfo, go, plural, staffFrom } from '../_lib/model';

export default function StaffPage() {
  const view = useView();
  const row = useRowNav();
  return (
    <Gate kind="detail">{(data) => {
      const staff = staffFrom(allTasks(data.clients.filter((c) => view.firm === 'all' || c.firm === view.firm)));
      const to = (name: string) => go(`person:${name}`, view, 'staff');
      return (
        <Page title="Staff working">
          <Crumbs view={view} here="Staff" />
          <header>
            <h1 className="text-2xl font-bold text-gray-900">Staff working {data.sources.tasks && <span className="text-gray-600 font-normal">({staff.length})</span>}</h1>
            <p className="text-sm text-gray-600 mt-1">{view.firm === 'all' ? 'All firms' : firmInfo(view.firm).label}. Press a person to see their tasks and clients.</p>
          </header>
          {!data.sources.tasks ? <ComingWithCrm what="Each member of staff, their open tasks, overdue work and hours" /> : (
            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-600"><tr>
                    <th scope="col" className="text-left font-medium px-4 py-2">Name</th>
                    <th scope="col" className="text-right font-medium px-2 py-2">Open tasks</th>
                    <th scope="col" className="text-right font-medium px-2 py-2">Past due</th>
                    <th scope="col" className="text-right font-medium px-2 py-2">Clients</th>
                    <th scope="col" className="text-right font-medium px-4 py-2">Hours this week</th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {staff.map((s) => (
                      <tr key={s.name} {...row(to(s.name))}>
                        <td className="px-4 py-2"><Link href={to(s.name)} prefetch={false} className="font-medium text-[#1e3a8a] hover:underline inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{s.name}<ChevronRight size={13} className="text-gray-400" aria-hidden /></Link></td>
                        <td className="px-2 py-2 text-right tabular-nums">{s.open.length}</td>
                        <td className={`px-2 py-2 text-right tabular-nums ${s.late ? 'text-red-700 font-semibold' : 'text-gray-600'}`}>{s.late}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{s.clients}</td>
                        <td className="px-4 py-2 text-right text-xs text-gray-600">{data.sources.hours ? '—' : 'with timesheets'}</td>
                      </tr>
                    ))}
                    {!staff.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-gray-600">No one has open tasks right now.</td></tr>}
                  </tbody>
                </table>
              </div>
              <ul className="md:hidden divide-y divide-gray-100">
                {staff.map((s) => (
                  <li key={s.name}>
                    <Link href={to(s.name)} prefetch={false} className="block px-4 py-3 focus-visible:outline-none focus-visible:bg-blue-50">
                      <p className="font-medium text-[#1e3a8a]">{s.name}</p>
                      <p className="text-xs text-gray-600">{plural(s.open.length, 'open task')} · <span className={s.late ? 'text-red-700 font-semibold' : ''}>{s.late} past due</span> · {plural(s.clients, 'client')}</p>
                    </Link>
                  </li>
                ))}
                {!staff.length && <li className="px-4 py-8 text-center text-sm text-gray-600">No one has open tasks right now.</li>}
              </ul>
            </div>
          )}
        </Page>
      );
    }}</Gate>
  );
}
