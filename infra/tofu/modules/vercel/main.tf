# Vercel SPA hosting for `apps/web`.
# SPA rewrites and Bun runtime pin remain in `apps/web/vercel.json`.

resource "vercel_project" "web" {
  name           = var.project_name
  framework      = "vite"
  root_directory = var.root_directory
  team_id        = var.team_id

  git_repository = {
    type              = "github"
    repo              = var.github_repo
    production_branch = "main"
  }
}

resource "vercel_project_domain" "domains" {
  for_each = toset(var.production_domains)

  project_id = vercel_project.web.id
  team_id    = var.team_id
  domain     = each.value
}

resource "vercel_project_environment_variable" "vite_api_url" {
  project_id = vercel_project.web.id
  team_id    = var.team_id
  key        = "VITE_API_URL"
  value      = var.api_url
  target     = ["production"]
}
