variable "project_name" {
  description = "Vercel project name."
  type        = string
  default     = "health-vitals"
}

variable "github_repo" {
  description = "GitHub repository in owner/repo format linked to the Vercel project."
  type        = string
}

variable "root_directory" {
  description = "Monorepo root directory for the frontend app."
  type        = string
  default     = "apps/web"
}

variable "production_domains" {
  description = "Custom production domains attached to the Vercel project."
  type        = list(string)
  default     = ["binderlex.com", "www.binderlex.com"]
}

variable "api_url" {
  description = "Production API base URL exposed via VITE_API_URL."
  type        = string
  default     = "https://api.binderlex.com"
}

variable "team_id" {
  description = "Optional Vercel team ID (null for personal accounts)."
  type        = string
  default     = null
}
