import { Image as ImageIcon, X } from 'lucide-react-native';
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { HubClient } from '../../services/smarthome/hubClient';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import { AuthImage } from './AuthImage';

interface SnapshotModalProps {
  visible: boolean;
  client: HubClient | null;
  snapshotName: string | null;
  uri: string | null;
  token: string | null;
  caption?: string;
  isDark: boolean;
  onUnauthorized?: (reason: string) => void;
  onClose: () => void;
}

export function SnapshotModal({
  visible,
  client,
  snapshotName,
  uri,
  token,
  caption,
  isDark,
  onUnauthorized,
  onClose,
}: SnapshotModalProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const hasMedia = client?.encrypted ? Boolean(snapshotName) : Boolean(uri && token);

  return (
    <Modal visible={visible && hasMedia} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            { backgroundColor: glass.raised, borderColor: glass.rim },
          ]}
        >
          <View style={styles.headRow}>
            <View style={styles.titleRow}>
              <ImageIcon size={18} color={glass.primary} />
              <Text style={[styles.title, { color: glass.ink }]}>Snapshot</Text>
            </View>
            <Pressable
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: glass.inner, borderColor: glass.line }]}
            >
              <X size={18} color={glass.muted} />
            </Pressable>
          </View>

          {hasMedia ? (
            <AuthImage
              client={client}
              snapshotName={snapshotName}
              uri={uri}
              token={token}
              onUnauthorized={onUnauthorized}
              isDark={isDark}
              containerStyle={styles.imageBox}
              resizeMode="contain"
            />
          ) : null}

          {caption ? (
            <Text style={[styles.caption, { color: glass.muted }]}>{caption}</Text>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 12, 10, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  dialog: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 16,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageBox: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#120d0b',
  },
  caption: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 18,
  },
});
