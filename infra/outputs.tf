output "load_balancer_ipv4" {
  description = "A-запис домену"
  value       = hcloud_load_balancer.main.ipv4
}

output "load_balancer_ipv6" {
  description = "AAAA-запис домену"
  value       = hcloud_load_balancer.main.ipv6
}

output "nodes" {
  value = { for k, s in hcloud_server.node : s.name => s.ipv4_address }
}
