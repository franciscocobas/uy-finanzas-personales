-- AlterTable
ALTER TABLE "Concept" ADD COLUMN "deductFromConceptId" TEXT;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "adjustsTransactionId" TEXT;

-- AddForeignKey
ALTER TABLE "Concept" ADD CONSTRAINT "Concept_deductFromConceptId_fkey" FOREIGN KEY ("deductFromConceptId") REFERENCES "Concept"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_adjustsTransactionId_fkey" FOREIGN KEY ("adjustsTransactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
