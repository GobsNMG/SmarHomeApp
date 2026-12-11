import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Fan,
  Flame,
  Home,
  Leaf,
  Lightbulb,
  Luggage,
  Minus,
  Moon,
  Plane,
  Plus,
  Snowflake,
  Sun,
  X,
} from 'lucide-react-native';
import React, { useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHub } from '../../context/HubContext';
import {
  formatWhen,
  NAME_MAX,
  PRESET_ICONS,
  presetIcon,
  type PresetIcon as IconName,
} from '../../services/smarthome/housePresets';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import { GlassBackdrop } from './GlassBackdrop';

// What the "prepare the house" and "vacation" screens share.

const ICONS: Record<IconName, typeof Home> = {
  home: Home,
  flame: Flame,
  snowflake: Snowflake,
  sun: Sun,
  moon: Moon,
  lightbulb: Lightbulb,
  fan: Fan,
  leaf: Leaf,
  luggage: Luggage,
  plane: Plane,
};

export function PresetIcon({ name, size = 18, color }: { name: string; size?: number; color: string }) {
  const Icon = ICONS[presetIcon(name)];
  return <Icon size={size} color={color} />;
}

/** Sends one command from an open sheet: its error stays in the sheet, success closes it. */
export function useCommand(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return { busy, error, setError, send };
}

interface BtnProps {
  isDark: boolean;
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'plain' | 'danger';
  disabled?: boolean;
}

export function Btn({ isDark, label, onPress, kind = 'plain', disabled = false }: BtnProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const look = {
    primary: { bg: glass.primary, border: glass.primary, fg: glass.onPrimary },
    plain: { bg: glass.inner, border: glass.line, fg: glass.ink },
    danger: { bg: glass.coralBg, border: glass.coralBorder, fg: glass.coral },
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: look.bg,
          borderColor: look.border,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        },
      ]}
    >
      <Text style={[styles.btnText, { color: look.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

interface ChipProps {
  isDark: boolean;
  label: string;
  active?: boolean;
  icon?: string;
  onPress: () => void;
}

export function Chip({ isDark, label, active = false, icon, onPress }: ChipProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const fg = active ? glass.onPrimary : glass.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? glass.primary : glass.inner,
          borderColor: active ? glass.primary : glass.line,
        },
      ]}
    >
      {icon ? (
        <PresetIcon name={icon} size={17} color={fg} />
      ) : (
        <Text style={[styles.chipText, { color: fg }]}>{label}</Text>
      )}
    </Pressable>
  );
}

interface StepperProps {
  isDark: boolean;
  label: string;
  value: string;
  /** null = the limit is reached. */
  onMinus: (() => void) | null;
  onPlus: (() => void) | null;
}

