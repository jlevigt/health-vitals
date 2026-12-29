output "vercel_project_id" {
  description = "Vercel project ID."
  value       = module.vercel.project_id
}

output "vercel_domains" {
  description = "Attached Vercel production domains."
  value       = module.vercel.domains
}

output "github_environment_name" {
  description = "GitHub Actions production environment name."
  value       = module.github.environment_name
}

output "github_main_ruleset_id" {
  description = "GitHub main branch protection ruleset ID."
  value       = module.github.ruleset_id
}
