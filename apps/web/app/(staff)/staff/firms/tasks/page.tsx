'use client';

/** Every open task across the chosen firm, soonest due first. */

import { useView } from '../_lib/data';
import { ComingWithCrm, Crumbs, Gate, Page } from '../_lib/ui';
import { TaskTable, byDue } from '../_lib/task-table';
import { allTasks, firmInfo, isOpen, plural, taskLate } from '../_lib/model';

export default function OpenTasksPage() {
  const view = useView();
  return (
    <Gate kind="detail">{(data) => {
      const tasks = allTasks(data.clients.filter((c) => view.firm === 'all' || c.firm === view.firm)).filter(isOpen).sort(byDue);
      return (
        <Page title="Open tasks">
          <Crumbs view={view} here="Open tasks" />
          <header>
            <h1 className="text-2xl font-bold text-gray-900">Open tasks {data.sources.tasks && <span className="text-gray-600 font-normal">({tasks.length.toLocaleString('en-GB')})</span>}</h1>
            <p className="text-sm text-gray-600 mt-1">{view.firm === 'all' ? 'All firms' : firmInfo(view.firm).label}{data.sources.tasks && ` · ${plural(tasks.filter(taskLate).length, 'task')} past due`}. Press a task to open it.</p>
          </header>
          {data.sources.tasks ? <TaskTable tasks={tasks} view={view} here="tasks" /> : <ComingWithCrm what="Every open task, who has it and when it is due" />}
        </Page>
      );
    }}</Gate>
  );
}
