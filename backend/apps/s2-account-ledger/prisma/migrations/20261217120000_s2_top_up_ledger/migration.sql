-- Top-up source and funding event.
CREATE TYPE "s2_account"."TopUpSource" AS ENUM ('CARD', 'AGENT_CASH');

CREATE TABLE "s2_account"."top_up" (
    "top_up_id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "source" "s2_account"."TopUpSource" NOT NULL,
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "ledger_transaction_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "top_up_pkey" PRIMARY KEY ("top_up_id")
);

CREATE UNIQUE INDEX "top_up_ledger_transaction_id_key" ON "s2_account"."top_up"("ledger_transaction_id");
CREATE INDEX "top_up_wallet_id_created_at_idx" ON "s2_account"."top_up"("wallet_id", "created_at");

ALTER TABLE "s2_account"."top_up" ADD CONSTRAINT "top_up_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "s2_account"."wallet"("wallet_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "s2_account"."top_up" ADD CONSTRAINT "top_up_ledger_transaction_id_fkey" FOREIGN KEY ("ledger_transaction_id") REFERENCES "s2_account"."ledger_transaction"("transaction_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ledger line sequence: created above the existing maximum so old rows keep
-- their order and new lines never collide.
CREATE SEQUENCE "s2_account"."ledger_line_sequence_no_seq";

-- Empty ledger: is_called=false so the first nextval is 1.
-- Non-empty ledger: continue above the existing maximum.
SELECT setval(
  's2_account.ledger_line_sequence_no_seq',
  GREATEST(
    COALESCE((SELECT MAX("sequence_no") FROM "s2_account"."ledger_line"), 1),
    1
  ),
  (SELECT COUNT(*) > 0 FROM "s2_account"."ledger_line")
);

ALTER TABLE "s2_account"."ledger_line"
  ALTER COLUMN "sequence_no" SET DEFAULT nextval('s2_account.ledger_line_sequence_no_seq');

ALTER SEQUENCE "s2_account"."ledger_line_sequence_no_seq" OWNED BY "s2_account"."ledger_line"."sequence_no";
