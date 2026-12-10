import { X } from 'lucide-react-native';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';

interface TextPromptModalProps {
  visible: boolean;
  title: string;
  placeholder?: string;
  isDark: boolean;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}

export function TextPromptModal({
  visible,
  title,
  placeholder = 'Enter value',
  isDark,
  onCancel,
  onSubmit,
}: TextPromptModalProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const [value, setValue] = useState('');

  const handleCancel = () => {
    setValue('');
    onCancel();
  };

  const submit = () => {
    const clean = value.trim();
    if (!clean) return;
    setValue('');
    onSubmit(clean);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onShow={() => setValue('')}
      onRequestClose={handleCancel}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            { backgroundColor: glass.raised, borderColor: glass.rim },
          ]}
        >
          <View style={styles.headRow}>
            <Text style={[styles.title, { color: glass.ink }]}>{title}</Text>
            <Pressable
              onPress={handleCancel}
              style={[styles.closeBtn, { backgroundColor: glass.inner, borderColor: glass.line }]}
            >
              <X size={18} color={glass.muted} />
            </Pressable>
          </View>

          <TextInput
            value={value}
            onChangeText={setValue}
            placeholder={placeholder}
            placeholderTextColor={glass.muted}
            autoFocus
            onSubmitEditing={submit}
            returnKeyType="done"
            style={[
              styles.input,
              {
                backgroundColor: glass.inner,
                borderColor: glass.line,
                color: glass.ink,
              },
            ]}
          />

          <View style={styles.footerRow}>
            <Pressable
              onPress={handleCancel}
              style={[
                styles.btn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <Text style={[styles.btnText, { color: glass.ink }]}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={!value.trim()}
              onPress={submit}
              style={[
                styles.btn,
                {
                  backgroundColor: value.trim() ? glass.primary : glass.inner,
                  borderColor: glass.rim,
                  opacity: value.trim() ? 1 : 0.45,
                },
              ]}
            >
              <Text
                style={[
                  styles.btnText,
                  { color: value.trim() ? glass.onPrimary : glass.muted },
                ]}
              >
                Continue
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 12, 10, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    gap: 16,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    flex: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.medium,
    fontSize: 15,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  btn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
  },
});
