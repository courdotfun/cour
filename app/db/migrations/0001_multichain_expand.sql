CREATE TABLE IF NOT EXISTS "app"."stock_snapshots" (
	"token" text NOT NULL,
	"bucket_ts" bigint NOT NULL,
	"price_usd" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_snapshots_token_bucket_ts_pk" PRIMARY KEY("token","bucket_ts")
);
--> statement-breakpoint
ALTER TABLE "app"."follows" ADD COLUMN "chain_id" integer DEFAULT 4663 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."profiles" ADD COLUMN "chain_id" integer DEFAULT 4663 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."token_updates" ADD COLUMN "chain_id" integer DEFAULT 4663 NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_snapshots_token_ts_idx" ON "app"."stock_snapshots" USING btree ("token","bucket_ts");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "follows_chain_follower_target_uq" ON "app"."follows" USING btree ("chain_id","follower","target");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "profiles_chain_address_uq" ON "app"."profiles" USING btree ("chain_id","address");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "token_updates_chain_token_idx" ON "app"."token_updates" USING btree ("chain_id","token");