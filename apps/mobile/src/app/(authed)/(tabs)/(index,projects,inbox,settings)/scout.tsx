import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { colorTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { fetchLatestThread, fetchThreadMessages, fetchWants, photoUrl } from "@/lib/api";
import { authCredentialHeaders } from "@/lib/auth-credentials";
import type { AgentChatMatchCard, AgentChatStreamEvent } from "@/lib/chat-contract";
import { agentChatApiBaseUrl } from "@/lib/chat-config";
import { streamAgentChat } from "@/lib/chat-stream";

type ChatMessageView = {
  id: string;
  role: "user" | "assistant";
  content: string;
  matches: AgentChatMatchCard[];
  status?: string;
  error?: string;
  pending?: boolean;
};

function localMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function ageLabel(isoDate: string): string {
  const timestamp = Date.parse(isoDate);
  if (!Number.isFinite(timestamp)) return "recently";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

function freshnessLabel(card: AgentChatMatchCard): string {
  if (card.freshnessLabel) return card.freshnessLabel;
  if (card.listing.verifiedAt) return `Verified ${ageLabel(card.listing.verifiedAt)}`;
  return `Seen ${ageLabel(card.listing.lastSeenAt)}`;
}

function updateMessage(messages: ChatMessageView[], id: string, update: (message: ChatMessageView) => ChatMessageView): ChatMessageView[] {
  return messages.map((message) => (message.id === id ? update(message) : message));
}

function ChatMatchCardView({ card, onOpen }: { card: AgentChatMatchCard; onOpen: () => void }) {
  const primaryPhoto = card.photos?.[0];
  const imageUrl = photoUrl(primaryPhoto, "card");
  const fitPercent = Math.round(card.match.score * 100);

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Open keeper ${card.listing.title}`}
      style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 14, gap: 10, marginTop: 10 }}
    >
      {imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          accessibilityLabel={`Photo of ${card.listing.title}`}
          style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: radiusTokens.control, backgroundColor: primaryPhoto?.dominantHex ?? colorTokens.surfaceRaised }}
          resizeMode="cover"
        />
      ) : (
        <View style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: radiusTokens.control, backgroundColor: colorTokens.surfaceRaised, alignItems: "center", justifyContent: "center", padding: 20 }}>
          <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight, textAlign: "center" }}>
            No photo yet · {card.listing.category ?? "uncategorized"}
          </Text>
        </View>
      )}
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700", flex: 1 }}>
          {card.listing.title}
        </Text>
        <Text style={{ color: colorTokens.freeGreen, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>FREE</Text>
      </View>
      <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
        {card.match.worthExplanation}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>fit {fitPercent}%</Text>
        </View>
        {typeof card.match.distanceMeters === "number" ? (
          <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
            <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>{(card.match.distanceMeters / 1000).toFixed(1)} km away</Text>
          </View>
        ) : null}
        <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>for “{card.want.query}”</Text>
        </View>
      </View>
      <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
        {[freshnessLabel(card), card.listing.neighborhood, card.listing.category].filter(Boolean).join(" · ")}
      </Text>
      <View style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 }}>
        <Text style={{ color: colorTokens.background, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>Open keeper</Text>
      </View>
    </Pressable>
  );
}

export default function AgentChatScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; bundleId?: string; prefill?: string; title?: string }>();
  const threadKind = params.kind === "project" || params.kind === "give" ? params.kind : "general";
  const bundleId = params.bundleId || undefined;
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const activeRequestRef = useRef<AbortController | undefined>(undefined);
  const mountedRef = useRef(true);
  const token = "authed";
  const [wantsCount, setWantsCount] = useState<number>();
  const [threadId, setThreadId] = useState<string>();
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [draft, setDraft] = useState(params.prefill ?? "");
  const [loadingWants, setLoadingWants] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [screenError, setScreenError] = useState<string>();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    fetchWants()
      .then((wants) => {
        if (mountedRef.current) setWantsCount(wants.length);
      })
      .catch((cause) => {
        if (mountedRef.current) setScreenError(cause instanceof Error ? cause.message : "Could not load your wants.");
      })
      .finally(() => {
        if (mountedRef.current) setLoadingWants(false);
      });
  }, []);

  // Plan 19 — resume the durable thread for this surface instead of opening
  // cold. Project threads are scoped to their bundle so each life chapter
  // keeps its own conversation.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const thread = await fetchLatestThread(threadKind, bundleId);
        if (!thread || cancelled) return;
        const history = await fetchThreadMessages(thread.id, 100);
        if (cancelled) return;
        setThreadId(thread.id);
        setMessages(history.map((row) => ({ id: row.id, role: row.role, content: row.content, matches: [] })));
      } catch {
        // Resume is best-effort; a cold composer beats a blocked one.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [threadKind, bundleId]);

  const patchAssistant = useCallback((id: string, update: (message: ChatMessageView) => ChatMessageView) => {
    if (!mountedRef.current) return;
    setMessages((current) => updateMessage(current, id, update));
  }, []);

  const handleStreamEvent = useCallback((assistantLocalId: string, event: AgentChatStreamEvent) => {
    if (!mountedRef.current) return;
    if (event.type === "thread") {
      setThreadId(event.threadId);
      return;
    }
    if (event.type === "done") {
      setThreadId(event.threadId);
      patchAssistant(assistantLocalId, (message) => ({ ...message, pending: false, status: undefined }));
      return;
    }
    if (event.type === "status") {
      patchAssistant(assistantLocalId, (message) => ({ ...message, status: event.label }));
      return;
    }
    if (event.type === "text_delta") {
      patchAssistant(assistantLocalId, (message) => ({ ...message, content: message.content + event.delta, status: undefined }));
      return;
    }
    if (event.type === "match") {
      patchAssistant(assistantLocalId, (message) => (
        message.matches.some((entry) => entry.match.id === event.match.match.id)
          ? message
          : { ...message, matches: [...message.matches, event.match] }
      ));
      return;
    }
    patchAssistant(assistantLocalId, (message) => ({ ...message, pending: false, status: undefined, error: event.message }));
  }, [patchAssistant]);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (!token || text.length < 2 || streaming) return;

    const userLocalId = localMessageId("user");
    const assistantLocalId = localMessageId("assistant");
    const clientMessageId = localMessageId("client");
    const controller = new AbortController();
    activeRequestRef.current = controller;

    setDraft("");
    setScreenError(undefined);
    setStreaming(true);
    setMessages((current) => [
      ...current,
      { id: userLocalId, role: "user", content: text, matches: [] },
      { id: assistantLocalId, role: "assistant", content: "", matches: [], pending: true, status: "Thinking…" }
    ]);

    try {
      await streamAgentChat({
        apiBaseUrl: agentChatApiBaseUrl(),
        credentialHeaders: await authCredentialHeaders(),
        signal: controller.signal,
        request: {
          ...(threadId ? { threadId } : {}),
          clientMessageId,
          message: text,
          ...(threadId ? {} : { kind: threadKind, ...(bundleId ? { bundleId } : {}) }),
          context: { surface: "mobile_chat" }
        },
        onEvent: (event) => handleStreamEvent(assistantLocalId, event)
      });
      patchAssistant(assistantLocalId, (message) => ({ ...message, pending: false, status: undefined }));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The agent reply could not be loaded. Try again.";
      patchAssistant(assistantLocalId, (current) => ({ ...current, pending: false, status: undefined, error: message }));
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = undefined;
      if (mountedRef.current) setStreaming(false);
    }
  }, [draft, handleStreamEvent, patchAssistant, streaming, threadId, token]);

  const usePrompt = (prompt: string) => {
    setDraft(prompt);
  };

  const inputStyle = {
    color: colorTokens.ink,
    backgroundColor: colorTokens.surfaceInputStart,
    borderColor: colorTokens.borderSubtle,
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight
  } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <View style={{ flex: 1, width: "100%", maxWidth: 760, alignSelf: "center" }}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ padding: 20, paddingTop: 56, paddingBottom: 20, gap: 14 }}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }}>
              <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.label.size }}>← Back</Text>
            </Pressable>
            <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size }}>{params.title ? `scout · ${params.title}` : threadKind === "give" ? "scout · give" : "agent chat"}</Text>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.title.size, lineHeight: typeScaleTokens.title.lineHeight, fontWeight: "800", letterSpacing: -0.4 }}>
              What is worth your time?
            </Text>
            <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
              Ask your agent to check matches, tighten a want, or explain a keeper.
            </Text>
          </View>

          {!token && !loadingWants ? (
            <View style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 22, gap: 14 }}>
              <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700" }}>
                Sign in to talk with your agent.
              </Text>
              <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
                The interview saves visible standing wants — nothing hidden.
              </Text>
              <Pressable onPress={() => router.push("/sign-in")} style={{ backgroundColor: colorTokens.freeGreen, minHeight: 44, borderRadius: radiusTokens.control, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ color: colorTokens.background, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>Sign in</Text>
              </Pressable>
            </View>
          ) : null}

          {token && loadingWants ? <ActivityIndicator color={colorTokens.scanCyan} /> : null}
          {screenError ? <Text style={{ color: colorTokens.dangerRed, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>{screenError}</Text> : null}

          {token && !loadingWants && messages.length === 0 ? (
            <View style={{ alignSelf: "flex-start", width: "100%", backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 18, gap: 12 }}>
              <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, fontWeight: "800" }}>hoardr</Text>
              <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700" }}>
                {wantsCount === 0 ? "What free thing should I watch for?" : "What should I check first?"}
              </Text>
              <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
                {wantsCount === 0
                  ? "Start with the item. Add where you can pick up, what condition you will accept, and what counts as junk. I’ll save it as a standing want."
                  : "I can open with what changed, compare fresh matches, or sharpen one of your standing wants."}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {(wantsCount === 0
                  ? ["a crib within 10 km, good condition", "free woodworking tools I can pick up on weekends"]
                  : ["What changed since I last checked?", "Which keeper is most worth the trip?"]
                ).map((prompt) => (
                  <Pressable key={prompt} onPress={() => usePrompt(prompt)} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 12, minHeight: 36, justifyContent: "center" }}>
                    <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>{prompt}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {messages.map((message) => (
            <View
              key={message.id}
              testID={message.role === "assistant" ? "agent-chat-assistant-message" : "agent-chat-user-message"}
              style={{
                alignSelf: message.role === "user" ? "flex-end" : "flex-start",
                width: message.role === "assistant" ? "100%" : "88%",
                backgroundColor: message.role === "user" ? colorTokens.surfaceRaised : colorTokens.surface,
                borderColor: colorTokens.borderSubtle,
                borderWidth: 1,
                borderRadius: radiusTokens.card,
                padding: 16,
                gap: 8
              }}
            >
              <Text style={{ color: message.role === "user" ? colorTokens.inkMuted : colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, fontWeight: "800" }}>
                {message.role === "user" ? "you" : "hoardr"}
              </Text>
              {message.content ? (
                <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
                  {message.content}
                </Text>
              ) : null}
              {message.pending && !message.content ? <ActivityIndicator color={colorTokens.scanCyan} /> : null}
              {message.status ? (
                <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                  {message.status}
                </Text>
              ) : null}
              {message.error ? (
                <Text style={{ color: colorTokens.dangerRed, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                  {message.error}
                </Text>
              ) : null}
              {message.matches.map((card) => (
                <ChatMatchCardView
                  key={card.match.id}
                  card={card}
                  onOpen={() => router.push({ pathname: "/listing/[id]", params: { id: card.listing.id } })}
                />
              ))}
            </View>
          ))}
        </ScrollView>

        {token ? (
          <View style={{ borderTopColor: colorTokens.borderSubtle, borderTopWidth: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 18, gap: 8, backgroundColor: colorTokens.background }}>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={wantsCount === 0 ? "Describe what your agent should hunt…" : "Ask about matches or refine a want…"}
                placeholderTextColor={colorTokens.inkPlaceholder}
                multiline
                style={{ ...inputStyle, flex: 1, minHeight: 48, maxHeight: 140, textAlignVertical: "top" }}
                testID="agent-chat-input"
              />
              <Pressable
                disabled={streaming || draft.trim().length < 2}
                onPress={() => void send()}
                accessibilityRole="button"
                accessibilityLabel="Send agent message"
                style={{ backgroundColor: colorTokens.scanCyan, opacity: streaming || draft.trim().length < 2 ? 0.45 : 1, minWidth: 72, minHeight: 48, borderRadius: radiusTokens.control, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 }}
                testID="agent-chat-send"
              >
                {streaming ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>Send</Text>}
              </Pressable>
            </View>
            <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
              Wants stay visible and editable · Physical pickup always needs your approval.
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
