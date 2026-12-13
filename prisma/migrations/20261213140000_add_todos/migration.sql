-- CreateTable
CREATE TABLE "Todo" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "notes" VARCHAR(2000) NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'todo',
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "dueDate" TEXT,
    "weekOf" TEXT,
    "estimateMinutes" INTEGER,
    "recurrence" JSONB,
    "completedOn" TEXT,
    "generatedFromId" TEXT,
    "identities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Todo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TodoHabit" (
    "todoId" TEXT NOT NULL,
    "habitId" TEXT NOT NULL,

    CONSTRAINT "TodoHabit_pkey" PRIMARY KEY ("todoId","habitId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Todo_generatedFromId_key" ON "Todo"("generatedFromId");

-- CreateIndex
CREATE INDEX "Todo_userId_status_idx" ON "Todo"("userId", "status");

-- CreateIndex
CREATE INDEX "TodoHabit_habitId_idx" ON "TodoHabit"("habitId");

-- AddForeignKey
ALTER TABLE "Todo" ADD CONSTRAINT "Todo_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TodoHabit" ADD CONSTRAINT "TodoHabit_todoId_fkey" FOREIGN KEY ("todoId") REFERENCES "Todo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TodoHabit" ADD CONSTRAINT "TodoHabit_habitId_fkey" FOREIGN KEY ("habitId") REFERENCES "Habit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
