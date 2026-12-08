// Pure helpers of <script id="xray4js"> (PrepAssist.html L9719-L10073), ported 1:1.
// They read the scans from the store (S.XSC is changed at run time: x4Up unshifts a new scan).
import { SUBJ, X4SUB, XSC } from '../../../data';
import type { XscItem } from '../../../data';
import { isDemoHarnessMode, isLiveSession } from '../../../services/session';
import { getS } from '../../../store';

/** UPSC Standard Statutory Dictionary — Synchronized with Mobile_App/screens/xray.tsx */
export const DEFAULT_DICTIONARY: Readonly<Record<string, readonly [string, string, string]>> = {
  'ministry of home affairs': [
    'Central Executive Ministry',
    'The central executive ministry of India responsible for internal security, disaster management policy, and statutory calamity notifications under the DM Act 2005.',
    'Nodal ministry for disaster management and Centre–State internal security coordination.',
  ],
  'lok sabha': [
    'House of the People',
    "The lower house of India's bicameral Parliament, representing citizens directly and exercising primary authority over money bills and statutory disaster allocations.",
    'Money Bills under Article 110 can only be introduced in Lok Sabha.',
  ],
  'article 280': [
    'Constitutional Provision',
    'Constitutional provision mandating the President of India to constitute a Finance Commission every 5 years for vertical and horizontal fiscal devolution.',
    'Key anchor for GS II & III fiscal federalism answers.',
  ],
  'finance commission': [
    'Constitutional Body · Art. 280',
    'A constitutional body formed under Article 280 to recommend revenue distribution formulas and grants-in-aid allocations between Central and State governments.',
    'Sixteenth Finance Commission covers the 2026–2031 award period.',
  ],
  sdrf: [
    'DM Act 2005 · Sec. 48(1)(a)',
    'State Disaster Response Fund established under Section 48(1)(a) of the DM Act 2005 for immediate disaster response and relief.',
    'Centre contributes 75% (90% for NE/Himalayan states).',
  ],
  sdmf: [
    'DM Act 2005 · Sec. 48(1)(c)',
    'State Disaster Mitigation Fund established under Section 48(1)(c) of the DM Act 2005 for financing long-term structural disaster risk reduction projects.',
    'Recommended by the 15th Finance Commission alongside NDRF/SDRF.',
  ],
  constitution: [
    'Supreme Law of India',
    'The supreme constitutional law of India establishing state structures, executive powers, and statutory governance principles.',
    'Basic Structure doctrine (Kesavananda Bharati, 1973) limits amending power under Art. 368.',
  ],
  'rajya sabha': [
    'Council of States',
    "The Council of States, representing States and Union Territories in India's bicameral Parliament.",
    'Special powers under Art. 249 (State List legislation) and Art. 312 (All-India Services).',
  ],
  'national disaster management authority': [
    'Apex Statutory Body · DM Act 2005',
    'The apex statutory body for disaster management in India, headed by the Prime Minister.',
    'Chaired ex-officio by the Prime Minister; SDMA is chaired by the Chief Minister.',
  ],
  'disaster management act': [
    'Central Legislation · 2005',
    'Enacted in 2005 to provide institutional mechanisms for drawing up and monitoring implementation of disaster management plans.',
    'Creates NDMA, SDMA, DDMA, and NDRF.',
  ],
  'sixteenth finance commission': [
    'Art. 280 Commission (2026–2031)',
    'Constituted under Article 280 to make recommendations on tax devolution and grants for 2026-2031.',
    'Chaired by Dr. Arvind Panagariya.',
  ],
  'article 279a': [
    '101st Constitutional Amendment',
    'Constitutional provision establishing the GST Council with joint Union-State decision-making and weighted voting mechanisms.',
    'Union holds 1/3rd weightage and States collectively hold 2/3rd weightage.',
  ],
  'gst council': [
    'Constitutional Body · Art. 279A',
    'A constitutional body under Article 279A responsible for setting GST rates, exemptions, and dispute resolution mechanisms.',
    'Supreme Court (Mohit Minerals, 2022) clarified its recommendations have persuasive value.',
  ],
  'frbm act': [
    'Fiscal Legislation · 2003',
    'Fiscal Responsibility and Budget Management Act 2003 mandating fiscal deficit targets, debt caps, and statutory escape clauses.',
    'N.K. Singh Committee (2017) recommended a debt-to-GDP glide path.',
  ],
  cacp: [
    'Advisory Statutory Body',
    'Commission for Agricultural Costs and Prices, a statutory body recommending Minimum Support Prices (MSP) based on A2, A2+FL, and C2 cost metrics.',
    'Attached office of the Ministry of Agriculture & Farmers Welfare.',
  ],
  msp: [
    'Minimum Support Price',
    'Minimum Support Price, an agricultural price guarantee announced by the Government of India for 22 mandated crops and FRP for sugarcane.',
    'Approved by the Cabinet Committee on Economic Affairs (CCEA).',
  ],
  'campa act': [
    'Forest Conservation · 2016',
    'Compensatory Afforestation Fund Act 2016 establishing National and State funds with a 90:10 devolution ratio for forest conservation.',
    '90% goes to States and 10% is retained by the National Fund.',
  ],
  'monetary policy committee': [
    'RBI Act 1934 · Sec. 45ZB',
    'Statutory committee constituted under Section 45ZB of the RBI Act 1934 to set policy benchmark rates for 4% +/- 2% inflation targeting.',
    'Six members (3 RBI + 3 external); RBI Governor holds a casting vote.',
  ],
  'rule of law': [
    'Constitutional Principle',
    'The legal principle that law should govern a nation, as opposed to arbitrary government decisions (A.V. Dicey).',
    'Integral component of Article 14 and the Basic Structure of the Constitution.',
  ],
  bicameralism: [
    'Legislative Structure',
    'A legislative system comprising two separate assemblies, chambers, or houses (e.g. Lok Sabha and Rajya Sabha in India).',
    'States may also have a Legislative Council (Vidhan Parishad) under Article 169.',
  ],
};

