export function safeRequest(r: { payload: unknown; [key: string]: unknown }) {
  const { payload, ...safe } = r;
  return { ...safe, proposed: ['PROJECT_UPDATE', 'PARAMETER_UPDATE', 'LEAVE_REQUEST', 'CLAIM_REQUEST', 'MEMBERSHIP_UPDATE',
    'SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE','PROJECT_CREATE','TASK_CREATE','TASK_UPDATE','RISK_CREATE','RISK_UPDATE','ISSUE_CREATE','ISSUE_UPDATE',
    'ACTION_CREATE','ACTION_UPDATE','DECISION_CREATE','TIMESHEET_CREATE','REPORT_PUBLISH'].includes(String(safe.kind)) ? payload : undefined };
}

