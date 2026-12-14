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
    azurerm = {
      source  = "hashicorp/azurerm"
      version = ">= 4.71.0"
    }
  }
  required_version = ">= 1.5"
}
