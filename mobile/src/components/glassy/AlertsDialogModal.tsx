import { ScrollText, Siren, X } from 'lucide-react-native';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { fmtTime } from '../../services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { HubEvent } from '../../types/hub';

interface AlertsDialogModalProps {
  visible: boolean;
  events: HubEvent[];
  isDark: boolean;
  onClose: () => void;
  onInspectSnapshot: (snapshot: string, caption: string) => void;
  onOpenActivityLog: () => void;
}

/**
 * Quick Alerts dialog matching HackAtlonACIEE's `AlertsDialog` opened from the TopBar bell.
 */
export function AlertsDialogModal({
  visible,
  events,
  isDark,
  onClose,
  onInspectSnapshot,
  onOpenActivityLog,
}: AlertsDialogModalProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const list = events.filter((e) => e.level === 'alert').slice(0, 20);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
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
            <View style={styles.titleGroup}>
              <Siren size={20} color={glass.coral} />
              <Text style={[styles.title, { color: glass.ink }]}>Alerts</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close alerts dialog"
              style={[styles.closeBtn, { backgroundColor: glass.inner, borderColor: glass.line }]}
            >
              <X size={18} color={glass.muted} />
            </Pressable>
          </View>

          <ScrollView style={styles.scrollList} contentContainerStyle={styles.listContent}>
            {list.length === 0 ? (
              <Text style={[styles.emptyText, { color: glass.muted }]}>
                No alerts. All quiet.
              </Text>
            ) : (
              list.map((e) => (
                <Pressable
                  key={e.id}
                  onPress={() => {
                    onClose();
                    if (e.snapshot) {
                      onInspectSnapshot(e.snapshot, `${fmtTime(e.time)} · ${e.msg}`);
                    } else {
                      onOpenActivityLog();
                    }
                  }}
                  style={({ pressed }) => [
                    styles.itemBtn,
                    {
                      backgroundColor: glass.inner,
                      borderColor: glass.line,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Siren size={16} color={glass.coral} />
                  <View style={styles.itemTextCol}>
                    <Text style={[styles.itemMsg, { color: glass.ink }]} numberOfLines={2}>
                      {e.msg}
                    </Text>
                    <Text style={[styles.itemMeta, { color: glass.muted }]}>
                      {fmtTime(e.time)} · {e.kind}
                      {e.snapshot ? ' · snapshot' : ''}
                    </Text>
                  </View>
                </Pressable>
              ))
            )}
          </ScrollView>

          <Pressable
            onPress={() => {
              onClose();
              onOpenActivityLog();
            }}
            style={[
              styles.openLogBtn,
              { backgroundColor: glass.card, borderColor: glass.rim },
            ]}
          >
            <ScrollText size={16} color={glass.ink} />
            <Text style={[styles.openLogText, { color: glass.ink }]}>
              Open Activity Log
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 12, 10, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '80%',
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    gap: 14,
    elevation: 12,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontFamily: FONTS.extrabold,
    fontSize: 20,
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollList: {
    maxHeight: 340,
  },
  listContent: {
    gap: 8,
  },
  emptyText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    paddingVertical: 14,
    textAlign: 'center',
  },
  itemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 11,
  },
  itemTextCol: {
    flex: 1,
    gap: 2,
  },
  itemMsg: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    lineHeight: 18,
  },
  itemMeta: {
    fontFamily: FONTS.medium,
    fontSize: 11,
  },
  openLogBtn: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  openLogText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
});
