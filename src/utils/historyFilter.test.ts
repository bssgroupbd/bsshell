import test from 'node:test';
import assert from 'node:assert/strict';
import type { RequestRecord } from '../types';
import { computeHistoryMethodCounts, filterRequestHistory } from './historyFilter';

const sampleHistory: RequestRecord[] = [
  {
    id: '1',
    projectId: 'proj_a',
    method: 'GET',
    url: 'https://api.example.com/health',
    status: 200,
    mode: 'SIM',
    latencyMs: 90,
    ts: '2026-12-27T10:00:00Z',
    headers: {},
    payload: null,
    response: 'ok',
  },
  {
    id: '2',
    projectId: 'proj_a',
    method: 'POST',
    url: 'https://api.example.com/webhook',
    status: 201,
    mode: 'LIVE',
    latencyMs: 140,
    ts: '2026-12-27T10:01:00Z',
    headers: {},
    payload: '{}',
    response: 'created',
  },
  {
    id: '3',
    projectId: 'proj_b',
    method: 'PUT',
    url: 'https://api.example.com/items/42',
    status: 200,
    mode: 'SIM',
    latencyMs: 110,
    ts: '2026-12-27T10:02:00Z',
    headers: {},
    payload: '{"name":"x"}',
    response: 'updated',
  },
  {
    id: '4',
    projectId: 'proj_b',
    method: 'DELETE',
    url: 'https://api.example.com/items/42',
    status: 404,
    mode: 'LIVE',
    latencyMs: 180,
    ts: '2026-12-27T10:03:00Z',
    headers: {},
    payload: null,
    response: 'not found',
  },
  {
    id: '5',
    projectId: 'proj_a',
    method: 'OPTIONS',
    url: 'https://api.example.com/webhook',
    status: 204,
    mode: 'SIM',
    latencyMs: 40,
    ts: '2026-12-27T10:04:00Z',
    headers: {},
    payload: null,
    response: '',
  },
];

test('computeHistoryMethodCounts tallies GET, POST, PUT, DELETE after base filters', () => {
  const allCounts = computeHistoryMethodCounts(sampleHistory, {
    projectFilter: 'all',
    statusFilter: 'all',
    searchQuery: '',
  });
  assert.deepEqual(allCounts, { ALL: 5, GET: 1, POST: 1, PUT: 1, DELETE: 1 });

  const projACounts = computeHistoryMethodCounts(sampleHistory, {
    projectFilter: 'proj_a',
    statusFilter: 'all',
    searchQuery: '',
  });
  assert.deepEqual(projACounts, { ALL: 3, GET: 1, POST: 1, PUT: 0, DELETE: 0 });

  const errCounts = computeHistoryMethodCounts(sampleHistory, {
    projectFilter: 'all',
    statusFilter: 'err',
    searchQuery: '',
  });
  assert.deepEqual(errCounts, { ALL: 1, GET: 0, POST: 0, PUT: 0, DELETE: 1 });
});

test('filterRequestHistory narrows results by HTTP method case-insensitively with combined filters', () => {
  const lowerCaseRecord: RequestRecord = { ...sampleHistory[2], id: '6', method: 'put' };
  const rows = [...sampleHistory, lowerCaseRecord];

  assert.equal(
    filterRequestHistory(rows, { projectFilter: 'all', statusFilter: 'all', methodFilter: 'ALL', searchQuery: '' }).length,
    6,
  );
  assert.equal(
    filterRequestHistory(rows, { projectFilter: 'all', statusFilter: 'all', methodFilter: 'GET', searchQuery: '' }).length,
    1,
  );
  assert.equal(
    filterRequestHistory(rows, { projectFilter: 'all', statusFilter: 'all', methodFilter: 'POST', searchQuery: '' }).length,
    1,
  );
  assert.equal(
    filterRequestHistory(rows, { projectFilter: 'all', statusFilter: 'all', methodFilter: 'PUT', searchQuery: '' }).length,
    2,
  );
  assert.equal(
    filterRequestHistory(rows, { projectFilter: 'all', statusFilter: 'all', methodFilter: 'DELETE', searchQuery: '' }).length,
    1,
  );
  assert.equal(
    filterRequestHistory(rows, { projectFilter: 'proj_b', statusFilter: 'err', methodFilter: 'DELETE', searchQuery: '42' }).length,
    1,
  );
  assert.equal(
    filterRequestHistory(rows, { projectFilter: 'proj_a', statusFilter: 'all', methodFilter: 'DELETE', searchQuery: '' }).length,
    0,
  );
});
