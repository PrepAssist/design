# PrepAssist Mobile — E2E Suite Readiness Report (`TEST_READY.md`)

**Date:** 2026-12-03  
**Workspace:** `/Users/xrmarketing/Desktop/PrepAssist-Design/PrepAssist/mobile`  
**Owner:** `M6-Tier5-Adversarial-Hardening` (updated from Wave 1 baseline)

---

## 1. Verification Summary

| Check | Command | Result |
|---|---|---|
| TypeScript (`mobile`) | `npx tsc --noEmit` | **PASS** (0 errors) |
| ESLint (`Tier 5`) | `npx eslint __tests__/e2e/tier5/adversarialHardening.test.ts` | **PASS** (0 errors, 0 warnings) |
| ESLint (`__tests__/e2e/**`) | `npx eslint "__tests__/e2e/**/*.{ts,tsx}"` | **PASS** (0 errors, 1 expected `jest/no-disabled-tests` warning in `waveGates.ts`) |
| Tier 5 Adversarial Suite | `PREPASSIST_E2E_WAVE=all npx jest __tests__/e2e/tier5/adversarialHardening.test.ts --detectOpenHandles --runInBand` | **PASS** — `1 passed, 1 total` suite; `29 passed, 0 skipped, 29 total` (25 Tier 5 cases + 4 imported setup contracts; 0 open handles) |
| Full E2E Jest Suite | `npx jest __tests__/e2e --detectOpenHandles --runInBand` | **PASS** — `20 passed, 20 total` suites; `387 passed, 0 skipped, 387 total` (0 open handles) |

---

## 2. Suite Breakdown & Test Counts

### Tier 1–5 E2E Test Cases (**305 unique cases**, target `>= 300`; **387 Jest assertions** across 20 suites)

| Tier | Suite File | Total Cases | Active & Passing | Skipped |
|---|---|---:|---:|---:|
| **Tier 1** (`>= 115`) | `tier1/authOnboarding.test.ts` | 20 | 20 | 0 |
| **Tier 1** | `tier1/homeStudyContent.test.ts` | 26 | 26 | 0 |
| **Tier 1** | `tier1/notesVaultRagCompendiums.test.ts` | 26 | 26 | 0 |
| **Tier 1** | `tier1/practiceMainsMentorAccount.test.ts` | 32 | 32 | 0 |
| **Tier 1** | `tier1/xraySyllabus.test.ts` | 16 | 16 | 0 |
| **Tier 1 Subtotal** | — | **120** | **120** | **0** |
| **Tier 2** (`>= 115`) | `tier2/authOnboardingBoundaries.test.ts` | 20 | 20 | 0 |
| **Tier 2** | `tier2/homeStudyContentBoundaries.test.ts` | 26 | 26 | 0 |
| **Tier 2** | `tier2/notesVaultRagBoundaries.test.ts` | 28 | 28 | 0 |
| **Tier 2** | `tier2/practiceMainsAccountBoundaries.test.ts` | 28 | 28 | 0 |
| **Tier 2** | `tier2/xraySyllabusBoundaries.test.ts` | 18 | 18 | 0 |
| **Tier 2 Subtotal** | — | **120** | **120** | **0** |
| **Tier 3** (`>= 23`) | `tier3/studyLibraryInteractions.test.ts` | 14 | 14 | 0 |
| **Tier 3** | `tier3/practiceAccountSystemInteractions.test.ts` | 12 | 12 | 0 |
| **Tier 3 Subtotal** | — | **26** | **26** | **0** |
| **Tier 4** (`>= 12`) | `tier4/aspirantDailyStudyWorkflows.test.ts` | 7 | 7 | 0 |
| **Tier 4** | `tier4/monetizationRecoveryOfflineWorkflows.test.ts` | 7 | 7 | 0 |
| **Tier 4 Subtotal** | — | **14** | **14** | **0** |
| **Tier 5** (`>= 20`) | `tier5/adversarialHardening.test.ts` | 25 | 25 | 0 |
| **Tier 5 Subtotal** | — | **25** | **25** | **0** |
| **Total (Tiers 1–5)** | **15 E2E Suites** | **305** | **305** | **0** |

*Note:* `setup/*.ts` adds 5 standalone infrastructure contract suites (`e2eHarness`, `fetchMocks`, `firebaseMocks`, `nativeMocks`, `waveGates`) and shared contract blocks executed within each suite, bringing Jest's total executed suite count to `20` (`387 passed, 0 skipped, 387 total`).

---

## 3. Milestone Coverage Matrix (M1–M5)

