-- Optional configuration; existing approved project and work-item records remain unchanged.
ALTER TABLE "Project" ADD COLUMN "workflowConfig" JSONB;
