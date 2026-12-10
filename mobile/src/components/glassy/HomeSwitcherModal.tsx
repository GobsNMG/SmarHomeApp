import {
  Check,
  Home,
  QrCode,
  ShieldOff,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react-native';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { StoredHome } from '../../types/hub';
import { StatusPill } from './StatusPill';

interface HomeSwitcherModalProps {
  visible: boolean;
  homes: StoredHome[];
  activeHomeId: string | null;
  isDark: boolean;
  onClose: () => void;
  onSelectHome: (phoneId: string) => void;
  onAddHome: () => void;
  onRemoveLocal: (home: StoredHome) => void;
  onRemoveFromHome: (home: StoredHome) => void;
}

/**
 * Glassy multi-home switcher & management modal opened from the TopBar.
 */
export function HomeSwitcherModal({
  visible,
  homes,
  activeHomeId,
  isDark,
  onClose,
  onSelectHome,
  onAddHome,
  onRemoveLocal,
  onRemoveFromHome,
}: HomeSwitcherModalProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;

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
              <Home size={20} color={glass.teal} />
              <Text style={[styles.title, { color: glass.ink }]}>Homes</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close homes switcher"
              style={[styles.closeBtn, { backgroundColor: glass.inner, borderColor: glass.line }]}
            >
              <X size={18} color={glass.muted} />
            </Pressable>
          </View>

          <ScrollView style={styles.scrollList} contentContainerStyle={styles.listContent}>
            {homes.length === 0 ? (
              <Text style={[styles.emptyText, { color: glass.muted }]}>
                No homes paired yet.
              </Text>
            ) : (
              homes.map((item) => {
                const isActive = item.phoneId === activeHomeId;
                return (
                  <View
                    key={item.phoneId}
                    style={[
                      styles.homeCard,
                      {
                        backgroundColor: isActive ? glass.card : glass.inner,
                        borderColor: isActive ? glass.tealBorder : glass.line,
                      },
                    ]}
                  >
                    <Pressable
                      onPress={() => onSelectHome(item.phoneId)}
                      style={({ pressed }) => [
                        styles.homeTapRow,
                        { opacity: pressed ? 0.78 : 1 },
                      ]}
                    >
                      <View style={styles.homeInfo}>
                        <View style={styles.homeTitleRow}>
                          <Text
                            style={[styles.homeName, { color: glass.ink }]}
                            numberOfLines={1}
                          >
                            {item.home}
                          </Text>
                          {isActive ? (
                            <StatusPill
                              isDark={isDark}
                              tone="teal"
                              label={item.authKind === 'encrypted' ? 'Active · Encrypted' : 'Active'}
                              compact
                            />
                          ) : (
                            <StatusPill
                              isDark={isDark}
                              tone={item.authKind === 'encrypted' ? 'teal' : 'ink'}
                              label={
                                item.authKind === 'encrypted'
                                  ? 'Encrypted'
                                  : item.authKind === 'paired'
                                  ? 'Not encrypted'
                                  : 'Token'
                              }
                              compact
                            />
                          )}
                        </View>
                        <Text
                          style={[styles.homeUrl, { color: glass.muted }]}
                          numberOfLines={1}
                        >
                          {item.activeHub}
                        </Text>
                        {item.phoneName ? (
                          <View style={styles.phoneRow}>
                            <Smartphone size={11} color={glass.muted} />
                            <Text
                              style={[styles.phoneMeta, { color: glass.muted }]}
                              numberOfLines={1}
                            >
                              {item.phoneName}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      {isActive ? <Check size={18} color={glass.teal} /> : null}
                    </Pressable>

                    <View style={styles.homeActions}>
                      <Pressable
                        onPress={() => onRemoveLocal(item)}
                        style={({ pressed }) => [
                          styles.actionBtn,
                          {
                            backgroundColor: glass.raised,
                            borderColor: glass.line,
                            opacity: pressed ? 0.75 : 1,
                          },
                        ]}
                      >
                        <Trash2 size={13} color={glass.muted} />
                        <Text style={[styles.actionBtnText, { color: glass.ink }]}>
                          Remove from this phone
                        </Text>
                      </Pressable>

                      {item.authKind === 'encrypted' || item.authKind === 'paired' ? (
                        <Pressable
                          onPress={() => onRemoveFromHome(item)}
                          style={({ pressed }) => [
                            styles.actionBtn,
                            {
                              backgroundColor: glass.coralBg,
                              borderColor: glass.coralBorder,
                              opacity: pressed ? 0.75 : 1,
                            },
                          ]}
                        >
                          <ShieldOff size={13} color={glass.coral} />
                          <Text style={[styles.actionBtnText, { color: glass.coral }]}>
                            Remove this phone from the home
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>

          <Pressable
            onPress={onAddHome}
            style={({ pressed }) => [
              styles.addBtn,
              {
                backgroundColor: glass.primary,
                opacity: pressed ? 0.84 : 1,
              },
            ]}
          >
            <QrCode size={17} color={glass.onPrimary} />
            <Text style={[styles.addBtnText, { color: glass.onPrimary }]}>
              Add a home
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
    maxWidth: 460,
    maxHeight: '84%',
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
    maxHeight: 380,
  },
  listContent: {
    gap: 10,
  },
  emptyText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    paddingVertical: 14,
    textAlign: 'center',
  },
  homeCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  homeTapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  homeInfo: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  homeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  homeName: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    flexShrink: 1,
  },
  homeUrl: {
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  phoneMeta: {
    fontFamily: FONTS.medium,
    fontSize: 11,
  },
  homeActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionBtnText: {
    fontFamily: FONTS.semibold,
    fontSize: 11,
  },
  addBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
});
