CREATE TABLE "RateLimitBucket" (
  "keyHash" VARCHAR(64) NOT NULL,
  "count" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("keyHash"),
  CONSTRAINT "RateLimitBucket_count_positive" CHECK ("count" > 0)
);
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");
