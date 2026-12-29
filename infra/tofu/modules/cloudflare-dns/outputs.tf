output "web_hostname" {
  description = "Primary web hostname."
  value       = var.domain
}

output "api_hostname" {
  description = "Primary API hostname."
  value       = "${var.api_subdomain}.${var.domain}"
}

output "record_ids" {
  description = "Map of managed Cloudflare DNS record IDs."
  value = {
    web_apex           = cloudflare_record.web_apex.id
    web_www            = cloudflare_record.web_www.id
    api                = cloudflare_record.api.id
    api_acme_challenge = length(cloudflare_record.api_acme_challenge) > 0 ? cloudflare_record.api_acme_challenge[0].id : null
    resend_dkim        = cloudflare_record.resend_dkim.id
    resend_mx          = cloudflare_record.resend_mx.id
    resend_spf         = cloudflare_record.resend_spf.id
    dmarc              = cloudflare_record.dmarc.id
  }
}
