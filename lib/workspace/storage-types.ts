import type { SubjectCover } from '../core/cover.ts';

export type StorageScope = 'active' | 'archive';
export type CleanTarget = 'completed-stages' | 'revisions' | 'unused-images' | 'sources' | 'retired';
export type FileGroup = 'ref' | 'assets' | 'lessons' | 'records' | 'cache';

export interface ArchivedSubjectSummary {
  slug: string;
  name: string;
  status: string;
  archivedAt: string;
  lessonsTotal: number;
  lessonsDone: number;
  totalBytes: number;
  cover?: SubjectCover;
}

export interface StorageBreakdown {
  ref: number;
  lesson: number;
  record: number;
  cache: number;
  total: number;
  cleanable: number;
}

export interface StorageCourseSummary extends StorageBreakdown {
  slug: string;
  name: string;
  status: string;
  cover?: SubjectCover;
  archived: boolean;
  archivedAt: string;
  busy: boolean;
  unreadable?: boolean;
  planning: boolean;
  updatedAt: string;
  lessonsTotal: number;
  lessonsDone: number;
  refCount: number;
}

export interface StorageBucket {
  id: CleanTarget;
  label: string;
  desc: string;
  bytes: number;
  count: number;
}

export interface StorageSharedFile {
  path: string;
  name: string;
  label: string;
  size: number;
  mtime: string;
}

export interface StorageOverview {
  workspace: string;
  totals: StorageBreakdown;
  activeCount: number;
  archivedCount: number;
  buckets: StorageBucket[];
  active: StorageCourseSummary[];
  archived: StorageCourseSummary[];
  shared: StorageSharedFile[];
}

export interface StorageFileItem {
  path: string;
  name: string;
  group: FileGroup;
  size: number;
  mtime: string;
  deletable: boolean;
  source?: 'learner' | 'agent' | 'source';
  note?: string;
  refBy?: string;
  unused?: boolean;
  locked?: boolean;
  cleanTarget?: CleanTarget;
}

export interface StorageCourseDetail {
  workspace: string;
  course: StorageCourseSummary;
  files: StorageFileItem[];
}
