ALTER TABLE "videos" ADD COLUMN "access" text DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "videos" ALTER COLUMN "access" SET DEFAULT 'link';--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "discord_width" integer;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "discord_height" integer;
