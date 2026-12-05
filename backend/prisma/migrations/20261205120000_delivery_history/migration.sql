-- Historical metrics start at verified approval events after rollout. Do not invent past snapshots.
CREATE TABLE "SprintMetric" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "sprintNumber" INTEGER NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "kind" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "total" DOUBLE PRECISION NOT NULL,
  "remaining" DOUBLE PRECISION NOT NULL,
  "completed" DOUBLE PRECISION NOT NULL,
  "storyCount" INTEGER NOT NULL,
  "unestimated" INTEGER NOT NULL,
  CONSTRAINT "SprintMetric_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SprintMetric_sprint_fkey" FOREIGN KEY ("projectId","sprintNumber") REFERENCES "Sprint"("projectId","number") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SprintMetric_projectId_sprintNumber_recordedAt_idx" ON "SprintMetric"("projectId","sprintNumber","recordedAt");
CREATE TABLE "TaskStatusEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "previous" "TaskStatus" NOT NULL,
  "next" "TaskStatus" NOT NULL,
  CONSTRAINT "TaskStatusEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TaskStatusEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "TaskStatusEvent_taskId_recordedAt_idx" ON "TaskStatusEvent"("taskId","recordedAt");
