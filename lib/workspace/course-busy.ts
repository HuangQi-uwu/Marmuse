import path from 'node:path';
import { running, readGenerations, ticketPhase } from './course-generation.ts';
import { pendingPublication, revisionWork } from './revisions.ts';
import { supplementalLessons, supplementRequests } from './supplements.ts';

// 归档和回档会移动整棵目录，独立补课的修订锁也属于这门课程。
export function isSubjectBusy(dir: string): boolean {
  if (running.has(dir) || revisionWork.has(dir)) return true;
  try {
    if (pendingPublication(dir)) return true;
    const slug = path.basename(dir);
    if (readGenerations(dir).some(job => ticketPhase(dir, slug, job) === 'copying')) return true;
    if (supplementRequests(dir, false).some(({ job }) => job.phase === 'writing')) return true;
    return supplementalLessons(dir).some(id => {
      const lesson = path.join(dir, 'supplements', id);
      return revisionWork.has(lesson) || pendingPublication(lesson);
    });
  } catch {
    return true;
  }
}
