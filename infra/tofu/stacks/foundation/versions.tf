terraform {
  required_version = ">= 1.8.0"

  # Partial remote backend config; supply bucket, key, region, and endpoint via
  # a gitignored `backend.hcl` copied from `backend.hcl.example`.
  backend "s3" {}

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 4.45"
    }
    neon = {
      source  = "kislerdm/neon"
      version = "~> 0.6"
    }
    cloudamqp = {
      source  = "cloudamqp/cloudamqp"
      version = "~> 1.31"
    }
  }
}

provider "cloudflare" {
  api_token = var.cloudflare_api_token
}

provider "neon" {
  api_key = var.neon_api_key
}

provider "cloudamqp" {
  apikey = var.cloudamqp_api_key
}
