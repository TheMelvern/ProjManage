import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { HealthStatus, ProjectStatus } from '@prisma/client';
import { ProjectsService } from './projects.service';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { requireReadAccess } from './read-access';

class CreateProjectDto {
  @IsString() @MinLength(2) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() client?: string;
}
class UpdateProjectDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() client?: string;
  @IsOptional() @IsEnum(ProjectStatus) status?: ProjectStatus;
  @IsOptional() @IsEnum(HealthStatus) health?: HealthStatus;
}

@Controller('projects')
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    requireReadAccess(req, 'projects.view');
    return this.projects.list(req.principal.organizationId);
  }

  @Get('team-options')
  teamOptions(@Req() req: AuthenticatedRequest) {
    if (!req.principal.permissions.includes('projects.create')) throw new ForbiddenException('Project creation permission required');
    return this.projects.teamOptions(req.principal.organizationId);
  }

  @Get('options')
  options(@Req() req: AuthenticatedRequest) {
    requireReadAccess(req, 'projects.view', 'raid.view', 'reports.view', 'portfolio.view', 'timesheets.submit', 'timesheets.team', 'timesheets.check');
    return this.projects.options(req.principal.organizationId);
  }

  @Get('summary')
  summary(@Req() req: AuthenticatedRequest) {
    requireReadAccess(req, 'projects.view', 'portfolio.view');
    return this.projects.summary(req.principal.organizationId);
  }

  @Get('search')
  search(@Req() req: AuthenticatedRequest, @Query('q') query: unknown) {
    requireReadAccess(req, 'projects.view');
    if (typeof query !== 'string' || query.trim().length < 2 || query.trim().length > 100)
      throw new BadRequestException('Search must contain 2 to 100 characters');
    return this.projects.search(req.principal.organizationId, query.trim());
  }

  @Get(':id')
  detail(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    requireReadAccess(req, 'projects.view');
    return this.projects.findOne(req.principal.organizationId, id);
  }



  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateProjectDto) {
    throw new ForbiddenException('Changes must be submitted as an independent maker-checker review');
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: UpdateProjectDto) {
    throw new ForbiddenException('Changes must be submitted as an independent maker-checker review');
  }
}
