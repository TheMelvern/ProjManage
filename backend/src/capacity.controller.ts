import { BadRequestException, Controller, ForbiddenException, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard,AuthenticatedRequest } from './auth.guard';
import { requireReadAccess } from './read-access';
import { PrismaService } from './prisma.service';
import { parseHolidays } from './workflow-modules.controller';
import { ProjectsService } from './projects.service';

const DAY=86400000;
const key=(date:Date)=>date.toISOString().slice(0,10);
const round=(n:number)=>Math.round(n*100)/100;
function validDay(value:unknown):value is string {
  return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&key(new Date(value))===value;
}
function weekdays(from:string,to:string,holidays:Set<string>){
  if(!validDay(from)||!validDay(to)||from>to)return 0;
  const start=Date.parse(from),end=Date.parse(to),days=Math.floor((end-start)/DAY)+1;
  let count=Math.floor(days/7)*5;
  for(let offset=0;offset<days%7;offset++){const day=new Date(start+offset*DAY).getUTCDay();if(day!==0&&day!==6)count++;}
  for(const date of holidays){const day=new Date(date).getUTCDay();if(date>=from&&date<=to&&day!==0&&day!==6)count--;}
  return Math.max(0,count);
}
function overlap(a:string,b:string,c:string,d:string,holidays:Set<string>){
  return weekdays(a>c?a:c,b<d?b:d,holidays);
}

@Controller('projects/:projectId/capacity')
@UseGuards(AuthGuard)
export class CapacityController {
  constructor(private readonly prisma:PrismaService,private readonly projects:ProjectsService){}
  @Get()
  async capacity(@Req() req:AuthenticatedRequest,@Param('projectId') projectId:string,@Query('week') week?:string){
    requireReadAccess(req,'projects.view');
    const permissions=req.principal.permissions;
    if(!permissions.includes('timesheets.team')||!permissions.includes('leave.calendar'))
      throw new ForbiddenException('Team timesheet and availability permissions are required');
    const organizationId=req.principal.organizationId;
    const now=new Date();
    const requested=week??key(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())));
    if(!validDay(requested))throw new BadRequestException('Choose a valid capacity week');
    const first=new Date(requested),weekday=first.getUTCDay();
    const monday=key(new Date(first.getTime()-((weekday+6)%7)*DAY)),sunday=key(new Date(Date.parse(monday)+6*DAY));
    const project=(await this.projects.findOne(organizationId,projectId)).data;
    const team=Array.isArray(project.teamPlan)?project.teamPlan.filter((item):item is {userId:string;name:string;plannedHours:number}=>!!item&&typeof item==='object'&&!Array.isArray(item)&&typeof item.userId==='string'&&typeof item.name==='string'&&typeof item.plannedHours==='number'):[];
    const members=await this.prisma.membership.findMany({where:{organizationId,status:'ACTIVE',userId:{in:team.map(item=>item.userId)}},select:{userId:true,user:{select:{name:true}}}});
    const userIds=members.map(m=>m.userId);
    const [settings,tasks,time,leave]=await Promise.all([
      this.prisma.organizationParameter.findMany({where:{organizationId,key:{in:['weeklyCapacityHours','leavePublicHolidays']}}}),
      this.prisma.task.findMany({where:{project:{organizationId,status:{notIn:['COMPLETED','CANCELLED']}},assigneeId:{in:userIds},itemType:{not:'EPIC'},status:{not:'DONE'},plannedHours:{not:null}},select:{projectId:true,assigneeId:true,plannedHours:true,startDate:true,dueDate:true,sprint:{select:{startDate:true,endDate:true}}}}),
      this.prisma.timesheetEntry.findMany({where:{project:{organizationId},userId:{in:userIds},workDate:{gte:new Date(monday),lt:new Date(Date.parse(sunday)+DAY)}},select:{userId:true,projectId:true,hours:true}}),
      this.prisma.reviewRequest.findMany({where:{organizationId,kind:'LEAVE_REQUEST',status:'APPROVED',makerId:{in:userIds}},select:{makerId:true,payload:true}})
    ]);
    const hoursSetting=Number(settings.find(item=>item.key==='weeklyCapacityHours')?.value??40);
    const weeklyHours=Number.isFinite(hoursSetting)&&hoursSetting>=5&&hoursSetting<=80?hoursSetting:40;
    const holidays=new Set(parseHolidays(settings.find(item=>item.key==='leavePublicHolidays')?.value));
    const workDays=weekdays(monday,sunday,holidays),dailyHours=weeklyHours/5;
    const rows=members.map(member=>{
      const allocations=team.filter(item=>item.userId===member.userId);
      const absenceByDay=new Map<string,number>();
      for(const record of leave.filter(item=>item.makerId===member.userId)){
        const payload=record.payload as Record<string,unknown>;
        if(!validDay(payload.startDate)||!validDay(payload.endDate))continue;
        for(let offset=0;offset<7;offset++){
          const day=key(new Date(Date.parse(monday)+offset*DAY));
          if(day<payload.startDate||day>payload.endDate||!weekdays(day,day,holidays))continue;
          const amount=payload.dayType==='FULL'||!payload.dayType?1:.5;
          absenceByDay.set(day,Math.min(1,(absenceByDay.get(day)??0)+amount));
        }
      }
      const leaveHours=[...absenceByDay.values()].reduce((sum,n)=>sum+n,0)*dailyHours;
      let plannedProject=0,plannedOther=0,unscheduledProject=0;
      for(const task of tasks.filter(item=>item.assigneeId===member.userId)){
        const from=task.startDate??task.sprint?.startDate,until=task.dueDate??task.sprint?.endDate;
        const hours=task.plannedHours??0;
        const days=from&&until?weekdays(key(from),key(until),holidays):0;
        if(!days){if(task.projectId===projectId)unscheduledProject+=hours;continue;}
        const weekly=hours*overlap(key(from!),key(until!),monday,sunday,holidays)/days;
        if(task.projectId===projectId)plannedProject+=weekly;else plannedOther+=weekly;
      }
      const approvedTime=time.filter(item=>item.userId===member.userId).reduce((sum,item)=>sum+Number(item.hours),0);
      const approvedProjectTime=time.filter(item=>item.userId===member.userId&&item.projectId===projectId).reduce((sum,item)=>sum+Number(item.hours),0);
      const available=Math.max(0,workDays*dailyHours-leaveHours);
      return {userId:member.userId,name:member.user.name,charterHours:round(allocations.reduce((sum,item)=>sum+item.plannedHours,0)),leaveHours:round(leaveHours),availableHours:round(available),plannedProjectHours:round(plannedProject),plannedOtherHours:round(plannedOther),unscheduledProjectHours:round(unscheduledProject),approvedHours:round(approvedTime),approvedProjectHours:round(approvedProjectTime),remainingPlannedHours:round(available-plannedProject-plannedOther)};
    }).sort((a,b)=>a.name.localeCompare(b.name));
    return {success:true,data:{weekStart:monday,weekEnd:sunday,weeklyHours,workDays,rows,note:'Weekday capacity less approved leave and configured holidays. Open dated work is distributed evenly over its working days; undated work is shown separately. Approved logged time is shown separately from remaining planned capacity.'}};
  }
}
