output "project_id" {
  description = "Vercel project ID."
  value       = vercel_project.web.id
}

output "project_name" {
  description = "Vercel project name."
  value       = vercel_project.web.name
}

output "domains" {
  description = "Configured production domains."
  value       = [for d in vercel_project_domain.domains : d.domain]
}
