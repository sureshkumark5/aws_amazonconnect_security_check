terraform {
  backend "s3" {
    bucket         = "harbor-tf-state"
    key            = "connect/terraform.tfstate"
    region         = "us-east-1"
    dynamodb_table = "terraform-locks"
  }
}

provider "aws" {
  region = "us-east-1"
}

resource "aws_connect_instance" "this" {
  identity_management_type  = "CONNECT_MANAGED"
  inbound_calls_enabled     = true
  outbound_calls_enabled    = true
  instance_alias            = "harbor-health"
  contact_flow_logs_enabled = false
}

resource "aws_s3_bucket" "transcripts" {
  bucket = "harbor-chat-transcripts"
}

resource "aws_connect_instance_storage_config" "chat" {
  instance_id   = aws_connect_instance.this.id
  resource_type = "CHAT_TRANSCRIPTS"
  storage_config {
    storage_type = "S3"
    s3_config {
      bucket_name   = aws_s3_bucket.transcripts.id
      bucket_prefix = "chat"
    }
  }
}

resource "aws_dynamodb_table" "routing_config" {
  name         = "RoutingConfig"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "lob"
  attribute {
    name = "lob"
    type = "S"
  }
}

resource "aws_dynamodb_table" "holiday_hours" {
  name         = "HolidayHours"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "date"
  attribute {
    name = "date"
    type = "S"
  }
}

resource "aws_connect_contact_flow" "master" {
  instance_id = aws_connect_instance.this.id
  name        = "Master Chat Flow"
  type        = "CONTACT_FLOW"
  filename    = "../flows/master-chat-flow.json"
}
