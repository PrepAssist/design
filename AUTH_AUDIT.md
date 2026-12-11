# PrepAssist Authentication — Phase 1 Audit (`AUTH_AUDIT.md`)

**Date:** 2026-12-11
**Scope:** React Native App (`mobile/`) & Next.js SSR Dashboard (`~/Desktop/PrepAssist-dashboard/Website/`)
**Firebase Project:** `prepassist-v2` (verified in `mobile/android/app/google-services.json:5`, `mobile/ios/*/GoogleService-Info.plist:19-20`, `Website/src/lib/firebase-admin.ts:42`).
**Email Enumeration Protection:** ON.

---

## 1. Auth Entry Points Table

| Screen / Function / Endpoint | Reads | Writes | Firebase Calls | Error Messages Shown |
|---|---|---|---|---|
| `mobile/src/screens/arrival/flow.ts` (Sign-In / Sign-Up / Google / Apple / Mobile OTP / Forgot Password) | `safeStorage` (`TRUSTED_DEVICE_STORAGE_KEY`), `authF` store, `checkAuthAvailabilityAPI`, `loginWithTrustedDeviceAPI` | `safeStorage`, `users/{uid}`, `phone_registry` (via API/client), `authF` store | `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signInWithPhoneNumber`, `signInWithCredential`, `signInWithCustomToken`, `sendPasswordResetEmail`, `signOut` | Inline error banner + toast (`toFriendlyError`) |
| `mobile/src/screens/account/AccountScreen.tsx` (`verifyChangeOtp`) | `auth.currentUser`, `me`, `user` store | `users/{uid}` (client `setDoc`!), `user`/`me` store | `updatePhoneNumber`, `sendPasswordResetEmail` | `toast(...)` |
| `mobile/src/sheets/account/AccountSheet.tsx` (`handleSendPhoneOtp`, `handleVerifyPhoneOtp`, `saveProfile`) | `auth.currentUser`, `phone_registry` (client `getDoc`), `checkAuthAvailabilityAPI` | `users/{uid}`, `phone_registry/{tenDigits}` (client `setDoc`!) | `linkWithCredential`, `updateProfile` | `setError` + `toast(...)` |
| `mobile/src/actions/account.ts` (Logout / Delete Account) | `auth.currentUser` | `safeStorage`, Zustand stores | `GoogleSignin.signOut()`, `signOut(auth)`, `deleteUser` | `toast(...)` |
| `mobile/src/services/bootstrap.ts` | `auth.currentUser`, `users/{uid}` | `users/{uid}`, Zustand stores | `onAuthStateChanged`, `signOut(auth)` | Redirects to arrival on disabled/deleted user |
| `Website/src/app/api/auth/check-availability/route.ts` | `adminAuth.getUserByEmail`, `adminAuth.getUserByPhoneNumber`, `users` | None | `adminAuth.getUserByEmail`, `adminAuth.getUserByPhoneNumber` | JSON `{ available, field, error }` (Note: catch block returns `available: true`!) |
| `Website/src/app/api/auth/email-otp/send/route.ts` | `ip_rate_limits`, `adminAuth.getUserByEmail` | `ip_rate_limits`, `email_otps/{email}` | `adminAuth.getUserByEmail` | 400/429/500 JSON |
| `Website/src/app/api/auth/email-otp/verify/route.ts` | `email_otps/{email}` | `email_otps/{email}` | None | 400/404/410/429 JSON |
| `Website/src/app/api/auth/update-email/route.ts` | `email_otps/{email}` | `adminAuth.updateUser`, `users/{uid}` | `adminAuth.verifyIdToken`, `adminAuth.updateUser` | 400/401/403 JSON |
| `Website/src/app/api/auth/complete-signup/route.ts` | `email_otps/{email}`, `users/{uid}`, `phone_registry` | `users/{uid}`, `phone_registry` | `adminAuth.verifyIdToken`, `adminAuth.getUser`, `adminAuth.updateUser` | 400/401/403 JSON |
| `Website/src/app/api/auth/trusted-device/issue/route.ts` | `adminAuth.getUser` | `trusted_devices/{jti}` | `adminAuth.verifyIdToken`, `adminAuth.getUser` | 401/403/500 JSON |
| `Website/src/app/api/auth/trusted-device/login/route.ts` | `trusted_devices/{jti}`, `adminAuth.getUser` | `trusted_devices/{jti}` (`lastUsedAt`) | `adminAuth.getUser`, `adminAuth.createCustomToken` | 400/401/403/500 JSON |

---

## 2. Cloud Logging Evidence (`/api/auth/update-email`)

Command run:
```bash
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="ssrprepassistwebsite" AND (textPayload:"update-email" OR httpRequest.requestUrl:"update-email")' --project=prepassist-v2 --limit=20 --format="value(timestamp,httpRequest.status,textPayload)"
```
Output:
```
2026-12-11T12:53:45.794926Z	401	
```
`firebase functions:log --only ssrprepassistwebsite --lines 100` also showed `ssrprepassistwebsite` running on `nodejs24` in `asia-south1` (`prepassist-v2`), with SMTP OTP emails succeeding (`[SMTP SUCCESS] Verification code email sent...`).

---

## 3. Case-by-Case Audit (1.1 – 10.5)

