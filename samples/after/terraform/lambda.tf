data "aws_iam_policy_document" "resolver" {
  statement {
    actions   = ["dynamodb:GetItem"]
    resources = [aws_dynamodb_table.routing_config.arn]
  }
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.queue_resolver.arn}:*"]
  }
}

resource "aws_lambda_function" "queue_resolver" {
  function_name                  = "queue-resolver"
  role                           = aws_iam_role.resolver.arn
  runtime                        = "python3.14"
  handler                        = "app.lambda_handler"
  filename                       = "queue-resolver.zip"
  timeout                        = 5
  memory_size                    = 512
  reserved_concurrent_executions = 50
  tracing_config {
    mode = "Active"
  }
  environment {
    variables = {
      ROUTING_TABLE = aws_dynamodb_table.routing_config.name
    }
  }
}

resource "aws_connect_lambda_function_association" "queue_resolver" {
  instance_id  = aws_connect_instance.this.id
  function_arn = aws_lambda_function.queue_resolver.arn
}

resource "aws_lambda_permission" "connect" {
  statement_id   = "AllowConnect"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.queue_resolver.function_name
  principal      = "connect.amazonaws.com"
  source_arn     = aws_connect_instance.this.arn
  source_account = data.aws_caller_identity.this.account_id
}

resource "aws_cloudwatch_log_group" "queue_resolver" {
  name              = "/aws/lambda/queue-resolver"
  retention_in_days = 400
  kms_key_id        = aws_kms_key.connect.arn
}

resource "aws_cloudwatch_metric_alarm" "resolver_errors" {
  alarm_name          = "shared-chat-resolver-errors-${var.env}"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { FunctionName = aws_lambda_function.queue_resolver.function_name }
}

resource "aws_api_gateway_method" "token" {
  rest_api_id   = aws_api_gateway_rest_api.chat.id
  resource_id   = aws_api_gateway_resource.token.id
  http_method   = "POST"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = aws_api_gateway_authorizer.members.id
}

resource "aws_api_gateway_stage" "prod" {
  rest_api_id   = aws_api_gateway_rest_api.chat.id
  deployment_id = aws_api_gateway_deployment.chat.id
  stage_name    = "prod"
  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.api.arn
    format          = jsonencode({ requestId = "$context.requestId", status = "$context.status" })
  }
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/apigateway/chat"
  retention_in_days = 400
  kms_key_id        = aws_kms_key.connect.arn
}

resource "aws_api_gateway_method_settings" "all" {
  rest_api_id = aws_api_gateway_rest_api.chat.id
  stage_name  = aws_api_gateway_stage.prod.stage_name
  method_path = "*/*"
  settings {
    throttling_rate_limit  = 5
    throttling_burst_limit = 8
  }
}

resource "aws_wafv2_web_acl_association" "chat" {
  resource_arn = aws_api_gateway_stage.prod.arn
  web_acl_arn  = aws_wafv2_web_acl.chat.arn
}
