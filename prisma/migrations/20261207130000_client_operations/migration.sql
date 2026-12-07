-- AlterTable
ALTER TABLE "User" ADD COLUMN     "calendarKey" TEXT;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "expectedCloseAt" TIMESTAMP(3),
ADD COLUMN     "winProbability" INTEGER;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'Follow-up';

-- CreateTable
CREATE TABLE "ProjectHandoff" (
    "leadId" TEXT NOT NULL,
    "ownerId" TEXT,
    "kickoffAt" TIMESTAMP(3),
    "assets" TEXT NOT NULL DEFAULT '',
    "commitments" TEXT NOT NULL DEFAULT '',
    "checklist" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectHandoff_pkey" PRIMARY KEY ("leadId")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "url" TEXT,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Renewal" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "reminderDays" INTEGER NOT NULL DEFAULT 30,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "Renewal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoutingRule" (
    "service" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "ownerId" TEXT,

    CONSTRAINT "RoutingRule_pkey" PRIMARY KEY ("service")
);

-- CreateIndex
CREATE INDEX "ProjectHandoff_ownerId_idx" ON "ProjectHandoff"("ownerId");

-- CreateIndex
CREATE INDEX "Invoice_leadId_dueAt_idx" ON "Invoice"("leadId", "dueAt");

-- CreateIndex
CREATE INDEX "Payment_invoiceId_idx" ON "Payment"("invoiceId");

-- CreateIndex
CREATE INDEX "Payment_receivedAt_idx" ON "Payment"("receivedAt");

-- CreateIndex
CREATE INDEX "Renewal_leadId_dueAt_idx" ON "Renewal"("leadId", "dueAt");

-- CreateIndex
CREATE INDEX "Renewal_endedAt_dueAt_idx" ON "Renewal"("endedAt", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_calendarKey_key" ON "User"("calendarKey");

-- CreateIndex
CREATE INDEX "Lead_expectedCloseAt_archived_idx" ON "Lead"("expectedCloseAt", "archived");

-- AddForeignKey
ALTER TABLE "ProjectHandoff" ADD CONSTRAINT "ProjectHandoff_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectHandoff" ADD CONSTRAINT "ProjectHandoff_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Renewal" ADD CONSTRAINT "Renewal_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoutingRule" ADD CONSTRAINT "RoutingRule_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keep pre-existing won opportunities visible in project handoffs.
INSERT INTO "ProjectHandoff" ("leadId", "ownerId", "createdAt")
SELECT l.id, l."ownerId", COALESCE(won."createdAt", l."updatedAt")
FROM "Lead" l
LEFT JOIN LATERAL (
    SELECT a."createdAt" FROM "Activity" a
    WHERE a."leadId" = l.id AND a.kind = 'Stage' AND a.meta->>'to' = 'WON'
    ORDER BY a."createdAt" DESC LIMIT 1
) won ON true
WHERE l.stage = 'WON';
