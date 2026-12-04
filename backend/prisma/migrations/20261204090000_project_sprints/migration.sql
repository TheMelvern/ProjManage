BEGIN;
CREATE TABLE "Sprint" (
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "number" INTEGER NOT NULL CHECK ("number" BETWEEN 1 AND 999),
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PLANNED' CHECK ("status" IN ('PLANNED','ACTIVE','COMPLETED')),
  "startDate" DATE,
  "endDate" DATE,
  PRIMARY KEY ("projectId","number"),
  CHECK ("endDate" >= "startDate")
);
INSERT INTO "Sprint" ("projectId","number","name","startDate","endDate")
SELECT DISTINCT t."projectId", t."sprintNumber", 'Sprint ' || t."sprintNumber",
       p."startDate"::date + (t."sprintNumber"-1)*14,
       p."startDate"::date + (t."sprintNumber"-1)*14 + 13
FROM "Task" t JOIN "Project" p ON p.id=t."projectId"
WHERE t."sprintNumber" IS NOT NULL;
CREATE UNIQUE INDEX "Sprint_one_active" ON "Sprint" ("projectId") WHERE "status"='ACTIVE';
CREATE INDEX "Task_projectId_sprintNumber_idx" ON "Task" ("projectId","sprintNumber");
ALTER TABLE "Task" ADD CONSTRAINT "Task_projectId_sprintNumber_fkey" FOREIGN KEY ("projectId","sprintNumber")
  REFERENCES "Sprint" ("projectId","number") ON DELETE NO ACTION ON UPDATE NO ACTION;
COMMIT;
