#!/usr/bin/env bash
# One-command deploy from Google Cloud Shell (https://shell.cloud.google.com).
# Usage (from the repo root):  bash scripts/cloudshell-deploy.sh
# Cloud Shell is already signed in as you, so no service-account key is needed.
set -euo pipefail

PROJECT="${PROJECT:-ops-crm-prod-d673f}"
SECRETS=(TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN QUO_API_KEY QUO_WEBHOOK_SECRET
         QBO_CLIENT_ID QBO_CLIENT_SECRET QBO_WEBHOOK_VERIFIER MAPS_API_KEY)
BASE="https://us-central1-${PROJECT}.cloudfunctions.net"

cd "$(dirname "$0")/.."
step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }

step "Node 22"
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm install 22 >/dev/null && nvm use 22 >/dev/null
fi
node --version

step "Google Cloud project: $PROJECT"
gcloud config set project "$PROJECT" >/dev/null
gcloud services enable secretmanager.googleapis.com

step "Function secrets (missing ones get the placeholder UNSET)"
for name in "${SECRETS[@]}"; do
  if gcloud secrets describe "$name" >/dev/null 2>&1; then
    echo "  $name: exists"
  else
    printf 'UNSET' | gcloud secrets create "$name" --data-file=- --replication-policy=automatic >/dev/null
    echo "  $name: created (placeholder)"
  fi
done

step "Installing packages"
npm ci --no-audit --no-fund

step "Firebase sign-in"
if ! npx firebase projects:list >/dev/null 2>&1; then
  npx firebase login --no-localhost
fi

step "Deploying rules, indexes, functions and hosting (takes 5-10 minutes)"
LOG="$(mktemp)"
if ! npx firebase deploy --project "$PROJECT" --force 2>&1 | tee "$LOG"; then
  if grep -qiE "blaze|billing" "$LOG"; then
    printf '\n\033[1;31mThe project needs the Blaze (pay-as-you-go) plan for Cloud Functions.\033[0m\n'
    echo "Upgrade at https://console.firebase.google.com/project/${PROJECT}/usage/details then run this script again."
  fi
  echo "Deploy failed. Copy the error lines above and send them to Claude."
  exit 1
fi

cat <<DONE

$(printf '\033[1;32mDeployed.\033[0m')
  App:              https://${PROJECT}.web.app
  First admin:      https://${PROJECT}.web.app/setup
  Quo webhook:      ${BASE}/smsInbound
  QBO webhook:      ${BASE}/qboWebhook
  QBO redirect URI: ${BASE}/qboCallback

Add a real key later (then run this script again):
  printf '%s' 'YOUR_VALUE' | gcloud secrets versions add QUO_API_KEY --data-file=-
DONE
