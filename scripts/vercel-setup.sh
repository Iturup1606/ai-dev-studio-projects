#!/usr/bin/env bash
# Настройка env на Vercel + production redeploy.
# Требуется: vercel login (или VERCEL_TOKEN в окружении)
#
#   npm run vercel:setup
#   VERCEL_TOKEN=re_xxx npm run vercel:setup   # без интерактива

set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v vercel >/dev/null 2>&1; then
  echo "Устанавливаю Vercel CLI..."
  npm install -g vercel@latest
fi

if [[ -z "${VERCEL_TOKEN:-}" ]]; then
  if ! vercel whoami >/dev/null 2>&1; then
    echo "Сначала выполните: vercel login"
    exit 1
  fi
fi

if [[ ! -f .vercel/project.json ]]; then
  echo "Привязка проекта (выберите age-of-blood / ageofblood)..."
  vercel link --yes
fi

add_env() {
  local key="$1"
  local value="$2"
  local sensitive="${3:-0}"
  echo "→ $key"
  if [[ "$sensitive" == "1" ]]; then
    printf '%s' "$value" | vercel env add "$key" production --force 2>/dev/null \
      || printf '%s' "$value" | vercel env add "$key" production
  else
    vercel env rm "$key" production -y 2>/dev/null || true
    printf '%s' "$value" | vercel env add "$key" production
  fi
}

echo ""
echo "=== Real Shop (DRY RUN) ==="
add_env REAL_SHOP_ENABLED 1
add_env REAL_SHOP_NETWORK mainnet-beta
add_env REAL_SHOP_RPC_URL https://api.mainnet-beta.solana.com
add_env REAL_SHOP_TREASURY_ADDRESS 4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A
add_env REAL_SHOP_SOL_ENABLED 1
add_env REAL_SHOP_USDC_ENABLED 1
add_env REAL_SHOP_DRY_RUN 1

echo ""
echo "=== Preregister (Resend) ==="
if [[ -n "${RESEND_API_KEY:-}" ]]; then
  add_env RESEND_API_KEY "$RESEND_API_KEY" 1
else
  echo "⚠️  RESEND_API_KEY не задан — пропуск (добавьте вручную в Vercel)"
fi
add_env PREREG_FROM_EMAIL "Age of Blood <noreply@mail.ageofblood.net>"
add_env PREREG_ADMIN_EMAIL fortuna280613@gmail.com
add_env PREREG_GAME_URL https://ageofblood.net

echo ""
echo "=== Production deploy ==="
vercel deploy --prod --yes

echo ""
echo "=== Проверка dry run ==="
sleep 5
API_URL=https://ageofblood.net npm run check:real-shop
