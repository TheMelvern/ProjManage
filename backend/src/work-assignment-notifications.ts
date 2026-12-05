import {Prisma} from '@prisma/client';
import {lookupRole,membershipPermissions} from './role-permissions';
export async function notifyAssignment(tx:Prisma.TransactionClient,organizationId:string,task:{id:string;projectId:string;title:string;assigneeId:string|null},makerId:string|null){
  if(!task.assigneeId||task.assigneeId===makerId)return;
  const membership=await tx.membership.findFirst({where:{organizationId,userId:task.assigneeId,status:'ACTIVE'}});
  if(!membership)return;
  const role=await lookupRole(tx,organizationId,membership.role);
  if(!role||role.suspended||!membershipPermissions(role.permissions,membership.permissionOverride).includes('projects.view'))return;
  await tx.notification.create({data:{organizationId,recipientId:task.assigneeId,kind:'WORK_ASSIGNED',title:'Work item assigned',body:task.title.slice(0,350),link:'/projects/'+encodeURIComponent(task.projectId)+'/workspace?workItem='+encodeURIComponent(task.id)}});
}
