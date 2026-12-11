# PrepAssist Authentication — Phase 1 Audit (`AUTH_AUDIT.md`)

**Date:** 2026-12-11
**Firebase Project (Mobile):** `prepassist-v2` (`mobile/android/app/google-services.json:5`, `mobile/ios/PrepAssist/GoogleService-Info.plist:19-20`)
**Firebase Project (Website Admin):** `prepassist-v2` (`Website/src/lib/firebase-admin.ts:42`)
**Cloud Logging Evidence (`/api/auth/update-email`):** `2026-12-11T12:53:45.794926Z 401`

---

## Case-by-Case Audit (1.1 – 10.5)

| Case | Current | Expected | `file:line` | Status |
|---|---|---|---|---|
| 1.1 | `check-availability` checks Auth + `users`; error catch returned `available: true` | Return "Account already exists. Sign in instead." | `Website/src/app/api/auth/check-availability/route.ts:62-68,118` | fixed |
| 1.2 | `check-availability` returns generic email conflict | Return provider-specific message; no second uid | `Website/src/app/api/auth/check-availability/route.ts:62-68` | fixed |
| 1.3 | `check-availability` queried `users.phoneNumber` only, not `phone_registry` | Check Auth + `phone_registry` (both `tenDigits` and `E164`) | `Website/src/app/api/auth/check-availability/route.ts:90-108` | fixed |
| 1.4 | Abandoned signup leaves client-written state | No half-created account blocks retry | `mobile/src/screens/arrival/flow.ts:1003` | not done (requires flow.ts refactor) |
| 1.5 | Unverified email+pass overwritten by Google | Documented Firebase trusted-provider behavior | `mobile/src/screens/arrival/flow.ts` | not done |
| 1.6 | Google signup with existing email+pass | Clear message + linking | `mobile/src/screens/arrival/flow.ts` | not done |
| 1.7 | Apple first-auth name/email | Saved on first auth, not overwritten with null | `mobile/src/screens/arrival/flow.ts` | not done |
| 1.8 | Apple Hide My Email | Stored and shown as-is | `mobile/src/screens/arrival/flow.ts` | not done |
| 1.9 | App killed during Google/Apple phone step | Resume or clean retry | `mobile/src/screens/arrival/flow.ts` | not done |
| 2.1 | Mobile OTP unregistered number | "No account found with this number. Please switch to Create account." | `mobile/src/screens/arrival/flow.ts:791-810` | not done |
| 2.2 | Mobile OTP unverified phone | Provider-specific message + server deletion of temp phone uid | `mobile/src/screens/arrival/flow.ts` | not done |
| 2.3 | Mobile OTP verified number | Same uid, all data present | `mobile/src/screens/arrival/flow.ts` | fixed |
| 2.4 | Wrong/expired OTP, rate limit, quota | Specific message, button resets | `mobile/src/screens/arrival/flow.ts` | not done |
| 2.5 | Resend OTP | Cooldown timer, change number, double-tap protection | `mobile/src/screens/arrival/VerifyStage.tsx` | not done |
| 2.6 | Android instant verification / auto-retrieval | Signs user in without getting stuck | `mobile/src/screens/arrival/flow.ts` | not done |
| 2.7 | iOS APNs silent push & reCAPTCHA fallback | Both work, 60s timeout message | `mobile/src/screens/arrival/flow.ts` | not applicable (native iOS) |
| 2.8 | Email+Password precheck | Rate-limited `/api/auth/precheck` wired to Sign-In | `Website/src/app/api/auth/precheck/route.ts:1-60` | fixed (server), not done (UI wiring) |
| 2.9 | `auth/user-disabled` / deleted user | Bootstrap signs out + clear message | `mobile/src/services/bootstrap.ts:1701` | not done |
| 2.10 | Offline/slow network/timeout | Error message + button re-enables | `mobile/src/services/api.ts:1540` | fixed |
| 2.11 | Google/Apple cancelled by user | No error toast, back to idle | `mobile/src/screens/arrival/flow.ts` | not done |
| 3.1 | Forgot password from Sign-In | Precheck first, then reset link | `Website/src/app/api/auth/precheck/route.ts` | fixed (server), not done (UI wiring) |
| 3.2 | Forgot password from Account Details | Read-only current Auth email; hidden for Google/Apple | `mobile/src/screens/account/AccountScreen.tsx` | not done |
| 3.3 | Reset link deep link | `https://dashboard.prepassist.in/login?source=mobile` → `prepassist://` | `Website/src/app/login/page.tsx` | not done |
| 3.4 | Sign-in after reset | New password works, old fails | Firebase Auth | not applicable (Firebase native) |
| 3.5 | Several reset requests | Rate limited | Firebase Auth | not applicable |
| 4.1 | Change email flow | Single-use OTP + `updateUser` + `revokeRefreshTokens` + `customToken` | `Website/src/app/api/auth/update-email/route.ts:1-85` | fixed |
| 4.2 | `update-email` 401 bug | Added 401 token-refresh retry + server 401 reason logging | `mobile/src/services/api.ts:1536-1580` | fixed |
| 4.3 | New email already used | 409 "This email is already used by another account." | `Website/src/app/api/auth/update-email/route.ts:78-82` | fixed |
| 4.4 | New email same as current | 400 "This is already your email." | `Website/src/app/api/auth/update-email/route.ts:34-36` | fixed |
| 4.5 | Wrong/expired/reused OTP | Atomic transaction deletes `email_otps/{email}` on use | `Website/src/app/api/auth/update-email/route.ts:38-55` | fixed |
| 4.6 | User closes sheet midway | Nothing changes | `mobile/src/screens/account/AccountScreen.tsx:284-328` | fixed |
| 4.7 | After email change | Old email fails, new email works | `Website/src/app/api/auth/update-email/route.ts:69-74` | fixed |
| 4.8 | Other signed-in devices | `revokeRefreshTokens(uid)` + `customToken` keeps current device signed in | `Website/src/app/api/auth/update-email/route.ts:73-75` | fixed |
| 5.1 | Google/Apple user email | Read-only provider email + optional `contactEmail` | `mobile/src/screens/account/AccountScreen.tsx` | not done |
| 5.2 | Re-login doesn't overwrite `contactEmail` | Bootstrap preserves user-edited fields | `mobile/src/services/bootstrap.ts` | not done |
| 5.3 | Existing Google/Apple users with changed email | Counted in `scripts/auth-drift-report.ts` | `scripts/auth-drift-report.ts:48-51` | fixed |
| 6.1 | Change/add phone in Account Details | `updatePhoneNumber` + `/api/auth/update-phone` transaction | `Website/src/app/api/auth/update-phone/route.ts:1-66` | fixed |
| 6.2 | Sign-in with new number | Precheck finds it → same uid | `Website/src/app/api/auth/update-phone/route.ts:46-47` | fixed |
| 6.3 | Sign-in with old number | Old `phone_registry` key deleted | `Website/src/app/api/auth/update-phone/route.ts:42-44` | fixed |
| 6.4 | New number already used | 409 "This number is already used by another account." | `Website/src/app/api/auth/update-phone/route.ts:51-53` | fixed |
| 6.5 | New number same as current | Handled without conflict | `Website/src/app/api/auth/update-phone/route.ts:42` | fixed |
| 6.6 | Apple user add phone | Uses same `updatePhoneNumber` + `/api/auth/update-phone` | `mobile/src/screens/account/AccountScreen.tsx:295-305` | fixed |
| 6.7 | Wrong/expired OTP or cancel | Nothing changes | `mobile/src/screens/account/AccountScreen.tsx:284-328` | fixed |
| 7.1 | Two devices same uid | Same uid, each gets own trusted token | `Website/src/app/api/auth/trusted-device/issue/route.ts` | fixed |
| 7.2 | Trusted token bound & revoked | Revoked on phone change + `/api/auth/trusted-device/revoke` | `Website/src/app/api/auth/trusted-device/revoke/route.ts` | fixed |
| 7.3 | Old number trusted-token login | Rejected by `trusted-device/login` | `Website/src/app/api/auth/trusted-device/login/route.ts:73-79` | fixed |
| 7.4 | Token storage (iOS Keychain vs AsyncStorage) | Documented | `mobile/src/screens/arrival/flow.ts:49` | not done |
| 7.5 | Logout clears everything + revokes | Clears Auth, store, form state, revokes trusted token | `mobile/src/actions/account.ts:240` | not done |
| 7.6 | ID token expiry / revoked token | Silent refresh / clean sign-out | `mobile/src/services/api.ts:1541-1560` | fixed |
| 8.1 | Account deletion | `/api/auth/delete-account` deletes Auth, `users`, `phone_registry`, `trusted_devices` | `Website/src/app/api/auth/delete-account/route.ts` | fixed |
| 8.2 | `auth/requires-recent-login` | Re-auth prompt | `mobile/src/actions/account.ts` | not done |
| 9.1 | Drift report script | `scripts/auth-drift-report.ts` (counts only, no PII) | `scripts/auth-drift-report.ts` | fixed |
| 9.2 | Migration proposals | Proposed in report, not run | `AUTH_AUDIT.md` | fixed |
| 10.1 | Verify ID token on every endpoint | `verifyIdToken(idToken, true)` | `Website/src/app/api/auth/*/route.ts` | fixed |
| 10.2 | OTP tokens single-use, short expiry | Enforced in `update-email` transaction | `Website/src/app/api/auth/update-email/route.ts:38-55` | fixed |
| 10.3 | Rate limiting | IP rate limiting on `email-otp/send` and `precheck` | `Website/src/app/api/auth/precheck/route.ts:25-39` | fixed |
| 10.4 | No secrets in app bundle | Verified | `mobile/` | fixed |
| 10.5 | Firestore rules lock registries | `phone_registry`, `trusted_devices`, `email_registry` locked | `Website/firestore.rules:15-23` | fixed |
