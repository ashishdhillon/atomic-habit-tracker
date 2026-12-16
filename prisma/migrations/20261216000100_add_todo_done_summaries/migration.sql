-- Monthly summaries of done todos older than the retention window.
-- Additive only: no existing table or row is changed by this migration.

-- CreateTable
CREATE TABLE "TodoDoneSummary" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "seriesKey" TEXT NOT NULL,
    "title" VARCHAR(120),
    "count" INTEGER NOT NULL DEFAULT 0,
    "identityCounts" JSONB NOT NULL DEFAULT '{}',
    "habitCounts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TodoDoneSummary_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TodoDoneSummary_userId_month_seriesKey_key" ON "TodoDoneSummary"("userId", "month", "seriesKey");

-- AddForeignKey
ALTER TABLE "TodoDoneSummary" ADD CONSTRAINT "TodoDoneSummary_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
