import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Pdf from 'react-native-pdf';
import { Icon } from '../Icon';
import { font, Txt, useTheme } from '../../theme';

export interface NotePdfViewProps {
  pdfUrl: string;
  title?: string;
  fileName?: string;
  onBack?: () => void;
}

export function NotePdfView({ pdfUrl, title: _title, fileName: _fileName, onBack }: NotePdfViewProps): React.JSX.Element {
  const P = useTheme();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [fullscreen, _setFullscreen] = useState(false);

  if (!pdfUrl) {
    return (
      <View style={[s.centerBox, { borderColor: '#E6E1D6', backgroundColor: P.paper }]} testID="notePdf.empty">
        <Icon name="file" size={24} color={P.ink2} />
        <Txt style={[s.errText, { color: P.ink2 }]}>PDF file URL is missing.</Txt>
      </View>
    );
  }

  const handleRetry = () => {
    setError(null);
    setLoading(true);
    setProgress(0);
    setRetryKey(k => k + 1);
  };

  const renderPdf = (_isFull: boolean) => (
    <View style={[s.wrap, { paddingTop: insets.top, backgroundColor: P.paper }]}>
      <View style={[s.toolbar, { borderBottomColor: '#E6E1D6', backgroundColor: P.paper }]}>
        <View style={s.tools}>
          <Txt style={[s.pageTxt, { color: P.ink2 }]} testID="notePdf.page">
            {totalPages > 0 ? `${page} / ${totalPages}` : loading ? `Loading ${Math.round(progress * 100)}%` : 'PDF'}
          </Txt>
        </View>
        <View style={s.tools}>
          {onBack ? (
            <Pressable
              onPress={onBack}
              hitSlop={8}
              style={s.toolBtn}
              accessibilityLabel="Close PDF"
              testID="notePdf.close">
              <Icon name="x" size={18} color={P.ink} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {error ? (
        <View style={s.centerBox} testID="notePdf.error">
          <Txt style={[s.errText, { color: P.bad }]}>{error}</Txt>
          <Pressable
            onPress={handleRetry}
            style={[s.retryBtn, { backgroundColor: P.brand }]}
            testID="notePdf.retry">
            <Txt style={s.retryTxt}>Retry</Txt>
          </Pressable>
        </View>
      ) : (
        <View style={s.pdfBox}>
          <Pdf
            key={retryKey}
            source={{ uri: pdfUrl, cache: true }}
            style={s.pdf}
            trustAllCerts={false}
            onLoadProgress={pct => setProgress(pct)}
            onLoadComplete={numPages => {
              setTotalPages(numPages);
              setLoading(false);
            }}
            onPageChanged={p => setPage(p)}
            onError={err => {
              setLoading(false);
              setError(err instanceof Error ? err.message : 'Unable to load PDF.');
            }}
          />
          {loading ? (
            <View style={[s.loadingOverlay, { backgroundColor: P.paper }]} testID="notePdf.loading">
              <Txt style={[s.loadingTxt, { color: P.ink2 }]}>
                Loading PDF… {Math.round(progress * 100)}%
              </Txt>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );

  return renderPdf(fullscreen);
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    overflow: 'hidden',
  },
  toolbar: {
    height: 40,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageTxt: {
    ...font('sans', 600),
    fontSize: 12,
  },
  tools: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  toolBtn: {
    padding: 4,
  },
  pdfBox: {
    flex: 1,
  },
  pdf: {
    flex: 1,
    width: '100%',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingTxt: {
    ...font('sans', 600),
    fontSize: 13,
  },
  centerBox: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  errText: {
    ...font('sans', 500),
    fontSize: 13,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryTxt: {
    ...font('sans', 700),
    fontSize: 13,
    color: '#FFFFFF',
  },
});

export default NotePdfView;
