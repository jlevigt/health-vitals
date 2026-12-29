terraform {
  required_version = ">= 1.8.0"

  required_providers {
    vercel = {
      source  = "vercel/vercel"
      version = "~> 2.5"
    }
  }
}
