variable "name" {
  type    = string
  default = "tehcman"
}

variable "region" {
  type    = string
  default = "eu-central-2" # Zürich
}

variable "db_password" {
  type      = string
  sensitive = true
}

variable "admin_email" {
  type = string
}

variable "admin_setup_code" {
  type      = string
  sensitive = true
}

variable "allowed_origins" {
  type    = string
  default = ""
}