### 1. Sign-up / Create account
- **1.1–1.3 Duplicate email/phone/provider:**
  - *Current:* `check-availability/route.ts:118` returns `{ available: true }` on unexpected errors! `phone_registry` is not checked consistently in `check-availability/route.ts` (it queries `users.where("phoneNumber", "in", ...)` instead of `phone_registry/{E164}`).
  - *Expected:* Normalise email (`trim().toLowerCase()`) and phone (`+91XXXXXXXXXX`), check Auth + `phone_registry/{E164}` + `users`, return specific provider-aware messages, fail closed on error.
  - *Fix:* Update `check-availability/route.ts` and `src/auth/messages.ts`.
- **1.4–1.9 Abandoned signup / Google-Apple edge cases:**
  - *Current:* Client `AccountSheet.tsx` and `AccountScreen.tsx` write `users/{uid}` and `phone_registry/{tenDigits}` directly.
  - *Expected:* Single server-side source of truth for `phone_registry/{E164}` and `users/{uid}` mirrors; Apple name/email preserved on subsequent logins; Google/Apple `contactEmail` separate from Auth email.

### 2. Sign-in
- **2.1–2.3 Mobile OTP:**
  - *Current:* `checkAuthAvailabilityAPI` is called on sign-in, but if `phone_registry` is out of sync or phone is unverified, error messages are generic.
  - *Expected:* Unregistered number → "No account found with this number. Please switch to Create account." (no SMS sent). Unverified number → provider-specific message, and any temporary phone-only uid is deleted on server.
- **2.8 Email+Password precheck:**
  - *Current:* With Email Enumeration Protection ON, `signInWithEmailAndPassword` returns `auth/invalid-credential` for unknown email, wrong password, and Google/Apple-only accounts.
  - *Expected:* Rate-limited server precheck (`/api/auth/precheck`) using `adminAuth.getUserByEmail` to distinguish unknown email, Google/Apple-only, and password accounts.

### 3. Forgot password
- **3.1–3.5:**
  - *Current:* `sendPasswordResetEmail` called directly without precheck on Sign-In; Account Details should use `auth.currentUser.email` read-only and hide for Google/Apple-only users.
  - *Expected:* Precheck on Sign-In, rate-limited reset, read-only current Auth email in Account Details.

### 4. Change email in Account Details (Email+Password users only)
- **4.1–4.8:**
  - *Current (`Website/src/app/api/auth/update-email/route.ts:26-38` & `mobile/src/screens/account/AccountScreen.tsx:311-320`):*
    1. `update-email/route.ts` does NOT check OTP expiry (`expiresAt`/`verifiedAt`), does NOT consume/delete `email_otps/{email}` (not single-use), does NOT bind OTP to `uid`, does NOT block Google/Apple-only users, and does NOT call `adminAuth.revokeRefreshTokens(decoded.uid)`.
    2. `AccountScreen.tsx:317` writes `users/{uid}` from client after server call and does NOT call `auth.currentUser.reload()` + `getIdToken(true)`.
    3. `mobile/src/services/api.ts:1541` uses `getIdToken(false)` without 401 retry with `getIdToken(true)` (explaining the `401` in Cloud Logging!).
  - *Fix:* Fix `updateVerifiedEmailAPI` to retry with `getIdToken(true)` on 401; harden `update-email/route.ts` (single-use OTP, expiry check, provider check, `email_already_exists` handling, `revokeRefreshTokens`); call `reload()` + `getIdToken(true)` on client.

### 5. Google / Apple user and email
- **5.1–5.3:**
  - *Expected:* Provider email read-only in Account Details; optional `contactEmail` in Firestore only (never Auth); bootstrap never overwrites `contactEmail`.

### 6. Change or add phone in Account Details
- **6.1–6.7:**
  - *Current:* `AccountScreen.tsx:297-302` calls `updatePhoneNumber` then writes `users/{uid}` from client (`.catch(() => {})`) without updating `phone_registry/{E164}`! `AccountSheet.tsx:406-410` writes `phone_registry/{tenDigits}` from client!
  - *Expected:* New server endpoint `/api/auth/update-phone` that verifies ID token, reads `userRecord.phoneNumber` from Admin Auth, and atomically updates `users/{uid}.phone` + `phone_registry/{E164}` (deleting old key, adding new key) in a Firestore transaction, plus revokes old `trusted_devices` for that uid.

### 7. Sessions, devices, trusted-device tokens
- **7.1–7.6:**
  - *Current:* `trusted_devices` are not revoked on phone change or logout.
  - *Expected:* Server endpoint `/api/auth/trusted-device/revoke` called on logout and phone change; `trusted-device/login` checks current `userRecord.phoneNumber`.

### 8. Account deletion
- **8.1–8.2:**
  - *Expected:* Server endpoint `/api/auth/delete-account` cleans up Auth user, `users/{uid}`, `phone_registry`, and `trusted_devices`.

### 9. Legacy / existing users (read-only)
- **9.1–9.2:** `scripts/auth-drift-report.ts` to be created (read-only, counts only, no PII).

### 10. Security of every auth endpoint
- **10.1–10.5:**
  - *Current (`Website/firestore.rules:27-33`):* `phone_registry`, `trusted_devices`, and `email_registry` are NOT excluded from the wildcard `match /{collection}/{document=**}` rule, allowing arbitrary client read/write!
  - *Fix:* Lock down `phone_registry`, `trusted_devices`, `email_registry` to `allow read, write: if false;` in `Website/firestore.rules`.
