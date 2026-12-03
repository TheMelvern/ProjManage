export const deliveryMethods = [
  { value: 'KANBAN', label: 'Agile' },
  { value: 'WATERFALL', label: 'Waterfall' },
] as const;

export function deliveryMethodLabel(method: unknown) {
  return method === 'WATERFALL' ? 'Waterfall' : 'Agile';
}

export function deliveryScheduleView(method: unknown) {
  return method === 'WATERFALL' ? 'Gantt' : 'Sprints';
}
