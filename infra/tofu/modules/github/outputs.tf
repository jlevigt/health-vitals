output "environment_name" {
  description = "Managed GitHub deployment environment name."
  value       = github_repository_environment.production.environment
}

output "ruleset_id" {
  description = "ID of the main branch protection ruleset."
  value       = github_repository_ruleset.main_protection.id
}
