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
  const data = (await res.json()) as { idToken?: string };
  if (!data.idToken) throw new Error(`signInWithCustomToken failed: ${JSON.stringify(data)}`);
  return data.idToken;
}

type Row = { caseId: string; expected: string; actual: string; status: 'PASS' | 'FAIL' | 'server-verified, needs phone check'; evidence: string };
const rows: Row[] = [];
const createdUids: string[] = [];
const createdPhones: string[] = [];
const createdEmails: string[] = [];

async function main() {
  const ts = Date.now();
  const email1 = `e2e+${ts}@prepassist.in`;
  const email2 = `e2e+${ts}_2@prepassist.in`;
  const emailUnknown = `e2e+unknown_${ts}@prepassist.in`;
  const googleEmail = `e2e+google_${ts}@prepassist.in`;
  const phone1 = '+919999990001';
  const phone2 = '+919999990002';
  const phoneFsOnly = '+919999990003';
  const phoneUnreg = '+919999990004';
  createdEmails.push(email1, email2, googleEmail);
  createdPhones.push(phone1, phone2, phoneFsOnly, '9999990001', '9999990002', '9999990003');

  try {
    const u1 = await auth.createUser({ email: email1, password: 'Password123!', emailVerified: true });
    createdUids.push(u1.uid);
    await db.collection('users').doc(u1.uid).set({ userId: u1.uid, email: email1, createdAt: ts });

    const uFs = await auth.createUser({ email: `e2e+fsonly_${ts}@prepassist.in`, password: 'Password123!' });
    createdUids.push(uFs.uid);
    await db.collection('users').doc(uFs.uid).set({ userId: uFs.uid, phoneNumber: phoneFsOnly });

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

    // 1.1 duplicate email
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

    // 1.3 / Item 6: users.phoneNumber-only user
    const rFs = await fetch(`${BASE_URL}/api/auth/check-availability`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: phoneFsOnly }),
    }).then((r) => r.json() as Promise<any>);
    rows.push({
      caseId: '1.3 / users.phoneNumber',
      expected: 'available: false for users.phoneNumber-only user',
      actual: `available=${rFs.available}, field=${rFs.field}`,
      status: rFs.available === false && rFs.field === 'phone' ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(rFs),
    });

    // 2.1: unregistered phone
    const r21 = await fetch(`${BASE_URL}/api/auth/check-availability`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: phoneUnreg }),
    }).then((r) => r.json() as Promise<any>);
    rows.push({
      caseId: '2.1',
      expected: 'available: true (unregistered phone)',
      actual: `available=${r21.available}`,
      status: r21.available === true ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(r21),
    });

    // 2.8: precheck unknown email, password account, google account
    const [r28Unk, r28Pw, r28G] = await Promise.all([
      fetch(`${BASE_URL}/api/auth/precheck`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: emailUnknown }) }).then((r) => r.json() as Promise<any>),
      fetch(`${BASE_URL}/api/auth/precheck`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email1 }) }).then((r) => r.json() as Promise<any>),
      fetch(`${BASE_URL}/api/auth/precheck`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: googleEmail }) }).then((r) => r.json() as Promise<any>),
    ]);
    rows.push({
      caseId: '2.8 / 3.1',
      expected: 'unknown=false, pw=password, google=google.com',
      actual: `unk=${r28Unk.exists}, pw=${JSON.stringify(r28Pw.providers)}, g=${JSON.stringify(r28G.providers)}`,
      status: !r28Unk.exists && r28Pw.providers?.includes('password') && r28G.providers?.includes('google.com') ? 'PASS' : 'FAIL',
      evidence: `unk=${r28Unk.exists}, pw=${r28Pw.providers}, g=${r28G.providers}`,
    });

    // 4.1 / 4.8: update-email + emailVerified=true + users/{uid}.email + customToken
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
    const fsAfter = (await db.collection('users').doc(u1.uid).get()).data();
    rows.push({
      caseId: '4.1 / 4.8',
      expected: '200, emailVerified=true, users/{uid}.email=new, customToken',
      actual: `status=${r41Res.status}, verified=${u1After.emailVerified}, fsEmail=${fsAfter?.email}, hasCustomToken=${Boolean(r41.customToken)}`,
      status: r41Res.ok && u1After.email === email2 && u1After.emailVerified && fsAfter?.email === email2 && Boolean(r41.customToken) ? 'PASS' : 'FAIL',
      evidence: `status=${r41Res.status}, email=${u1After.email}, verified=${u1After.emailVerified}`,
    });

    // 4.5 / 10.2: OTP reused -> 403
    const idToken1Fresh = await getIdTokenForUid(u1.uid);
    const r45Res = await fetch(`${BASE_URL}/api/auth/update-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken1Fresh}` },
      body: JSON.stringify({ email: email2, verificationToken: verTok }),
    });
    rows.push({
      caseId: '4.5 / 10.2',
      expected: '403/400 on reused OTP',
      actual: `status=${r45Res.status}`,
      status: r45Res.status === 400 || r45Res.status === 403 ? 'PASS' : 'FAIL',
      evidence: `status=${r45Res.status}`,
    });

    // 4.4: same email -> 400
    const r44Res = await fetch(`${BASE_URL}/api/auth/update-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken1Fresh}` },
      body: JSON.stringify({ email: email2, verificationToken: 'any' }),
    });
    rows.push({
      caseId: '4.4',
      expected: '400 This is already your email.',
      actual: `status=${r44Res.status}`,
      status: r44Res.status === 400 ? 'PASS' : 'FAIL',
      evidence: `status=${r44Res.status}`,
    });

    // 4.3: email already used by another account -> 409
    const verTokG = `e2e-tok-g-${ts}`;
    await db.collection('email_otps').doc(googleEmail).set({
      verified: true,
      verificationToken: verTokG,
      verifiedAt: Date.now(),
      expiresAt: Date.now() + 600000,
    });
    const r43Res = await fetch(`${BASE_URL}/api/auth/update-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken1Fresh}` },
      body: JSON.stringify({ email: googleEmail, verificationToken: verTokG }),
    });
    rows.push({
      caseId: '4.3',
      expected: '409 email already used',
      actual: `status=${r43Res.status}`,
      status: r43Res.status === 409 ? 'PASS' : 'FAIL',
      evidence: `status=${r43Res.status}`,
    });

    // 4.7: old email not found in precheck
    const r47 = await fetch(`${BASE_URL}/api/auth/precheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email1 }),
    }).then((r) => r.json() as Promise<any>);
    rows.push({
      caseId: '4.7',
      expected: 'old email exists=false',
      actual: `exists=${r47.exists}`,
      status: r47.exists === false ? 'PASS' : 'FAIL',
      evidence: JSON.stringify(r47),
    });

    // 6.1 / 6.2 / 6.3 / 7.3: update-phone, issue trusted token, change phone, old token rejected
    await auth.updateUser(u1.uid, { phoneNumber: phone1 });
    const idTokenP1 = await getIdTokenForUid(u1.uid);
    const r61Res = await fetch(`${BASE_URL}/api/auth/update-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idTokenP1}` },
      body: JSON.stringify({}),
    });
    const tdIssue = await fetch(`${BASE_URL}/api/auth/trusted-device/issue`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idTokenP1}` },
    }).then((r) => r.json() as Promise<any>);

    await auth.updateUser(u1.uid, { phoneNumber: phone2 });
    const idTokenP2 = await getIdTokenForUid(u1.uid);
    await fetch(`${BASE_URL}/api/auth/update-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idTokenP2}` },
      body: JSON.stringify({}),
    });
    const oldReg = await db.collection('phone_registry').doc(phone1).get();
    const newReg = await db.collection('phone_registry').doc(phone2).get();
    const tdLoginOld = await fetch(`${BASE_URL}/api/auth/trusted-device/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: phone1, deviceToken: tdIssue.deviceToken }),
    });
    rows.push({
      caseId: '6.1–6.3 / 7.3',
      expected: 'old phone removed, new phone saved, old trusted token rejected',
      actual: `r61=${r61Res.status}, oldReg=${oldReg.exists}, newReg=${newReg.exists}, tdOld=${tdLoginOld.status}`,
      status: r61Res.ok && !oldReg.exists && newReg.exists && tdLoginOld.status === 401 ? 'PASS' : 'FAIL',
      evidence: `oldReg=${oldReg.exists}, newReg=${newReg.exists}, tdOld=${tdLoginOld.status}`,
    });

    // 6.4: number owned by another user -> 409
    const uOther = await auth.createUser({ email: `e2e+other_${ts}@prepassist.in`, password: 'Password123!', phoneNumber: phone1 });
    createdUids.push(uOther.uid);
    const idTokenOther = await getIdTokenForUid(uOther.uid);
    await db.collection('phone_registry').doc(phone1).set({ uid: u1.uid, phone: phone1, updatedAt: ts });
    const r64Res = await fetch(`${BASE_URL}/api/auth/update-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idTokenOther}` },
      body: JSON.stringify({}),
    });
    rows.push({
      caseId: '6.4',
      expected: '409 number owned by another user',
      actual: `status=${r64Res.status}`,
      status: r64Res.status === 409 ? 'PASS' : 'FAIL',
      evidence: `status=${r64Res.status}`,
    });

    // 6.5: same number -> 200 idempotent on server, "This is already your number." on client
    const r65Res = await fetch(`${BASE_URL}/api/auth/update-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idTokenP2}` },
      body: JSON.stringify({}),
    });
    rows.push({
      caseId: '6.5',
      expected: '200 idempotent on server',
      actual: `status=${r65Res.status}`,
      status: r65Res.ok ? 'PASS' : 'FAIL',
      evidence: `status=${r65Res.status}`,
    });

    // 2.2: phone-owner-provider (mid-signup NOT deleted; signin + ownerFound -> deleted + Email/Google/Apple labels)
    const uTemp = await auth.createUser({ phoneNumber: phoneUnreg });
    createdUids.push(uTemp.uid);
    const idTokenTemp = await getIdTokenForUid(uTemp.uid);
    const uOwner = await auth.createUser({ email: `e2e+owner_${ts}@prepassist.in`, password: 'Password123!' });
    createdUids.push(uOwner.uid);
    await db.collection('users').doc(uOwner.uid).set({ userId: uOwner.uid, phoneNumber: phoneUnreg, authProvider: 'google' });

    const r22Signup = await fetch(`${BASE_URL}/api/auth/phone-owner-provider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idTokenTemp}` },
      body: JSON.stringify({ flow: 'signup' }),
    }).then((r) => r.json() as Promise<any>);

    const r22Signin = await fetch(`${BASE_URL}/api/auth/phone-owner-provider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idTokenTemp}` },
      body: JSON.stringify({ flow: 'signin' }),
    }).then((r) => r.json() as Promise<any>);

    let tempDeleted = false;
    try {
      await auth.getUser(uTemp.uid);
    } catch {
      tempDeleted = true;
    }
    rows.push({
      caseId: '2.2',
      expected: 'signup: not deleted; signin: Google label + temp deleted',
      actual: `signupDel=${r22Signup.deletedTempUser}, label=${r22Signin.methodLabel}, tempDel=${tempDeleted}`,
      status: !r22Signup.deletedTempUser && r22Signin.methodLabel === 'Google' && tempDeleted ? 'PASS' : 'FAIL',
      evidence: JSON.stringify({ r22Signup, r22Signin, tempDeleted }),
    });

    // 8.1: delete-account
    const r81Res = await fetch(`${BASE_URL}/api/auth/delete-account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idTokenP2}` },
    });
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
      status: r81Res.ok && deletedFromAuth ? 'PASS' : 'FAIL',
      evidence: `status=${r81Res.status}`,
    });

    // 10.1: invalid token -> 401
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

    // 10.3: per-email rate limit on precheck (6th call in 60s -> 429)
    let hit429 = false;
    for (let i = 0; i < 6; i++) {
      const rlRes = await fetch(`${BASE_URL}/api/auth/precheck`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `ratelimit_${ts}@prepassist.in` }),
      });
      if (rlRes.status === 429) {
        hit429 = true;
        break;
      }
    }
    rows.push({
      caseId: '10.3',
      expected: '429 rate limit hit on precheck',
      actual: `hit429=${hit429}`,
      status: hit429 ? 'PASS' : 'FAIL',
      evidence: `hit429=${hit429}`,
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

  // Cleanup proof
  let remainingAuth = 0;
  for (const uid of createdUids) {
    try {
      await auth.getUser(uid);
      remainingAuth++;
    } catch {
      // deleted
    }
  }
  console.log(`\nCLEANUP_PROOF: remainingAuth=${remainingAuth}`);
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
