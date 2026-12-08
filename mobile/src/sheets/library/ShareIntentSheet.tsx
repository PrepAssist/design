// Source: PrepAssist.html L6916-L6935 (sheetFrame), L4295-L4335 (library sheets, M1 parity waiver: shareIntent)
import React, { useEffect, useMemo, useRef } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Icon, SheetFrame } from '../../components';
import type { IconName } from '../../icons/iconPaths.generated';
import { closeSheet, openSheet, push, toast } from '../../navigation/nav';
import type { SheetProps } from '../../navigation/routes';
import { PressScale } from '../../screens/library/PressScale';
import { consumeVaultShareIntent } from '../../screens/library/vault/vlActions';
import { consumeXrayShareIntent } from '../../screens/library/xray/x4Actions';
import { cleanRawFilenameToTitle } from '../../services/normalize-content';
import { formatFileSizeLabel } from '../../services/pickers';
import { addMainsPageFile, getMainsPageFiles, setTqPickedFile } from '../../services/quizHelpers';
import {
  dismissShareIntent,
  getPendingSharePayload,
  markShareDispatched,
  type SharePayload,
  type SharedFile,
} from '../../services/shareIntent';
import { getS, setS, useStore } from '../../store';
import { font, palettes, Txt, useTheme } from '../../theme';

interface DestinationOption {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  icon: IconName;
  accent: string;
  tint: string;
  onSelect: () => void;
}

function extractDomain(url?: string): string {
  if (!url) return 'WEB LINK';
  try {
    const full = url.startsWith('http') ? url : `https://${url}`;
    const parsed = new URL(full);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    const match = url.match(/https?:\/\/(?:www\.)?([^/\s]+)/i);
    return match ? match[1] : 'WEB LINK';
  }
}

function resolvePayloadKind(payload: SharePayload | null) {
  const localFiles = (payload?.files || []).filter(
    f => Boolean(f?.uri && (f.uri.startsWith('file://') || f.uri.startsWith('content://') || f.uri.startsWith('/'))),
  );
  const firstFile: SharedFile | undefined = localFiles[0];

  const fileUrlCandidate =
    !firstFile &&
    payload?.files?.[0]?.uri &&
    (payload.files[0].uri.startsWith('http://') ||
      payload.files[0].uri.startsWith('https://') ||
      payload.files[0].uri.startsWith('www.'))
      ? payload.files[0].uri
      : null;

  const textUrlMatch =
    typeof payload?.text === 'string' ? payload.text.match(/https?:\/\/[^\s]+|www\.[^\s]+/i) : null;
  const cleanExtractedUrl = textUrlMatch ? textUrlMatch[0].replace(/[.,;:!)]+$/, '') : null;
  const rawUrlCandidate = !firstFile ? payload?.url || fileUrlCandidate || cleanExtractedUrl : null;

  const isWebUrl = Boolean(
    rawUrlCandidate &&
      (rawUrlCandidate.startsWith('http://') ||
        rawUrlCandidate.startsWith('https://') ||
        rawUrlCandidate.startsWith('www.')),
  );
  const isLink =
    !firstFile &&
    (isWebUrl || (payload?.type === 'link' && !payload?.url?.startsWith('file://')));

  const hasFiles = !isLink && Boolean(firstFile);
  const fileName = firstFile?.name || '';
  const mimeType = firstFile?.mimeType || '';

  const isImage =
    !isLink &&
    (payload?.type === 'image' ||
      mimeType.startsWith('image/') ||
      /\.(jpg|jpeg|png|webp|heic|heif|bmp)$/i.test(fileName));

  const isPdf =
    !isLink &&
    !isImage &&
    (mimeType === 'application/pdf' ||
      /\.pdf$/i.test(fileName) ||
      (payload?.type === 'document' && /\.pdf$/i.test(fileName)));

  const isWord =
    !isLink &&
    !isImage &&
    !isPdf &&
    (mimeType === 'application/msword' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      /\.(doc|docx)$/i.test(fileName) ||
      (payload?.type === 'document' && /\.(doc|docx)$/i.test(fileName)));

  const isOtherDoc =
    !isLink && !isImage && !isPdf && !isWord && (hasFiles || /\.(txt|rtf|epub|odt)$/i.test(fileName));

  const isDoc = isPdf || isWord || isOtherDoc;
  const isTextOnly = !isLink && !isImage && !isDoc && !hasFiles && Boolean(payload?.text);

  return { rawUrlCandidate, isLink, firstFile, isImage, isPdf, isWord, isDoc, isTextOnly };
}

