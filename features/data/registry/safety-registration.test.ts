import { safetyEraseParticipant, safetyExportSection } from '@/features/safety';
import { eraseParticipants } from './erase-participants';
import { exportSections } from './export-sections';

test('escalations and episodes are exported and erased by delete-all', () => {
  expect(exportSections).toContain(safetyExportSection);
  expect(eraseParticipants).toContain(safetyEraseParticipant);
});
