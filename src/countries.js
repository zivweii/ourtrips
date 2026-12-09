// 各國預設資料：選國家時自動帶入
// emergency：當地緊急電話；transit：常見交通卡或付款方式
export const COUNTRIES = [
  { code: 'JP', name: '日本', currency: 'JPY', currencyName: '日圓', tz: 'Asia/Tokyo', emergency: '警察 110　救護車／消防 119', transit: ['Suica', 'ICOCA', 'PASMO'], center: [36.2, 138.25], zoom: 5 },
  { code: 'KR', name: '韓國', currency: 'KRW', currencyName: '韓圓', tz: 'Asia/Seoul', emergency: '警察 112　救護車／消防 119', transit: ['T-money', 'WOWPASS'], center: [36.5, 127.8], zoom: 6 },
  { code: 'TW', name: '台灣', currency: 'TWD', currencyName: '新台幣', tz: 'Asia/Taipei', emergency: '警察 110　救護車／消防 119', transit: ['悠遊卡', '一卡通'], center: [23.7, 121.0], zoom: 7 },
  { code: 'HK', name: '香港', currency: 'HKD', currencyName: '港幣', tz: 'Asia/Hong_Kong', emergency: '緊急電話 999', transit: ['八達通'], center: [22.32, 114.17], zoom: 10 },
  { code: 'MO', name: '澳門', currency: 'MOP', currencyName: '澳門幣', tz: 'Asia/Macau', emergency: '緊急電話 999', transit: ['澳門通'], center: [22.17, 113.55], zoom: 12 },
  { code: 'CN', name: '中國', currency: 'CNY', currencyName: '人民幣', tz: 'Asia/Shanghai', emergency: '警察 110　救護車 120　消防 119', transit: ['支付寶', '微信支付'], center: [35.0, 104.0], zoom: 4 },
  { code: 'TH', name: '泰國', currency: 'THB', currencyName: '泰銖', tz: 'Asia/Bangkok', emergency: '觀光警察 1155　救護車 1669', transit: ['Rabbit 卡（BTS）'], center: [15.0, 101.0], zoom: 5 },
  { code: 'VN', name: '越南', currency: 'VND', currencyName: '越南盾', tz: 'Asia/Ho_Chi_Minh', emergency: '警察 113　消防 114　救護車 115', transit: ['Grab 叫車'], center: [16.0, 106.0], zoom: 5 },
  { code: 'SG', name: '新加坡', currency: 'SGD', currencyName: '新加坡幣', tz: 'Asia/Singapore', emergency: '警察 999　救護車／消防 995', transit: ['EZ-Link', '信用卡感應'], center: [1.35, 103.82], zoom: 11 },
  { code: 'MY', name: '馬來西亞', currency: 'MYR', currencyName: '令吉', tz: 'Asia/Kuala_Lumpur', emergency: '緊急電話 999', transit: ["Touch 'n Go"], center: [4.2, 102.0], zoom: 6 },
  { code: 'PH', name: '菲律賓', currency: 'PHP', currencyName: '披索', tz: 'Asia/Manila', emergency: '緊急電話 911', transit: ['Grab 叫車'], center: [12.9, 122.0], zoom: 5 },
  { code: 'ID', name: '印尼', currency: 'IDR', currencyName: '印尼盾', tz: 'Asia/Jakarta', emergency: '緊急電話 112', transit: ['Grab／Gojek 叫車'], center: [-2.5, 118.0], zoom: 4 },
  { code: 'US', name: '美國', currency: 'USD', currencyName: '美元', tz: 'America/New_York', tzNote: '美國有多個時區，這裡以東岸為準', emergency: '緊急電話 911', transit: ['信用卡感應'], center: [39.8, -98.6], zoom: 3 },
  { code: 'CA', name: '加拿大', currency: 'CAD', currencyName: '加幣', tz: 'America/Toronto', tzNote: '加拿大有多個時區，這裡以多倫多為準', emergency: '緊急電話 911', transit: ['信用卡感應'], center: [56.0, -96.0], zoom: 3 },
  { code: 'GB', name: '英國', currency: 'GBP', currencyName: '英鎊', tz: 'Europe/London', emergency: '緊急電話 999 或 112', transit: ['Oyster', '信用卡感應'], center: [54.0, -2.0], zoom: 5 },
  { code: 'FR', name: '法國', currency: 'EUR', currencyName: '歐元', tz: 'Europe/Paris', emergency: '緊急電話 112', transit: ['Navigo', '信用卡感應'], center: [46.6, 2.4], zoom: 5 },
  { code: 'DE', name: '德國', currency: 'EUR', currencyName: '歐元', tz: 'Europe/Berlin', emergency: '緊急電話 112', transit: ['Deutschlandticket', '信用卡感應'], center: [51.2, 10.4], zoom: 5 },
  { code: 'IT', name: '義大利', currency: 'EUR', currencyName: '歐元', tz: 'Europe/Rome', emergency: '緊急電話 112', transit: ['信用卡感應'], center: [42.8, 12.6], zoom: 5 },
  { code: 'ES', name: '西班牙', currency: 'EUR', currencyName: '歐元', tz: 'Europe/Madrid', emergency: '緊急電話 112', transit: ['信用卡感應'], center: [40.3, -3.7], zoom: 5 },
  { code: 'NL', name: '荷蘭', currency: 'EUR', currencyName: '歐元', tz: 'Europe/Amsterdam', emergency: '緊急電話 112', transit: ['OV-chipkaart', '信用卡感應'], center: [52.2, 5.3], zoom: 7 },
  { code: 'AT', name: '奧地利', currency: 'EUR', currencyName: '歐元', tz: 'Europe/Vienna', emergency: '緊急電話 112', transit: ['信用卡感應'], center: [47.6, 14.1], zoom: 6 },
  { code: 'CH', name: '瑞士', currency: 'CHF', currencyName: '瑞士法郎', tz: 'Europe/Zurich', emergency: '緊急電話 112', transit: ['Swiss Travel Pass'], center: [46.8, 8.2], zoom: 7 },
  { code: 'CZ', name: '捷克', currency: 'CZK', currencyName: '克朗', tz: 'Europe/Prague', emergency: '緊急電話 112', transit: ['信用卡感應'], center: [49.8, 15.5], zoom: 6 },
  { code: 'AU', name: '澳洲', currency: 'AUD', currencyName: '澳幣', tz: 'Australia/Sydney', tzNote: '澳洲有多個時區，這裡以雪梨為準', emergency: '緊急電話 000', transit: ['Opal', '信用卡感應'], center: [-25.3, 133.8], zoom: 3 },
  { code: 'NZ', name: '紐西蘭', currency: 'NZD', currencyName: '紐幣', tz: 'Pacific/Auckland', emergency: '緊急電話 111', transit: ['信用卡感應'], center: [-41.0, 174.0], zoom: 5 }
]

export const byCode = (code) => COUNTRIES.find((c) => c.code === code)