function ShareIntentSheet(_props: SheetProps): React.JSX.Element {
  const t = useTheme();
  const me = useStore(st => st.me);
  const hasVaultAccess = Boolean(me.vault || me.plan !== 'free');
  const payload = getPendingSharePayload();
  const dispatchedRef = useRef(false);
  const imageCount = (payload?.files || []).filter(f => Boolean(f?.uri)).length;

  useEffect(() => {
    return () => {
      if (!dispatchedRef.current) {
        dismissShareIntent();
      }
    };
  }, []);

  const { rawUrlCandidate, isLink, firstFile, isImage, isPdf, isWord, isDoc, isTextOnly } = useMemo(
    () => resolvePayloadKind(payload),
    [payload],
  );

  const rawUrl = rawUrlCandidate || payload?.url || (isLink ? payload?.text : '') || '';
  const normalizedUrl = rawUrl.startsWith('www.') ? `https://${rawUrl}` : rawUrl;
  const domain = extractDomain(normalizedUrl);

  const handleClose = (): void => {
    dispatchedRef.current = true;
    dismissShareIntent();
    closeSheet();
  };

  const options = useMemo<DestinationOption[]>(() => {
    if (!payload) return [];

    if (isLink) {
      return [
        {
          id: 'saved-articles',
          title: 'Saved Articles',
          subtitle: 'Save webpage link to your reading list to read & extract anytime',
          badge: 'Reading List',
          icon: 'bookmark',
          accent: t.brand,
          tint: t.brandTint,
          onSelect: () => {
            dispatchedRef.current = true;
            setS({ svUrl: normalizedUrl, svT: payload.subject || '' });
            markShareDispatched();
            closeSheet();
            push('saved');
            act('svSave');
          },
        },
      ];
    }

    if (isImage && firstFile) {
      return [
        {
          id: 'xray-image',
          title: 'X-Ray Reading Engine',
          subtitle: 'Deep X-Ray concept analysis & static linkages from image',
          badge: 'Deep X-Ray',
          icon: 'xray',
          accent: t.geo,
          tint: t.okTint,
          onSelect: () => {
            dispatchedRef.current = true;
            markShareDispatched(true);
            closeSheet();
            push('xrayhome');
            consumeXrayShareIntent();
          },
        },
        {
          id: 'evaluate-mains',
          title: 'Mains Answer Evaluation',
          subtitle: 'Grade handwritten copy photo with UPSC rubric & AI model answer',
          badge: 'AI Evaluation',
          icon: 'pen',
          accent: t.ir,
          tint: '#F1ECFE',
          onSelect: () => {
            dispatchedRef.current = true;
            const imageFiles = (payload.files || []).filter(f => Boolean(f?.uri)).slice(0, 4);
            const filesToAdd = imageFiles.length > 0 ? imageFiles : [firstFile];
            filesToAdd.forEach(img =>
              addMainsPageFile({
                uri: img.uri,
                name: img.name,
                mimeType: img.mimeType,
              }),
            );
            setS(st => ({
              mv: {
                ...st.mv,
                mode: 'hand',
                pages: Math.min(4, Math.max(1, getMainsPageFiles().length)),
              },
            }));
            markShareDispatched();
            closeSheet();
            push('mains');
            toast('Image added to Mains answer pages', 'check');
          },
        },
        {
          id: 'notes-ocr',
          title: 'Notes Tracker (OCR)',
          subtitle: 'Extract text from image directly into your syllabus notebook',
          badge: 'OCR Extraction',
          icon: 'bookmark',
          accent: t.history,
          tint: t.skyTint,
          onSelect: () => {
            dispatchedRef.current = true;
            markShareDispatched(true);
            setS({
              nn: {
                mode: 'img',
                k: 'polity',
                t: cleanRawFilenameToTitle(firstFile.name || 'Handwritten Note'),
                b: '',
                g: '',
                img: 1,
                file: firstFile.name,
                busy: false,
              },
            });
            push('tracker');
            openSheet('noteNew', { tall: true });
          },
        },
        ...(hasVaultAccess
          ? [
              {
                id: 'cloud-vault-image',
                title: 'Upload to Cloud Vault',
                subtitle: 'Archive raw image securely into your personal cloud storage',
                badge: 'Cloud Storage',
                icon: 'cloud' as IconName,
                accent: t.snt,
                tint: t.x4cb,
                onSelect: () => {
                  dispatchedRef.current = true;
                  markShareDispatched(true);
                  closeSheet();
                  push('upload');
                  consumeVaultShareIntent();
                },
              },
            ]
          : []),
      ];
    }

    if (isPdf && firstFile) {
      return [
        {
          id: 'xray-pdf',
          title: 'X-Ray Reading Engine',
          subtitle: 'Deep X-Ray concept analysis & static linkages from PDF',
          badge: 'Deep X-Ray',
          icon: 'xray',
          accent: t.geo,
          tint: t.okTint,
          onSelect: () => {
            dispatchedRef.current = true;
            setS({
              pdfRangeDraft: {
                uri: firstFile.uri,
                name: firstFile.name,
                size: firstFile.size || 0,
                mimeType: firstFile.mimeType,
                subject: payload.subject || getS().x4.sub,
                pageRange: '',
              },
            });
            markShareDispatched();
            push('xrayhome');
            consumeXrayShareIntent();
          },
        },
        {
          id: 'notes-single-pdf',
          title: 'Notes Tracker',
          subtitle: 'Auto-extract structured notes & syllabus linkages',
          badge: 'AI Extraction',
          icon: 'bookmark',
          accent: t.history,
          tint: t.skyTint,
          onSelect: () => {
            dispatchedRef.current = true;
            setS({
              nn: {
                mode: 'pdf',
                k: 'polity',
                t: cleanRawFilenameToTitle(firstFile.name.replace(/\.pdf$/i, '')),
                b: '',
                g: '',
                img: 0,
                file: firstFile.name,
                busy: false,
              },
            });
            markShareDispatched(true);
            push('tracker');
            openSheet('noteNew', { tall: true });
          },
        },
        {
          id: 'test-series-quiz',
          title: '100-Q Test Series',
          subtitle: 'Convert UPSC Prelims mock test PDF into interactive quiz',
          badge: 'Interactive Quiz',
          icon: 'test',
          accent: t.ok,
          tint: t.okTint,
          onSelect: () => {
            dispatchedRef.current = true;
            setTqPickedFile({
              uri: firstFile.uri,
              name: firstFile.name,
              size: firstFile.size || 0,
            });
            const estPages = Math.max(1, Math.min(200, Math.round((firstFile.size || 200_000) / 80_000)));
            setS(st => ({
              tq: {
                ...st.tq,
                file: {
                  n: firstFile.name,
                  pg: estPages,
                  sz: formatFileSizeLabel(firstFile.size || 0),
                },
              },
            }));
            markShareDispatched();
            closeSheet();
            push('testquiz');
            toast('PDF ready for 100-Q Test Series', 'test');
          },
        },
        {
          id: 'notes-split-pdf',
          title: 'Multi-Subject Split',
          subtitle: 'Auto-split multi-subject PDF across syllabus subjects',
          badge: 'Split PDF',
          icon: 'layers',
          accent: t.ir,
          tint: '#F1ECFE',
          onSelect: () => {
            dispatchedRef.current = true;
            markShareDispatched(true);
            push('tracker');
            openSheet('trackerSplitPdf');
          },
        },
        ...(hasVaultAccess
          ? [
              {
                id: 'cloud-vault-pdf',
                title: 'Upload to Cloud Vault',
                subtitle: 'Archive document into Cloud Vault repository with tags',
                badge: 'Cloud Vault',
                icon: 'cloud' as IconName,
                accent: t.snt,
                tint: t.x4cb,
                onSelect: () => {
                  dispatchedRef.current = true;
                  markShareDispatched(true);
                  closeSheet();
                  push('upload');
                  consumeVaultShareIntent();
                },
              },
            ]
          : []),
      ];
    }

    if (isDoc && firstFile) {
      return [
        {
          id: 'notes-single-doc',
          title: 'Notes Tracker',
          subtitle: 'Auto-extract structured notes & syllabus linkages from document',
          badge: 'AI Extraction',
          icon: 'bookmark',
          accent: t.history,
          tint: t.skyTint,
          onSelect: () => {
            dispatchedRef.current = true;
            setS({
              nn: {
                mode: 'pdf',
                k: 'polity',
                t: cleanRawFilenameToTitle(firstFile.name.replace(/\.(docx?|txt|rtf|epub|odt)$/i, '')),
                b: '',
                g: '',
                img: 0,
                file: firstFile.name,
                busy: false,
              },
            });
            markShareDispatched(true);
            push('tracker');
            openSheet('noteNew', { tall: true });
          },
        },
        ...(hasVaultAccess
          ? [
              {
                id: 'cloud-vault-doc',
                title: 'Upload to Cloud Vault',
                subtitle: 'Archive document into Cloud Vault repository',
                badge: 'Cloud Vault',
                icon: 'cloud' as IconName,
                accent: t.snt,
                tint: t.x4cb,
                onSelect: () => {
                  dispatchedRef.current = true;
                  markShareDispatched(true);
                  closeSheet();
                  push('upload');
                  consumeVaultShareIntent();
                },
              },
            ]
          : []),
      ];
    }

    if (isTextOnly) {
      return [
        {
          id: 'notes-text-prefill',
          title: 'Notes Tracker',
          subtitle: 'Create a study note pre-filled with your shared text',
          badge: 'Note Draft',
          icon: 'bookmark',
          accent: t.history,
          tint: t.skyTint,
          onSelect: () => {
            dispatchedRef.current = true;
            setS({
              nn: {
                mode: 'type',
                k: 'polity',
                t: '',
                b: payload.text || '',
                g: '',
                img: 0,
                file: '',
                busy: false,
              },
            });
            markShareDispatched(true);
            push('tracker');
            openSheet('noteNew', { tall: true });
          },
        },
      ];
    }

    return [];
  }, [payload, isLink, isImage, isPdf, isDoc, isTextOnly, firstFile, normalizedUrl, t, hasVaultAccess]);

  return (
    <SheetFrame title="Share to PrepAssist" onClose={handleClose} testID="sheet.shareIntent">
      <Txt style={s.subtitle}>Choose where to upload and analyze your shared item</Txt>

      {!payload ? (
        <View style={s.emptyBox} testID="sheet.shareIntent.empty">
          <View style={[s.previewIconWrap, { backgroundColor: t.brandTint }]}>
            <Icon name="share" size={18} color={t.brand} />
          </View>
          <View style={s.previewMeta}>
            <Txt style={s.previewTitle}>No shared item pending</Txt>
            <Txt style={s.previewSub}>Share a link, image, PDF, or text snippet from another app.</Txt>
          </View>
        </View>
      ) : (
        <>
          <View style={s.previewBox} testID="sheet.shareIntent.preview">
            {isImage && firstFile ? (
              <View style={s.previewRow}>
                <Image source={{ uri: firstFile.uri }} style={s.thumb} resizeMode="cover" />
                <View style={s.previewMeta}>
                  <Txt style={s.previewTitle} numberOfLines={1}>
                    {firstFile.name || 'Shared Image'}
                  </Txt>
                  <Txt style={s.previewSub}>
                    {`${imageCount > 1 ? `${imageCount} images` : 'Image'}${firstFile.size ? ` · ${formatFileSizeLabel(firstFile.size)}` : ''}`}
                  </Txt>
                </View>
              </View>
            ) : isLink ? (
              <View style={s.previewRow}>
                <View style={[s.previewIconWrap, { backgroundColor: t.brandTint }]}>
                  <Icon name="link" size={18} color={t.brand} />
                </View>
                <View style={s.previewMeta}>
                  <Txt style={[s.domainBadge, { color: t.brand }]} numberOfLines={1}>
                    {domain.toUpperCase()}
                  </Txt>
                  <Txt style={s.previewTitle} numberOfLines={1}>
                    {normalizedUrl}
                  </Txt>
                </View>
              </View>
            ) : isDoc && firstFile ? (
              <View style={s.previewRow}>
                <View style={[s.previewIconWrap, { backgroundColor: isWord ? t.brandTint : t.skyTint }]}>
                  <Icon name="file" size={18} color={isWord ? t.brand : t.history} />
                </View>
                <View style={s.previewMeta}>
                  <Txt style={s.previewTitle} numberOfLines={1}>
                    {firstFile.name || 'Document'}
                  </Txt>
                  <Txt style={s.previewSub}>
                    {`${isPdf ? 'PDF Document' : isWord ? 'Word Document' : 'Document'}${
                      firstFile.size ? ` · ${formatFileSizeLabel(firstFile.size)}` : ''
                    }`}
                  </Txt>
                </View>
              </View>
            ) : (
              <View style={s.previewRow}>
                <View style={[s.previewIconWrap, s.textIconBg]}>
                  <Icon name="type" size={18} color={t.ir} />
                </View>
                <View style={s.previewMeta}>
                  <Txt style={s.previewTitle} numberOfLines={2}>
                    {payload.text || 'Shared text'}
                  </Txt>
                </View>
              </View>
            )}
          </View>

          <Txt style={s.sectionLabel}>{`SELECT DESTINATION (${options.length} AVAILABLE)`}</Txt>

          <View style={s.list}>
            {options.map(opt => (
              <PressScale
                key={opt.id}
                scale={0.985}
                ms={150}
                style={s.card}
                onPress={opt.onSelect}
                testID={`sheet.shareIntent.opt.${opt.id}`}
              >
                <View style={[s.cardIcon, { backgroundColor: opt.tint }]}>
                  <Icon name={opt.icon} size={19} color={opt.accent} />
                </View>
                <View style={s.cardBody}>
                  <View style={s.cardHead}>
                    <Txt style={s.cardTitle} numberOfLines={1}>
                      {opt.title}
                    </Txt>
                    <View style={[s.badge, { backgroundColor: opt.tint }]}>
                      <Txt style={[s.badgeText, { color: opt.accent }]}>{opt.badge}</Txt>
                    </View>
                  </View>
                  <Txt style={s.cardSub} numberOfLines={2}>
                    {opt.subtitle}
                  </Txt>
                </View>
                <Icon name="chev" size={18} color={palettes.free.dsMuted} />
              </PressScale>
            ))}
          </View>
        </>
      )}
    </SheetFrame>
  );
}

