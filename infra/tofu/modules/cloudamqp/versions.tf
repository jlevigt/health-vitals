terraform {
  required_version = ">= 1.8.0"

  required_providers {
    cloudamqp = {
      source  = "cloudamqp/cloudamqp"
      version = "~> 1.31"
    }
  }
}
