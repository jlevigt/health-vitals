output "instance_id" {
  description = "CloudAMQP instance ID."
  value       = cloudamqp_instance.this.id
}

output "host" {
  description = "CloudAMQP broker hostname."
  value       = cloudamqp_instance.this.host
  sensitive   = true
}

output "amqp_url" {
  description = "CloudAMQP AMQPS connection URI (sensitive)."
  value       = cloudamqp_instance.this.url
  sensitive   = true
}