export function Stepper({ isDark, label, value, onMinus, onPlus }: StepperProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const button = (name: string, act: (() => void) | null, icon: ReactNode) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name} ${label}`}
      disabled={!act}
      onPress={act ?? undefined}
      style={[
        styles.step,
        { backgroundColor: glass.inner, borderColor: glass.line, opacity: act ? 1 : 0.4 },
      ]}
    >
      {icon}
    </Pressable>
  );
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: glass.ink }]} numberOfLines={2}>
        {label}
      </Text>
      {button('Less', onMinus, <Minus size={17} color={glass.ink} />)}
      <Text style={[styles.value, { color: glass.ink }]}>{value}</Text>
      {button('More', onPlus, <Plus size={17} color={glass.ink} />)}
    </View>
  );
}

interface TemperatureStepperProps {
  isDark: boolean;
  label: string;
  value: number;
  range: readonly [lowest: number, highest: number];
  onChange: (value: number) => void;
}

/** A temperature in steps of half a degree. */
export function TemperatureStepper({ isDark, label, value, range: [lo, hi], onChange }: TemperatureStepperProps) {
  return (
    <Stepper
      isDark={isDark}
      label={label}
      value={`${value.toFixed(1)} °C`}
      onMinus={value > lo ? () => onChange(Math.max(lo, value - 0.5)) : null}
      onPlus={value < hi ? () => onChange(Math.min(hi, value + 0.5)) : null}
    />
  );
}

interface ToggleRowProps {
  isDark: boolean;
  label: string;
  value: boolean;
  onChange: (on: boolean) => void;
}

export function ToggleRow({ isDark, label, value, onChange }: ToggleRowProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: glass.ink }]} numberOfLines={2}>
        {label}
      </Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: glass.line, true: glass.teal }}
        thumbColor="#fffaf5"
      />
    </View>
  );
}

interface NameAndIconProps {
  isDark: boolean;
  name: string;
  icon: string;
  onChange: (patch: { name?: string; icon?: string }) => void;
}

export function NameAndIcon({ isDark, name, icon, onChange }: NameAndIconProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  return (
    <>
      <TextInput
        accessibilityLabel="Name"
        value={name}
        maxLength={NAME_MAX}
        placeholder="Name"
        placeholderTextColor={glass.muted}
        onChangeText={(text) => onChange({ name: text })}
        style={[
          styles.input,
          { backgroundColor: glass.inner, borderColor: glass.line, color: glass.ink },
        ]}
      />
      <View style={styles.chips}>
        {PRESET_ICONS.map((x) => (
          <Chip
            key={x}
            isDark={isDark}
            label={x}
            icon={x}
            active={presetIcon(icon) === x}
            onPress={() => onChange({ icon: x })}
          />
        ))}
      </View>
    </>
  );
}

const MAX_AHEAD_MS = 180 * 24 * 60 * 60_000;

/** A time that many minutes from now, on a multiple of five minutes. */
export function soon(minutes: number): Date {
  const d = new Date(Date.now() + minutes * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return d;
}

interface WhenPickerProps {
  isDark: boolean;
  value: Date;
  quick: { label: string; minutes: number }[];
  onChange: (when: Date) => void;
}

export function WhenPicker({ isDark, value, quick, onChange }: WhenPickerProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const two = (n: number) => String(n).padStart(2, '0');
  const shift = (minutes: number) => () => {
    const next = value.getTime() + minutes * 60_000;
    if (next <= Date.now()) onChange(soon(5));
    else onChange(new Date(Math.min(next, Date.now() + MAX_AHEAD_MS)));
  };
  return (
    <View style={styles.group}>
      <View style={styles.chips}>
        {quick.map((q) => (
          <Chip key={q.label} isDark={isDark} label={q.label} onPress={() => onChange(soon(q.minutes))} />
        ))}
      </View>
      <Text style={[styles.when, { color: glass.ink }]}>{formatWhen(value.toISOString())}</Text>
      <Stepper isDark={isDark} label="Day" value={String(value.getDate())} onMinus={shift(-1440)} onPlus={shift(1440)} />
      <Stepper isDark={isDark} label="Hour" value={two(value.getHours())} onMinus={shift(-60)} onPlus={shift(60)} />
      <Stepper isDark={isDark} label="Minute" value={two(value.getMinutes())} onMinus={shift(-5)} onPlus={shift(5)} />
    </View>
  );
}

interface SheetProps {
  isDark: boolean;
  title: string;
  error?: string | null;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}

/** A dialog. Mount it only while it is open, so its state starts fresh each time. */
export function Sheet({ isDark, title, error, onClose, footer, children }: SheetProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.dialog, { backgroundColor: glass.raised, borderColor: glass.rim }]}>
          <View style={styles.row}>
            <Text style={[styles.title, { color: glass.ink }]} numberOfLines={2}>
              {title}
            </Text>
            <Pressable
              accessibilityLabel="Close"
              onPress={onClose}
              style={[styles.step, { backgroundColor: glass.inner, borderColor: glass.line }]}
            >
              <X size={18} color={glass.muted} />
            </Pressable>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.group}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {error ? <Text style={[styles.error, { color: glass.coral }]}>{error}</Text> : null}
          <View style={styles.chips}>{footer}</View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A screen opened from a tab: back arrow, title, content. */
export function SubScreen({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark } = useHub();
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  return (
    <GlassBackdrop isDark={isDark}>
      <ScrollView
        contentContainerStyle={[
          styles.screen,
          { paddingTop: Math.max(12, insets.top + 8), paddingBottom: Math.max(24, insets.bottom + 16) },
        ]}
      >
        <View style={styles.row}>
          <Pressable
            accessibilityLabel="Back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
            style={[styles.step, { backgroundColor: glass.card, borderColor: glass.rim }]}
          >
            <ArrowLeft size={18} color={glass.ink} />
          </Pressable>
          <View style={styles.flex}>
            <Text style={[styles.title, { color: glass.ink }]}>{title}</Text>
            <Text style={[styles.sub, { color: glass.muted }]}>{subtitle}</Text>
          </View>
        </View>
        {children}
      </ScrollView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { paddingHorizontal: 14, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  group: { gap: 12 },
  scroll: { flexShrink: 1 },
  btn: {
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  btnText: { fontFamily: FONTS.bold, fontSize: 14 },
  chip: {
    minWidth: 44,
    minHeight: 40,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
  },
  chipText: { fontFamily: FONTS.bold, fontSize: 13 },
  step: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { flex: 1, fontFamily: FONTS.semibold, fontSize: 14 },
  value: { minWidth: 68, textAlign: 'center', fontFamily: FONTS.bold, fontSize: 15 },
  when: { fontFamily: FONTS.extrabold, fontSize: 24, textAlign: 'center' },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.medium,
    fontSize: 15,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 12, 10, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  title: { flex: 1, fontFamily: FONTS.extrabold, fontSize: 18 },
  sub: { fontFamily: FONTS.medium, fontSize: 12 },
  error: { fontFamily: FONTS.semibold, fontSize: 13 },
});
