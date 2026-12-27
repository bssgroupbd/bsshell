import type { RequestRecord } from '../types';

export const HISTORY_HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE'] as const;
export type HistoryMethodFilter = 'ALL' | (typeof HISTORY_HTTP_METHODS)[number];

export interface HistoryFilterOptions {
  projectFilter: string;
  statusFilter: string;
  methodFilter: HistoryMethodFilter;
  searchQuery: string;
}

export interface HistoryMethodCounts {
  ALL: number;
  GET: number;
  POST: number;
  PUT: number;
  DELETE: number;
}

function matchesBaseFilters(
  r: RequestRecord,
  options: Omit<HistoryFilterOptions, 'methodFilter'>,
): boolean {
  if (options.projectFilter !== 'all' && r.projectId !== options.projectFilter) return false;
  if (options.statusFilter === '2xx' && !(r.status >= 200 && r.status < 300)) return false;
  if (options.statusFilter === 'err' && r.status >= 200 && r.status < 300) return false;
  if (options.statusFilter === 'sim' && r.mode !== 'SIM') return false;
  const q = options.searchQuery.trim().toLowerCase();
  if (
    q &&
    !(
      r.url.toLowerCase().includes(q) ||
      String(r.status).includes(q) ||
      r.method.toLowerCase().includes(q)
    )
  ) {
    return false;
  }
  return true;
}

export function computeHistoryMethodCounts(
  history: RequestRecord[],
  options: Omit<HistoryFilterOptions, 'methodFilter'>,
): HistoryMethodCounts {
  const counts: HistoryMethodCounts = { ALL: 0, GET: 0, POST: 0, PUT: 0, DELETE: 0 };
  for (const r of history) {
    if (!matchesBaseFilters(r, options)) continue;
    counts.ALL += 1;
    const upper = r.method.toUpperCase();
    if (upper === 'GET' || upper === 'POST' || upper === 'PUT' || upper === 'DELETE') {
      counts[upper] += 1;
    }
  }
  return counts;
}

export function filterRequestHistory(
  history: RequestRecord[],
  options: HistoryFilterOptions,
): RequestRecord[] {
  return history.filter(r => {
    if (!matchesBaseFilters(r, options)) return false;
    if (options.methodFilter !== 'ALL' && r.method.toUpperCase() !== options.methodFilter) {
      return false;
    }
    return true;
  });
}