const SORTED_DICT_KEYS = Object.keys(DEFAULT_DICTIONARY).sort((a, b) => b.length - a.length);
const DICT_WORD_REGEX = new RegExp(
  `\\b(${SORTED_DICT_KEYS.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`,
  'gi',
);

/** Looks up a term definition from the active scan's terms first, then DEFAULT_DICTIONARY. */
export function lookupTermDef(sc: XscItem | undefined, key: string): readonly [string, string, string] {
  const trimmed = (key || '').trim();
  if (!trimmed) return ['', 'Definition coming soon.', ''];
  if (sc?.terms?.[trimmed]) {
    const t = sc.terms[trimmed];
    return [t[0] ?? '', t[1] ?? 'Definition coming soon.', t[2] ?? ''];
  }
  const lower = trimmed.toLowerCase();
  if (sc?.terms) {
    for (const [tk, tv] of Object.entries(sc.terms)) {
      if (tk.trim().toLowerCase() === lower) {
        return [tv[0] ?? '', tv[1] ?? 'Definition coming soon.', tv[2] ?? ''];
      }
    }
  }
  const dictEntry = DEFAULT_DICTIONARY[lower];
  if (dictEntry) return dictEntry;
  return ['', 'Definition coming soon.', ''];
}

/** Wraps matching DEFAULT_DICTIONARY terms into `{{term}}` markers outside existing tags. */
export function injectDefaultDictionaryTerms(para: string): string {
  if (!para || !para.trim()) return para;
  const parts = para.split(/(\{\{[^}]+\}\}|\[\[\d+\||\]\])/g);
  return parts
    .map(part => {
      if (!part || part.startsWith('{{') || /^\[\[\d+\|$/.test(part) || part === ']]') {
        return part;
      }
      return part.replace(DICT_WORD_REGEX, match => `{{${match}}}`);
    })
    .join('');
}

const scanTermsCountCache = new WeakMap<XscItem, number>();

/** Counts distinct terms in a scan (explicit scan.terms + matched DEFAULT_DICTIONARY terms), cached per scan object. */
export function countScanTerms(sc: XscItem | undefined): number {
  if (!sc) return 0;
  const cached = scanTermsCountCache.get(sc);
  if (cached !== undefined) return cached;
  const keys = new Set(Object.keys(sc.terms ?? {}).map(k => k.trim().toLowerCase()).filter(Boolean));
  const fullText = (sc.paras ?? []).join(' ');
  const dictMatches = fullText.match(DICT_WORD_REGEX) ?? [];
  for (const m of dictMatches) {
    keys.add(m.trim().toLowerCase());
  }
  const count = keys.size;
  scanTermsCountCache.set(sc, count);
  return count;
}

/** subN (L9726) */
export const subN = (k: string): string => (X4SUB.find(s => s[0] === k) || [k, k])[1];
/** subC (L9727) */
export const subC = (k: string): string => (SUBJ[k] || SUBJ.polity).hex;

/** scanBy (L9855) */
export function scanBy(id: string, list: readonly XscItem[] = getS().XSC): XscItem | undefined {
  return list.find(x => x.id === id) || list[0] || (!isLiveSession() || isDemoHarnessMode() ? XSC[0] : undefined);
}

/** seenN (L9856) */
export const seenN = (sc: XscItem | undefined, seen: Record<string, number>): number =>
  (sc?.ins ?? []).filter((_, i) => seen[(sc?.id || '') + ':' + i]).length;

/** plain (L9857) */
export const plain = (s: string): string => (s || '').replace(/\{\{(.+?)\}\}/g, '$1');

/** insText (L9858) */
export function insText(sc: XscItem | undefined, i: number): string {
  for (const p of sc?.paras ?? []) {
    const m = p.match(new RegExp('\\[\\[' + i + '\\|([\\s\\S]*?)\\]\\]'));
    if (m) return plain(m[1]);
  }
  return '';
}

/** termCount (L9859) */
export function termCount(sc: XscItem | undefined, k: string): number {
  const joined = (sc?.paras ?? []).join(' ');
  const exact = Math.max(0, joined.split('{{' + k + '}}').length - 1);
  if (exact > 0) return exact;
  const trimmed = (k || '').trim();
  if (!trimmed) return 0;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = plain(joined).match(new RegExp(`\\b${escaped}\\b`, 'gi'));
  return matches ? matches.length : 0;
}

/** ringSVG dash (L9860): stroke-dasharray `${(132 * max(.02, f)).toFixed(1)} 132` */
export const ringDash = (f: number): string => (132 * Math.max(0.02, Number.isFinite(f) ? f : 0)).toFixed(1) + ' 132';

/** Initials of the byline (L9927): `by[0].split(' ').map(w => w[0]).join('')` */
export const initials = (name: string): string =>
  (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w[0])
    .join('');

/** x4Sum texts (L9903-L9908). */
export function sumInfo(sc: XscItem | undefined, seen: Record<string, number>): { s: number; n: number; title: string; sub: string; act: string; btn: string } {
  const ins = sc?.ins ?? [];
  const n = ins.length;
  const s = seenN(sc, seen);
  const nx = Math.max(0, ins.findIndex((_, i) => !seen[(sc?.id || '') + ':' + i]));
  const all = n > 0 && s >= n;
  return {
    s,
    n,
    title: n === 0 ? 'No insights extracted yet' : all ? 'Every insight explored' : `${n - s} insight${n - s > 1 ? 's' : ''} left to explore`,
    sub: all ? 'Lock it in with the MCQs' : 'Each has context, static links, an MCQ and sources',
    act: all || n === 0 ? 'x4Quiz' : 'x4Ins:' + nx,
    btn: all ? 'Practise' : 'Continue',
  };
}

/** The five lens text sizes: `.x4-tx p` 17.5px / 1.75 (L9656), `.f1` 19.5px, `.f2` 21px (L9502). */
export const TX_SIZES: readonly number[] = [17.5, 19.5, 21];
