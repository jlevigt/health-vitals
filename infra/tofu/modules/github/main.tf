# GitHub repository governance for Health Vitals:
# - Restricts the `production` Actions Environment exclusively to `main`.
# - Enforces PR + green CI ruleset on `refs/heads/main`.
# Environment secrets (DATABASE_URL_DIRECT, FLY_API_TOKEN_*) are rotated out-of-band.

resource "github_repository_environment" "production" {
  repository  = var.repository
  environment = var.production_environment_name

  deployment_branch_policy {
    protected_branches     = false
    custom_branch_policies = true
  }
}

resource "github_repository_environment_deployment_policy" "production_main" {
  repository     = var.repository
  environment    = github_repository_environment.production.environment
  branch_pattern = "main"
}

resource "github_repository_ruleset" "main_protection" {
  name        = "main-branch-protection"
  repository  = var.repository
  target      = "branch"
  enforcement = "active"

  conditions {
    ref_name {
      include = ["refs/heads/main"]
      exclude = []
    }
  }

  rules {
    deletion                = true
    non_fast_forward        = true
    required_linear_history = true

    pull_request {
      dismiss_stale_reviews_on_push     = true
      required_approving_review_count   = var.required_approving_review_count
      require_last_push_approval        = false
      required_review_thread_resolution = false
    }

    required_status_checks {
      strict_required_status_checks_policy = true

      dynamic "required_check" {
        for_each = var.required_status_checks
        content {
          context = required_check.value
        }
      }
    }
  }
}