const s = StyleSheet.create({
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: palettes.free.dsMuted,
    marginBottom: 14,
  },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: palettes.free.paper2,
    boxShadow: `0px 0px 0px 1px ${palettes.free.dsLineColor}`,
  },
  previewBox: {
    padding: 12,
    borderRadius: 16,
    backgroundColor: palettes.free.paper2,
    boxShadow: `0px 0px 0px 1px ${palettes.free.dsLineColor}`,
    marginBottom: 16,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: palettes.free.paper3,
  },
  previewIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textIconBg: {
    backgroundColor: '#F1ECFE',
  },
  previewMeta: {
    flex: 1,
    minWidth: 0,
  },
  domainBadge: {
    ...font('sans', 700),
    fontSize: 10.5,
    lineHeight: 15,
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  previewTitle: {
    ...font('sans', 600),
    fontSize: 14,
    lineHeight: 20,
    color: palettes.free.dsInk,
  },
  previewSub: {
    fontSize: 12,
    lineHeight: 17.4,
    color: palettes.free.dsMuted,
    marginTop: 2,
  },
  sectionLabel: {
    ...font('sans', 800),
    fontSize: 10.5,
    lineHeight: 15.225,
    letterSpacing: 1.2,
    color: palettes.free.dsMuted,
    marginBottom: 10,
  },
  list: {
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 18,
    backgroundColor: palettes.free.paper,
    boxShadow: `0px 0px 0px 1px ${palettes.free.dsLineColor}`,
  },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  cardTitle: {
    ...font('sans', 700),
    fontSize: 14.5,
    lineHeight: 20,
    color: palettes.free.dsInk,
    flexShrink: 1,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    flexShrink: 0,
  },
  badgeText: {
    ...font('sans', 700),
    fontSize: 10,
    lineHeight: 14,
  },
  cardSub: {
    fontSize: 12.5,
    lineHeight: 17.5,
    color: palettes.free.dsMuted,
  },
});

export default ShareIntentSheet;
