import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { ProjectStatus, HealthStatus } from '@prisma/client';

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async teamOptions(organizationId: string) {
    const rows = await this.prisma.membership.findMany({ where: { organizationId }, orderBy: {user:{name:'asc'}},
      select: {status:true,department:true,user:{select:{id:true,name:true}}} });
    return { success:true, data:rows.map(row=>({...row.user, department:row.department, status:row.status})) };
  }

  async options(organizationId: string) {
    return { success: true, data: await this.prisma.project.findMany({
      where: { organizationId }, select: { id: true, name: true }, orderBy: { name: 'asc' }
    }) };
  }

  async search(organizationId: string, query: string) {
    // Prisma contains maps to LIKE; escape wildcard characters for literal search.
    const contains = query.replace(/[\\%_]/g, character => '\\' + character);
    const match = { contains, mode: 'insensitive' as const };
    const [projects, tasks] = await Promise.all([
      this.prisma.project.findMany({
        where: { organizationId, OR: [{ name: match }, { client: match }] },
        select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 8
      }),
      this.prisma.task.findMany({
        where: { project: { organizationId }, title: match },
        select: { id: true, title: true, itemType: true, project: { select: { id: true, name: true } } },
        orderBy: [{ title: 'asc' }, { id: 'asc' }], take: 8
      })
    ]);
    return { success: true, data: { projects, tasks } };
  }

  async list(organizationId: string) {
    const projects = await this.prisma.project.findMany({
      where: { organizationId },
      include: { _count: { select: { tasks: true } } },
      orderBy: { updatedAt: 'desc' }
    });
    return { success: true, data: projects };
  }

  async assertExists(organizationId: string, id: string) {
    const project = await this.prisma.project.findFirst({ where: { id, organizationId }, select: { id: true } });
    if (!project) throw new NotFoundException('Project not found');
  }

  async findOne(organizationId: string, id: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, organizationId },
      include: { sprints:{orderBy:{number:'asc'}}, tasks: { orderBy: { createdAt: 'asc' } } }
    });
    if (!project) throw new NotFoundException('Project not found');
    return { success: true, data: project };
  }

  async create(organizationId: string, data: { name: string; description?: string; client?: string }) {
    const project = await this.prisma.project.create({
      data: { ...data, organization: { connect: { id: organizationId } } }
    });
    return { success: true, data: project };
  }

  async update(organizationId: string, id: string, data: { name?: string; description?: string; client?: string; status?: ProjectStatus; health?: HealthStatus }) {
    await this.assertExists(organizationId, id);
    const project = await this.prisma.project.update({ where: { id }, data });
    return { success: true, data: project };
  }

  async summary(organizationId: string) {
    const projects = await this.prisma.project.groupBy({
      by: ['status', 'health'], where: { organizationId }, _count: { _all: true }
    });
    const count = (predicate: (p: typeof projects[number]) => boolean) =>
      projects.reduce((total, row) => total + (predicate(row) ? row._count._all : 0), 0);
    return {
      success: true,
      data: {
        totalProjects: count(() => true),
        activeProjects: count(p => p.status === 'ACTIVE'),
        atRiskProjects: count(p => p.health === 'AMBER' || p.health === 'RED'),
        completedProjects: count(p => p.status === 'COMPLETED')
      }
    };
  }
}
