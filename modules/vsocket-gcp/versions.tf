terraform {
  required_providers {
    time = {
      source  = "hashicorp/time"
      version = ">= 0.9.0"
    }
    cato = {
      source  = "catonetworks/cato"
      version = ">= 0.0.73"
    }
  }
  required_version = ">= 1.5"
}
