#!/usr/bin/env bash
# GitHub Actions bunu çalıştırır: programı sunucuya kopyalar ve sunucu/kur.sh'yi başlatır. Bilgiler GitHub gizli kayıtlarından gelir.
set -euo pipefail
cd "$(dirname "$0")/.."
dur() { echo "::error::$*"; exit 1; }
temiz() { printf '%s' "${1:-}" | tr -d ' \r\n'; }
ip=$(temiz "${SUNUCU_IP:-}"); alan=$(temiz "${ALAN_ADI:-}" | sed -E 's#^https?://##; s#/.*$##' | tr 'A-Z' 'a-z'); kim=$(temiz "${SUNUCU_KULLANICI:-}"); kim=${kim:-root}; kapi=$(temiz "${SUNUCU_PORT:-}"); kapi=${kapi:-22}; panel=$(temiz "${PANEL_SIFRESI:-}")
[[ "$ip" =~ ^[A-Za-z0-9.:-]+$ && "$ip" != -* ]] || dur "SUNUCU_IP yazılmamış veya hatalı. Örnek: 203.0.113.10"
[[ "$alan" =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || dur "ALAN_ADI yazılmamış veya hatalı. Örnek: merkez.alanadi.com"
[[ "$kim" =~ ^[a-z_][a-z0-9_-]*$ && "$kapi" =~ ^[0-9]+$ ]] || dur "SUNUCU_KULLANICI veya SUNUCU_PORT hatalı"
[[ -z "$panel" || "$panel" =~ ^[A-Za-z0-9]{12,64}$ ]] || dur "PANEL_SIFRESI en az 12 karakter olmalı; yalnız harf (Türkçe harf olmadan) ve rakam kullanın"
[ -n "${SUNUCU_SIFRE:-}${SUNUCU_ANAHTARI:-}" ] || dur "SUNUCU_SIFRE veya SUNUCU_ANAHTARI yazılmamış"

gecici=$(mktemp -d); trap 'rm -rf "$gecici"' EXIT; chmod 700 "$gecici"
secenek=(-p "$kapi" -o ConnectTimeout=20 -o ServerAliveInterval=30 -o StrictHostKeyChecking=accept-new -o "UserKnownHostsFile=$gecici/known" -o LogLevel=ERROR)
if [ -n "${SUNUCU_KIMLIGI:-}" ]; then printf '%s\n' "$SUNUCU_KIMLIGI" > "$gecici/known"; secenek+=(-o StrictHostKeyChecking=yes); fi
if [ -n "${SUNUCU_ANAHTARI:-}" ]; then
  (umask 077; printf '%s\n' "$SUNUCU_ANAHTARI" | tr -d '\r' > "$gecici/anahtar"); bagla=(ssh -i "$gecici/anahtar" -o IdentitiesOnly=yes -o BatchMode=yes "${secenek[@]}" "$kim@$ip")
else
  export SSHPASS="$SUNUCU_SIFRE"; bagla=(sshpass -e ssh -o PubkeyAuthentication=no "${secenek[@]}" "$kim@$ip")
fi
"${bagla[@]}" true || dur "Sunucuya bağlanılamadı. IP, kullanıcı ve şifreyi denetleyin; sunucuda SSH açık olmalı."

echo "Program sunucuya kopyalanıyor"
yukle="cevikpos-$(date +%s)"
git archive --format=tar HEAD | "${bagla[@]}" "umask 077; mkdir ~/$yukle && tar -x -C ~/$yukle"
cat > "$gecici/kur" <<'U'
set -euo pipefail
kaynak="$1"; alan="$2"; IFS= read -r panel || true
hedef=/opt/cevikpos
# Program daha önce elle kurulduysa verisi ve şifreleri o klasördedir; orası güncellenir.
if command -v docker >/dev/null; then
  docker info >/dev/null 2>&1 || systemctl start docker >/dev/null 2>&1 || true
  docker info >/dev/null 2>&1 || { echo "DURDU: Sunucuda Docker kurulu ama çalışmıyor. Sunucuyu yeniden başlatıp tekrar deneyin."; exit 1; }
  eski=$(docker ps -a --filter label=com.docker.compose.project=sunucu --filter label=com.docker.compose.service=merkez --format '{{.Label "com.docker.compose.project.working_dir"}}' | head -1)
  if [ -n "$eski" ] && [ -f "$eski/.env" ]; then hedef=$(dirname "$eski"); fi
  if [ ! -f "$hedef/sunucu/.env" ] && docker volume inspect sunucu_veri >/dev/null 2>&1; then echo "DURDU: Sunucuda eski bir veritabanı var ama şifre dosyası bulunamadı. Hiçbir şeye dokunmadım."; exit 1; fi
fi
echo "Klasör: $hedef"
chmod -R u=rwX,go=rX "$kaynak" # program kap içinde başka kullanıcıyla çalışır, dosyaları okuyabilmeli
mkdir -p "$hedef"; cp -a "$kaynak/." "$hedef/"; chown -R root:root "$hedef"; rm -rf -- "$kaynak"
if [ -n "$panel" ] && [ -f "$hedef/sunucu/.env" ]; then sed -i "s/^PANEL_SIFRE=.*/PANEL_SIFRE=$panel/" "$hedef/sunucu/.env"; fi
PANEL_SIFRESI="$panel" bash "$hedef/sunucu/kur.sh" "$alan"
U
"${bagla[@]}" "cat > ~/$yukle.sh" < "$gecici/kur"
komut="bash \$HOME/$yukle.sh \$HOME/$yukle $alan"; s=0
if [ "$kim" = root ]; then printf '%s\n' "$panel" | "${bagla[@]}" "$komut" || s=$?
else
  # sudo şifresi gerekiyorsa ilk satırda gider, komutta görünmez.
  if "${bagla[@]}" "sudo -n true" 2>/dev/null; then printf '%s\n' "$panel" | "${bagla[@]}" "sudo -n $komut" || s=$?
  else printf '%s\n%s\n' "${SUNUCU_SIFRE:-}" "$panel" | "${bagla[@]}" "sudo -S -p '' $komut" || s=$?; fi
fi
"${bagla[@]}" "rm -rf ~/$yukle ~/$yukle.sh" || true
[ "$s" = 0 ] || dur "Kurulum tamamlanamadı. Yukarıdaki DURDU satırını okuyun."
echo "Kurucu paneli: https://$alan/kurucu/" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
