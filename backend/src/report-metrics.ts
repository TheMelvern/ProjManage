const severityLevels=['LOW','MEDIUM','HIGH','CRITICAL'] as const;
type Severity=typeof severityLevels[number];
export function riskThreshold(value:unknown):Severity{
  return severityLevels.includes(value as Severity)?value as Severity:'HIGH';
}
export function escalatedRiskCount(risks:readonly {status:string;severity:string}[],threshold:Severity){
  const levels=severityLevels.slice(severityLevels.indexOf(threshold));
  return risks.filter(risk=>risk.status!=='CLOSED'&&levels.includes(risk.severity as Severity)).length;
}
