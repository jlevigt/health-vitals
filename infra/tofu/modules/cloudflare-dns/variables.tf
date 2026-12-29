variable "zone_id" {
  description = "Cloudflare Zone ID for the root domain."
  type        = string
}

variable "domain" {
  description = "Root domain name managed in Cloudflare (e.g. binderlex.com)."
  type        = string
  default     = "binderlex.com"
}

variable "vercel_apex_ip" {
  description = "Vercel apex A record IPv4 address for the root domain."
  type        = string
  default     = "76.76.21.21"
}

variable "vercel_cname_target" {
  description = "Vercel CNAME target for the www subdomain."
  type        = string
  default     = "cname.vercel-dns.com"
}

variable "api_subdomain" {
  description = "Subdomain label routed to the Fly.io API application."
  type        = string
  default     = "api"
}

variable "fly_api_target" {
  description = "Fly.io hostname target for the API CNAME record."
  type        = string
  default     = "health-vitals-api.fly.dev"
}

variable "fly_acme_challenge_target" {
  description = "Optional Fly.io ACME verification target for _acme-challenge.<api_subdomain>. Leave empty to skip."
  type        = string
  default     = ""
}

variable "resend_dkim_public_key" {
  description = "Resend DKIM TXT value (p=...) for resend._domainkey."
  type        = string
}

variable "resend_mx_target" {
  description = "Resend bounce/complaint MX target for the send subdomain (e.g. feedback-smtp.us-east-1.amazonses.com)."
  type        = string
}

variable "resend_spf_value" {
  description = "SPF TXT record value for the send subdomain."
  type        = string
  default     = "v=spf1 include:amazonses.com ~all"
}

variable "dmarc_value" {
  description = "DMARC TXT record value for _dmarc."
  type        = string
  default     = "v=DMARC1; p=none;"
}
