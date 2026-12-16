-- Interactive pet care: care needs on Pet, a care action log and per-day world supplies.
-- Additive only: existing rows keep their values. careSimAt defaults to now so
-- pets that already exist start care tracking from the migration, not from birth.

-- AlterTable
ALTER TABLE "Pet" ADD COLUMN "care" JSONB,
ADD COLUMN "careSimAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "PetCareLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "petId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetCareLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorldDay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "water" INTEGER NOT NULL,
    "soap" INTEGER NOT NULL,
    "toys" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorldDay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PetCareLog_userId_requestId_key" ON "PetCareLog"("userId", "requestId");

-- CreateIndex
CREATE INDEX "PetCareLog_userId_dayKey_idx" ON "PetCareLog"("userId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "WorldDay_userId_dayKey_slot_key" ON "WorldDay"("userId", "dayKey", "slot");

-- AddForeignKey
ALTER TABLE "PetCareLog" ADD CONSTRAINT "PetCareLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetCareLog" ADD CONSTRAINT "PetCareLog_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorldDay" ADD CONSTRAINT "WorldDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
