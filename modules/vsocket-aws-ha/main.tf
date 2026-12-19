resource "cato_socket_site" "aws-site" {
  connection_type = var.connection_type
  description     = var.site_description
  name            = var.site_name
  native_range = {
    native_network_range = var.native_network_range_primary
    local_ip             = var.lan_local_primary_ip
  }
  site_location = local.cur_site_location
  site_type     = var.site_type
}

# AWS HA IAM role configuration
resource "aws_iam_role" "cato_ha_role" {
  name        = "Cato-HA-Role-${local.sanitized_name}"
  description = "To allow vSocket HA route management"
  assume_role_policy = jsonencode({
    Version = "2012-10-17",
    Statement = [{
      Effect = "Allow"
      Action = "sts:AssumeRole"
      Principal = {
        Service = "ec2.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_policy" "cato_ha_policy" {
  name = "Cato-HA-Role-Policy-${local.sanitized_name}"
  policy = jsonencode({
    Version = "2012-10-17",
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "ec2:CreateRoute",
          "ec2:DescribeRouteTables",
          "ec2:ReplaceRoute"
        ]
        Resource = "*"
      },
    ]
  })
}

resource "aws_iam_role_policy_attachment" "cato_ha_attach" {
  role       = aws_iam_role.cato_ha_role.name
  policy_arn = aws_iam_policy.cato_ha_policy.arn
}

resource "aws_iam_instance_profile" "cato_ha_instance_profile" {
  name = "Cato-HA-Role-${local.sanitized_name}"
  role = aws_iam_role.cato_ha_role.name
}

# Create Primary vSocket Virtual Machine
resource "aws_instance" "primary_vsocket" {
  tenancy              = "default"
  ami                  = data.aws_ami.vsocket.id
  key_name             = var.key_pair
  instance_type        = var.instance_type
  user_data_base64     = base64encode(local.primary_serial[0])
  iam_instance_profile = aws_iam_instance_profile.cato_ha_instance_profile.name
  # Network Interfaces
  # MGMTENI
  primary_network_interface {
    network_interface_id = var.mgmt_eni_primary_id
  }
  ebs_block_device {
    device_name = "/dev/sda1"
    volume_size = var.ebs_disk_size
    volume_type = var.ebs_disk_type
    encrypted   = true
  }
  tags = merge(var.tags, {
    Name = "${var.site_name}-vSocket-Primary"
  })

  lifecycle {
    ignore_changes = [ami]
  }
}

# WANENI
resource "aws_network_interface_attachment" "wan-primary-int" {
  instance_id          = aws_instance.primary_vsocket.id
  network_interface_id = var.wan_eni_primary_id
  device_index         = 1
}

# LANENI
resource "aws_network_interface_attachment" "lan-primary-int" {
  instance_id          = aws_instance.primary_vsocket.id
  network_interface_id = var.lan_eni_primary_id
  device_index         = 2
}

## vSocket Instance
resource "aws_instance" "secondary_vsocket" {
  tenancy              = "default"
  ami                  = data.aws_ami.vsocket.id
  key_name             = var.key_pair
  instance_type        = var.instance_type
  user_data_base64     = base64encode(try(local.secondary_serial[0], ""))
  iam_instance_profile = aws_iam_instance_profile.cato_ha_instance_profile.name
  # Network Interfaces
  # MGMTENI
  primary_network_interface {
    network_interface_id = var.mgmt_eni_secondary_id
  }
  ebs_block_device {
    device_name = "/dev/sda1"
    volume_size = var.ebs_disk_size
    volume_type = var.ebs_disk_type
    encrypted   = true
  }
  tags = merge(var.tags, {
    Name = "${var.site_name}-vSocket-Secondary"
  })

  lifecycle {
    ignore_changes = [ami]
    precondition {
      condition     = length(local.secondary_serial) > 0 || !var.ctfc_require_secondary
      error_message = "Cato has no secondary vSocket for this site yet. The Cato TF Console adds it before this step."
    }
  }
}

# WANENI
resource "aws_network_interface_attachment" "wan-secondary-int" {
  instance_id          = aws_instance.secondary_vsocket.id
  network_interface_id = var.wan_eni_secondary_id
  device_index         = 1
}

# LANENI
resource "aws_network_interface_attachment" "lan-secondary-int" {
  instance_id          = aws_instance.secondary_vsocket.id
  network_interface_id = var.lan_eni_secondary_id
  device_index         = 2
}

resource "cato_license" "license" {
  depends_on = [aws_instance.secondary_vsocket]
  count      = var.license_id == null ? 0 : 1
  site_id    = cato_socket_site.aws-site.id
  license_id = var.license_id
  bw         = var.license_bw == null ? null : var.license_bw
}

resource "cato_network_range" "routedNetworks" {
  for_each        = var.routed_networks
  site_id         = cato_socket_site.aws-site.id
  name            = each.key # The name is the key from the map item.
  range_type      = "Routed"
  subnet          = each.value.subnet # The subnet is the value from the map item.
  interface_index = each.value.interface_index
  depends_on      = [aws_instance.secondary_vsocket]
}
