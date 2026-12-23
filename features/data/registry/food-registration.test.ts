import { foodEraseParticipant, foodExportSection } from '@/features/food';
import { eraseParticipants } from './erase-participants';
import { exportSections } from './export-sections';

test('food is exported and its participant is erased by delete-all', () => {
  expect(exportSections).toContain(foodExportSection);
  expect(eraseParticipants).toContain(foodEraseParticipant);
});
