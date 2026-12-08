// Source: PrepAssist.html L7974-L7984 (VIEWS.querydb)
// Source: PrepAssist.html L4340-L4375 (.qd-kb, .qd-dock, .qd-ideas)
import Clipboard from '@react-native-clipboard/clipboard';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Icon, RichText } from '../../components';
import type { RichTextStyles } from '../../components';
import { back, toast } from '../../navigation/nav';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { safeReadFileBase64 } from '../../services/api';
import { getLiveCloudNotesMap, getRawCloudNoteContent } from '../../services/bootstrap';
import { formatNoteTitle, getMarkdownContent, markdownToRichHtml } from '../../services/normalize-content';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import {
  bm25Retrieve,
  extractPdfChunks,
  fetchVaultChatHistory,
  ragAnswerStream,
  saveVaultChatMessage,
  splitTextIntoChunks,
} from '../../services/vaultChat';
import { setS, useStore } from '../../store';
import type { VaultChatMessage } from '../../store/slices/library';
import { font, fontPx, Txt, useInsets } from '../../theme';
import { ProcBox } from '../practice/parts/Proc';
import { Spin } from '../practice/parts/Spin';

const SUGGESTIONS = [
  'Summarise this in 5 points',
  'Likely Mains question from here',
  'Compare with previous year syllabus',
  'Generate 3 prelims MCQs',
];

const richStyles: RichTextStyles = {
  base: { fontSize: 13.5, lineHeight: 20.5, color: '#25272D' },
  b: font('sans', 700),
  p: { marginTop: 6 },
  ul: { paddingLeft: 16, marginTop: 6 },
  li: { fontSize: 13.5, lineHeight: 20.5, color: '#25272D', marginTop: 3 },
  first: { p: { marginTop: 0 }, ul: { marginTop: 0 } },
};

interface ResolvedVaultDoc {
  id: string;
  title: string;
  subject: string;
  content: string;
  fileUrl?: string;
  chunks: string[];
}

