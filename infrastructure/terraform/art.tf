data "aws_caller_identity" "current" {}

resource "aws_s3_bucket" "art" {
  bucket = "${local.prefix}-art-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "art" {
  bucket = aws_s3_bucket.art.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "art" {
  bucket = aws_s3_bucket.art.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}


resource "aws_s3_bucket_cors_configuration" "art" {
  bucket = aws_s3_bucket.art.id
  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT"]
    allowed_origins = [local.runtime_config.appBaseUrl, "https://presswright.ahara.io"]
    max_age_seconds = 600
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "art" {
  bucket = aws_s3_bucket.art.id
  rule {
    id     = "expire-staged-art"
    status = "Enabled"
    filter { prefix = "staging/" }
    expiration { days = 1 }
  }
}
