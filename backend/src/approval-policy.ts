const delivery=/^(PROJECT|TASK|SPRINT|RISK|ISSUE|ACTION|DECISION|TIMESHEET|REPORT)_/;
export function approvalSla(kind:string,createdAt:Date,status:string,settings:Map<string,unknown>,now:Date){
  if(status!=='PENDING')return {approvalDueAt:null,approvalOverdue:false};
  const key=kind==='LEAVE_REQUEST'?'leaveApprovalSlaDays':delivery.test(kind)?'deliveryApprovalSlaDays':null;
  if(!key)return {approvalDueAt:null,approvalOverdue:false};
  const raw=settings.get(key);
  const days=raw==null?(key==='leaveApprovalSlaDays'?3:3):Number(raw);
  if(!Number.isInteger(days)||days<1||days>366)return {approvalDueAt:null,approvalOverdue:false};
  const approvalDueAt=new Date(createdAt.getTime()+days*86400000);
  return {approvalDueAt:approvalDueAt.toISOString(),approvalOverdue:approvalDueAt<now};
}
