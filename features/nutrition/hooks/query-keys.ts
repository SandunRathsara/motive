export const nutritionKeys = {
  all: ['nutrition'] as const,
  status: ['nutrition', 'status'] as const,
  expenditure: ['nutrition', 'expenditure'] as const,
  day: (day: string) => ['nutrition', 'day', day] as const,
  mark: ['nutrition', 'mark'] as const,
};
