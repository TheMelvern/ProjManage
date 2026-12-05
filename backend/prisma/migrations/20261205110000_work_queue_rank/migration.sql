-- Manual queue order is optional; existing records retain their priority order.
ALTER TABLE "Task" ADD COLUMN "queueRank" INTEGER;
ALTER TABLE "Task" ADD CONSTRAINT "Task_queueRank_range" CHECK ("queueRank" IS NULL OR ("queueRank" >= 1 AND "queueRank" <= 1000000000));
