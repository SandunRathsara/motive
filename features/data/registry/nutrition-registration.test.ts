import { nutritionEraseParticipant, nutritionExportSection } from '@/features/nutrition';
import { eraseParticipants } from './erase-participants';
import { exportSections } from './export-sections';

test('Logged Day marks, reviews and the estimate are exported and erased by delete-all', () => {
  expect(exportSections).toContain(nutritionExportSection);
  expect(eraseParticipants).toContain(nutritionEraseParticipant);
});
