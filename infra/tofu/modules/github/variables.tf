variable "repository" {
  description = "GitHub repository name (without owner prefix)."
  type        = string
  default     = "health-vitals"
}

variable "production_environment_name" {
  description = "GitHub Actions Environment name used by deploy-production.yml."
  type        = string
  default     = "production"
}

variable "required_status_checks" {
  description = "Required CI status check contexts on the main branch ruleset."
  type        = list(string)
  default     = ["quality", "integration", "build"]
}

variable "required_approving_review_count" {
  description = "Number of approving PR reviews required before merging to main (0 allows solo maintainer merges)."
  type        = number
  default     = 0
}
