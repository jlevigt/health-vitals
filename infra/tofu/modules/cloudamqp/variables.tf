variable "instance_name" {
  description = "CloudAMQP instance name."
  type        = string
  default     = "health-vitals-prod"
}

variable "plan" {
  description = "CloudAMQP instance plan (lemur = Little Lemur free tier)."
  type        = string
  default     = "lemur"
}

variable "region" {
  description = "CloudAMQP region (co-located with Neon aws-us-east-1 and Fly.io iad)."
  type        = string
  default     = "amazon-web-services::us-east-1"
}

variable "tags" {
  description = "Optional tags for the CloudAMQP instance."
  type        = list(string)
  default     = ["health-vitals", "production"]
}
