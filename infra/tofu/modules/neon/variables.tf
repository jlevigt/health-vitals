variable "project_name" {
  description = "Neon project name."
  type        = string
  default     = "health-vitals"
}

variable "region_id" {
  description = "Neon region ID (co-located with Fly.io iad and CloudAMQP us-east-1)."
  type        = string
  default     = "aws-us-east-1"
}

variable "pg_version" {
  description = "PostgreSQL major version."
  type        = number
  default     = 17
}

variable "autoscaling_min_cu" {
  description = "Minimum compute units for Neon autoscaling."
  type        = number
  default     = 0.25

  validation {
    condition     = var.autoscaling_min_cu >= 0.25
    error_message = "autoscaling_min_cu must be at least 0.25."
  }
}

variable "autoscaling_max_cu" {
  description = "Maximum compute units for Neon autoscaling."
  type        = number
  default     = 2

  validation {
    condition     = var.autoscaling_max_cu >= var.autoscaling_min_cu
    error_message = "autoscaling_max_cu must be greater than or equal to autoscaling_min_cu."
  }
}

variable "suspend_timeout_seconds" {
  description = "Idle timeout in seconds before compute scales to zero."
  type        = number
  default     = 300
}