function VaultChatScreen({ arg }: ViewProps): React.JSX.Element {
  const { sat, sab } = useInsets();
  const vaultChatNoteId = useStore(s => s.vaultChatNoteId);
  const vaultChatMessages = useStore(s => s.vaultChatMessages);
  const DOCS = useStore(s => s.DOCS);
  const NOTES = useStore(s => s.NOTES);

  const activeDocId = (arg || vaultChatNoteId || '').trim();
  const liveMode = isLiveSession() && !isDemoHarnessMode();

  const resolvedDoc = useMemo<ResolvedVaultDoc | null>(() => {
    if (!activeDocId) return null;
    const rawMap = getLiveCloudNotesMap();
    const rawNote =
      rawMap[activeDocId] ||
      Object.values(rawMap).find(
        n => n.id === activeDocId || n.title === activeDocId || formatNoteTitle(n.title) === activeDocId,
      );
    if (rawNote) {
      const id = rawNote.id || activeDocId;
      const content = getRawCloudNoteContent(id) || rawNote.content || '';
      const rawChunks = (rawNote as { chunks?: unknown }).chunks;
      const chunks = Array.isArray(rawChunks)
        ? rawChunks.map(c => String(c)).filter(Boolean)
        : splitTextIntoChunks(content);
      return {
        id,
        title: formatNoteTitle(rawNote.title || 'Vault Document'),
        subject: rawNote.subject || 'Vault',
        content,
        fileUrl: rawNote.fileUrl,
        chunks,
      };
    }

    const matchedNote = NOTES.find(n => n.id === activeDocId || n.t === activeDocId);
    if (matchedNote) {
      const content = matchedNote.b || matchedNote.t;
      return {
        id: matchedNote.id,
        title: matchedNote.t,
        subject: matchedNote.s || 'Vault',
        content,
        chunks: splitTextIntoChunks(content),
      };
    }

    const matchedDoc = DOCS.find(d => d.t === activeDocId);
    if (matchedDoc) {
      return {
        id: activeDocId,
        title: matchedDoc.t,
        subject: matchedDoc.k || 'Vault',
        content: matchedDoc.m,
        chunks: splitTextIntoChunks(`${matchedDoc.t}\n${matchedDoc.m}`),
      };
    }

    if (!liveMode) {
      return {
        id: activeDocId,
        title: activeDocId,
        subject: 'Vault',
        content: '',
        chunks: [],
      };
    }
    return null;
  }, [activeDocId, DOCS, NOTES, liveMode]);

  const messages = useMemo<VaultChatMessage[]>(
    () => (resolvedDoc ? vaultChatMessages[resolvedDoc.id] ?? [] : []),
    [resolvedDoc, vaultChatMessages],
  );

  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [extractedChunks, setExtractedChunks] = useState<Record<string, string[]>>({});

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach(t => clearTimeout(t));
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const uid = getCurrentUid();
    if (!liveMode || !uid || !resolvedDoc) return;
    let alive = true;
    setHistoryLoading(true);
    fetchVaultChatHistory(uid, resolvedDoc.id)
      .then(loaded => {
        if (!alive || loaded.length === 0) return;
        setS(st => ({
          vaultChatMessages: {
            ...st.vaultChatMessages,
            [resolvedDoc.id]: loaded,
          },
        }));
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setHistoryLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [liveMode, resolvedDoc]);

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    timersRef.current.push(t);
  }, [messages.length, thinking]);

  const appendMessage = (docId: string, msg: VaultChatMessage): void => {
    setS(st => {
      const existing = st.vaultChatMessages[docId] ?? [];
      return {
        vaultChatMessages: {
          ...st.vaultChatMessages,
          [docId]: [...existing, msg],
        },
      };
    });
  };

  const handleCopyMd = (msgId: string, text: string): void => {
    Clipboard.setString(text);
    setCopiedId(msgId);
    toast('Copied markdown to clipboard', 'check');
    const t = setTimeout(() => setCopiedId(prev => (prev === msgId ? null : prev)), 2000);
    timersRef.current.push(t);
  };

  const handleSend = async (textArg?: string): Promise<void> => {
    const text = (textArg ?? input).trim();
    if (!text || !resolvedDoc || thinking) return;

    const nowTs = Date.now();
    const userMsg: VaultChatMessage = {
      id: `vc_u_${nowTs}`,
      documentId: resolvedDoc.id,
      role: 'user',
      text,
      createdAt: nowTs,
    };
    appendMessage(resolvedDoc.id, userMsg);
    setInput('');
    setThinking(true);

    const history = messages.slice(-8).map(m => ({
      role: m.role,
      content: m.text,
    }));

    const uid = getCurrentUid();
    if (!liveMode || !uid) {
      const demoAnswer = `### ${resolvedDoc.title}\n\n- **Document focus:** Grounded response to *${text}*.\n- **Key takeaways:** Review core constitutional/statutory definitions and link them to recent UPSC themes.`;
      const t = setTimeout(() => {
        appendMessage(resolvedDoc.id, {
          id: `vc_a_${Date.now()}`,
          documentId: resolvedDoc.id,
          role: 'assistant',
          text: demoAnswer,
          createdAt: Date.now(),
        });
        setThinking(false);
      }, 350);
      timersRef.current.push(t);
      return;
    }

    try {
      let chunksPool = extractedChunks[resolvedDoc.id] || resolvedDoc.chunks;
      if (chunksPool.length === 0 && resolvedDoc.fileUrl && !resolvedDoc.fileUrl.startsWith('http')) {
        try {
          const b64 = await safeReadFileBase64(resolvedDoc.fileUrl);
          if (b64) {
            const pdfRes = await extractPdfChunks(b64);
            if (pdfRes.chunks.length > 0) {
              chunksPool = pdfRes.chunks;
              setExtractedChunks(prev => ({ ...prev, [resolvedDoc.id]: pdfRes.chunks }));
            }
          }
        } catch {
          // Non-fatal PDF chunk fallback
        }
      }

      const retrievedChunks = chunksPool.length > 0 ? bm25Retrieve(chunksPool, text, 5) : undefined;
      let streamedAnswer = '';
      await ragAnswerStream(
        {
          question: text,
          documentTitle: resolvedDoc.title,
          documentNotes: `Subject: ${resolvedDoc.subject}.`,
          retrievedChunks: retrievedChunks && retrievedChunks.length > 0 ? retrievedChunks : undefined,
          documentText:
            (!retrievedChunks || retrievedChunks.length === 0) && resolvedDoc.content
              ? resolvedDoc.content.slice(0, 6000)
              : undefined,
          history,
        },
        chunk => {
          streamedAnswer = chunk;
        },
      );

      const cleanAnswer = getMarkdownContent(streamedAnswer) || streamedAnswer.trim();
      if (!cleanAnswer) {
        throw new Error("I couldn't generate a response. Please try again.");
      }

      appendMessage(resolvedDoc.id, {
        id: `vc_a_${Date.now()}`,
        documentId: resolvedDoc.id,
        role: 'assistant',
        text: cleanAnswer,
        createdAt: Date.now(),
      });

      await saveVaultChatMessage(uid, resolvedDoc.id, text, cleanAnswer, resolvedDoc.title).catch(() => {});
    } catch (err) {
      appendMessage(resolvedDoc.id, {
        id: `vc_err_${Date.now()}`,
        documentId: resolvedDoc.id,
        role: 'assistant',
        text: "Sorry — I couldn't reach the AI service. Please check your connection and try again.",
        createdAt: Date.now(),
      });
      toast(toFriendlyError(err, 'Vault chat request failed.'), 'x');
    } finally {
      setThinking(false);
    }
  };

  if (!resolvedDoc) {
    return (
      <View style={[s.page, { paddingTop: Math.max(12, sat) }]} testID="view.vaultChat">
        <View style={s.header}>
          <Pressable style={s.backBtn} onPress={back} testID="vaultChat.back">
            <Icon name="back" size={18} color="#14161C" />
          </Pressable>
          <Txt style={s.title} numberOfLines={1}>
            Vault Chat
          </Txt>
        </View>
        <View style={s.empty} testID="vaultChat.notFound">
          <Icon name="doc" size={24} color="#6C5DD3" />
          <Txt style={s.emptyTitle}>Document not found</Txt>
          <Txt style={s.emptySub}>
            Select a document from your Cloud Vault to start a grounded document Q&amp;A session.
          </Txt>
        </View>
      </View>
    );
  }

  const canSend = input.trim().length > 0 && !thinking;

  return (
    <View style={s.root} testID="view.vaultChat">
      <View style={[s.topHeader, { paddingTop: Math.max(12, sat) }]}>
        <Pressable style={s.backBtn} onPress={back} testID="vaultChat.back">
          <Icon name="back" size={18} color="#14161C" />
        </Pressable>
        <View style={s.docBadge}>
          <Icon name="doc" size={17} color="#6C5DD3" />
        </View>
        <View style={s.headerMeta}>
          <Txt style={s.title} numberOfLines={1}>
            {resolvedDoc.title}
          </Txt>
          <View style={s.pillsRow}>
            <View style={s.subjPill}>
              <Txt style={s.subjPillTx}>{resolvedDoc.subject}</Txt>
            </View>
            {resolvedDoc.chunks.length > 0 ? (
              <View style={s.chunkPill}>
                <Txt style={s.chunkPillTx}>{`${resolvedDoc.chunks.length} chunks`}</Txt>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      <KeyboardAvoidingView
        style={s.root}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollRef}
          style={s.scroll}
          contentContainerStyle={s.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {historyLoading && messages.length === 0 ? (
            <View style={s.histLoadCard} testID="vaultChat.historyLoading">
              <View style={s.histSpinBadge}>
                <Spin />
              </View>
              <Txt style={s.histLoadTx}>Loading previous chat with this document…</Txt>
            </View>
          ) : null}

          {!historyLoading && messages.length === 0 ? (
            <View style={s.empty} testID="vaultChat.empty">
              <View style={s.emptyIcon}>
                <Icon name="spark" size={22} color="#6C5DD3" />
              </View>
              <Txt style={s.emptyTitle}>Speak to this document</Txt>
              <Txt style={s.emptySub}>
                {`Ask anything from "${resolvedDoc.title}". Relevant passages are retrieved with BM25 and answered contextually.`}
              </Txt>
            </View>
          ) : null}

          {messages.map(item => {
            const isUser = item.role === 'user';
            const isCopied = copiedId === item.id;
            if (isUser) {
              return (
                <View key={item.id} style={s.userRow} testID={`vaultChat.msg.${item.id}`}>
                  <View style={s.userBubble}>
                    <Txt style={s.userText}>{item.text}</Txt>
                  </View>
                </View>
              );
            }
            return (
              <View key={item.id} style={s.aiRow} testID={`vaultChat.msg.${item.id}`}>
                <View style={s.aiBubble}>
                  <View style={s.aiHead}>
                    <Icon name="spark" size={13} color="#6C5DD3" />
                    <Txt style={s.aiHeadTx}>VAULT SYNTHESIS</Txt>
                  </View>
                  <RichText html={markdownToRichHtml(item.text)} styles={richStyles} />
                  <Pressable
                    style={s.copyBtn}
                    onPress={() => handleCopyMd(item.id, item.text)}
                    testID={`vaultChat.copy.${item.id}`}
                  >
                    <Icon name={isCopied ? 'check' : 'notes'} size={13} color="#6C5DD3" />
                    <Txt style={s.copyTx}>{isCopied ? 'Copied' : 'Copy MD'}</Txt>
                  </Pressable>
                </View>
              </View>
            );
          })}

          {thinking ? (
            <View style={s.busyWrap} testID="vaultChat.thinking">
              <ProcBox
                title="Searching document passages…"
                steps={[
                  'Scoring document passages via BM25',
                  'Synthesizing contextual UPSC answer',
                ]}
                done={1}
              />
            </View>
          ) : null}
        </ScrollView>

        {messages.length === 0 && !thinking ? (
          <View style={s.suggWrap}>
            {SUGGESTIONS.map((sugg, idx) => (
              <Pressable
                key={sugg}
                style={s.suggChip}
                onPress={() => {
                  handleSend(sugg).catch(() => {});
                }}
                testID={`vaultChat.sugg.${idx}`}
              >
                <Txt style={s.suggTx}>{sugg}</Txt>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={[s.inputBar, { paddingBottom: Math.max(12, sab) }]}>
          <View style={s.inputWrap}>
            <TextInput
              style={s.input}
              allowFontScaling={false}
              value={input}
              onChangeText={setInput}
              placeholder={`Ask "${resolvedDoc.title}" anything…`}
              placeholderTextColor="#98A1AD"
              multiline
              onSubmitEditing={() => {
                handleSend().catch(() => {});
              }}
              testID="vaultChat.input"
            />
            <Pressable
              style={[s.sendBtn, !canSend && s.sendBtnDis]}
              disabled={!canSend}
              onPress={() => {
                handleSend().catch(() => {});
              }}
              testID="vaultChat.send"
            >
              {thinking ? <Spin /> : <Icon name="send" size={16} color={canSend ? '#FFFFFF' : '#98A1AD'} />}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F7FA' },
  page: { flex: 1, backgroundColor: '#F5F7FA', paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E6EBF1',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#E1E6EE',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docBadge: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#F5F3FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerMeta: { flex: 1, minWidth: 0 },
  title: { ...font('sans', 700), fontSize: 15, color: '#14161C' },
  pillsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  subjPill: { paddingVertical: 2, paddingHorizontal: 7, borderRadius: 6, backgroundColor: '#EEEAFF' },
  subjPillTx: { ...font('sans', 700), fontSize: 10.5, color: '#6C5DD3' },
  chunkPill: { paddingVertical: 2, paddingHorizontal: 7, borderRadius: 6, backgroundColor: '#F1F4F8' },
  chunkPillTx: { ...font('sans', 600), fontSize: 10.5, color: '#5B6472' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 20, gap: 12 },
  histLoadCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6EBF1',
  },
  histSpinBadge: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#6C5DD3', alignItems: 'center', justifyContent: 'center' },
  histLoadTx: { fontSize: 13, color: '#5A6270' },
  empty: {
    marginTop: 20,
    padding: 22,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E6EBF1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    gap: 8,
  },
  emptyIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#F5F3FF', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyTitle: { ...font('sans', 700), fontSize: 15.5, color: '#14161C' },
  emptySub: { fontSize: 13, lineHeight: 19, color: '#7A8494', textAlign: 'center' },
  userRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  userBubble: {
    maxWidth: '84%',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    backgroundColor: '#6C5DD3',
  },
  userText: { fontSize: 14, lineHeight: 20, color: '#FFFFFF' },
  aiRow: { flexDirection: 'row', justifyContent: 'flex-start' },
  aiBubble: {
    maxWidth: '94%',
    width: '100%',
    padding: 14,
    borderRadius: 18,
    borderBottomLeftRadius: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E1FA',
  },
  aiHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: '#F1F4F8' },
  aiHeadTx: { ...font('sans', 700), fontSize: 10, letterSpacing: 1.1, color: '#6C5DD3' },
  copyBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F5F3FF',
  },
  copyTx: { ...font('sans', 700), fontSize: 11.5, color: '#6C5DD3' },
  busyWrap: { marginTop: 4 },
  suggWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  suggChip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E8F0',
  },
  suggTx: { ...font('sans', 600), fontSize: 12, color: '#25272D' },
  inputBar: {
    paddingHorizontal: 14,
    paddingTop: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E6EBF1',
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E1E8F0',
    backgroundColor: '#F4F6F9',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 110,
    fontSize: fontPx(14),
    color: '#14161C',
    paddingVertical: 6,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#6C5DD3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDis: {
    backgroundColor: '#E6EBF1',
  },
});

const view: ViewDef = {
  useTitle: () => 'Vault Chat',
  Screen: VaultChatScreen,
};

export default view;
