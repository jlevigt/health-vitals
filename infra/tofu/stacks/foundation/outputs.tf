output "web_hostname" {
  description = "Primary web hostname."
  value       = module.cloudflare_dns.web_hostname
}

output "api_hostname" {
  description = "Primary API hostname."
  value       = module.cloudflare_dns.api_hostname
}

output "dns_record_ids" {
  description = "Managed Cloudflare DNS record IDs."
  value       = module.cloudflare_dns.record_ids
}

output "neon_project_id" {
  description = "Neon PostgreSQL project ID."
  value       = module.neon.project_id
}

output "neon_database_host" {
  description = "Neon direct database host."
  value       = module.neon.database_host
}

output "cloudamqp_instance_id" {
  description = "CloudAMQP instance ID."
  value       = module.cloudamqp.instance_id
}
