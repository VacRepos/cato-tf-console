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
| vsocket-aws-ha | github.com/catonetworks/terraform-cato-vsocket-aws-ha | 4d4dbb9dca8d8f387737c48ab0100326a6d040ce |
| vsocket-aws-ha-vpc | github.com/catonetworks/terraform-cato-vsocket-aws-ha-vpc | ddfa47eb9814701509c75c3451cd54c6e9956792 |
| vsocket-azure-ha | github.com/catonetworks/terraform-cato-vsocket-azure-ha | 67f91144c275d366471595887bd4f1c257dfb04e |
| vsocket-azure-ha-vnet | github.com/catonetworks/terraform-cato-vsocket-azure-ha-vnet | 892d373fb2773f790b16801f0bc1b4a2e8ba22fd |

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

### HA modules (two vSockets in one site)

Cato's HA modules run several shell steps between resources. They are all removed;
the Cato TF Console does them itself and applies the module in three Terraform steps
(server/tf.js, `applyCloudHa`). Each step's plan is checked against the plan the user
approved.

- **vsocket-aws-ha, vsocket-aws-ha-vpc:** removed `null_resource.primary_reboot_once` and
  `secondary_reboot_once` (`aws ec2 reboot-instances`; the console reboots through the EC2 API),
  `null_resource.sleep_500_seconds`, `sleep_30_seconds` and `sleep_300_seconds-HA` (the console
  waits until Cato reports the vSocket connected / the secondary's serial), and
  `terraform_data.configure_secondary_aws_vsocket` (a curl call to the Cato API mutation
  `addSecondaryAwsVSocket` with the API key on the command line; the console sends the same
  mutation itself). `data.cato_accountSnapshotSite.aws-site-2` (only there to wait) is removed;
  routed ranges depend on the secondary instance instead. Variables `token`, `account_id` and
  `baseurl` are removed (only the curl call used them), and the `templates/` folder with it.
- **vsocket-azure-ha:** removed `null_resource.delay-300`, `sleep_30_seconds` and
  `configure_secondary_azure_vsocket` (curl to `addSecondaryAzureVSocket`; the console sends it).
  `null_resource.delay` (`sleep 10`) is now `time_sleep.delay`, and `sleep_before_delete`
  (`sleep 10` on destroy) is `time_sleep.sleep_before_delete`. `hashicorp/time` and
  `hashicorp/random` added to `required_providers`. Same three variables removed.
  The reboots stay: they run inside the VMs through Azure run commands, not on the user's computer.
- **vsocket-azure-ha-vnet:** calls `../vsocket-azure-ha`; no `token`/`account_id`.
- **All four:** a variable `ctfc_require_secondary` (default true). The secondary VM has a
  precondition that Cato already lists the secondary vSocket, unless it is false (only for the
  preview plan the user approves). Its serial is read with `try(…, "")` so that preview works
  before the secondary exists.

Only the `.tf` files were copied (no READMEs, examples or images).
