terraform {
  required_version = ">= 1.12"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
  backend "s3" {
    region       = "us-east-1"
    key          = "projects/yarnomancer.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = "us-east-1"
  default_tags {
    tags = {
      Project   = "yarnomancer"
      ManagedBy = "Terraform"
    }
  }
}

module "ctx" {
  source = "../../.ahara-tf-patterns/modules/platform-context"
}

# ── Database credentials (populated by ahara-db-migrate) ────────────────────

data "aws_ssm_parameter" "db_username" {
  name = "/ahara/db/yarnomancer/username"
}

data "aws_ssm_parameter" "db_password" {
  name = "/ahara/db/yarnomancer/password"
}

data "aws_ssm_parameter" "db_database" {
  name = "/ahara/db/yarnomancer/database"
}

# ── Shared Ahara MCP auth endpoints (published by ahara-auth) ───────────────

data "aws_ssm_parameter" "agent_issuer" {
  name = "/ahara-auth/agent-issuer"
}

data "aws_ssm_parameter" "key_issuer" {
  name = "/ahara-auth/key-issuer"
}

data "aws_ssm_parameter" "key_jwks" {
  name = "/ahara-auth/key-jwks"
}

data "aws_ssm_parameter" "web_client_id" {
  name = "/ahara-auth/web-client-id"
}

locals {
  prefix        = "yarnomancer"
  site_hostname = "yarnomancer.ahara.io"
  api_hostname  = "api.yarnomancer.ahara.io"

  api_db_env = {
    DB_HOST     = module.ctx.rds.address
    DB_PORT     = module.ctx.rds.port
    DB_NAME     = nonsensitive(data.aws_ssm_parameter.db_database.value)
    DB_USERNAME = nonsensitive(data.aws_ssm_parameter.db_username.value)
    DB_PASSWORD = nonsensitive(data.aws_ssm_parameter.db_password.value)
  }

  web_client_id = nonsensitive(data.aws_ssm_parameter.web_client_id.value)

  runtime_config = {
    apiBaseUrl      = "https://${local.api_hostname}"
    mcpUrl          = "https://${local.api_hostname}/mcp"
    appBaseUrl      = "https://${local.site_hostname}"
    authIssuer      = module.ctx.cognito.issuer
    authDomain      = module.ctx.cognito.domain
    cognitoClientId = local.web_client_id
  }
}

# ── Catalog API & MCP (ALB + Rust Lambda + CloudFront Edge) ────────────────

module "api" {
  source   = "../../.ahara-tf-patterns/modules/alb-api"
  prefix   = local.prefix
  hostname = local.api_hostname

  vpc     = module.ctx.vpc
  alb     = module.ctx.alb
  cognito = module.ctx.cognito

  # The edge module below owns the api.yarnomancer.ahara.io Route53 record.
  dns_record = false

  # RFC 9728 protected resource metadata read by chat agents after a 401 from /mcp.
  protected_resource = {
    priority             = 554
    resource             = "https://${local.api_hostname}/mcp"
    authorization_server = nonsensitive(data.aws_ssm_parameter.agent_issuer.value)
  }

  # Ahara API keys, swapped for JWTs by the edge module.
  key_auth = {
    issuer   = nonsensitive(data.aws_ssm_parameter.key_issuer.value)
    jwks     = nonsensitive(data.aws_ssm_parameter.key_jwks.value)
    audience = "https://${local.api_hostname}"
  }

  iam_policy = [jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3:GetObject", "s3:PutObject"]
      Resource = ["${aws_s3_bucket.art.arn}/*"]
    }]
  })]

  environment = merge(local.api_db_env, {
    ASSET_BUCKET = aws_s3_bucket.art.id
    APP_BASE_URL = local.runtime_config.appBaseUrl
  })

  lambdas = {
    api = {
      binary                         = "${path.module}/../../target/lambda/yarnomancer/bootstrap"
      memory_size                    = 1024
      reserved_concurrent_executions = 5
      routes = [
        {
          priority      = 552
          key_priority  = 550
          paths         = ["/api/*", "/assets/*"]
          authenticated = true
          jwt_claims = [
            { name = "client_id", values = [local.web_client_id] },
            { name = "ahara_apps", format = "string-array", values = ["yarnomancer"] },
            { name = "token_use", values = ["access"] },
          ]
        },
        {
          priority      = 553
          key_priority  = 551
          paths         = ["/mcp"]
          authenticated = true
          jwt_claims = [
            { name = "aud", values = ["https://${local.api_hostname}/mcp"] },
            { name = "ahara_apps", format = "string-array", values = ["yarnomancer"] },
            { name = "token_use", values = ["access"] },
          ]
        },
      ]
    }
  }
}

# CloudFront in front of the API: swaps Ahara API keys, adds WWW-Authenticate on
# ALB 401s for MCP OAuth discovery, and owns the api.yarnomancer.ahara.io DNS record.
module "edge" {
  source = "../../.ahara-tf-patterns/modules/edge"

  hostname        = local.api_hostname
  certificate_arn = module.api.certificate_arn
  alb             = module.ctx.alb
}

module "frontend" {
  source         = "../../.ahara-tf-patterns/modules/website"
  prefix         = local.prefix
  hostname       = local.site_hostname
  site_directory = "${path.module}/../../web/dist"
  runtime_config = local.runtime_config
}

output "studio" { value = local.runtime_config.appBaseUrl }
output "mcp" { value = local.runtime_config.mcpUrl }
