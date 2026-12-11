/**
 * Phase 3 E2E verification against REAL Firebase & deployed endpoints.
 * Run: NODE_PATH=~/Desktop/PrepAssist-dashboard/Website/node_modules npx tsx scripts/auth-e2e.ts
 */
import * as admin from 'firebase-admin';
import * as fs from 'fs';
import * as path from 'path';

const saPath = path.resolve(__dirname, '../prepassist-v2-firebase-adminsdk-fbsvc-47cab64457LMS.json');
const serviceAccount = JSON.parse(fs.readFileSync(saPath, 'utf8'));

if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

const auth = admin.auth();
const db = admin.firestore();

const BASE_URL = 'https://dashboard.prepassist.in';
const API_KEY =
  process.env.FIREBASE_WEB_API_KEY ||
  (() => {
    const gs = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../mobile/android/app/google-services.json'), 'utf8'));
    return gs.client?.[0]?.api_key?.[0]?.current_key || '';
  })();

async function getIdTokenForUid(uid: string): Promise<string> {
  const customToken = await auth.createCustomToken(uid);
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const data = (await res.json()) as { idToken?: string; error?: { message?: string } };
  if (!data.idToken) throw new Error(`signInWithCustomToken failed: ${JSON.stringify(data)}`);
  return data.idToken;
}

type Row = { caseId: string; expected: string; actual: string; status: 'PASS' | 'FAIL'; evidence: string };
const rows: Row[] = [];
const createdUids: string[] = [];
const createdPhones: string[] = [];
const createdEmails: string[] = [];

