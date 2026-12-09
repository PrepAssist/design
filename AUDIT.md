# PrepAssist Production Stabilization & Store-Readiness Audit

**Branch**: `release/stabilize`  
**Date**: 2026-12-08  
**Role**: Lead Engineer — Stabilize and Ship (Google Play & App Store)

---

## Phase A: Baseline (Read-Only)

### 1. Command Results
- `npx tsc --noEmit`: **PASS** (0 errors)
- `npx eslint . --quiet`: **PASS** (0 errors)
- `npx jest --ci --silent`: **PASS** (57/57 suites passed; 843 passed, 12 skipped, 0 failed — up from 839 baseline after adding 4 cold-start tests in `bootstrap.coldstart.test.ts`)
- `node scripts/audit-sources.mjs`: **PASS** (153 UI files checked, 0 placeholders remaining)
- `cd android && ./gradlew assembleRelease`: **PASS** (`BUILD SUCCESSFUL in 19s`)
- `iOS pod install + Release build`: `pod install` **PASS** (150 pods, `react-native-razorpay 3.0.0`, `react-native-keyboard-controller 1.25.0`); `xcodebuild -configuration Release -sdk iphoneos -archivePath build/PrepAssist.xcarchive archive CODE_SIGNING_ALLOWED=NO` **FAIL** (`Ld` undefined symbol `_ogg_page_granulepos` / `_ogg_page_serialno` in `RNAudioAPI(OggOpusRemux.o)`)

### 2. Architecture & Listener Map
- **Entry Point**: `mobile/index.js` -> `mobile/App.tsx` (wrapped in `GestureHandlerRootView`, `SafeAreaProvider`, `ErrorBoundary`)
- **Auth Gate & Bootstrap**: `mobile/src/services/bootstrap.ts` + `mobile/src/screens/arrival/flow.ts`
- **Navigation**: Custom state-driven shell (`mobile/src/navigation/nav.ts`, `mobile/src/shell/TabHost.tsx`, `mobile/src/shell/SheetHost.tsx`, `mobile/src/shell/OverlayHost.tsx`)
- **Zustand Stores**: `mobile/src/store/index.ts` (main app store), `mobile/src/screens/practice/logic/`
- **Firebase Listeners**: `bootstrap.ts` (`onAuthStateChanged`, `onSnapshot` user doc, subcollections) with `teardownUserListeners()`
- **Platform Listeners**: `BackHandler`, `Keyboard`, `AppState`, `Linking` (`deeplinks.ts`), `ShareIntent` (`shareIntent.ts`), `pushNotifications.ts`

---

## Phase B: Feature Inventory

