locals {
  first_ip = var.servers["1"].ip
}

resource "random_password" "k3s_token" {
  length  = 48
  special = false
}

resource "hcloud_ssh_key" "admin" {
  name       = var.name
  public_key = var.ssh_public_key
}

# ── Мережа ───────────────────────────────────────────────────────────────
resource "hcloud_network" "main" {
  name     = var.name
  ip_range = "10.0.0.0/16"
}

resource "hcloud_network_subnet" "main" {
  network_id   = hcloud_network.main.id
  type         = "cloud"
  network_zone = "eu-central"
  ip_range     = "10.0.1.0/24"
}

# Діє на публічні адреси. 80/443 тут навмисно закриті: трафік іде лише через балансувальник.
resource "hcloud_firewall" "nodes" {
  name = "${var.name}-nodes"
  dynamic "rule" {
    for_each = { ssh = "22", kubernetes = "6443" }
    content {
      description = rule.key
      direction   = "in"
      protocol    = "tcp"
      port        = rule.value
      source_ips  = var.admin_cidrs
    }
  }
}

# ── Вузли ────────────────────────────────────────────────────────────────
resource "hcloud_server" "node" {
  for_each     = var.servers
  name         = "${var.name}-${each.key}"
  location     = each.value.location
  server_type  = var.server_type
  image        = "ubuntu-24.04"
  ssh_keys     = [hcloud_ssh_key.admin.id]
  firewall_ids = [hcloud_firewall.nodes.id]
  labels       = { cluster = var.name }

  # На дисках лежить база: випадкове destroy має впасти з помилкою
  delete_protection  = true
  rebuild_protection = true

  network {
    network_id = hcloud_network.main.id
    ip         = each.value.ip
    alias_ips  = []
  }

  user_data = templatefile("${path.module}/cloud-init.yaml.tftpl", {
    common  = file("${path.module}/k3s-common.yaml")
    version = var.k3s_version
    token   = random_password.k3s_token.result
    ip      = each.value.ip
    join    = each.key == "1" ? "" : "https://${local.first_ip}:6443"
  })

  lifecycle {
    # Зміна cloud-init не повинна перестворювати вузол із даними; оновлення k3s: README
    ignore_changes = [user_data, image, ssh_keys]
  }
  depends_on = [hcloud_network_subnet.main]
}

# ── Балансувальник ───────────────────────────────────────────────────────
resource "hcloud_load_balancer" "main" {
  name               = var.name
  load_balancer_type = var.load_balancer_type
  location           = var.servers["1"].location
  algorithm {
    type = "least_connections"
  }
}

resource "hcloud_load_balancer_network" "main" {
  load_balancer_id = hcloud_load_balancer.main.id
  subnet_id        = hcloud_network_subnet.main.id
}

resource "hcloud_load_balancer_target" "nodes" {
  type             = "label_selector"
  load_balancer_id = hcloud_load_balancer.main.id
  label_selector   = "cluster=${var.name}"
  use_private_ip   = true
  depends_on       = [hcloud_load_balancer_network.main, hcloud_server.node]
}

# TLS завершує Traefik; справжню адресу клієнта передає PROXY protocol
resource "hcloud_load_balancer_service" "web" {
  for_each         = { "80" = 30080, "443" = 30443 }
  load_balancer_id = hcloud_load_balancer.main.id
  protocol         = "tcp"
  listen_port      = tonumber(each.key)
  destination_port = each.value
  proxyprotocol    = true
  health_check {
    protocol = "tcp"
    port     = each.value
    interval = 3
    timeout  = 2
    retries  = 2
  }
}
