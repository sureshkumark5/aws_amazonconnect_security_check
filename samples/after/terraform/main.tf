terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
  backend "s3" {
    bucket       = "harbor-tf-state"
    key          = "connect/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    kms_key_id   = "alias/terraform-state"
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      app                 = "chat"
      lob                 = "shared"
      env                 = var.env
      owner               = "connect-platform"
      data-classification = "phi"
    }
  }
}

data "aws_caller_identity" "this" {}

resource "aws_kms_key" "connect" {
  description         = "Connect recordings, transcripts, tables and logs"
  enable_key_rotation = true
}

resource "aws_connect_instance" "this" {
  identity_management_type  = "SAML"
  inbound_calls_enabled     = true
  outbound_calls_enabled    = true
  instance_alias            = "harbor-health-${var.env}"
  contact_flow_logs_enabled = true
}

resource "aws_s3_bucket" "transcripts" {
  bucket = "harbor-chat-transcripts-${var.env}"
}

resource "aws_s3_bucket_public_access_block" "transcripts" {
  bucket                  = aws_s3_bucket.transcripts.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "transcripts" {
  bucket = aws_s3_bucket.transcripts.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_policy" "transcripts" {
  bucket = aws_s3_bucket.transcripts.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "TlsOnly"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.transcripts.arn, "${aws_s3_bucket.transcripts.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
}

resource "aws_connect_instance_storage_config" "chat" {
  instance_id   = aws_connect_instance.this.id
  resource_type = "CHAT_TRANSCRIPTS"
  storage_config {
    storage_type = "S3"
    s3_config {
      bucket_name   = aws_s3_bucket.transcripts.id
      bucket_prefix = "chat"
      encryption_config {
        encryption_type = "KMS"
        key_id          = aws_kms_key.connect.arn
      }
    }
  }
}

resource "aws_dynamodb_table" "routing_config" {
  name                        = "routing-config"
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "lob"
  stream_enabled              = true
  stream_view_type            = "NEW_AND_OLD_IMAGES"
  deletion_protection_enabled = true
  attribute {
    name = "lob"
    type = "S"
  }
  point_in_time_recovery {
    enabled = true
  }
  server_side_encryption {
    enabled     = true
    kms_key_arn = aws_kms_key.connect.arn
  }
  replica {
    region_name = "us-west-2"
  }
}

resource "aws_connect_contact_flow" "master" {
  instance_id = aws_connect_instance.this.id
  name        = "shared-chat-master-${var.env}"
  type        = "CONTACT_FLOW"
  content = templatefile("../flows/master-chat-flow.json", {
    customer_queue_flow_arn = var.customer_queue_flow_arn
    disconnect_flow_arn     = var.disconnect_flow_arn
    hours_arn               = var.hours_arn
    queue_resolver_arn      = aws_lambda_function.queue_resolver.arn
    lex_bot_alias_arn       = var.lex_bot_alias_arn
    default_queue_arn       = var.default_queue_arn
  })
}