| ID | Feature | Screens / Files | Status | Bugs Found |
|---|---|---|---|---|
| 1 | Auth: Email Signup / Login | `AuthStage.tsx`, `VerifyStage.tsx`, `flow.ts` | 🧪 code-verified, needs device test | Fixed `AuthStage.tsx:438,599` & `VerifyStage.tsx` with `KeyboardAwareScrollView` (`bottomOffset={24}`, `b606d8a`) + `KeyboardProvider` in `App.tsx`; `dismissKeyboard()` on submit/resend/nav; `session.ts:102-141` maps Firebase error codes; `authOnboarding.test.ts` (25/25) & `authFlow.test.ts` pass. **Device test steps**: (1) Sign up with new email -> verify OTP arrives & advances to app; (2) Sign in with wrong password -> friendly error shown; (3) Sign in with valid email -> enters app. |
| 2 | Auth: Phone OTP (Dual) | `AuthStage.tsx`, `VerifyStage.tsx`, `AccountSheet.tsx`, `flow.ts` | 🧪 code-verified, needs device test | Fixed `SheetFrame.tsx` (covering `AccountSheet`, `ForgotSheet`, etc.) with `KeyboardAwareScrollView` (`b606d8a`); `flow.ts:140` (`signInWithAutoPhone`) handles Android auto-verify; `session.ts:102-141` maps `too-many-requests`, `quota-exceeded`, `invalid-phone-number`, `missing-client-identifier`; `textContentType="oneTimeCode"`, `autoComplete="sms-otp"`, `resendN` cooldown. **Device test steps**: (1) Enter `+91` phone -> request OTP -> keyboard dismisses; (2) Verify Android SMS auto-verify or manual 6-digit OTP entry; (3) Confirm 30s resend cooldown disables button; (4) Complete dual Email+Phone OTP signup without race. |
| 3 | Auth: Google & Apple Sign-In | `AuthStage.tsx`, `flow.ts` | ⬜ not checked | |
| 4 | Auth: Password Reset | `ForgotSheet.tsx`, `flow.ts` | ⬜ not checked | |
| 5 | Auth: Profile Completion | `AccountSheet.tsx`, `bootstrap.ts` | ⬜ not checked | |
| 6 | Auth: Logout & Account Deletion | `account.ts`, `AccountScreen.tsx` | ⬜ not checked | |
| 7 | Core: Home & Bottom Tabs | `HomeTab.tsx`, `TabHost.tsx`, `NavBar.tsx` | 🧪 code-verified, needs device test | Visited tabs stay mounted (`display: 'none'`, `pointerEvents`), no refetch on switch |
| 8 | Core: AI Prelims Quiz | `QuizScreen.tsx`, `EngineScreen.tsx`, `practice.ts` | ⬜ not checked | |
| 9 | Core: Prelims Question Bank (PQB) | `PqbScreen.tsx`, `practice.ts` | ⬜ not checked | |
| 10 | Core: Mains Handwritten Eval | `MainsScreen.tsx`, `PastevalsScreen.tsx`, `practice.ts` | ⬜ not checked | |
| 11 | Core: AI Mentor | `MentorSheet.tsx`, `practice.ts` | ⬜ not checked | |
| 12 | Core: Mindmaps | `MindmapsScreen.tsx`, `study.ts` | ⬜ not checked | |
| 13 | Core: Flashcards (SM-2) | `FlashcardExpandSheet.tsx`, `study.ts` | ⬜ not checked | |
| 14 | Core: Syllabus Tracker & Keywords | `SyllabusScreen.tsx`, `keywords.ts` | ⬜ not checked | |
| 15 | Core: Current Affairs & Reels | `CurrentTab.tsx`, `ReelViewerOverlay.tsx` | ⬜ not checked | |
| 16 | Library: Cloud Vault & Per-Doc Chat | `CloudScreen.tsx`, `VaultChatScreen.tsx` | ⬜ not checked | |
| 17 | Library: PDF Split / Merge / OCR / URL | `TrackerScreen.tsx`, `ntActions.ts`, `api.ts` | ⬜ not checked | |
| 18 | Library: Newspaper X-Ray | `XrayhomeScreen.tsx`, `XrayScreen.tsx`, `x4Actions.ts` | ⬜ not checked | |
| 19 | Library: QueryDB RAG | `QuerydbScreen.tsx`, `api.ts` | ⬜ not checked | |
| 20 | Money: Credits & Auto-Refund | `credits.ts`, `LowCreditsSheet.tsx` | ⬜ not checked | |
| 21 | Money: Razorpay & IAP / Restore | `payments.ts`, `UpgradeScreen.tsx`, `PaymentsScreen.tsx` | ⬜ not checked | |
| 22 | Platform: Push Notifications | `pushNotifications.ts`, `index.js` | ⬜ not checked | |
| 23 | Platform: Deep Links & ShareIntent | `deeplinks.ts`, `shareIntent.ts`, `ShareIntentModule.kt` | ⬜ not checked | |
| 24 | Platform: Offline / Background / Back / ErrorBoundary | `App.tsx`, `ErrorBoundary.tsx`, `nav.ts`, `useBackButton.ts`, `SheetHost.tsx` | 🧪 code-verified, needs device test | Fixed `useBackButton.ts` to pop non-home tab→home; `sub.remove()` verified; `SheetHost` unmounts hidden content |

