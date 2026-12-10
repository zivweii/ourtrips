// 常用語：zh 是中文意思，text 是當地文字，read 是唸法提示，lang 給手機發音用
const SET = {
  ja: {
    name: '日文', lang: 'ja-JP',
    list: [
      ['你好', 'こんにちは', 'kon-ni-chi-wa'],
      ['謝謝', 'ありがとうございます', 'a-ri-ga-tou go-zai-masu'],
      ['不好意思／請問', 'すみません', 'su-mi-ma-sen'],
      ['這個多少錢？', 'これはいくらですか？', 'ko-re wa i-ku-ra de-su-ka'],
      ['我要這個', 'これをください', 'ko-re o ku-da-sai'],
      ['請幫我結帳', 'お会計お願いします', 'o-kai-kei o-ne-gai-shi-masu'],
      ['可以刷卡嗎？', 'カードは使えますか？', 'kaa-do wa tsu-ka-e-masu-ka'],
      ['廁所在哪裡？', 'トイレはどこですか？', 'to-i-re wa do-ko de-su-ka'],
      ['我們有 3 個人', '3人です', 'san-nin de-su'],
      ['有預約', '予約しています', 'yo-ya-ku shi-te-i-masu'],
      ['請給我菜單', 'メニューをください', 'me-nyuu o ku-da-sai'],
      ['不用袋子', '袋はいりません', 'fu-ku-ro wa i-ri-ma-sen'],
      ['可以免稅嗎？', '免税できますか？', 'men-zei de-ki-masu-ka'],
      ['請叫救護車', '救急車を呼んでください', 'kyuu-kyuu-sha o yon-de ku-da-sai']
    ]
  },
  ko: {
    name: '韓文', lang: 'ko-KR',
    list: [
      ['你好', '안녕하세요', 'an-nyeong-ha-se-yo'],
      ['謝謝', '감사합니다', 'gam-sa-ham-ni-da'],
      ['不好意思／請問', '저기요', 'jeo-gi-yo'],
      ['這個多少錢？', '이거 얼마예요?', 'i-geo eol-ma-ye-yo'],
      ['請給我這個', '이거 주세요', 'i-geo ju-se-yo'],
      ['請幫我結帳', '계산해 주세요', 'gye-san-hae ju-se-yo'],
      ['可以刷卡嗎？', '카드 돼요?', 'ka-deu dwae-yo'],
      ['廁所在哪裡？', '화장실 어디예요?', 'hwa-jang-sil eo-di-ye-yo'],
      ['不要辣', '안 맵게 해 주세요', 'an maep-ge hae ju-se-yo'],
      ['請叫救護車', '구급차 불러 주세요', 'gu-geup-cha bul-leo ju-se-yo']
    ]
  },
  th: {
    name: '泰文', lang: 'th-TH',
    list: [
      ['你好', 'สวัสดีครับ／ค่ะ', 'sa-wat-dee khrap / kha'],
      ['謝謝', 'ขอบคุณครับ／ค่ะ', 'khop-khun khrap / kha'],
      ['多少錢？', 'เท่าไหร่', 'tao-rai'],
      ['不要辣', 'ไม่เผ็ด', 'mai phet'],
      ['廁所在哪裡？', 'ห้องน้ำอยู่ที่ไหน', 'hong-nam yu tee-nai'],
      ['請幫我結帳', 'เช็คบิล', 'check bin']
    ]
  },
  vi: {
    name: '越南文', lang: 'vi-VN',
    list: [
      ['你好', 'Xin chào', 'sin chao'],
      ['謝謝', 'Cảm ơn', 'gam un'],
      ['多少錢？', 'Bao nhiêu tiền?', 'bao nyiu tien'],
      ['不要辣', 'Không cay', 'khong kai'],
      ['廁所在哪裡？', 'Nhà vệ sinh ở đâu?', 'nya ve sin uh dau'],
      ['請幫我結帳', 'Tính tiền', 'tin tien']
    ]
  },
  en: {
    name: '英文', lang: 'en-US',
    list: [
      ['你好', 'Hello', ''],
      ['謝謝', 'Thank you', ''],
      ['不好意思／請問', 'Excuse me', ''],
      ['這個多少錢？', 'How much is this?', ''],
      ['請幫我結帳', 'Check, please.', ''],
      ['可以刷卡嗎？', 'Can I pay by card?', ''],
      ['廁所在哪裡？', 'Where is the restroom?', ''],
      ['我們有預約', 'We have a reservation.', ''],
      ['請叫救護車', 'Please call an ambulance.', '']
    ]
  },
  fr: {
    name: '法文', lang: 'fr-FR',
    list: [
      ['你好', 'Bonjour', 'bon-zhoor'],
      ['謝謝', 'Merci', 'mair-see'],
      ['不好意思', 'Excusez-moi', 'ex-kew-zay mwa'],
      ['多少錢？', "C'est combien ?", 'say kom-byan'],
      ['請幫我結帳', "L'addition, s'il vous plaît", 'la-dee-syon seel voo play'],
      ['廁所在哪裡？', 'Où sont les toilettes ?', 'oo son lay twa-let']
    ]
  },
  de: {
    name: '德文', lang: 'de-DE',
    list: [
      ['你好', 'Hallo', 'ha-lo'],
      ['謝謝', 'Danke', 'dang-ke'],
      ['不好意思', 'Entschuldigung', 'ent-shool-di-goong'],
      ['多少錢？', 'Wie viel kostet das?', 'vee feel kos-tet das'],
      ['請幫我結帳', 'Die Rechnung, bitte', 'dee rekh-noong bi-te'],
      ['廁所在哪裡？', 'Wo ist die Toilette?', 'vo ist dee toy-le-te']
    ]
  },
  it: {
    name: '義大利文', lang: 'it-IT',
    list: [
      ['你好', 'Buongiorno', 'bwon-jor-no'],
      ['謝謝', 'Grazie', 'gra-tsee-e'],
      ['不好意思', 'Scusi', 'skoo-zee'],
      ['多少錢？', 'Quanto costa?', 'kwan-to kos-ta'],
      ['請幫我結帳', 'Il conto, per favore', 'eel kon-to per fa-vo-re'],
      ['廁所在哪裡？', "Dov'è il bagno?", 'do-veh eel ba-nyo']
    ]
  },
  es: {
    name: '西班牙文', lang: 'es-ES',
    list: [
      ['你好', 'Hola', 'o-la'],
      ['謝謝', 'Gracias', 'gra-syas'],
      ['不好意思', 'Perdón', 'per-don'],
      ['多少錢？', '¿Cuánto cuesta?', 'kwan-to kwes-ta'],
      ['請幫我結帳', 'La cuenta, por favor', 'la kwen-ta por fa-vor'],
      ['廁所在哪裡？', '¿Dónde está el baño?', 'don-de es-ta el ba-nyo']
    ]
  }
}

const BY_COUNTRY = {
  JP: 'ja', KR: 'ko', TH: 'th', VN: 'vi', FR: 'fr', DE: 'de', AT: 'de', CH: 'de', IT: 'it', ES: 'es',
  US: 'en', CA: 'en', GB: 'en', AU: 'en', NZ: 'en', SG: 'en', MY: 'en', PH: 'en', ID: 'en', NL: 'en', CZ: 'en'
}

export function phraseSets(countries = []) {
  const keys = [...new Set(countries.map((c) => BY_COUNTRY[c]).filter(Boolean))]
  return keys.map((k) => ({ key: k, ...SET[k], list: SET[k].list.map(([zh, text, read]) => ({ zh, text, read })) }))
}
