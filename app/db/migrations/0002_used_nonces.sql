CREATE TABLE IF NOT EXISTS "app"."used_nonces" (
	"nonce" text PRIMARY KEY NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "used_nonces_expires_idx" ON "app"."used_nonces" USING btree ("expires_at");