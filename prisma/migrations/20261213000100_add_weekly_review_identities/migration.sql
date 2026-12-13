-- Weekly reviews can link to the habit identities the user voted for that week.
ALTER TABLE "WeeklyReview" ADD COLUMN "identities" TEXT[] DEFAULT ARRAY[]::TEXT[];
