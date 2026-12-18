# Terraform template for the full Cloudflare deployment.
# Verified against cloudflare/cloudflare provider v5 resource schemas:
# cloudflare_d1_database, cloudflare_queue, cloudflare_workers_script.
# Build the module bundle first: npx wrangler deploy --dry-run --outdir dist
#
# This path is an alternative to Wrangler/Workers Builds. Secrets can be set
# here as sensitive secret_text bindings or with `wrangler secret put`.

terraform {
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
}

variable "cloudflare_api_token" {
  type      = string
  sensitive = true
}

variable "cloudflare_account_id" {
  type = string
}

variable "name" {
  type    = string
  default = "ai-receptionist-chiropractor"
}

variable "default_vertical" {
  type    = string
  default = "chiropractic"
}

variable "default_tier" {
  type    = string
  default = "pro"
}

provider "cloudflare" {
  api_token = var.cloudflare_api_token
}

resource "cloudflare_d1_database" "receptionist" {
  account_id = var.cloudflare_account_id
  name       = "${var.name}-db"
}

resource "cloudflare_queue" "side_effects" {
  account_id = var.cloudflare_account_id
  queue_name = "${var.name}-side-effects"
}

resource "cloudflare_queue" "side_effects_dlq" {
  account_id = var.cloudflare_account_id
  queue_name = "${var.name}-side-effects-dlq"
}

locals {
  dist_dir = "${path.module}/../../dist"
  js_files = fileset(local.dist_dir, "*.js")
  # Queue producers are bound here. Queue consumers, max_retries and the DLQ
  # route are defined in wrangler.jsonc and must be applied with Wrangler.
  # Apply migrations after the database exists:
  # wrangler d1 migrations apply DB --remote
  common_bindings = [
    { name = "AI", type = "ai" },
    { name = "DB", type = "d1", database_id = cloudflare_d1_database.receptionist.id },
    { name = "SIDE_EFFECTS", type = "queue", queue_name = cloudflare_queue.side_effects.queue_name },
    { name = "SIDE_EFFECTS_DLQ", type = "queue", queue_name = cloudflare_queue.side_effects_dlq.queue_name },
    { name = "RECEPTIONIST", type = "durable_object_namespace", class_name = "ReceptionistAgent" },
    { name = "PHONE_RECEPTIONIST", type = "durable_object_namespace", class_name = "PhoneReceptionistAgent" },
    { name = "ASSETS", type = "assets" },
    { name = "DEFAULT_VERTICAL", type = "plain_text", text = var.default_vertical },
    { name = "DEFAULT_TIER", type = "plain_text", text = var.default_tier },
    { name = "MODEL_ID", type = "plain_text", text = "@cf/meta/llama-3.1-8b-instruct" },
    { name = "AI_GATEWAY_ID", type = "plain_text", text = "default" },
    { name = "STT_MODEL", type = "plain_text", text = "@cf/deepgram/flux" },
    { name = "TTS_MODEL", type = "plain_text", text = "@cf/deepgram/aura-1" },
  ]
}

resource "cloudflare_workers_script" "receptionist" {
  account_id          = var.cloudflare_account_id
  script_name         = var.name
  compatibility_date  = "2026-11-27"
  compatibility_flags = ["nodejs_compat"]
  main_module         = "worker.js"
  content_type        = "application/javascript+module"
  content             = file("${local.dist_dir}/worker.js")

  files = {
    for file_name in local.js_files : file_name => {
      content_base64 = filebase64("${local.dist_dir}/${file_name}")
      content_type   = "application/javascript+module"
    } if file_name != "worker.js"
  }

  bindings = local.common_bindings

  assets = {
    directory = "${path.module}/../../public"
  }

  migrations = {
    new_tag            = "v1"
    new_sqlite_classes = ["ReceptionistAgent", "PhoneReceptionistAgent"]
  }

  observability = {
    enabled            = true
    head_sampling_rate = 1
    logs = {
      enabled         = true
      invocation_logs = true
    }
    traces = {
      enabled = true
    }
  }
}

output "worker_name" {
  value = cloudflare_workers_script.receptionist.script_name
}

output "database_id" {
  value = cloudflare_d1_database.receptionist.id
}
