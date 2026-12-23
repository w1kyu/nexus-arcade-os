// @ts-check
// Saves tasks for the window, the widget, the terminal and the commands of other apps.
import { joinPath } from '../../ui/paths.js';

/** @typedef {import('./model.js').TaskItem} TaskItem */
/** @typedef {import('./model.js').TaskProject} TaskProject */

/**
 * Shared snapshot file in VFS so Calendar (task overlay) and Focus (task picker/time logging)
 * can read tasks even when the Tasks window isn't open.
 * @param {import('../../kernel/types').VFS} fs
 * @param {TaskItem[]} tasks
 * @param {TaskProject[]} projects
 */
export async function writeSharedTasksSnapshot(fs, tasks, projects) {
  await fs.writeFile(
    joinPath(String(fs.home), '.config/tasks-snapshot.json'),
    JSON.stringify({
      updatedAt: Date.now(),
      projects: projects.map((p) => ({ id: p.id, name: p.name, color: p.color })),
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        projectId: t.projectId,
        dueDate: t.dueDate,
        dueTime: t.dueTime,
        priority: t.priority,
        completed: t.completed,
        trackedMinutes: t.trackedMinutes ?? 0,
      })),
    }),
    { createParents: true },
  );
}

/**
 * Schedules or cancels the OS reminder job for `task`.
 * @param {import('../../kernel/types').HeadlessContext} ctx
 * @param {TaskItem} task
 */
export async function syncTaskReminder(ctx, task) {
  if (task.schedulerJobId) {
    await ctx.scheduler.cancel(task.schedulerJobId).catch(() => {});
    task.schedulerJobId = null;
  }
  if (task.completed || !task.dueDate || task.reminderMinutesBefore === null) return;
  const timeStr = task.dueTime || '09:00';
  const dueTs = new Date(`${task.dueDate}T${timeStr}:00`).getTime();
  const fireAt = dueTs - task.reminderMinutesBefore * 60_000;
  if (fireAt > Date.now()) {
    try {
      task.schedulerJobId = await ctx.scheduler.schedule({
        title: task.title,
        body: `${task.dueDate} ${timeStr}`,
        kind: 'task',
        at: fireAt,
        command: 'shell.launchApp',
        args: { appId: 'nexus.tasks', args: { selectTaskId: task.id } },
      });
    } catch {
      // Ignore if time already passed.
    }
  }
}

/**
 * Saves a task with its reminder and the shared snapshot, also while the Tasks window is closed.
 * @param {import('../../kernel/types').HeadlessContext} ctx
 * @param {TaskItem} item
 */
export async function putTask(ctx, item) {
  const tasksCol = /** @type {import('../../kernel/types').Collection<TaskItem>} */ (ctx.storage.collection('tasks'));
  const projectsCol = /** @type {import('../../kernel/types').Collection<TaskProject>} */ (
    ctx.storage.collection('projects')
  );
  await syncTaskReminder(ctx, item);
  await tasksCol.put(item);
  await writeSharedTasksSnapshot(ctx.fs, await tasksCol.all(), await projectsCol.all());
  ctx.events.emit('tasks:changed', {});
}
