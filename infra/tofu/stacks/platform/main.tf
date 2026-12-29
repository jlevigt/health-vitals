module "vercel" {
  source = "../../modules/vercel"

  project_name       = var.vercel_project_name
  github_repo        = "${var.github_owner}/${var.github_repository}"
  root_directory     = "apps/web"
  production_domains = var.production_domains
  api_url            = var.api_url
  team_id            = var.vercel_team_id
}

module "github" {
  source = "../../modules/github"

  repository                      = var.github_repository
  production_environment_name     = "production"
  required_status_checks          = ["quality", "integration", "build"]
  required_approving_review_count = var.required_approving_review_count
}
