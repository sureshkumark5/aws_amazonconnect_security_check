resource "aws_iam_role_policy" "lambda" {
  name = "lambda-access"
  role = aws_iam_role.lambda.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["dynamodb:*", "connect:*", "logs:*"]
      Resource = "*"
    }]
  })
}

resource "aws_lambda_function" "chat_token" {
  function_name = "chat-token"
  role          = aws_iam_role.lambda.arn
  runtime       = "nodejs20.x"
  handler       = "index.handler"
  filename      = "chat-token.zip"
  timeout       = 30
  environment {
    variables = {
      INSTANCE_ID        = aws_connect_instance.this.id
      WIDGET_SIGNING_KEY = var.widget_key
    }
  }
}

resource "aws_lambda_function" "queue_resolver" {
  function_name = "queue-resolver"
  role          = aws_iam_role.lambda.arn
  runtime       = "python3.9"
  handler       = "app.lambda_handler"
  filename      = "queue-resolver.zip"
  timeout       = 60
}

resource "aws_lambda_permission" "connect" {
  statement_id  = "AllowConnect"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.queue_resolver.function_name
  principal     = "connect.amazonaws.com"
}

resource "aws_cloudwatch_log_group" "queue_resolver" {
  name = "/aws/lambda/queue-resolver"
}

resource "aws_apigatewayv2_route" "token" {
  api_id    = aws_apigatewayv2_api.chat.id
  route_key = "POST /token"
  target    = "integrations/${aws_apigatewayv2_integration.token.id}"
}

resource "aws_apigatewayv2_stage" "prod" {
  api_id      = aws_apigatewayv2_api.chat.id
  name        = "prod"
  auto_deploy = true
}
