terraform {
  required_version = ">= 1.8.0"

  # Partial remote backend config; supply bucket, key, region, and endpoint via
  # a gitignored `backend.hcl` copied from `backend.hcl.example`.
  backend "s3" {}

  required_providers {
    vercel = {
      source  = "vercel/vercel"
      version = "~> 2.5"
    }
    github = {
      source  = "integrations/github"
      version = "~> 6.3"
    }
  }
}

provider "vercel" {
  api_token = var.vercel_api_token
}

provider "github" {
  owner = var.github_owner
  token = var.github_token
}
