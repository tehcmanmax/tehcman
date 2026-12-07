output "alb_url" {
  value = "http://${aws_lb.app.dns_name}"
}

output "ecr_web_repo" {
  value = aws_ecr_repository.web.repository_url
}

output "ecr_api_repo" {
  value = aws_ecr_repository.api.repository_url
}
