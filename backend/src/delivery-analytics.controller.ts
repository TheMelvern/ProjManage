import { Controller,Get,Param,Req,UseGuards } from '@nestjs/common';
import { AuthGuard,AuthenticatedRequest } from './auth.guard';
import { requireReadAccess } from './read-access';
import { PrismaService } from './prisma.service';
import { ProjectsService } from './projects.service';
import { measuredCycles } from './delivery-metrics';

@Controller('projects/:projectId/analytics')
@UseGuards(AuthGuard)
export class DeliveryAnalyticsController {
  constructor(private readonly prisma:PrismaService,private readonly projects:ProjectsService){}
  @Get()
  async analytics(@Req() req:AuthenticatedRequest,@Param('projectId') projectId:string){
    requireReadAccess(req,'projects.view');
    const project=(await this.projects.findOne(req.principal.organizationId,projectId)).data;
    const since=new Date(Date.now()-90*86400000);
    const [metrics,events]=await Promise.all([
      this.prisma.sprintMetric.findMany({where:{projectId},orderBy:[{recordedAt:'asc'},{id:'asc'}]}),
      this.prisma.taskStatusEvent.findMany({where:{task:{projectId,itemType:{not:'EPIC'}}},orderBy:[{recordedAt:'asc'},{id:'asc'}]})
    ]);
    const tasks=project.tasks.filter(task=>task.itemType!=='EPIC');
    const states=Object.fromEntries(['TODO','IN_PROGRESS','BLOCKED','DONE'].map(status=>[status,tasks.filter(task=>task.status===status).length]));
    const sprints=project.sprints.map(sprint=>{
      const history=metrics.filter(metric=>metric.sprintNumber===sprint.number);
      const final=[...history].reverse().find(metric=>metric.kind==='COMPLETE');
      // Never recompute a closed sprint's history from today's task attributes.
      return {number:sprint.number,name:sprint.name,status:sprint.status,startDate:sprint.startDate,endDate:sprint.endDate,history,complete:final??null,hasBaseline:history.some(metric=>metric.kind==='START')};
    });
    const velocity=sprints.filter(sprint=>sprint.complete).map(sprint=>({number:sprint.number,name:sprint.name,unit:sprint.complete!.unit,completed:sprint.complete!.completed,committed:sprint.history.find(metric=>metric.kind==='START')?.total??null,unestimated:sprint.complete!.unestimated}));
    return {success:true,data:{states,total:tasks.length,sprints,velocity,cycleTime:measuredCycles(events,since),cycleWindowDays:90,historyAvailableSince:[metrics[0]?.recordedAt,events[0]?.recordedAt].filter((date):date is Date=>!!date).sort((a,b)=>a.getTime()-b.getTime())[0]??null}};
  }
}
