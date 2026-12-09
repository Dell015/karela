import { KARELA } from "@/styles/designSystem";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { Stack, useRouter } from "expo-router";
import React, { useState } from "react";
import {
    Alert,
    Image,
    Pressable,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { registerUser } from "../../services/database/supabase/auth";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import {
    SignupErrors,
    toNumber,
    validateSignup,
} from "../../services/signupValidation";
import { messageOf } from "@/services/errorInfo";

/**
 * REUSABLE INPUT COMPONENT
 * Shows its own error under the field, with an icon as well as colour so the
 * message does not depend on colour alone.
 */
interface InputProps {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: "default" | "numeric" | "decimal-pad" | "email-address";
  error?: string;
  autoCapitalize?: "none" | "words" | "sentences";
  autoComplete?: React.ComponentProps<typeof TextInput>["autoComplete"];
  textContentType?: React.ComponentProps<typeof TextInput>["textContentType"];
}

const UserInput = ({
  label,
  placeholder,
  value,
  onChangeText,
  secureTextEntry,
  keyboardType = "default",
  error,
  autoCapitalize = "none",
  autoComplete,
  textContentType,
}: InputProps) => (
  <View>
    <View style={[styles.inputContainer, !!error && styles.inputContainerError]}>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor={KARELA.color.textFaint}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        autoComplete={autoComplete}
        textContentType={textContentType}
        accessibilityLabel={label}
        accessibilityHint={error}
      />
    </View>
    {!!error && (
      <View style={styles.errorRow} accessibilityLiveRegion="polite">
        <Ionicons name="alert-circle" size={14} color={KARELA.color.danger} />
        <Text style={styles.errorText}>{error}</Text>
      </View>
    )}
  </View>
);

/** Draw consent controls without relying on icon-font loading on Android. */
function CheckboxIndicator({ checked }: { checked: boolean }) {
  return (
    <View
      style={[styles.checkBox, checked && styles.checkBoxChecked]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {checked && (
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Path d="M5 12l4 4L19 6" fill="none" stroke={KARELA.color.onBright} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      )}
    </View>
  );
}

export default function Signup() {
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");
  const [age, setAge] = useState("");
  const [agreed, setAgreed] = useState(false);
  // Optional, separate from the Terms (QA M-11): Ani's use of Google Gemini.
  const [aniConsent, setAniConsent] = useState(false);
  const [errors, setErrors] = useState<SignupErrors>({});
  const [submitted, setSubmitted] = useState(false);

  const fields = { fullName, username, email, password, confirmPassword, weight, height, age, agreed };

  // After a first try, re-check as the person types so errors clear when fixed.
  const recheck = (next: Partial<typeof fields>) => {
    if (submitted) setErrors(validateSignup({ ...fields, ...next }));
  };

  const handleSignup = async () => {
    const found = validateSignup(fields);
    setSubmitted(true);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setLoading(true);

    try {
      const hMeters = toNumber(height) / 100;
      const wKg = toNumber(weight);
      const bmi = wKg / (hMeters * hMeters);

      const userData = {
        displayName: fullName.trim(),
        username: username.trim(),
        stats: {
          weight: wKg,
          height: toNumber(height),
          age: Math.round(toNumber(age)),
          bmi: parseFloat(bmi.toFixed(2)),
          level: 1,
          xp: 0,
          fitness_score: 1.0,
          streak: 0,
          longest_streak: 0,
          last_active_date: new Date().toISOString(),
          total_distance_km: 0,
          total_calories_burned: 0,
          total_missions_completed: 0,
          avg_pace_mins_km: 0,
          target_weight: wKg,
        },
        settings: {
          units: "metric",
          notifications: true,
          ai_consent: aniConsent,
          // The server records when (28_signup_consent.sql).
          terms_accepted: agreed,
        },
        createdAt: new Date().toISOString(),
      };

      await registerUser(email.trim(), password, userData);

      Alert.alert(
        "Check your email", 
        `We sent a link to ${email.trim()}. Open it to confirm your account, then log in.`,
        [{ text: "Go to Login", onPress: () => router.replace("/auth/login") }]
      );

    } catch (error) {
      console.error("Signup failed:", error);
      let msg = "An error occurred during signup.";
      const m = (messageOf(error) || "").toLowerCase();
      if (m.includes("already registered") || m.includes("already been registered"))
        msg = "This email is already registered.";
      if (m.includes("invalid email")) msg = "Invalid email format.";
      if (m.includes("password")) msg = "That password is too weak. Use at least 8 characters with a letter and a number.";
      if (m.includes("network") || m.includes("fetch")) msg = "Couldn't reach Karela. Check your connection and try again.";

      Alert.alert("Couldn't create your account", msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          
          {/* HEADER */}
          <View style={styles.header}>
            <Image
              source={require("@/assets/images/karela_word-logo.png")}
              style={styles.logo}
              resizeMode="contain"
              accessible
              accessibilityRole="image"
              accessibilityLabel="Karela"
            />
            <Text style={styles.title}>Create your account</Text>
            <Text style={styles.subtitle}>A few details so Ani can fit your quests to you.</Text>
          </View>

          {/* FORM SECTION */}
          <View style={styles.form}>
            <UserInput label="Full name" placeholder="Full name (optional)" value={fullName}
              onChangeText={(v) => { setFullName(v); recheck({ fullName: v }); }}
              autoCapitalize="words" autoComplete="name" textContentType="name" error={errors.fullName} />
            <UserInput label="Username" placeholder="Username (optional)" value={username}
              onChangeText={(v) => { setUsername(v); recheck({ username: v }); }}
              autoComplete="username" textContentType="username" error={errors.username} />
            <UserInput label="Email" placeholder="Email" value={email}
              onChangeText={(v) => { setEmail(v); recheck({ email: v }); }}
              keyboardType="email-address" autoComplete="email" textContentType="emailAddress" error={errors.email} />

            {/* BIO-DATA ROW */}
            <View style={styles.bioRow}>
                <View style={{flex: 1}}>
                    <UserInput label="Weight in kilograms" placeholder="Weight (kg)" value={weight}
                      onChangeText={(v) => { setWeight(v); recheck({ weight: v }); }} keyboardType="decimal-pad" error={errors.weight} />
                </View>
                <View style={{flex: 1}}>
                    <UserInput label="Height in centimetres" placeholder="Height (cm)" value={height}
                      onChangeText={(v) => { setHeight(v); recheck({ height: v }); }} keyboardType="decimal-pad" error={errors.height} />
                </View>
                <View style={{flex: 1}}>
                    <UserInput label="Age in years" placeholder="Age" value={age}
                      onChangeText={(v) => { setAge(v); recheck({ age: v }); }} keyboardType="numeric" error={errors.age} />
                </View>
            </View>

            <UserInput label="Password" placeholder="Password (8+ characters, a letter and a number)" value={password}
              onChangeText={(v) => { setPassword(v); recheck({ password: v }); }}
              secureTextEntry autoComplete="new-password" textContentType="newPassword" error={errors.password} />
            <UserInput label="Confirm password" placeholder="Confirm password" value={confirmPassword}
              onChangeText={(v) => { setConfirmPassword(v); recheck({ confirmPassword: v }); }}
              secureTextEntry autoComplete="new-password" textContentType="newPassword" error={errors.confirmPassword} />

            {/* WHAT KARELA DOES WITH YOUR DATA, AND CONSENT */}
            <View style={styles.consentBox}>
              <Text style={styles.consentText}>
                Karela keeps your run distance, time, calories and body details on your account. Your GPS route stays on your phone.
                You can download or delete your data any time in Settings.
              </Text>
              <Pressable
                onPress={() => { setAgreed(!agreed); recheck({ agreed: !agreed }); }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: agreed }}
                accessibilityLabel="I have read this and agree, and I am 18 or older"
                style={styles.checkRow}
                hitSlop={8}
              >
                <CheckboxIndicator checked={agreed} />
                <Text style={styles.checkLabel}>I&apos;ve read this and agree. I&apos;m 18 or older.</Text>
              </Pressable>
              {!!errors.agreed && (
                <View style={styles.errorRow} accessibilityLiveRegion="polite">
                  <Ionicons name="alert-circle" size={14} color={KARELA.color.danger} />
                  <Text style={styles.errorText}>{errors.agreed}</Text>
                </View>
              )}

              <Text style={styles.consentText}>
                Optional: Ani, the AI coach, sends your name, level, weight, age and what you tell her to Google Gemini
                to write her replies and quests. Without it, Karela still works and Ani uses ready-made quests. You can
                change this later in Settings.
              </Text>
              <Pressable
                onPress={() => setAniConsent(!aniConsent)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: aniConsent }}
                accessibilityLabel="Optional: let Ani use Google Gemini"
                style={styles.checkRow}
                hitSlop={8}
              >
                <CheckboxIndicator checked={aniConsent} />
                <Text style={styles.checkLabel}>Let Ani use Google Gemini (optional)</Text>
              </Pressable>
            </View>

            {/* ACTION BUTTON */}
            <Button label="Create account" size="lg" block loading={loading} onPress={handleSignup} style={styles.signupBtn} />
          </View>

          {/* FOOTER */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <Button label="Log in" variant="link" onPress={() => router.push("/auth/login")} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: 24,
    paddingTop: 60,
    paddingBottom: KARELA.space.xxxl,
  },
  header: {
    marginBottom: 30,
    alignItems: "center",
  },
  logo: {
    width: 60,
    height: 60,
    marginBottom: KARELA.space.xl,
    tintColor: KARELA.color.brand,
  },
  title: {
    ...KARELA.text.largeTitle,
    color: KARELA.color.textPrimary,
    textAlign: "center",
  },
  subtitle: {
    fontSize: KARELA.size.body,
    color: KARELA.color.textMuted,
    textAlign: "center",
    marginTop: KARELA.space.sm,
    fontFamily: KARELA.font.regular,
  },
  form: {
    gap: 18,
  },
  bioRow: {
    flexDirection: "row",
    gap: KARELA.space.md,
  },
  inputContainer: {
    backgroundColor: KARELA.glass.fill,
    borderRadius: KARELA.corner.control,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
    paddingHorizontal: KARELA.space.lg,
    minHeight: 52,
    justifyContent: "center",
  },
  inputContainerError: { borderColor: KARELA.color.danger, borderWidth: 1 },
  errorRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  errorText: { color: KARELA.color.danger, fontSize: 13, fontFamily: KARELA.font.regular, flexShrink: 1 },
  consentBox: { gap: KARELA.space.md },
  consentText: { color: KARELA.color.textMuted, fontSize: 13, lineHeight: 19, fontFamily: KARELA.font.regular },
  checkRow: { flexDirection: "row", alignItems: "center", gap: KARELA.space.md, minHeight: KARELA.tap },
  checkBox: {
    width: 24,
    height: 24,
    flexShrink: 0,
    borderWidth: 2,
    borderRadius: 6,
    borderColor: KARELA.color.textSecondary,
    backgroundColor: KARELA.color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBoxChecked: { borderColor: KARELA.color.brand, backgroundColor: KARELA.color.brand },
  checkLabel: { color: KARELA.color.textPrimary, fontSize: 14, fontFamily: KARELA.font.medium, flex: 1 },
  input: {
    fontFamily: KARELA.font.regular,
    color: KARELA.color.textPrimary,
    fontSize: 16,
    paddingVertical: 10,
  },
  signupBtn: { marginTop: KARELA.space.xl },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: KARELA.space.xs,
    justifyContent: "center",
    marginTop: 30,
  },
  footerText: {
    color: KARELA.color.textMuted,
    fontFamily: KARELA.font.regular,
  },
});
