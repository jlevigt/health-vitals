# Neon PostgreSQL project & default compute autoscaling configuration.
# Note: Object Storage bucket declarations ("lab-reports") and 7-day preview
# branch TTL policies remain managed by @neon/config/v1 in root `neon.ts`.

resource "neon_project" "this" {
  name                     = var.project_name
  region_id                = var.region_id
  pg_version               = var.pg_version
  autoscaling_limit_min_cu = var.autoscaling_min_cu
  autoscaling_limit_max_cu = var.autoscaling_max_cu
  suspend_timeout_seconds  = var.suspend_timeout_seconds

  lifecycle {
    prevent_destroy = true
  }
}
