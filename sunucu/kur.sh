#!/usr/bin/env bash
# Merkez sunucuyu kurar veya günceller. Kullanım: sudo bash sunucu/kur.sh merkez.alanadi.com
set -euo pipefail
cd "$(dirname "$0")"
dur() { echo; echo "DURDU: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || dur "Komutun başına sudo yazın."
alan="${1:-}"
if [ -f .env ]; then
  eski=$(sed -n 's/^ALAN_ADI=//p' .env)
  [ -z "$alan" ] || [ "$alan" = "$eski" ] || dur "Bu sunucu $eski adresiyle kurulmuş. Adres değişecekse sunucu/.env içindeki ALAN_ADI satırını düzenleyin."
  alan="$eski"
fi
[[ "$alan" =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || dur "Adresi yazın. Örnek: sudo bash sunucu/kur.sh merkez.alanadi.com"

echo "1/4 Adres denetleniyor: $alan"
ip=$(getent ahostsv4 "$alan" | awk 'NR==1{print $1}' || true)
[ -n "$ip" ] || dur "$alan henüz hiçbir sunucuya yönlenmiyor. DNS ekranına A kaydı ekleyin, 10 dakika sonra yeniden deneyin."
ip -4 -o addr | grep -qF " $ip/" || echo "UYARI: $alan, $ip adresine gidiyor; bu sunucuda o adres görünmüyor. Sertifika alınamazsa DNS kaydını düzeltin."

echo "2/4 Docker hazırlanıyor"
if ! docker compose version >/dev/null 2>&1; then
  command -v apt-get >/dev/null || dur "Bu betik Ubuntu içindir. Docker'ı elle kurup yeniden çalıştırın."
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io docker-compose-v2 >/dev/null || dur "Docker kurulamadı. Ubuntu 24.04 kullanın."
fi
if [ -z "$(docker compose ps -q caddy 2>/dev/null)" ]; then
  dolu=$(ss -ltnpH '( sport = :80 or sport = :443 )' || true)
  [ -z "$dolu" ] || dur "80 veya 443 numaralı kapıyı başka bir program kullanıyor (büyük ihtimalle bir web sitesi). Kapatmadım, bu çıktıyı gönderin:
$dolu"
fi
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 8443/tcp >/dev/null; fi

echo "3/4 Program kuruluyor (ilk sefer birkaç dakika sürer)"
if [ ! -f .env ]; then
  (umask 077; printf 'ALAN_ADI=%s\nDB_SIFRE=%s\nPANEL_SIFRE=%s\nPLATFORM_ANAHTARI=%s\n' "$alan" "$(openssl rand -hex 24)" "${PANEL_SIFRESI:-$(openssl rand -hex 12)}" "$(openssl rand -hex 24)" > .env)
fi
if ! grep -q '^DENEME_ANAHTARI=' .env; then
  [ -z "$(tail -c1 .env)" ] || echo >> .env
  printf 'DENEME_ANAHTARI=%s\n' "$(openssl rand -hex 24)" >> .env
fi
docker compose up -d --build
docker compose restart caddy >/dev/null 2>&1 || true # adres dosyası değiştiyse okunsun

echo "4/4 Açılması bekleniyor"
for _ in $(seq 1 30); do
  kod=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "https://$alan/kurucu/" || true)
  case "$kod" in 200|401)
    echo; echo "HAZIR: https://$alan/kurucu/"
    echo "Deneme kasası ve Windows kurulumu: panelde Deneme ve kurulum ekranı"
    echo "Kullanıcı adı: yonetici"
    echo "Şifreyi görmek için: sudo grep PANEL_SIFRE $PWD/.env"
    echo "Şifreyi kimseye göndermeyin. $PWD/.env dosyasının bir kopyasını güvenli bir yerde saklayın."
    exit 0;; esac
  sleep 4
done
docker compose ps
docker compose logs --tail 15 merkez caddy
dur "Program kuruldu ama https://$alan açılmadı. Yukarıdaki çıktıyı gönderin (şifre içermez)."
