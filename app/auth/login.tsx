import { KARELA } from "@/styles/designSystem";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { Stack, useRouter } from "expo-router";
import React, { useState } from "react";
import { clearLoginFailures, loginWaitMs, recordLoginFailure } from "@/services/loginThrottle";
import { waitLabel } from "@/services/loginThrottleMath";
import {
    Alert,
    Image,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import * as Linking from "expo-linking";
import { requestPasswordReset, resendVerification, signIn } from "../../services/database/supabase/auth";
import { messageOf, statusOf } from "@/services/errorInfo";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [sending, setSending] = useState<"reset" | "verify" | null>(null);

  const cleanEmail = email.trim();
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

  // QA M-6: a way back in for people who forgot their password.
  const handleForgot = async () => {
    if (!looksLikeEmail) {
      Alert.alert("Enter your email first", "Type the email you signed up with, then tap Forgot password.");
      return;
    }
    setSending("reset");
    try {
      await requestPasswordReset(cleanEmail, Linking.createURL("/auth/reset"));
      Alert.alert("Check your email", `If ${cleanEmail} has an account, a reset link is on its way. Open it on this phone.`);
    } catch (e) {
      Alert.alert("Couldn't send the link", messageOf(e) || "Check your connection and try again.");
    } finally {
      setSending(null);
    }
  };

  // QA M-6: the first verification email can land in spam or expire.
  const handleResend = async () => {
    if (!looksLikeEmail) return;
    setSending("verify");
    try {
      await resendVerification(cleanEmail);
      Alert.alert("Email sent", `A new verification link went to ${cleanEmail}. Check spam too.`);
    } catch (e) {
      Alert.alert("Couldn't resend", messageOf(e) || "Wait a minute and try again.");
    } finally {
      setSending(null);
    }
  };

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert("Missing details", "Enter your email and password.");
      return;
    }

    // Too many wrong passwords in a row: wait first (QA M11).
    const wait = await loginWaitMs();
    if (wait > 0) {
      Alert.alert("Too many tries", `For your account's safety, wait ${waitLabel(wait)}, then try again. Forgot password can reset it.`);
      return;
    }

    setLoading(true);

    try {
      setUnconfirmed(false);
      await signIn(cleanEmail, password);
      await clearLoginFailures();
      router.replace("/drawer/dashboard");
    } catch (error) {
      let errorMessage = "Invalid email or password.";

      const msg = (messageOf(error) || "").toLowerCase();
      if (msg.includes("email not confirmed")) {
        setUnconfirmed(true);
        errorMessage =
          "Please verify your email before logging in. Check your inbox (and spam folder) for the confirmation link.";
      } else if (msg.includes("invalid login credentials")) {
        await recordLoginFailure();
        const next = await loginWaitMs();
        errorMessage = next > 0
          ? `Incorrect email or password. Wait ${waitLabel(next)} before trying again, or use Forgot password.`
          : "Incorrect email or password.";
      } else if (msg.includes("rate limit") || statusOf(error) === 429) {
        errorMessage = "Too many tries from this phone. Wait a few minutes, then try again.";
      } else if (msg.includes("network") || msg.includes("fetch")) {
        errorMessage = "Couldn't reach Karela. Check your connection and try again.";
      }

      Alert.alert("Couldn't log in", errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />

      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.header}>
            <Image
              source={require("@/assets/images/karela_word-logo.png")}
              style={styles.logo}
              resizeMode="contain"
              accessible
              accessibilityRole="image"
              accessibilityLabel="Karela"
            />
            <Text style={styles.title} accessibilityRole="header">Log in</Text>
            <Text style={styles.subtitle}>Pick up where you left off.</Text>
          </View>

          <View style={styles.form}>
            <View style={styles.inputContainer}>
              <TextInput
                style={styles.input}
                placeholder="Email"
                placeholderTextColor={KARELA.color.textFaint}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                textContentType="emailAddress"
                accessibilityLabel="Email"
              />
            </View>

            <View style={styles.inputContainer}>
              <TextInput
                style={styles.input}
                placeholder="Password"
                placeholderTextColor={KARELA.color.textFaint}
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoComplete="current-password"
                textContentType="password"
                accessibilityLabel="Password"
              />
            </View>

            <Button
              label="Forgot password?"
              variant="link"
              loading={sending === "reset"}
              onPress={handleForgot}
              style={styles.forgot}
            />

            <Button label="Log in" size="lg" block loading={loading} onPress={handleLogin} style={styles.loginBtn} />

            {unconfirmed && (
              <Button
                label="Resend verification email"
                variant="secondary"
                block
                loading={sending === "verify"}
                onPress={handleResend}
              />
            )}
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>New to Karela? </Text>
            <Button label="Sign up" variant="link" onPress={() => router.push("/auth/signup")} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: { padding: 24, paddingTop: 100 },
  header: { alignItems: "center", marginBottom: KARELA.space.xxxl },
  logo: { width: 80, height: 80, marginBottom: KARELA.space.xl, tintColor: KARELA.color.brand },
  title: { ...KARELA.text.largeTitle, color: KARELA.color.textPrimary },
  subtitle: { ...KARELA.text.body, color: KARELA.color.textMuted, marginTop: KARELA.space.sm },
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
  loginBtn: { marginTop: KARELA.space.sm },
  forgot: { alignSelf: "flex-end" },
  footer: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: KARELA.space.xs, marginTop: KARELA.space.xxxl },
  footerText: { color: KARELA.color.textMuted, fontFamily: KARELA.font.regular },
});
