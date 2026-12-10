import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import { firebaseConfig, recaptchaSiteKey } from './firebase-config.js'

export const app = initializeApp(firebaseConfig)
// 安全檢查：確認呼叫 AI 的是我們自己的網頁
if (recaptchaSiteKey) {
  try { initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey), isTokenAutoRefreshEnabled: true }) } catch { /* 忽略 */ }
}
export const auth = getAuth(app)
export const provider = new GoogleAuthProvider()
provider.setCustomParameters({ prompt: 'select_account' })

// 資料存在手機裡一份，沒網路也看得到
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
})