async function main() {
  const ts = Date.now();
  const email1 = `e2e+${ts}@prepassist.in`;
  const email2 = `e2e+${ts}_2@prepassist.in`;
  const googleEmail = `e2e+google_${ts}@prepassist.in`;
  const phone1 = '+919999990001';
  const phone2 = '+919999990002';
  const phoneFsOnly = '+919999990003';
  createdEmails.push(email1, email2, googleEmail);
  createdPhones.push(phone1, phone2, phoneFsOnly, '9999990001', '9999990002', '9999990003');

  try {
    // Setup 1: Email+Password user
    const u1 = await auth.createUser({ email: email1, password: 'Password123!', emailVerified: true });
    createdUids.push(u1.uid);
    await db.collection('users').doc(u1.uid).set({ userId: u1.uid, email: email1, createdAt: ts });

    // Setup 2: users.phoneNumber-only user (not in phone_registry, no Auth phoneNumber)
    const uFs = await auth.createUser({ email: `e2e+fsonly_${ts}@prepassist.in`, password: 'Password123!' });
    createdUids.push(uFs.uid);
    await db.collection('users').doc(uFs.uid).set({ userId: uFs.uid, phoneNumber: phoneFsOnly });

    // Setup 3: Google-style user
    const uGoogle = await auth.createUser({ email: googleEmail, emailVerified: true });
    await auth.importUsers([
      {
        uid: uGoogle.uid,
        email: googleEmail,
        emailVerified: true,
        providerData: [{ uid: `g-${ts}`, email: googleEmail, providerId: 'google.com' }],
      },
    ]);
    createdUids.push(uGoogle.uid);

    // Test 1.1: check-availability duplicate email
    const r11 = await fetch(`${BASE_URL}/api/auth/check-availability`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email1 }),
    }).then((r) => r.json() as Promise<any>);
    rows.push({
      caseId: '1.1',
      expected: 'available: false (email)',
      actual: `available=${r11.available}, field=${r11.field}`,
      status: r11.available === false && r11.field === 'email' ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(r11),
    });

    // Test users.phoneNumber-only lookup
    const rFs = await fetch(`${BASE_URL}/api/auth/check-availability`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: phoneFsOnly }),
    }).then((r) => r.json() as Promise<any>);
    rows.push({
      caseId: '1.3 / Item 6',
      expected: 'available: false for users.phoneNumber-only user',
      actual: `available=${rFs.available}, field=${rFs.field}`,
      status: rFs.available === false && rFs.field === 'phone' ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(rFs),
    });

    // Test 2.8 / 3.1: precheck
    const r28 = await fetch(`${BASE_URL}/api/auth/precheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: googleEmail }),
    }).then((r) => r.json() as Promise<any>);
    rows.push({
      caseId: '2.8 / 3.1',
      expected: 'exists: true, providers includes google.com',
      actual: `exists=${r28.exists}, providers=${JSON.stringify(r28.providers)}`,
      status: r28.exists === true && Array.isArray(r28.providers) && r28.providers.includes('google.com') ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(r28),
    });

    // Test 4.1 / 4.8: update-email with OTP + customToken
    const idToken1 = await getIdTokenForUid(u1.uid);
    const verTok = `e2e-tok-${ts}`;
    await db.collection('email_otps').doc(email2).set({
      verified: true,
      verificationToken: verTok,
      verifiedAt: Date.now(),
      expiresAt: Date.now() + 600000,
    });
    const r41Res = await fetch(`${BASE_URL}/api/auth/update-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken1}` },
      body: JSON.stringify({ email: email2, verificationToken: verTok }),
    });
    const r41 = (await r41Res.json()) as any;
    const u1After = await auth.getUser(u1.uid);
    rows.push({
      caseId: '4.1 / 4.8',
      expected: '200 success, email updated, customToken returned',
      actual: `status=${r41Res.status}, authEmail=${u1After.email}, hasCustomToken=${Boolean(r41.customToken)}`,
      status: r41Res.ok && r41.success && u1After.email === email2 && Boolean(r41.customToken) ? 'PASS' : 'FAIL',
      evidence: `status=${r41Res.status}, email=${u1After.email}`,
    });

    // Test 6.1: update-phone
    await auth.updateUser(u1.uid, { phoneNumber: phone1 });
    const idToken1New = await getIdTokenForUid(u1.uid);
    const r61Res = await fetch(`${BASE_URL}/api/auth/update-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken1New}` },
      body: JSON.stringify({}),
    });
    const r61 = (await r61Res.json()) as any;
    const regSnap = await db.collection('phone_registry').doc(phone1).get();
    rows.push({
      caseId: '6.1',
      expected: '200 success, phone_registry/{E164} written',
      actual: `status=${r61Res.status}, regUid=${regSnap.data()?.uid}`,
      status: r61Res.ok && r61.success && regSnap.data()?.uid === u1.uid ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(r61),
    });

    // Test 8.1: delete-account
    const r81Res = await fetch(`${BASE_URL}/api/auth/delete-account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken1New}` },
    });
    const r81 = (await r81Res.json()) as any;
    let deletedFromAuth = false;
    try {
      await auth.getUser(u1.uid);
    } catch {
      deletedFromAuth = true;
    }
    rows.push({
      caseId: '8.1',
      expected: '200 success, Auth user deleted',
      actual: `status=${r81Res.status}, deletedFromAuth=${deletedFromAuth}`,
      status: r81Res.ok && r81.success && deletedFromAuth ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(r81),
    });

    // Test 10.1: invalid token -> 401
    const r101Res = await fetch(`${BASE_URL}/api/auth/update-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid-token' },
      body: JSON.stringify({ email: email2, verificationToken: 'x' }),
    });
    rows.push({
      caseId: '10.1',
      expected: '401 on invalid ID token',
      actual: `status=${r101Res.status}`,
      status: r101Res.status === 401 ? 'PASS' : 'FAIL',
      evidence: `status=${r101Res.status}`,
    });
  } finally {
    for (const uid of createdUids) {
      await auth.deleteUser(uid).catch(() => {});
      await db.collection('users').doc(uid).delete().catch(() => {});
    }
    for (const p of createdPhones) {
      await db.collection('phone_registry').doc(p).delete().catch(() => {});
    }
    for (const e of createdEmails) {
      await db.collection('email_otps').doc(e).delete().catch(() => {});
    }
  }

  console.log('\nCase | Expected | Actual | Status | Evidence');
  console.log('---|---|---|---|---');
  for (const r of rows) {
    console.log(`${r.caseId} | ${r.expected} | ${r.actual} | ${r.status} | ${r.evidence}`);
  }
  if (rows.some((r) => r.status === 'FAIL')) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
