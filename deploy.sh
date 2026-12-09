#!/usr/bin/env bash
# 在 Cloud Shell 執行：抓最新程式 → 打包 → 上傳到 Firebase
set -e
cd "$(dirname "$0")"
git pull --ff-only
OWNER="$(cat ~/.ourtrips_owner)"
sed "s/__OWNER_EMAIL__/${OWNER}/" firestore.rules > .firestore.rules.deploy
[ -f public/icon-512.png ] || { pip3 install --quiet --user pillow >/dev/null 2>&1 || true; python3 make_icons.py; }
npm install --no-audit --no-fund --loglevel=error
npm run build
firebase deploy --project ourtrips-62b15 --only hosting,firestore:rules --non-interactive
echo "==== 上傳完成：https://ourtrips-62b15.web.app ===="
