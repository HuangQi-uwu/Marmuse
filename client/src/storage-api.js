import { READER_ROUTES } from './contract.js';
import { panelRequest } from './http.js';
import { clearSubjectReadingMemory } from './position-storage.js';
import { forgetAskSessionsForCourse } from './ask-session.js';

const STORAGE_ENDPOINT = READER_ROUTES.storage.path;
const WORKSPACE_ENDPOINT = READER_ROUTES.workspace.path;
export async function storageRequest(query = '', body = null, signal = undefined) {
  const url = STORAGE_ENDPOINT + (query ? '?' + query : '');
  return panelRequest(url, body, signal, '无法读取工作区存储信息。');
}

export async function workspaceRequest(body = null, signal = undefined) {
  return panelRequest(WORKSPACE_ENDPOINT, body, signal, '无法读取书库信息。', true);
}

export async function deleteCourseAndForget(workspace, course, confirmName) {
  const result = await storageRequest('', {
    workspace, action: 'delete-course', subject: course.slug,
    scope: course.archived ? 'archive' : 'active', confirmName,
  });
  clearSubjectReadingMemory(workspace, course.slug);
  forgetAskSessionsForCourse(workspace, course.slug);
  return result;
}
