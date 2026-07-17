/*
  Warnings:

  - Added the required column `raisedAgainst` to the `Dispute` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
-- Dispute is empty everywhere today, but raisedAgainst must be an explicit decision at
-- every call site, not a silent default — add DEFAULT then drop it rather than leaving
-- one out entirely, so a stray direct INSERT can't skip the decision.
ALTER TABLE "Dispute" ADD COLUMN     "raisedAgainst" "BetStatus" NOT NULL DEFAULT 'RESOLVED',
ADD COLUMN     "resolutionNote" TEXT;
ALTER TABLE "Dispute" ALTER COLUMN "raisedAgainst" DROP DEFAULT;
