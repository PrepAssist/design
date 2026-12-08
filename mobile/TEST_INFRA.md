# PrepAssist Mobile — E2E Testing Infrastructure (`TEST_INFRA.md`)

## 1. Overview

The opaque-box E2E test suite under `mobile/__tests__/e2e/` verifies all 23 functional modules across Milestones `M1`–`M5` without modifying `jest.setup.js`, `src/components/**`, `src/data/**`, or `CONTRACT.md` invariants.

It runs inside Jest (`react-native` preset) using isolated, stateful in-memory harnesses that simulate Firebase Auth/Firestore/Storage, Cloud Run & `prepassist.in` APIs, `react-native-fs`, document/image pickers, Apple StoreKit IAP, Android Razorpay, Singular SDK, Notifee/FCM push notifications, and OS Share Intent bridges.

---

## 2. Directory Layout & Harness Architecture

```text
mobile/__tests__/e2e/
├── setup/
│   ├── e2eHarness.ts        # Deterministic store/nav/clock/timer bootLiveSession & bootDemoSession + ReactTestRenderer mountE2E
│   ├── firebaseMocks.ts     # Stateful in-memory Firestore (doc/collection/where/orderBy/limit/increment/arrayUnion/writeBatch/onSnapshot), Auth & Storage
│   ├── fetchMocks.ts        # Programmable Cloud Run & prepassist.in fetch router with once-overrides, HTTP 402/500 & rejection injection
│   ├── nativeMocks.ts       # Stateful virtual RNFS, DocumentPicker, ImagePicker, IAP, Razorpay, Singular, Notifee, RNFB Messaging & ShareIntentModule
│   └── waveGates.ts         # Milestone sentinel evaluator (M1..M5) & waveIt() gating helper
├── tier1/                   # 120 core feature contract tests
│   ├── authOnboarding.test.ts
│   ├── homeStudyContent.test.ts
│   ├── notesVaultRagCompendiums.test.ts
│   ├── practiceMainsMentorAccount.test.ts
│   └── xraySyllabus.test.ts
├── tier2/                   # 120 boundary, error, quota, credit-refund & demo/live isolation tests
│   ├── authOnboardingBoundaries.test.ts
│   ├── homeStudyContentBoundaries.test.ts
│   ├── notesVaultRagBoundaries.test.ts
│   ├── practiceMainsAccountBoundaries.test.ts
│   └── xraySyllabusBoundaries.test.ts
├── tier3/                   # 26 pairwise cross-module interaction tests
│   ├── studyLibraryInteractions.test.ts
│   └── practiceAccountSystemInteractions.test.ts
├── tier4/                   # 14 end-to-end multi-feature UPSC aspirant workflows
│   ├── aspirantDailyStudyWorkflows.test.ts
│   └── monetizationRecoveryOfflineWorkflows.test.ts
└── tier5/                   # 25 white-box adversarial & race-condition hardening tests
    └── adversarialHardening.test.ts
```

---

## 3. Running the E2E Suite

All commands run from `/Users/xrmarketing/Desktop/PrepAssist-Design/PrepAssist/mobile`:

```bash
# Run the full 4-tier E2E suite (auto-gates M2-M5 until their milestone sentinels land)
npx jest __tests__/e2e

# Run with open-handle detection and deterministic serial execution
npx jest __tests__/e2e --detectOpenHandles --runInBand

# Run a specific tier
npx jest __tests__/e2e/tier1
npx jest __tests__/e2e/tier2
npx jest __tests__/e2e/tier3
npx jest __tests__/e2e/tier4
npx jest __tests__/e2e/tier5

# Force all wave-gated tests ON (e.g., to preview Wave 2/3 parity gaps)
PREPASSIST_E2E_WAVE=all npx jest __tests__/e2e

# Force specific milestones ON
PREPASSIST_E2E_WAVE=m1,m2 npx jest __tests__/e2e

# Static TypeScript & ESLint verification
npx tsc --noEmit --project tsconfig.json
npx eslint "__tests__/e2e/**/*.{ts,tsx}"
```

---

## 4. Wave Readiness Gates (`setup/waveGates.ts`)

`waveIt(milestone, title, fn)` checks `isMilestoneReady(milestone)` via source sentinels so Jest never crashes on unmerged Wave 2/3 symbols:

| Milestone | Sentinel Condition in `src/` | Current Status |
|---|---|---|
| `M1` | `src/navigation/routes.ts` has `'vaultChat'`, `src/sheets/library/ShareIntentSheet.tsx` exists, `src/services/credits.ts` has `aiNoteGen`, `src/services/pushNotifications.ts` has `normalizeRoute` | **Active (READY)** |
| `M2` | `src/screens/study/maps/handlers.ts` has `validateArticleContent` and `src/services/studyHelpers.ts` has `deleteCalendarSessionFromFirestore` | **Active (READY)** |
| `M3` | `src/services/vaultChat.ts` exists, `src/services/notes-system.ts` has `NOTE_SUBJECTS`, `src/screens/library/tracker/nt.ts` has `inferSubjectFromContent` | **Active (READY)** |
| `M4` | `src/services/api.ts` has `processNewspaperAPI` and `src/screens/library/xray/x4Actions.ts` has `x4PickPdfWithRange` | **Active (READY)** |
| `M5` | `computeWeakAreas` exported in `src/services/quizHelpers.ts`, `src/services/quiz.ts`, or `src/screens/practice/logic/quiz.ts` | **Active (READY)** |

---

## 5. Harness Isolation Guarantees

- **Zero mutation of `jest.setup.js`**: All E2E mocks (`firebaseMocks`, `fetchMocks`, `nativeMocks`) are scoped to `__tests__/e2e/**`.
- **Clean teardown**: `ctx.teardown()` unmounts all `ReactTestRenderer` trees, tears down bootstrap/nav/flow timers, clears fake timers, restores `global.fetch`, and resets `demoHarnessOverride`, `sessionUid`, and `clockOverride`.
- **Zero open handles**: Verified with `npx jest __tests__/e2e --detectOpenHandles --runInBand`.
