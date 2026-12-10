import { Delete, ShieldCheck, X } from 'lucide-react-native';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';

interface PinModalProps {
  visible: boolean;
  title: string;
  isDark: boolean;
  onCancel: () => void;
  onSubmit: (pin: string) => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Del'];

export function PinModal({
  visible,
  title,
  isDark,
  onCancel,
  onSubmit,
}: PinModalProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const [pin, setPin] = useState('');

  const handleCancel = () => {
    setPin('');
    onCancel();
  };

  const handleSubmit = () => {
    if (pin.length === 0) return;
    const current = pin;
    setPin('');
    onSubmit(current);
  };

  const pressKey = (k: string) => {
    if (k === 'Clear') {
      setPin('');
      return;
    }
    if (k === 'Del') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    setPin((p) => (p.length >= 12 ? p : p + k));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onShow={() => setPin('')}
      onRequestClose={handleCancel}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: glass.raised,
              borderColor: glass.rim,
              shadowColor: glass.shadow,
            },
          ]}
        >
          <View style={styles.headRow}>
            <View style={styles.titleRow}>
              <ShieldCheck size={20} color={glass.teal} />
              <Text style={[styles.title, { color: glass.ink }]}>{title}</Text>
            </View>
            <Pressable
              onPress={handleCancel}
              accessibilityLabel="Cancel PIN dialog"
              style={[styles.closeBtn, { backgroundColor: glass.inner, borderColor: glass.line }]}
            >
              <X size={18} color={glass.muted} />
            </Pressable>
          </View>

          <View
            style={[
              styles.dotsBox,
              { backgroundColor: glass.inner, borderColor: glass.line },
            ]}
          >
            <Text style={[styles.dotsText, { color: glass.ink }]}>
              {pin.length > 0 ? '●'.repeat(pin.length) : 'Enter PIN'}
            </Text>
          </View>

          <View style={styles.grid}>
            {KEYS.map((k) => {
              const isAction = k === 'Clear' || k === 'Del';
              return (
                <Pressable
                  key={k}
                  onPress={() => pressKey(k)}
                  style={({ pressed }) => [
                    styles.keyBtn,
                    {
                      backgroundColor: isAction ? glass.inner : glass.card,
                      borderColor: glass.line,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  {k === 'Del' ? (
                    <Delete size={19} color={glass.ink} />
                  ) : (
                    <Text
                      style={[
                        styles.keyText,
                        isAction && styles.keyActionText,
                        { color: isAction ? glass.muted : glass.ink },
                      ]}
                    >
                      {k}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>

          <View style={styles.footerRow}>
            <Pressable
              onPress={handleCancel}
              style={[
                styles.actionBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <Text style={[styles.actionBtnText, { color: glass.ink }]}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={pin.length === 0}
              onPress={handleSubmit}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: pin.length > 0 ? glass.primary : glass.inner,
                  borderColor: glass.rim,
                  opacity: pin.length > 0 ? 1 : 0.45,
                },
              ]}
            >
              <Text
                style={[
                  styles.actionBtnText,
                  { color: pin.length > 0 ? glass.onPrimary : glass.muted },
                ]}
              >
                Confirm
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
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    gap: 16,
    elevation: 12,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 17,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsBox: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsText: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    letterSpacing: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
  },
  keyBtn: {
    width: '30.8%',
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    fontFamily: FONTS.bold,
    fontSize: 20,
  },
  keyActionText: {
    fontFamily: FONTS.semibold,
    fontSize: 14,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
  },
});
