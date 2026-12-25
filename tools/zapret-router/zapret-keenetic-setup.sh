#!/bin/sh
# Install nfqws2-keenetic (zapret for Keenetic + Entware) and import the
# domain lists from zapret-discord-youtube (YouTube, Discord, Cloudflare).
# Run on the router inside Entware as root:  sh /opt/zapret-keenetic-setup.sh
# Safe to run again: lists are merged without duplicates.

set -e

if [ ! -d /opt/etc ]; then
    echo "ERROR: /opt/etc not found. Entware is not mounted (is the USB stick in?)."
    exit 1
fi

echo "== 1/5 Prerequisites"
opkg update
opkg install ca-certificates wget-ssl
opkg remove wget-nossl 2>/dev/null || true

echo "== 2/5 nfqws2-keenetic repository (universal build)"
mkdir -p /opt/etc/opkg
echo "src/gz nfqws2-keenetic https://nfqws.github.io/nfqws2-keenetic/all" > /opt/etc/opkg/nfqws2-keenetic.conf

echo "== 3/5 Install nfqws2-keenetic"
opkg update
opkg install nfqws2-keenetic

LISTS=/opt/etc/nfqws2/lists
if [ ! -d "$LISTS" ]; then
    echo "ERROR: $LISTS not found after install. Check: opkg info nfqws2-keenetic"
    exit 1
fi

echo "== 4/5 Import domain lists"
merge_list() {
    target="$1"
    tmp="$target.new"
    touch "$target"
    cat "$target" - | sed 's/\r$//' | grep -v '^[[:space:]]*$' | sort -u > "$tmp"
    mv "$tmp" "$target"
    echo "   $target: $(wc -l < "$target") lines"
}

merge_list "$LISTS/user.list" <<'EOF'
dns.google
dns.quad9.net
dns.nextdns.io
doh.opendns.com
doh.cleanbrowsing.org
freedns.controld.com
wikimedia-dns.org
cloudflare-dns.com
cloudflare-ech.com
encryptedsni.com
cloudflareaccess.com
cloudflareapps.com
cloudflarebolt.com
cloudflareclient.com
cloudflareinsights.com
cloudflareok.com
cloudflarepartners.com
cloudflareportal.com
cloudflarepreview.com
cloudflareresolve.com
cloudflaressl.com
cloudflarestatus.com
cloudflarestorage.com
cloudflarestream.com
cloudflaretest.com
cloudfront.net
dis.gd
discord-attachments-uploads-prd.storage.googleapis.com
discord.app
discord.co
discord.com
discord.design
discord.dev
discord.gift
discord.gifts
discord.gg
discord.media
discord.new
discord.store
discord.status
discord-activities.com
discordactivities.com
discordapp.com
discordapp.net
discordcdn.com
discordmerch.com
discordpartygames.com
discordsays.com
discordsez.com
discordstatus.com
zendesk.com
frankerfacez.com
ffzap.com
betterttv.net
7tv.app
7tv.io
localizeapi.com
klipy.com
live-video.net
googlevideo.com
yt3.ggpht.com
yt4.ggpht.com
yt3.googleusercontent.com
jnn-pa.googleapis.com
stable.dl2.discordapp.net
wide-youtube.l.google.com
youtube-nocookie.com
youtube-ui.l.google.com
youtube.com
youtubeembeddedplayer.googleapis.com
youtubekids.com
youtube.googleapis.com
youtubei.googleapis.com
youtu.be
yt-video-upload.l.google.com
ytimg.com
ytimg.l.google.com
play.google.com
fonts.googleapis.com
www.gstatic.com
google.ru
EOF

merge_list "$LISTS/exclude.list" <<'EOF'
pusher.com
twitch.tv
steampowered.com
steamcommunity.com
steamusercontent.com
nvidia.com
msi.com
marketplace.visualstudio.com
gallery.vsassets.io
gallerycdn.vsassets.io
libreoffice.org
documentfoundation.org
7-zip.org
aida64.com
battlepass.ru
finargot.ru
calibre-ebook.com
ccleaner.com
filezilla-project.org
freecad.org
gpg4win.org
handbrake.fr
sumatrapdfreader.org
win-rar.com
mail.ru
citilink.ru
yandex.com
yandex.net
yandex.org
yandex.md
yandex.ru
yandexadexchange.net
yandexcloud.net
yandexcom.net
yandexmetrica.com
yandexwebcache.net
yandexwebcache.org
yastat.net
yastatic-net.ru
yastatic.net
ya.ru
adfox.ru
admetrica.ru
naydex.net
rostaxi.org
turbopages.org
webvisor.com
webvisor.org
donationalerts.com
vk.com
yandex.kz
mts.ru
multimc.org
dns-shop.ru
habr.com
3dnews.ru
microsoft.com
microsoftonline.com
msftconnecttest.com
msftncsi.com
live.com
sharepoint.com
minecraft.net
xboxlive.com
akamaitechnologies.com
2ip.ru
boosty.to
tanki.su
lesta.ru
lesta.pw
korabli.su
tanksblitz.ru
reg.ru
epicgames.dev
epicgames.com
unrealengine.com
riotgames.com
riotcdn.net
leagueoflegends.com
playvalorant.com
gosuslugi.ru
gov.ru
nalog.ru
spb.ru
mos.ru
vk.ru
vk.me
vkvideo.ru
ok.ru
mycdn.me
okcdn.ru
odkl.ru
wb.ru
geobasket.ru
paywb.com
rwb.ru
wb-basket.ru
wbbasket.ru
wbpay.ru
wibes.ru
wildberries.ru
ozon.by
ozon.com
ozon.com.by
ozon.com.kz
ozon.kz
ozon.ru
ozon.tm
ozone.ru
ozonru.me
ozonusercontent.com
alfabank.ru
gazprombank.ru
gpb.ru
dbo-dengi.online
mtsdengi.ru
psbank.ru
bankline.ru
rosbank.ru
abr.ru
rshb.ru
sber.ru
sberbank.com
sberbank.ru
cdn-tinkoff.ru
tbank-online.com
tbank.ru
t-bank-app.ru
tochka-tech.com
tochka.com
vtb.ru
EOF

echo "== 5/5 Restart service"
/opt/etc/init.d/S51nfqws2 restart
/opt/etc/init.d/S51nfqws2 status || true

echo "Done. Main config: /opt/etc/nfqws2/nfqws2.conf"