- **M1 (Active & Passing)**: Auth signup/signin/verify/reset/Google/Apple, 10s safety timer & legacy `firebase:authUser` key scan, `introSkip` onboarding persistence, mandatory `AccountSheet` profile lock (`profileIncomplete`) & nav guards, OS Share Intent cooldown/fingerprints/`ShareIntentSheet`/deferred resume, push token & 36-screen `normalizeRoute`, universal links (`https://prepassist.in/...`), SWR `cacheManager`, and live seed clearing.
- **M2 (Active & Passing)**: `computeLiveStreak`, empty live `getLiveReels()` / `FLASH` guard, `FlashcardExpandSheet`, `fetchCurrentAffairsFromFirestore(..., 100)`, `validateArticleContent`, `NoteScreen` `aiNoteGen` (2cr) & `updateCloudNote`, `deleteCalendarSessionFromFirestore`, `computeLiveSyllabusStats`, and `CoursesScreen` SSO.
- **M3 (Active & Passing)**: 100MB pre-deduction caps across `ntPick`/`nsSplitGo`/`ntImg`, empty OCR/PDF refund guards, `bm25Retrieve` + `VaultChatScreen` + per-doc `rag_notes` isolation, `VaultInspectorSheet`, `QuerydbScreen` Pro/Ultimate/Vault tier gate, `inferSubjectFromContent` + `subjectViewedAt`, and `NOTE_SUBJECTS` (9) / `NOTE_BADGES` (6).
- **M4 (Active & Passing)**: `PdfRangeSheet` + `x4PickPdfWithRange`, >100MB PDF pre-slice guard, `processNewspaperAPI`, `sanitizeXrayMarkdown` + byline filter, 4-channel `aiPrelimsAttended` + 90% (`0.9`) mastery threshold, `syMains` -> `mvSeed`, and `syDrill` credit-refund boundary.
- **M5 (Active & Passing)**: `computeWeakAreas` (`<60%` / `60-79%` / `>=80%`), PQB 15-unsolved filter, `deleteUserTestSeries` & 7d `fileHash` cache, >100MB PDF-to-Quiz guard, `mvDone` duplicate guard, Mentor HTTP 402 `lowCredits` without refund minting, `__DEV__` Starter (`₹10/1cr`) & `1cr` (`-1`) SKUs + 3GB Cloud Vault cap, and `fetchUserPayments` descending sort.

---

## 4. Tier 5 White-Box Adversarial & Race-Condition Hardening (`__tests__/e2e/tier5/adversarialHardening.test.ts`)

25 deterministic white-box adversarial and race-condition assertions across **M1–M5**:
- **M1 (Cases 1–5)**: Pre-login deferred share payload survival across `!snap.exists()` -> `AccountSheet` completion -> `resumeDeferredShare()`; duplicate payload fingerprint suppression across iOS timestamped temp URIs within 4s cooldown; `logout` clearing Singular (`unsetCustomUserId`, `clearUserDetails`) & runtime caches (`teardownUserListeners`); `CORE_FOLDERS` preservation against empty/malformed Firestore `customFolders`/`customSubjects` & `deleteCustomFolder` guard; stale UID SWR cache hydration abort.
- **M2 (Cases 6–10)**: Empty live flashcard deck zero-crash (`fcRate`, `setFc`, `flip`); `NoteScreen` empty title/body blocked strictly before `deductCredit` & Firestore flashcard writes; `SavedScreen` Cloudflare firewall & `<500` char rejection + merge refund; `CalendarScreen` month navigation (`prev`/`next`/`today`) & `calendar_sessions` custom session delete; `HomeParts` zero-state `0%` syllabus & `0` streak without demo leakage.
- **M3 (Cases 11–15)**: `ntPick` over-quota & `>100MB` rejection strictly before `deductCredit`; `nsSplitGo` Free/Starter multi-subject PDF split allowed `<=100MB` (no storage quota block) + 7d cache hit skipping `deductCredit` + `>100MB` pre-deduction guard; `nsSplitGo` `ntSplitBusy` concurrent double-submit guard; `fetchRagHistory` filtering per-doc `documentId` Vault chats (`'global-rag'` isolation); `nrTest` empty live compendium guard (no `NOTESYS[0]` fallback or 5cr charge).
- **M4 (Cases 16–20)**: `x4OpenSheet` idempotency on already-enriched yellow highlight (`pts` populated with `ca: []`, `refs: []`) without redundant `/xray/query`; `x4Up` invalid URI & `>100MB` pre-deduction rejection + 100% `refundCredit` on HTTP 500; `x4Up` concurrent `x4.busy` drop; `sySprint` (5) vs `syExam` (10) & zero refund when `deductCredit` fails; `prelimsUnlimitedAttended: 0` nullish coalescing (`??`) non-fallback.
- **M5 (Cases 21–25)**: `mvRun` `>100MB` handwritten page & duplicate `mvDone` guard strictly before `deductCredit`; `tqGo` empty URI & `>100MB` pre-deduction guard; `Pqb` 15-unsolved cap & empty live QBank guard without static `PQB` fallback; `Mentor` HTTP `402` opening `lowCredits` without losing/minting credits + clearing typing bubble; `UpgradeScreen` legacy `hasCloudNotes` `2GB` init, `Ultimate` `3GB` hard cap, and live `planFree` block.
