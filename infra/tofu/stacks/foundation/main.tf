module "cloudflare_dns" {
  source = "../../modules/cloudflare-dns"

  zone_id                   = var.cloudflare_zone_id
  domain                    = var.domain
  vercel_apex_ip            = var.vercel_apex_ip
  fly_api_target            = var.fly_api_target
  fly_acme_challenge_target = var.fly_acme_challenge_target
  resend_dkim_public_key    = var.resend_dkim_public_key
  resend_mx_target          = var.resend_mx_target
  dmarc_value               = var.dmarc_value
}

module "neon" {
  source = "../../modules/neon"

  project_name            = var.neon_project_name
  region_id               = "aws-us-east-1"
  pg_version              = 17
  autoscaling_min_cu      = 0.25
  autoscaling_max_cu      = 2
  suspend_timeout_seconds = 300
}

module "cloudamqp" {
  source = "../../modules/cloudamqp"

  instance_name = var.cloudamqp_instance_name
  plan          = "lemur"
  region        = "amazon-web-services::us-east-1"
}
