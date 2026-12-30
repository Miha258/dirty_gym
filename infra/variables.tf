variable "name" {
  type    = string
  default = "gym"
}

variable "ssh_public_key" {
  description = "Вміст публічного SSH-ключа"
  type        = string
}

variable "admin_cidrs" {
  description = "Звідки дозволено SSH і Kubernetes API, наприклад [\"203.0.113.7/32\"]"
  type        = list(string)
  validation {
    condition     = length(var.admin_cidrs) > 0 && alltrue([for c in var.admin_cidrs : can(cidrhost(c, 0)) && !endswith(c, "/0")])
    error_message = "Потрібна хоча б одна адреса у форматі CIDR; відкривати доступ усьому інтернету (/0) не можна."
  }
}

variable "server_type" {
  description = "Тип сервера, від 4 vCPU і 8 ГБ. Наявність і ціна залежать від локації: hcloud server-type list"
  type        = string
}

variable "load_balancer_type" {
  type    = string
  default = "lb11"
}

variable "k3s_version" {
  type    = string
  default = "v1.37.4+k3s1"
}

variable "servers" {
  description = "Вузол → локація та адреса в приватній мережі. Три різні дата-центри, усі в ЄС"
  type        = map(object({ location = string, ip = string }))
  default = {
    "1" = { location = "fsn1", ip = "10.0.1.11" }
    "2" = { location = "nbg1", ip = "10.0.1.12" }
    "3" = { location = "hel1", ip = "10.0.1.13" }
  }
}