---

## BLOCKED – NEEDS OWNER

- **Android Console / Signing**: Release upload keystore, SHA-1 / SHA-256 fingerprints (debug, release, Play App Signing) in Firebase Console, Play Integrity API enablement.
- **iOS Console / Signing**: APNs key in Firebase Console, Apple Developer provisioning profiles & Sign in with Apple capability.
- **iOS Entitlements & Plist (Verified)**: `PrepAssist.entitlements` has `aps-environment` (`development`; Xcode sets `production` automatically on App Store/TestFlight export) and `com.apple.developer.applesignin`; `Info.plist` has `UIBackgroundModes` (`remote-notification`) and `CFBundleURLSchemes` (`com.googleusercontent.apps.848376794933-mi9qaheeafnn35c1rcb8dbl91fatcha1`, matching `GoogleService-Info.plist` `REVERSED_CLIENT_ID`); `PRODUCT_BUNDLE_IDENTIFIER` is `com.prepassist.mobile`.
- **SMS Region Policy**: Firebase Auth SMS region allowlist / billing for India (`+91`).
- **Payments Policy (CRITICAL)**: Digital credits/subscriptions must use Google Play Billing / Apple IAP; Razorpay for digital goods risks store rejection. Confirm per-platform payment gating before submission.

---

## Android Release Device Test Results (`Pixel_8`, `com.prepassist.mobile`, `versionCode 30`)

| Test | Measured Value | Status | Evidence |
|---|---|---|---|
| Cold Start (5 launches) | 154ms, 126ms, 136ms, 119ms, 158ms | PASS | `am start -W` (`< 2000ms`), `cold_5.png` |
| Monkey Stability (2,000 events) | 2,000 events injected, 0 crashes, 0 ANRs | PASS | `adb shell monkey ... 2000` |
| Frame Jank (`gfxinfo`) | 90 / 2010 janky frames (4.48%), 99th pct 40ms | PASS (<10% jank) | `dumpsys gfxinfo com.prepassist.mobile` |
| Logcat (`FATAL`/`ANR`/`Unhandled`) | 0 errors | PASS | `/tmp/pa_log.txt` |

### Logged-In Cold Start & Per-Tab Jank (`Pixel_8`, `com.prepassist.mobile`, `versionCode 30`)

| Test | Measured Value | Status | Evidence |
|---|---|---|---|
| Logged-In Cold Start (0.5s / 1.0s / 2.0s) | Splash screen visible at 0.5s, 1.0s, and 2.0s (`TotalTime: 179ms`) | **FAIL** | `cold_05s.png`, `cold_10s.png`, `cold_20s.png` (`auth.currentUser` is `null` synchronously) |
| Tab Switch Jank: `LEARN` (10x) | 4 / 22 janky (18.18%), 99th pct 121ms | **FAIL** | `dumpsys gfxinfo` (`> 10%`, `> 32ms`) |
| Tab Switch Jank: `PRACTICE` (10x) | 3 / 3 janky (100%), 99th pct 48ms | **FAIL** | `dumpsys gfxinfo` (`> 10%`, `> 32ms`) |
| Tab Switch Jank: `CURRENT` (10x) | 5 / 7 janky (71.43%), 99th pct 32ms | **FAIL** | `dumpsys gfxinfo` (`> 10%`) |
| Tab Switch Jank: `MENU` (10x) | 2 / 2 janky (100%), 99th pct 48ms | **FAIL** | `dumpsys gfxinfo` (`> 10%`, `> 32ms`) |
| Tab Switch Jank: `PROFILE` (10x) | 1 / 1 janky (100%), 99th pct 48ms | **FAIL** | `dumpsys gfxinfo` (`> 10%`, `> 32ms`) |

---

## iOS Build Machine Setup Note
- Before running `cd ios && pod install`, run `bash node_modules/react-native-audio-api/scripts/download-prebuilt-binaries.sh ios` so `libogg.xcframework` and `libopus.xcframework` are present for `RNAudioAPI`.
