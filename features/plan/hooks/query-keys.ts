export const planKeys = {
  all: ['plan'] as const, current: ['plan', 'current'] as const, versions: ['plan', 'versions'] as const,
  startingEstimate: ['plan', 'startingEstimate'] as const,
  pendingChange: ['plan', 'changes', 'pending'] as const,
  change: (number: number | null) => ['plan', 'changes', number] as const,
  screen: ['plan', 'screen'] as const,
  resolveChange: ['plan', 'resolveChange'] as const,
  editKcalTarget: ['plan', 'editKcalTarget'] as const,
  editGoal: ['plan', 'editGoal'] as const,
  editProteinFloor: ['plan', 'editProteinFloor'] as const,
};
