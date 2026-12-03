ALTER TABLE "Task"
  ADD COLUMN "storyPoints" INTEGER CHECK ("storyPoints" BETWEEN 0 AND 100),
  ADD COLUMN "sprintNumber" INTEGER CHECK ("sprintNumber" BETWEEN 1 AND 999),
  ADD CONSTRAINT "Task_story_planning_type" CHECK
    ("itemType" = 'STORY' OR ("storyPoints" IS NULL AND "sprintNumber" IS NULL));
