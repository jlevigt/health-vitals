output "project_id" {
  description = "Neon project ID."
  value       = neon_project.this.id
}

output "default_branch_id" {
  description = "Neon default branch ID."
  value       = neon_project.this.default_branch_id
}

output "database_host" {
  description = "Neon default database host (direct endpoint)."
  value       = neon_project.this.database_host
}

output "connection_uri" {
  description = "Neon direct connection URI (sensitive)."
  value       = neon_project.this.connection_uri
  sensitive   = true
}

output "connection_uri_pooler" {
  description = "Neon pooled (-pooler) connection URI (sensitive)."
  value       = neon_project.this.connection_uri_pooler
  sensitive   = true
}
