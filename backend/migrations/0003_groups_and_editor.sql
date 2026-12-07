CREATE TABLE "audio_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"video_id" uuid NOT NULL,
	"path" text NOT NULL,
	"filename" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"access" text DEFAULT 'private' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groups_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "group_position" integer;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "output_path" text;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "output_id" uuid;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "base_metadata" jsonb;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "edit_json" jsonb;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "pending_edit" jsonb;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "edit_status" text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "edit_progress" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "edit_error" text;--> statement-breakpoint
UPDATE "videos" SET "base_metadata" = jsonb_build_object(
	'durationMs', "duration_ms", 'width', "width", 'height', "height", 'sizeBytes', "size_bytes",
	'thumbPath', "thumb_path", 'discordPath', "discord_path", 'discordWidth', "discord_width",
	'discordHeight', "discord_height", 'discordFallback', "discord_fallback"
) WHERE "status" = 'ready';--> statement-breakpoint
ALTER TABLE "audio_assets" ADD CONSTRAINT "audio_assets_video_id_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."videos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audio_assets_video_idx" ON "audio_assets" USING btree ("video_id");--> statement-breakpoint
CREATE INDEX "groups_owner_created_idx" ON "groups" USING btree ("owner_id","created_at");--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "videos_group_position_idx" ON "videos" USING btree ("group_id","group_position");
