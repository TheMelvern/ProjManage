CREATE TABLE "ProjectDraft" (
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
    "content" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectDraft_pkey" PRIMARY KEY ("organizationId","userId"),
    CONSTRAINT "ProjectDraft_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProjectDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ProjectDraft_userId_idx" ON "ProjectDraft"("userId");
