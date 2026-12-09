import { Chip, IconButton } from "@/components/ui/Button";
import { KARELA } from "@/styles/designSystem";
import { Screen } from "@/components/ui/Screen";
import { Stack, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
    Alert,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";

// 1. SERVICES & AUTH
import { useAuth } from "@/context/AuthContext";
import { aiAllowed, askAni } from "@/services/ai/aiService";
import { ANI_DISCLOSURE } from "@/services/ai/aniPersona";
import { TypingDots } from "@/components/motion/TypingDots";
import { demoReply } from "@/services/ai/demoReplies";
import { getProfile } from "@/services/database/supabase/profiles";
import { getRecentRunMemories } from "@/services/database/supabase/runService";
import { EdgeError } from "@/services/edgeFunctions";

interface Message {
  id: string;
  text: string;
  sender: "user" | "ai";
  timestamp: Date;
  isAnalysis?: boolean;
}

/** How much of the chat goes back to Ani with each message. */
const MAX_TURNS_SENT = 6;
const MAX_TURN_CHARS = 400;

export default function AiCoach() {
  const router = useRouter();
  const { user } = useAuth();
  const [userProfile, setUserProfile] = useState<{ displayName: string | null; stats: Record<string, unknown> | null } | null>(null);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const [inputText, setInputText] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [recentMemories, setRecentMemories] = useState<{ summary: string; date: string }[]>([]);

  // 3. FETCH RECENT SUMMARIES (The Context)
  useEffect(() => {
    const fetchEverything = async () => {
      if (!user?.uid) return;

      try {
        const memories = await getRecentRunMemories(user.uid, 3);
        setRecentMemories(memories);

        const row = await getProfile(user.uid);
        if (row) {
          setUserProfile({
            displayName: row.display_name,
            stats: row.stats,
          });
        }
      } catch (err) {
        console.error("AI Coach initialization failed:", err);
      }
    };

    fetchEverything();
  }, [user]);

  // 4. AUTO-SCROLL
  useEffect(() => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
  }, [messages, isTyping]);

  // 5. QUICK ACTIONS
  const QUICK_ACTIONS = [
    {
      id: 1,
      text: recentMemories.length > 0 ? "Analyze my last run" : "How to start?",
      icon: "stopwatch-outline" as const,
    },
    { id: 2, text: "My progress", icon: "trending-up-outline" as const },
    { id: 3, text: "Best shoes for me?", icon: "bag-outline" as const },
  ];

  const clearChat = () => {
    Alert.alert("Clear chat?", "This clears your conversation with Ani.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: () => setMessages([]) },
    ]);
  };

  const handleSend = async (textOverride?: string) => {
    const textToSend = textOverride || inputText;
    if (!textToSend.trim() || isTyping) return;

    // QA M-11: no Gemini call unless the person said yes to it.
    if (!aiAllowed()) {
      Alert.alert(
        "Ani's AI is off",
        "You chose not to let Ani use Google Gemini. Turn on \"AI coaching with Google Gemini\" in Settings to chat with her.",
        [
          { text: "Not now", style: "cancel" },
          { text: "Open Settings", onPress: () => router.push("/settings") },
        ]
      );
      return;
    }

    const userMsg: Message = {
      id: Date.now().toString(),
      text: textToSend,
      sender: "user",
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    setIsTyping(true);

    try {
      // Ani remembers this conversation: the last few turns go with each message
      // (not the error line). The server builds the prompt and adds her rules.
      const history = messages
        .filter((m) => m.id !== "err")
        .slice(-MAX_TURNS_SENT)
        .map((m) => ({ who: m.sender === "user" ? "user" : "ani", text: m.text.slice(0, MAX_TURN_CHARS) }));
      const aiText = await askAni({
        task: "chat",
        message: textToSend,
        history,
        recentRuns: recentMemories.map((m) => m.summary),
      });

      const aiMsg: Message = {
        id: (Date.now() + 1).toString(),
        text: aiText,
        sender: "ai",
        timestamp: new Date(),
        isAnalysis: textToSend.toLowerCase().includes("analyze"),
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (error) {
      // Development builds only: the quick-reply buttons still get a premade
      // answer (services/ai/demoReplies.ts), so the screen can be demoed
      // without a working Gemini key. Release builds show the error below.
      const demo = await demoReply(textToSend, {
        userId: user?.uid,
        name: userProfile?.displayName ?? user?.displayName,
        stats: userProfile?.stats,
      }).catch(() => null);
      if (demo) {
        // A plain log, not an error, so no red box covers a screenshot.
        console.log("Ani: Gemini didn't answer, showing a premade demo reply (development builds only).", String(error));
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            text: demo,
            sender: "ai",
            timestamp: new Date(),
            isAnalysis: textToSend.toLowerCase().includes("analyze"),
          },
        ]);
        return;
      }
      console.error("Coach Link Error:", error);
      const code = error instanceof EdgeError ? error.code : "network";
      const errText =
        code === "daily_limit"
          ? "That's all the chatting I can do today. Let's talk again tomorrow."
          : code === "not_configured"
            ? "Ani isn't set up on this server yet. Try again after the next update."
            : "Sorry, I couldn't reply just now. Check your connection and try again.";
      setMessages((prev) => [
        ...prev,
        {
          id: "err",
          text: errText,
          sender: "ai",
          timestamp: new Date(),
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <Screen variant="calm">
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
          <Text style={styles.headerTitle}>Ani</Text>
        </View>
        <IconButton icon="refresh" label="Clear chat" onPress={clearChat} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={[
            styles.scrollContent,
            messages.length === 0 && { flex: 1, justifyContent: "center" },
          ]}
        >
          {messages.length === 0 ? (
            <View style={styles.emptyStateContainer}>
              <Text style={styles.greetingTitle}>
                Hello, {user?.displayName?.split(" ")[0] || "Strider"}
              </Text>
              <Text style={styles.greetingSubtitle}>
                How&apos;s your{"\n"}body today?
              </Text>
              <View style={styles.chipsContainer}>
                {QUICK_ACTIONS.map((action) => (
                  <Chip
                    key={action.id}
                    label={action.text}
                    icon={action.icon}
                    onPress={() => handleSend(action.text)}
                  />
                ))}
              </View>
              <Text style={styles.disclosure}>{ANI_DISCLOSURE}</Text>
            </View>
          ) : (
            <View style={styles.chatContainer}>
              {messages.map((msg, index) => (
                <View
                  key={`${msg.id}-${index}`}
                  style={[
                    styles.bubbleWrapper,
                    msg.sender === "user"
                      ? styles.userWrapper
                      : styles.aiWrapper,
                  ]}
                >
                  {msg.sender === "user" ? (
                    <View style={styles.userBubble}>
                      <Text style={styles.msgText}>{msg.text}</Text>
                    </View>
                  ) : (
                    <View style={styles.aiBubble}>
                      {msg.isAnalysis && (
                        <Text style={styles.aiHeader}>
                          Stamina check
                        </Text>
                      )}
                      <Text style={styles.msgText}>{msg.text}</Text>
                    </View>
                  )}
                </View>
              ))}
              {isTyping && (
                <View style={[styles.bubbleWrapper, styles.aiWrapper]}>
                  <View style={styles.aiBubble}>
                    <TypingDots />
                  </View>
                </View>
              )}
            </View>
          )}
        </ScrollView>

        <View style={styles.inputWrapper}>
          <TextInput
            style={styles.input}
            placeholder="Message Ani"
            accessibilityLabel="Message Ani"
            placeholderTextColor={KARELA.color.textMuted}
            value={inputText}
            onChangeText={setInputText}
            onSubmitEditing={() => handleSend()}
          />
          <IconButton
            icon="paper-plane"
            label="Send"
            tone={inputText.trim() ? "brand" : "plain"}
            iconColor={inputText.trim() ? undefined : KARELA.color.textFaint}
            size={44}
            disabled={!inputText.trim()}
            onPress={() => handleSend()}
          />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: 60,
    paddingHorizontal: KARELA.space.xl,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerTitle: {
    color: KARELA.color.textPrimary,
    fontSize: KARELA.size.h2,
    fontFamily: KARELA.font.bold,
    marginLeft: 10,
  },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  scrollContent: { paddingHorizontal: KARELA.space.xl, paddingBottom: KARELA.space.xl },
  emptyStateContainer: { marginBottom: 50 },
  greetingTitle: {
    color: KARELA.color.textPrimary,
    fontSize: KARELA.size.h2,
    fontFamily: KARELA.font.medium,
    marginBottom: 5,
  },
  greetingSubtitle: {
    color: KARELA.color.textPrimary,
    fontSize: 36,
    fontFamily: KARELA.font.bold,
    lineHeight: 42,
    marginBottom: 30,
  },
  chipsContainer: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  disclosure: {
    color: KARELA.color.textSecondary,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.regular,
    lineHeight: 18,
    marginTop: KARELA.space.xl,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
    borderRadius: KARELA.corner.pill,
    borderCurve: "continuous",
    paddingVertical: 10,
    paddingHorizontal: KARELA.space.lg,
    backgroundColor: KARELA.glass.fill,
  },
  chipText: { color: KARELA.color.textPrimary, fontSize: KARELA.size.body, fontFamily: KARELA.font.medium },
  chatContainer: { gap: 10, paddingBottom: KARELA.space.xl },
  bubbleWrapper: { maxWidth: "85%", marginVertical: KARELA.space.xs },
  userWrapper: { alignSelf: "flex-end" },
  aiWrapper: { alignSelf: "flex-start" },
  userBubble: { padding: KARELA.space.lg, borderRadius: KARELA.corner.card,
    borderCurve: "continuous", borderBottomRightRadius: KARELA.space.xs, backgroundColor: "rgba(0,245,212,0.16)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(0,245,212,0.3)" },
  aiBubble: {
    backgroundColor: KARELA.glass.fill,
    padding: KARELA.space.lg,
    borderRadius: KARELA.corner.card,
    borderCurve: "continuous",
    borderBottomLeftRadius: KARELA.space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
  },
  aiHeader: {
    color: KARELA.color.brand,
    fontSize: KARELA.size.caption,
    marginBottom: KARELA.space.xs,
    fontFamily: KARELA.font.bold,
  },
  msgText: {
    color: KARELA.color.textPrimary,
    fontSize: 15,
    lineHeight: 22,
    fontFamily: KARELA.font.regular,
  },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: KARELA.space.xl,
    paddingBottom: Platform.OS === "ios" ? 40 : KARELA.space.xl,
    paddingTop: 10,
  },
  input: {
    flex: 1,
    height: 50,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
    borderRadius: 25,
    borderCurve: "continuous",
    paddingHorizontal: KARELA.space.xl,
    color: KARELA.color.textPrimary,
    backgroundColor: KARELA.color.surfaceAlt,
    fontFamily: KARELA.font.regular,
  },
  sendBtn: {
    position: "absolute",
    right: 35,
    height: 50,
    justifyContent: "center",
  },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: KARELA.corner.card,
    borderCurve: "continuous",
    backgroundColor: "rgba(124, 242, 5, 0.1)",
    justifyContent: "center",
    alignItems: "center",
  },
});
