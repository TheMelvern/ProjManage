-- Keep the current sprint-first experience for existing Agile projects.
ALTER TABLE "Project" ADD COLUMN "planningApproach" TEXT;
UPDATE "Project" SET "planningApproach" = 'SPRINT' WHERE "deliveryMethod" <> 'WATERFALL';
ALTER TABLE "Project" ADD CONSTRAINT "Project_planningApproach_check" CHECK ("planningApproach" IS NULL OR ("deliveryMethod" <> 'WATERFALL' AND "planningApproach" IN ('SPRINT','EPIC','FLOW','FLEXIBLE')));
