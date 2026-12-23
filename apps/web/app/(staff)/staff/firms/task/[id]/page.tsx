'use client';

/** One task: what it is, for whom, who has it, when it is due, and its notes. */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useView } from '../../_lib/data';
import { ComingWithCrm, Crumbs, Gate, Page, Row, TaskStatus } from '../../_lib/ui';
import { days, dueTone, findTask, firmInfo, go, isOpen, left, safeDecode, taskRef, uk, type Data, type View } from '../../_lib/model';

export default function TaskPage() {
  const view = useView();
  const { id } = useParams<{ id: string }>();
  return <Gate kind="detail">{(data) => <TaskDetail data={data} view={view} id={safeDecode(id)} />}</Gate>;
}

function TaskDetail({ data, view, id }: { data: Data; view: View; id: string }) {
  const t = findTask(data.clients, id);
  if (!t) {
    return (
      <Page title="Task">
        <Crumbs view={view} here="Task" />
        <h1 className="text-xl font-bold text-gray-900">Task</h1>
        {data.sources.tasks
          ? <p className="text-sm text-gray-600">This task is no longer in the CRM. It may have been closed or deleted.</p>
          : <ComingWithCrm what="Task details, notes and hours" />}
      </Page>
    );
  }
  const here = `task:${taskRef(t)}`;
  const n = days(t.dueDate);
  const link = 'font-semibold text-[#1e3a8a] hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]';
  return (
    <Page title={`${t.title} · ${t.clientName}`}>
      <Crumbs view={view} here={t.title} />
      <div className="flex flex-wrap gap-4 items-start">
        <section className="flex-[999_1_520px] min-w-0 bg-white border border-gray-200 rounded-2xl shadow-sm p-5">
          <TaskStatus s={t.status} />
          <h1 className="text-2xl font-bold text-gray-900 mt-2">{t.title}</h1>
          <p className="text-sm text-gray-600 mt-1">For <Link href={go(`client:${t.clientKey}`, view, here)} className={link}>{t.clientName}</Link></p>
          <h2 className="text-sm font-bold text-gray-900 mt-5 mb-1">Notes</h2>
          {t.notes
            ? <p className="text-sm text-gray-800 whitespace-pre-line border-t border-gray-100 pt-2">{t.notes}</p>
            : <p className="text-sm text-gray-600">No notes on this task.</p>}
        </section>
        <aside className="flex-[1_1_260px] bg-white border border-gray-200 rounded-2xl shadow-sm p-5">
          <Row l="Assigned to">{t.staff ? <Link href={go(`person:${t.staff.trim()}`, view, here)} className={link}>{t.staff}</Link> : <span className="text-gray-600">unassigned</span>}</Row>
          <Row l="Due"><span className={isOpen(t) ? dueTone(n, view.w) : ''}>{uk(t.dueDate)}</span>{isOpen(t) && n !== null && <span className="block text-xs text-gray-600">{left(n)}</span>}</Row>
          <Row l="Firm">{firmInfo(t.firm).label}</Row>
          {t.updatedAt && <Row l="Last updated">{uk(t.updatedAt)}</Row>}
        </aside>
      </div>
    </Page>
  );
}
