CREATE INDEX "Project_organizationId_updatedAt_idx" ON "Project"("organizationId", "updatedAt");
CREATE INDEX "Project_organizationId_name_idx" ON "Project"("organizationId", "name");
CREATE INDEX "Task_projectId_createdAt_idx" ON "Task"("projectId", "createdAt");
CREATE INDEX "ReviewRequest_organizationId_kind_status_createdAt_idx" ON "ReviewRequest"("organizationId", "kind", "status", "createdAt");
CREATE INDEX "ReviewRequest_organizationId_makerId_kind_status_idx" ON "ReviewRequest"("organizationId", "makerId", "kind", "status");
CREATE INDEX "Notification_organizationId_recipientId_readAt_idx" ON "Notification"("organizationId", "recipientId", "readAt");
