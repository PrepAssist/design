/**
 * Read-only auth drift report (outputs COUNTS only, no PII).
 * Run: npx tsx scripts/auth-drift-report.ts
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

async function main() {
  const counts = {
    totalAuthUsers: 0,
    emailMismatch: 0,
    phoneMismatch: 0,
    phoneInFirestoreNotAuth: 0,
    phoneRegistryBroken: 0,
    phoneRegistryTenDigits: 0,
    phoneRegistryE164: 0,
    phoneRegistryOther: 0,
    phoneOnlyOrphans: 0,
    nonNormalizedEmail: 0,
    nonNormalizedPhone: 0,
    providerEmailMismatch: 0,
  };

  let nextPageToken: string | undefined;
  do {
    const res = await auth.listUsers(1000, nextPageToken);
    for (const u of res.users) {
      counts.totalAuthUsers++;
      const userSnap = await db.collection('users').doc(u.uid).get();
      const data = userSnap.data();

      if (u.providerData.length === 1 && u.providerData[0].providerId === 'phone' && !userSnap.exists) {
        counts.phoneOnlyOrphans++;
      }

      if (u.email && u.email !== u.email.trim().toLowerCase()) {
        counts.nonNormalizedEmail++;
      }
      if (u.phoneNumber && !/^\+91\d{10}$/.test(u.phoneNumber)) {
        counts.nonNormalizedPhone++;
      }

      const oauthProvider = u.providerData.find((p) => p.providerId === 'google.com' || p.providerId === 'apple.com');
      if (oauthProvider?.email && u.email && oauthProvider.email.toLowerCase() !== u.email.toLowerCase()) {
        counts.providerEmailMismatch++;
      }

      if (data) {
        if (data.email && u.email && String(data.email).trim().toLowerCase() !== u.email.trim().toLowerCase()) {
          counts.emailMismatch++;
        }
        const fsPhone = String(data.phoneNumber || data.phone || '').replace(/\D/g, '').slice(-10);
        const authPhone = (u.phoneNumber || '').replace(/\D/g, '').slice(-10);
        if (fsPhone && !authPhone) counts.phoneInFirestoreNotAuth++;
        if (fsPhone && authPhone && fsPhone !== authPhone) counts.phoneMismatch++;
      }
    }
    nextPageToken = res.pageToken;
  } while (nextPageToken);

  const regSnap = await db.collection('phone_registry').get();
  for (const doc of regSnap.docs) {
    if (/^\d{10}$/.test(doc.id)) {
      counts.phoneRegistryTenDigits++;
    } else if (/^\+91\d{10}$/.test(doc.id)) {
      counts.phoneRegistryE164++;
    } else {
      counts.phoneRegistryOther++;
    }
    const regUid = doc.data()?.uid;
    if (!regUid) {
      counts.phoneRegistryBroken++;
      continue;
    }
    try {
      await auth.getUser(regUid);
    } catch {
      counts.phoneRegistryBroken++;
    }
  }

  console.log(JSON.stringify(counts, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
