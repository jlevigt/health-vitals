variable "cloudflare_api_token" {
  description = "Cloudflare API token scoped to Zone:DNS:Edit for binderlex.com."
  type        = string
  sensitive   = true
}

variable "cloudflare_zone_id" {
  description = "Cloudflare Zone ID for binderlex.com."
  type        = string
}

variable "neon_api_key" {
  description = "Neon API key for project management."
  type        = string
  sensitive   = true
}

variable "cloudamqp_api_key" {
  description = "CloudAMQP API key for instance management."
  type        = string
  sensitive   = true
}

variable "domain" {
  description = "Primary production domain."
  type        = string
  default     = "binderlex.com"
}

variable "vercel_apex_ip" {
  description = "Vercel apex A record IPv4 address."
  type        = string
  default     = "76.76.21.21"
}

variable "fly_api_target" {
  description = "Fly.io hostname for the API CNAME record."
  type        = string
  default     = "health-vitals-api.fly.dev"
}

variable "fly_acme_challenge_target" {
  description = "Optional Fly.io ACME verification CNAME target for _acme-challenge.api."
  type        = string
  default     = ""
}

variable "resend_dkim_public_key" {
  description = "Resend DKIM TXT record value (p=...)."
  type        = string
}

variable "resend_mx_target" {
  description = "Resend return-path MX target (e.g. feedback-smtp.us-east-1.amazonses.com)."
  type        = string
}

variable "dmarc_value" {
  description = "DMARC policy TXT record value."
  type        = string
  default     = "v=DMARC1; p=none;"
}

variable "neon_project_name" {
  description = "Neon project name."
  type        = string
  default     = "health-vitals"
}

variable "cloudamqp_instance_name" {
  description = "CloudAMQP instance name."
  type        = string
  default     = "health-vitals-prod"
}
