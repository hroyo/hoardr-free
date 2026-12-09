import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Pressable, Text, TextInput, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import { createProject, fetchLatestThread, fetchThreadMessages, fetchWants, photoUrl } from "@/lib/api";
import { authCredentialHeaders } from "@/lib/auth-credentials";
import type { AgentChatMatchCard, AgentChatStreamEvent } from "@/lib/chat-contract";
import { agentChatApiBaseUrl } from "@/lib/chat-config";
import { streamAgentChat } from "@/lib/chat-stream";
import { hoardrChatLibrary } from "@/lib/openui/library";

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

// openui-lang replies are programs (`root = Answer([...])`, `name = Comp(...)`);
// plain prose never starts with an assignment, so this cheaply separates
// streamed programs from legacy plain-text history rows.
function looksLikeProgram(content: string): boolean {
  return /^\s*[A-Za-z_$][\w$]*\s*=/.test(content);
}

function ChatMatchCardView({ card, onOpen }: { card: AgentChatMatchCard; onOpen: () => void }) {
  const colorTokens = useColorTokens();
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
        <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700", flex: 1 }}>
          {card.listing.title}
        </Text>
        <Text style={{ color: colorTokens.freeGreenText, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>FREE</Text>
      </View>
      <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
        {card.match.worthExplanation}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text style={{ color: colorTokens.scanCyanText, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>fit {fitPercent}%</Text>
        </View>
        {typeof card.match.distanceMeters === "number" ? (
          <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
            <Text style={{ color: colorTokens.scanCyanText, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>{(card.match.distanceMeters / 1000).toFixed(1)} km away</Text>
          </View>
        ) : null}
        <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text style={{ color: colorTokens.scanCyanText, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>for “{card.want.query}”</Text>
        </View>
      </View>
      <Text style={{ color: colorTokens.scanCyanText, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
        {[freshnessLabel(card), card.listing.neighborhood, card.listing.category].filter(Boolean).join(" · ")}
      </Text>
      <View style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 }}>
        <Text style={{ color: colorTokens.inkInverse, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>Open keeper</Text>
      </View>
    </Pressable>
  );
}

export default function AgentChatScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const colorTokens = useColorTokens();
  const params = useLocalSearchParams<{ kind?: string; bundleId?: string; prefill?: string; title?: string; surface?: string }>();
  const intake = params.surface === "project_intake";
  const threadKind = intake || params.kind === "project" ? "project" : params.kind === "give" ? "give" : "general";
  const bundleId = params.bundleId || undefined;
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
    navigation.setOptions({
      title: params.title ?? (intake ? "New project" : threadKind === "give" ? "Scout · Give" : "Scout")
    });
  }, [intake, navigation, params.title, threadKind]);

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
        if (cancelled) return;
        if (!thread) {
          // A thread-scope switch that misses must not show the previous
          // thread's messages (or keep its id for the next send).
          setThreadId(undefined);
          setMessages([]);
          return;
        }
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

  const send = useCallback(async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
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
          context: { surface: intake ? "mobile_project_intake" : "mobile_chat" }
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
  }, [draft, handleStreamEvent, intake, patchAssistant, streaming, threadId, token]);

  // Blueprint card confirm — the model proposes, the human's tap is the write.
  // The card's edited state arrives as params; the REST create stays the
  // idempotent authority (same split as draft-listing-from-photos).
  const handleAction = useCallback((event: ActionEvent) => {
    if (event.type === "CreateProject") {
      const params = event.params as {
        title?: string;
        goalPrompt?: string;
        items?: { query: string; category?: string }[];
        areaLabel?: string;
        radiusKm?: number;
        strictnessTier?: "chill" | "picky" | "full_raccoon";
        constraintsJson?: { exclusions?: string[] };
      };
      if (!params.title || !params.items?.length) return;
      setScreenError(undefined);
      setStreaming(true);
      createProject({
        title: params.title,
        goalPrompt: params.goalPrompt,
        items: params.items,
        areaLabel: params.areaLabel,
        radiusKm: params.radiusKm,
        strictnessTier: params.strictnessTier,
      })
        .then((created) => {
          if (!mountedRef.current) return;
          router.replace({ pathname: "/project/[id]", params: { id: created.project.id } });
        })
        .catch((cause) => {
          if (mountedRef.current) setScreenError(cause instanceof Error ? cause.message : "Could not create the project. Try again.");
        })
        .finally(() => {
          if (mountedRef.current) setStreaming(false);
        });
      return;
    }
    // Built-in conversation actions (Callout follow-ups etc.) post back as the
    // user's next turn.
    const followUp = event.humanFriendlyMessage?.trim();
    if (followUp) void send(followUp);
  }, [router, send]);

  const usePrompt = (prompt: string) => {
    setDraft(prompt);
  };

  const starterChips = intake
    ? [
      "I’m moving and need to furnish an empty studio",
      "New parent — I need baby gear",
      "A birthday is coming up",
      "The holidays are coming up",
      "I need a wedding gift"
    ]
    : wantsCount === 0
      ? ["a crib within 10 km, good condition", "free woodworking tools I can pick up on weekends"]
      : ["What changed since I last checked?", "Which keeper is most worth the trip?"];

  const canSend = draft.trim().length >= 2 && !streaming;

  const showHero = token && !loadingWants && messages.length === 0;

  const listHeader = screenError && !showHero ? (
    <Text style={{ color: colorTokens.dangerRedText, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight, paddingVertical: 8 }}>
      {screenError}
    </Text>
  ) : loadingWants ? (
    <ActivityIndicator color={colorTokens.scanCyan} style={{ marginTop: 16 }} />
  ) : null;

  const hero = (
    <View style={{ flex: 1, justifyContent: "center", gap: 14, paddingVertical: 40 }}>
      <Text style={{ color: colorTokens.scanCyanText, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontWeight: "700", letterSpacing: 0.5 }}>
        hoardr
      </Text>
      <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.title.size, lineHeight: typeScaleTokens.title.lineHeight, fontWeight: "800", letterSpacing: -0.4 }}>
        {intake ? "What chapter are we hunting for?" : wantsCount === 0 ? "What free thing should I watch for?" : "What should I check first?"}
      </Text>
      <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight, maxWidth: 560 }}>
        {intake
          ? "Describe it in one line — a move, a new baby, a gift, a clear-out. I’ll draft a checklist you can edit before the hunt starts."
          : wantsCount === 0
            ? "Start with the item. Add where you can pick up, what condition you will accept, and what counts as junk. I’ll save it as a standing want."
            : "I can open with what changed, compare fresh matches, or sharpen one of your standing wants."}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {starterChips.map((prompt) => (
          <Pressable
            key={prompt}
            accessibilityRole="button"
            onPress={() => (intake ? void send(prompt) : usePrompt(prompt))}
            style={({ pressed }) => ({
              borderColor: colorTokens.borderSubtle,
              borderWidth: 1,
              borderRadius: radiusTokens.chip,
              paddingHorizontal: 12,
              minHeight: 36,
              justifyContent: "center",
              backgroundColor: colorTokens.surface,
              opacity: pressed ? 0.7 : 1
            })}
          >
            <Text style={{ color: colorTokens.scanCyanText, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>{prompt}</Text>
          </Pressable>
        ))}
      </View>
      {intake ? (
        <Pressable onPress={() => router.push("/project/new")} accessibilityRole="button" hitSlop={8}>
          <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size }}>
            Prefer a form? Fill the blueprint yourself →
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  const renderItem = ({ item: message }: { item: ChatMessageView }) => (
    message.role === "user" ? (
      <View
        testID="agent-chat-user-message"
        style={{
          alignSelf: "flex-end",
          maxWidth: "82%",
          backgroundColor: colorTokens.surfaceInputEnd,
          borderRadius: 20,
          borderBottomRightRadius: 6,
          paddingHorizontal: 14,
          paddingVertical: 10,
          marginTop: 14
        }}
      >
        <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
          {message.content}
        </Text>
      </View>
    ) : (
      <View
        testID="agent-chat-assistant-message"
        style={{ alignSelf: "flex-start", width: "100%", marginTop: 14, gap: 6 }}
      >
        <Text style={{ color: colorTokens.scanCyanText, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontWeight: "700", letterSpacing: 0.5 }}>
          hoardr
        </Text>
        {intake && looksLikeProgram(message.content) ? (
          <Renderer
            response={message.content}
            library={hoardrChatLibrary}
            isStreaming={message.pending === true}
            onAction={handleAction}
          />
        ) : message.content ? (
          <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
            {message.content}
          </Text>
        ) : null}
        {message.pending && !message.content ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActivityIndicator color={colorTokens.scanCyan} size="small" />
            {message.status ? (
              <Text style={{ color: colorTokens.scanCyanText, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                {message.status}
              </Text>
            ) : null}
          </View>
        ) : message.status ? (
          <Text style={{ color: colorTokens.scanCyanText, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
            {message.status}
          </Text>
        ) : null}
        {message.error ? (
          <Text style={{ color: colorTokens.dangerRedText, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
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
    )
  );

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colorTokens.background }}
      behavior="padding"
    >
      {showHero ? (
        <View style={{ flex: 1, paddingHorizontal: 16, maxWidth: 760, width: "100%", alignSelf: "center" }}>
          {screenError ? (
            <Text style={{ color: colorTokens.dangerRedText, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight, paddingVertical: 8 }}>
              {screenError}
            </Text>
          ) : null}
          {hero}
        </View>
      ) : (
        <LegendList
          data={messages}
          keyExtractor={(message) => message.id}
          getItemType={(item) => item.role}
          renderItem={renderItem}
          estimatedItemSize={120}
          alignItemsAtEnd
          maintainScrollAtEnd
          maintainScrollAtEndThreshold={0.1}
          ListHeaderComponent={listHeader}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, maxWidth: 760, width: "100%", alignSelf: "center" }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        />
      )}

      {token ? (
        <View style={{ borderTopColor: colorTokens.borderSubtle, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 10), backgroundColor: colorTokens.background }}>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={intake ? "Describe the project in one line…" : wantsCount === 0 ? "Describe what your agent should hunt…" : "Ask about matches or refine a want…"}
              placeholderTextColor={colorTokens.inkPlaceholder}
              multiline
              style={{
                flex: 1,
                color: colorTokens.ink,
                backgroundColor: colorTokens.surfaceInputStart,
                borderColor: colorTokens.borderSubtle,
                borderWidth: 1,
                borderRadius: 22,
                paddingHorizontal: 14,
                paddingVertical: 10,
                fontSize: typeScaleTokens.body.size,
                lineHeight: typeScaleTokens.body.lineHeight,
                minHeight: 44,
                maxHeight: 120,
                textAlignVertical: "top"
              }}
              testID="agent-chat-input"
            />
            <Pressable
              disabled={!canSend}
              onPress={() => void send()}
              accessibilityRole="button"
              accessibilityLabel="Send agent message"
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: canSend ? colorTokens.brandBlue : colorTokens.surfaceRaised
              }}
              testID="agent-chat-send"
            >
              {streaming ? (
                <ActivityIndicator color={colorTokens.inkInverse} size="small" />
              ) : (
                <Text style={{ color: canSend ? "#FFFFFF" : colorTokens.inkMuted, fontSize: 18, fontWeight: "800" }}>↑</Text>
              )}
            </Pressable>
          </View>
          <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight, marginTop: 6 }}>
            Wants stay visible and editable · Physical pickup always needs your approval.
          </Text>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
