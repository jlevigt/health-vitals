# Managed RabbitMQ broker (CloudAMQP Little Lemur).
# API and Worker automatically assert the durable `file_processing` queue on startup.

resource "cloudamqp_instance" "this" {
  name   = var.instance_name
  plan   = var.plan
  region = var.region
  tags   = var.tags

  lifecycle {
    prevent_destroy = true
  }
}
