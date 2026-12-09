import { KARELA } from "@/styles/designSystem";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import * as Linking from "expo-linking";
import { Stack, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { startRecoverySession, updatePassword } from "../../services/database/supabase/auth";
import { messageOf } from "@/services/errorInfo";

/**
 * Opened by the link in the password reset email (QA M-6). The link carries
 * a short-lived recovery session; the user sets a new password here.
 */
export default function ResetPassword() {
  const router = useRouter();
  const url = Linking.useURL();
  const [state, setState] = useState<"checking" | "ready" | "failed">("checking");
  const [problem, setProblem] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    startRecoverySession(url)
      .then(() => alive && setState("ready"))
      .catch((e: unknown) => {
        if (!alive) return;
        setProblem(messageOf(e) || "This reset link didn't work.");
        setState("failed");
      });
    return () => {
      alive = false;
    };
  }, [url]);

  const save = async () => {
    if (password.length < 8) {
      Alert.alert("Password too short", "Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      Alert.alert("Passwords don't match", "Type the same password in both boxes.");
      return;
    }
    setSaving(true);
    try {
      await updatePassword(password);
      Alert.alert("Password changed", "You're logged in with your new password.");
      router.replace("/drawer/dashboard");
    } catch (e) {
      Alert.alert("Couldn't change password", messageOf(e) || "Try the reset link again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.title} accessibilityRole="header">
            New password
          </Text>

          {state === "checking" && <Text style={styles.body}>Checking your reset link…</Text>}

          {state === "failed" && (
            <View style={styles.form}>
              <Text style={styles.body}>{problem} Ask for a new link from the login screen.</Text>
              <Button label="Back to log in" size="lg" block onPress={() => router.replace("/auth/login")} />
            </View>
          )}

          {state === "ready" && (
            <View style={styles.form}>
              <Text style={styles.body}>Choose a new password for your account.</Text>
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.input}
                  placeholder="New password"
                  placeholderTextColor={KARELA.color.textFaint}
                  secureTextEntry
                  value={password}
                  onChangeText={setPassword}
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  accessibilityLabel="New password"
                />
              </View>
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.input}
                  placeholder="Type it again"
                  placeholderTextColor={KARELA.color.textFaint}
                  secureTextEntry
                  value={confirm}
                  onChangeText={setConfirm}
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  accessibilityLabel="Confirm new password"
                />
              </View>
              <Button label="Save password" size="lg" block loading={saving} onPress={save} />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: { padding: 24, paddingTop: 100, gap: KARELA.space.lg },
  title: { ...KARELA.text.largeTitle, color: KARELA.color.textPrimary },
  body: { ...KARELA.text.body, color: KARELA.color.textMuted },
  form: { gap: KARELA.space.md },
  inputContainer: {
    backgroundColor: KARELA.glass.fill,
    borderRadius: KARELA.corner.control,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
    paddingHorizontal: KARELA.space.lg,
  },
  input: { color: KARELA.color.textPrimary, minHeight: 52, fontSize: 16, fontFamily: KARELA.font.regular },
});
