-- CreateEnum
CREATE TYPE "PayoutKind" AS ENUM ('WIN', 'REFUND');

-- AlterTable
ALTER TABLE "Bet" ADD COLUMN     "lockedOdds" JSONB;

-- AlterTable
ALTER TABLE "Payout" ADD COLUMN     "kind" "PayoutKind" NOT NULL DEFAULT 'WIN';
