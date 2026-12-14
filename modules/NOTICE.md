# Cato vSocket modules (vendored)

These folders are copies of Cato Networks' Terraform modules for vSocket sites,
licensed under the Apache License 2.0 (see the LICENSE file in each folder).
The console copies the module a deployment uses into that deployment's own
Terraform folder, so a later update of the console never changes a deployed site.

| Folder | Source | Commit |
|---|---|---|
| vsocket-aws | github.com/catonetworks/terraform-cato-vsocket-aws | 43bdae0256d3d49c10df8303aa3feefba81cf43c |
| vsocket-aws-vpc | github.com/catonetworks/terraform-cato-vsocket-aws-vpc | de120eaeecfcb208b5a88aaf4354e108249d435b |
| vsocket-azure | github.com/catonetworks/terraform-cato-vsocket-azure | 1ac2d7a044f448492c5dd5b278f71c61fd39f07f |
| vsocket-azure-vnet | github.com/catonetworks/terraform-cato-vsocket-azure-vnet | 0577ae6eb9ff824422b09597169f24388cad8a62 |
| vsocket-gcp | github.com/catonetworks/terraform-cato-vsocket-gcp | 70dc0fe4fdac289cdf44b946130e4bf3dc47d60f |
| vsocket-gcp-vpc | github.com/catonetworks/terraform-cato-vsocket-gcp-vpc | 2727f6a957087eaf436564faf8f9f043c27ed342 |

## Changes made here

Each one removes a step that ran a shell command on the user's computer, which
fails in Windows CMD (no `sleep`) and needs the AWS CLI:

- **vsocket-aws:** `null_resource.reboot_once` (`sleep 15 && aws ec2 reboot-instances …`)
  is removed. The console reboots the instance through the EC2 API after apply.
- **vsocket-azure:** `null_resource.sleep_before_delete` (`sleep 10` on destroy) is now
  `time_sleep.sleep_before_delete` with `destroy_duration = "10s"`.
- **vsocket-gcp:** `null_resource.destroy_delay` (`sleep 30` on destroy) is now
  `time_sleep.destroy_delay` with `destroy_duration = "30s"`.
- **vsocket-aws-vpc, vsocket-azure-vnet, vsocket-gcp-vpc:** call the local copy
  (`source = "../vsocket-…"`) instead of the Terraform Registry.
- **vsocket-azure, vsocket-gcp:** `hashicorp/time` added to `required_providers`.

Only the `.tf` files were copied (no READMEs, examples or images).
