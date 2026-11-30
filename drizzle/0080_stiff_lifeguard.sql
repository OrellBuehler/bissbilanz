CREATE TABLE "ai_models" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"provider_model" text NOT NULL,
	"label" text NOT NULL,
	"input_usd_per_mtok" numeric(14, 6) NOT NULL,
	"output_usd_per_mtok" numeric(14, 6) NOT NULL,
	"cache_read_usd_per_mtok" numeric(14, 6) NOT NULL,
	"cache_write_usd_per_mtok" numeric(14, 6) NOT NULL,
	"long_prompt_above_tokens" integer,
	"long_input_usd_per_mtok" numeric(14, 6),
	"long_output_usd_per_mtok" numeric(14, 6),
	"long_cache_read_usd_per_mtok" numeric(14, 6),
	"long_cache_write_usd_per_mtok" numeric(14, 6),
	"context_length" integer NOT NULL,
	"max_output_tokens" integer,
	"supports_tools" boolean NOT NULL,
	"supports_images" boolean NOT NULL,
	"supports_reasoning" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"prices_overridden" boolean DEFAULT false NOT NULL,
	"prices_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_models_provider_model" UNIQUE("provider","provider_model"),
	CONSTRAINT "ai_models_provider_valid" CHECK ("ai_models"."provider" IN ('openrouter')),
	CONSTRAINT "ai_models_prices_valid" CHECK ("ai_models"."input_usd_per_mtok" >= 0 AND "ai_models"."output_usd_per_mtok" >= 0 AND "ai_models"."cache_read_usd_per_mtok" >= 0 AND "ai_models"."cache_write_usd_per_mtok" >= 0)
);
--> statement-breakpoint
ALTER TABLE "admin_audit_log" DROP CONSTRAINT "admin_audit_log_action_valid";--> statement-breakpoint
ALTER TABLE "claude_access" ADD COLUMN "task_model" text;--> statement-breakpoint
ALTER TABLE "admin_audit_log" ADD CONSTRAINT "admin_audit_log_action_valid" CHECK ("admin_audit_log"."action" IN ('admin.grant', 'admin.revoke', 'claude_access.grant', 'claude_access.revoke', 'claude_access.update', 'settings.claude_enabled', 'ai_model.create', 'ai_model.update', 'ai_model.delete'));