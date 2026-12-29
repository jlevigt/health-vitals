variable "vercel_api_token" {
  description = "Vercel API token for project and domain management."
  type        = string
  sensitive   = true
}

variable "vercel_team_id" {
  description = "Optional Vercel team ID (null for personal accounts)."
  type        = string
  default     = null
}

variable "vercel_project_name" {
  description = "Vercel project name for apps/web."
  type        = string
  default     = "health-vitals"
}

variable "production_domains" {
  description = "Custom production domains attached to the Vercel project."
  type        = list(string)
  default     = ["binderlex.com", "www.binderlex.com"]
}

variable "api_url" {
  description = "Production REST API base URL injected into apps/web."
  type        = string
  default     = "https://api.binderlex.com"
}

variable "github_owner" {
  description = "GitHub owner or organization name."
  type        = string
}

variable "github_repository" {
  description = "GitHub repository name (without owner prefix)."
  type        = string
  default     = "health-vitals"
}

variable "github_token" {
  description = "GitHub token scoped to administration and environments on the repository."
  type        = string
  sensitive   = true
}

variable "required_approving_review_count" {
  description = "Number of approving PR reviews required on main (0 allows solo maintainer merges)."
  type        = number
  default     = 0
}
