import { apiClient } from './client';
import { saveFile } from '../lib/native';
import { toLocalDateStr } from '../utils/datetime';

// Server-generated CSV (see backend export/CsvExportService.java) -- fetched as a blob
// and handed to saveFile (a browser download on the web, the share sheet in the app), since the
// endpoint requires an Authorization header a plain <a href> couldn't attach.
export async function downloadPersonCsv(personId) {
  await downloadBlob(`/api/people/${personId}/export.csv`, 'workout-data.csv');
}

// Every person on the account, each as their own CSV, zipped server-side -- lets
// someone export the whole household in one action instead of switching people and
// exporting each one individually.
export async function downloadAllPeopleZip() {
  await downloadBlob('/api/export/all.zip', 'workout-data-all-people.zip');
}

export const downloadCsv = downloadBlob;

async function downloadBlob(path, fallbackFilename) {
  const response = await apiClient.getRaw(path);
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/);
  // The server names it by its own day, which is tomorrow's on an American evening.
  const filename = match ? match[1].replace(/\d{4}-\d{2}-\d{2}(?=\.\w+$)/, toLocalDateStr(new Date().toISOString())) : fallbackFilename;
  await saveFile(blob, filename);
}
