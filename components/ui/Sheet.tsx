import { KARELA } from "@/styles/designSystem";
import React from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Backdrop } from "./Backdrop";
import { IconButton } from "./Button";

/**
 * Sheet with a title and a close button, for short forms.
 * iOS: the native page sheet (the screen behind shrinks back, and it drags
 * down to close with the finger, like every Apple sheet).
 * Android: slides up over a dimmed backdrop.
 */
export const Sheet = ({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) => {
  const ios = Platform.OS === "ios";
  const body = (
    <View style={ios ? sheet.bodyIos : sheet.body}>
      {ios ? <View style={sheet.grabber} /> : null}
      <View style={sheet.head}>
        <Text style={sheet.title} accessibilityRole="header">
          {title}
        </Text>
        <IconButton icon="close" label="Close" onPress={onClose} size={36} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
  return ios ? (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: KARELA.color.bg }}>
        <Backdrop />
        {body}
      </KeyboardAvoidingView>
    </Modal>
  ) : (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={sheet.backdrop}>{body}</KeyboardAvoidingView>
    </Modal>
  );
};

/** Labelled text input in the sheet style. */
export const Field = ({
  label,
  wrapStyle,
  inputStyle,
  ...input
}: React.ComponentProps<typeof TextInput> & {
  label: string;
  inputStyle?: object;
  wrapStyle?: object;
}) => (
  <View style={[sheet.field, wrapStyle]}>
    <Text style={sheet.fieldLabel}>{label}</Text>
    <TextInput
      {...input}
      style={[sheet.input, inputStyle]}
      placeholderTextColor={KARELA.color.textFaint}
      accessibilityLabel={label}
    />
  </View>
);

export const sheet = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.7)" },
  body: {
    backgroundColor: KARELA.color.surface,
    borderTopLeftRadius: KARELA.corner.hero,
    borderTopRightRadius: KARELA.corner.hero,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
    padding: KARELA.space.xl,
    paddingBottom: KARELA.space.xxxl,
    maxHeight: "90%",
  },
  bodyIos: { flex: 1, padding: KARELA.space.xl, paddingTop: KARELA.space.sm },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: KARELA.color.line,
    marginBottom: KARELA.space.md,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: KARELA.space.sm,
  },
  title: { ...KARELA.text.title, color: KARELA.color.textPrimary },
  field: { marginTop: KARELA.space.md },
  fieldLabel: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.medium,
    marginBottom: 6,
  },
  note: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.caption,
    fontFamily: KARELA.font.regular,
    lineHeight: 16,
    marginTop: 6,
  },
  input: {
    backgroundColor: KARELA.glass.fill,
    borderRadius: KARELA.corner.control,
    borderCurve: "continuous",
    paddingHorizontal: KARELA.space.md,
    minHeight: KARELA.tap,
    color: KARELA.color.textPrimary,
    fontSize: KARELA.size.body,
    fontFamily: KARELA.font.regular,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
  },
  error: {
    color: KARELA.color.danger,
    fontSize: 13,
    fontFamily: KARELA.font.medium,
    marginTop: KARELA.space.md,
  },
  buttons: { flexDirection: "row", gap: KARELA.space.md, marginTop: KARELA.space.xl },
});
