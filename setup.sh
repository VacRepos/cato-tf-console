#!/usr/bin/env bash
# macOS / Linux: downloads Terraform into ./bin and verifies its checksum.
set -euo pipefail
cd "$(dirname "$0")"
V="${TF_VERSION:-1.6.6}"
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"; ARCH="$(uname -m)"
case "$ARCH" in x86_64) ARCH=amd64;; arm64|aarch64) ARCH=arm64;; esac
mkdir -p bin
[ -x bin/terraform ] && { echo "Terraform already in ./bin"; bin/terraform version; exit 0; }
N="terraform_${V}_${OS}_${ARCH}.zip"; B="https://releases.hashicorp.com/terraform/${V}"
curl -fsSLo "/tmp/$N" "$B/$N"; curl -fsSLo /tmp/tf_sums "$B/terraform_${V}_SHA256SUMS"
EXP="$(grep " $N\$" /tmp/tf_sums | cut -d' ' -f1)"; ACT="$(shasum -a 256 "/tmp/$N" | cut -d' ' -f1)"
[ "$EXP" = "$ACT" ] || { echo "Checksum mismatch. Not installing."; exit 1; }
unzip -o -q "/tmp/$N" -d bin && rm -f "/tmp/$N" /tmp/tf_sums
bin/terraform version
