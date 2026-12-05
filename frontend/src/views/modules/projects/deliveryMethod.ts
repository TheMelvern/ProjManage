export const deliveryMethods = [
  { value: 'KANBAN', label: 'Agile' },
  { value: 'WATERFALL', label: 'Waterfall' },
  { value: 'HYBRID', label: 'Hybrid' },
] as const;

export function deliveryMethodLabel(method: unknown) {
  return method === 'HYBRID' ? 'Hybrid' : method === 'WATERFALL' ? 'Waterfall' : 'Agile';
}

export function deliveryScheduleView(method: unknown) {
  return method === 'WATERFALL' || method === 'HYBRID' ? 'Gantt' : 'Sprints';
}

export const planningApproaches = [
  {value:'SPRINT',label:'Sprint-based',subtitle:'Scrum-style planning',description:'Organize work into timeboxed delivery cycles.',icon:'calendar_month',features:['Sprints','Story points','Backlog'],view:'backlog'},
  {value:'EPIC',label:'Epic-based',subtitle:'Scope-driven planning',description:'Organize work around business objectives and major deliverables.',icon:'folder_open',features:['Epics','User stories','Timeline'],view:'epics'},
  {value:'FLOW',label:'Continuous flow',subtitle:'Kanban-style planning',description:'Prioritize and deliver work continuously without fixed sprint cycles.',icon:'delivery',features:['Board','Work queue','Priorities'],view:'board'},
  {value:'FLEXIBLE',label:'Flexible',subtitle:'Custom planning',description:'Combine planning approaches to suit your project needs.',icon:'dashboard',features:['Optional epics','Optional sprints','Backlog'],view:'queue'},
] as const;
export type PlanningApproach = typeof planningApproaches[number]['value'];
export function isPlanningApproach(value:unknown): value is PlanningApproach {
  return planningApproaches.some(option=>option.value===value);
}
export function normalizePlanningApproach(value:unknown):PlanningApproach {
  return isPlanningApproach(value) ? value : 'SPRINT';
}
export function planningApproachLabel(value:unknown) {
  return planningApproaches.find(option=>option.value===normalizePlanningApproach(value))!.label;
}
export function planningDefaultView(value:unknown) {
  return planningApproaches.find(option=>option.value===normalizePlanningApproach(value))!.view;
}
