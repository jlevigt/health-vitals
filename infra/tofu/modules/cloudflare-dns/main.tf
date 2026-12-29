# Declarative DNS & Email Authentication records for binderlex.com.
# Mirrors the documented topology in infra/dns/README.md.

resource "cloudflare_record" "web_apex" {
  zone_id = var.zone_id
  name    = "@"
  type    = "A"
  content = var.vercel_apex_ip
  proxied = false
  comment = "Health Vitals web SPA apex (Vercel)"
}

resource "cloudflare_record" "web_www" {
  zone_id = var.zone_id
  name    = "www"
  type    = "CNAME"
  content = var.vercel_cname_target
  proxied = false
  comment = "Health Vitals web SPA www alias (Vercel)"
}

resource "cloudflare_record" "api" {
  zone_id = var.zone_id
  name    = var.api_subdomain
  type    = "CNAME"
  content = var.fly_api_target
  proxied = false
  comment = "Health Vitals REST API (Fly.io)"
}

resource "cloudflare_record" "api_acme_challenge" {
  count = var.fly_acme_challenge_target != "" ? 1 : 0

  zone_id = var.zone_id
  name    = "_acme-challenge.${var.api_subdomain}"
  type    = "CNAME"
  content = var.fly_acme_challenge_target
  proxied = false
  comment = "Fly.io Let's Encrypt ACME verification for API TLS"
}

resource "cloudflare_record" "resend_dkim" {
  zone_id = var.zone_id
  name    = "resend._domainkey"
  type    = "TXT"
  content = var.resend_dkim_public_key
  proxied = false
  comment = "Resend DKIM signing key"
}

resource "cloudflare_record" "resend_mx" {
  zone_id  = var.zone_id
  name     = "send"
  type     = "MX"
  content  = var.resend_mx_target
  priority = 10
  proxied  = false
  comment  = "Resend bounce/complaint return-path"
}

resource "cloudflare_record" "resend_spf" {
  zone_id = var.zone_id
  name    = "send"
  type    = "TXT"
  content = var.resend_spf_value
  proxied = false
  comment = "Resend SPF authorization"
}

resource "cloudflare_record" "dmarc" {
  zone_id = var.zone_id
  name    = "_dmarc"
  type    = "TXT"
  content = var.dmarc_value
  proxied = false
  comment = "DMARC alignment policy"
}
