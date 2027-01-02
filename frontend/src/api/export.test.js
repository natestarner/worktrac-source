import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { downloadPersonCsv } from './export';
import { saveFile } from '../lib/native';

vi.mock('./client', () => ({ apiClient: { getRaw: vi.fn() } }));
vi.mock('../lib/native', () => ({ saveFile: vi.fn() }));
afterEach(() => vi.useRealTimers());

it('names the file by the day it is here, not the server’s', async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 21, 0), toFake: ['Date'] });
  apiClient.getRaw.mockResolvedValue({ blob: async () => 'csv', headers: new Headers({ 'content-disposition': 'attachment; filename="sam-2026-12-31.csv"' }) });
  await downloadPersonCsv(1);
  expect(saveFile).toHaveBeenCalledWith('csv', 'sam-2026-12-30.csv');
});
