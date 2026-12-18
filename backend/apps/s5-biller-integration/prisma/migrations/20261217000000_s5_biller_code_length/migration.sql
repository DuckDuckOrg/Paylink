-- Align biller.code with the documented 3-32 character contract.
ALTER TABLE "s5_biller"."biller" ALTER COLUMN "code" SET DATA TYPE VARCHAR(32);
