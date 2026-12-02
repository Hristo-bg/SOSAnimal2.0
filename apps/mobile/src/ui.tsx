import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import { Component, createContext, useContext, useState, type ComponentType, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme, type TextInputProps, type TextProps } from 'react-native';
import { BRAND, BRIGHT, PALETTE, RADIUS, TONES, t, toneFor, type Locale, type SignalStatus, type TKey, type Tone } from '@sos/shared';

export type Icon = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

export function useColors() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { ...PALETTE[scheme], tones: TONES[scheme], bright: BRIGHT, brandInk: PALETTE[scheme]['brand-ink'], brandTint: PALETTE[scheme]['brand-tint'] };
}

export const LocaleContext = createContext<{ locale: Locale; toggle: () => void }>({ locale: 'bg', toggle: () => {} });
export function useText() {
  const { locale, toggle } = useContext(LocaleContext);
  return { locale, toggle, tr: (key: TKey) => t(locale, key) };
}

export function T({ style, kind = 'body', ...props }: TextProps & { kind?: 'title' | 'heading' | 'body' | 'muted' | 'mono' | 'strong' }) {
  const c = useColors();
  return <Text {...props} style={[styles[kind], { color: kind === 'muted' || kind === 'mono' ? c.muted : kind === 'title' ? c.brandInk : c.ink }, style]} />;
}

export function Button({
  label,
  onPress,
  kind = 'secondary',
  icon: IconView,
  disabled
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'quiet';
  icon?: Icon;
  disabled?: boolean;
}) {
  const c = useColors();
  const primary = kind === 'primary' && !disabled;
  const color = primary ? BRAND.on : kind === 'primary' ? c.muted : kind === 'quiet' ? c.brandInk : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.buttonLarge,
        kind === 'quiet' && styles.buttonQuiet,
        kind === 'secondary' && { backgroundColor: c.surface, borderColor: c.line },
        kind === 'primary' && { backgroundColor: primary ? (pressed ? BRAND.hover : BRAND.base) : c.stone, borderColor: 'transparent' },
        pressed && kind !== 'primary' && { backgroundColor: c.stone },
        disabled && kind !== 'primary' && styles.dim
      ]}
    >
      {IconView && <IconView size={20} color={color} strokeWidth={2} />}
      <Text style={[styles.buttonText, { color }, kind === 'quiet' && styles.underline]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.gap4}>
      <T kind="strong">{label}</T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.muted}
        {...props}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.field, { color: c.ink, backgroundColor: c.surface, borderColor: focused ? c.bright : c.muted }, props.multiline && styles.multiline]}
      />
    </View>
  );
}

export function Card({ children, selected }: { children: ReactNode; selected?: boolean }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: selected ? c.ink : c.line }]}>{children}</View>;
}

export function Tag({ label, tone, dot }: { label: string; tone?: Tone; dot?: boolean }) {
  const c = useColors();
  const colors = tone ? c.tones[tone] : { ink: c.ink, tint: c.surface };
  return (
    <View style={[styles.tag, { backgroundColor: colors.tint, borderColor: c.line }]}>
      {dot && <View style={[styles.dot, { backgroundColor: c.tones.distressed.ink }]} />}
      <Text style={[styles.tagText, { color: colors.ink }]}>{label}</Text>
    </View>
  );
}

export function ConditionTag({ condition }: { condition: 'wounded' | 'dead' | 'distressed' | 'healthy' | 'unclear' }) {
  const { tr } = useText();
  return <Tag tone={toneFor(condition)} label={tr(`condition_${condition}`)} />;
}

export function StatusTag({ status }: { status: SignalStatus }) {
  const { tr } = useText();
  return <Tag tone={status === 'RESOLVED' ? 'resolved' : undefined} dot={status === 'PENDING'} label={tr(`status_${status}`)} />;
}

/** Inline notice for errors, offline and safety text, with an optional single action. */
export function Banner({ children, title, icon: IconView = TriangleAlert, retry }: { children?: ReactNode; title?: string; icon?: Icon; retry?: () => void }) {
  // A banner that can be retried is an error; the rest are safety and status notes.
  const c = useColors();
  const { tr } = useText();
  return (
    <View accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor: c.surface, borderColor: c.line, borderLeftColor: retry ? c.tones.wounded.ink : c.tones.distressed.ink }]}>
      <IconView size={20} color={c.ink} strokeWidth={2} />
      <View style={[styles.fill, styles.gap4]}>
        {title && <T kind="strong">{title}</T>}
        {typeof children === 'string' ? <T>{children}</T> : children}
        {retry && <Button kind="quiet" icon={RotateCw} label={tr('retry')} onPress={retry} />}
      </View>
    </View>
  );
}

export function Accordion({ title, children }: { title: string; children: ReactNode }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={{ borderBottomWidth: 1, borderColor: c.line }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.accordionHead}>
        <T kind="strong" style={styles.fill}>
          {title}
        </T>
        <Chevron size={20} color={c.ink} />
      </Pressable>
      {open && <View style={styles.accordionBody}>{children}</View>}
    </View>
  );
}

const TIMELINE: SignalStatus[] = ['PENDING', 'CLAIMED', 'EN_ROUTE', 'RESOLVED'];

/** Vertical so long Bulgarian status names never squeeze each other on a narrow phone. */
export function Timeline({ status }: { status: SignalStatus }) {
  const c = useColors();
  const { tr } = useText();
  if (status === 'REJECTED') return <StatusTag status={status} />;
  const reached = TIMELINE.indexOf(status);
  return (
    <View>
      {TIMELINE.map((step, i) => (
        <View key={step} style={styles.timelineRow}>
          <View style={[styles.timelineMark, { backgroundColor: i <= reached ? (status === 'RESOLVED' ? c.tones.resolved.ink : c.ink) : c.stone }]} />
          <T kind={i === reached ? 'strong' : 'muted'}>{tr(`status_${step}`)}</T>
        </View>
      ))}
    </View>
  );
}

/** Shaped like a signal card; static on purpose. */
export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  const c = useColors();
  const { tr } = useText();
  const bar = (width: `${number}%`, height: number) => <View style={{ width, height, borderRadius: 8, backgroundColor: c.stone }} />;
  return (
    <View accessibilityLabel={tr('loading')} style={styles.gap8}>
      {Array.from({ length: rows }, (_, i) => (
        <Card key={i}>
          {bar('48%', 24)}
          {bar('96%', 16)}
          {bar('64%', 16)}
        </Card>
      ))}
    </View>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

/** Holds the one primary action where a thumb reaches it. */
export function ActionBar({ children }: { children: ReactNode }) {
  const c = useColors();
  return <View style={[styles.actionBar, { borderColor: c.line, backgroundColor: c.paper }]}>{children}</View>;
}

export class ErrorBoundary extends Component<{ message: string; retry: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={styles.screen}>
        <T>{this.props.message}</T>
        <Button label={this.props.retry} onPress={() => this.setState({ failed: false })} />
      </View>
    );
  }
}

export const styles = StyleSheet.create({
  screen: { padding: 16, gap: 16, paddingBottom: 32 },
  actionBar: { padding: 16, gap: 8, borderTopWidth: 1 },
  title: { fontFamily: 'IBMPlexSans_500Medium', fontSize: 24, lineHeight: 32, letterSpacing: -0.4 },
  heading: { fontFamily: 'IBMPlexSans_500Medium', fontSize: 20, lineHeight: 28, letterSpacing: -0.3 },
  body: { fontFamily: 'IBMPlexSans_400Regular', fontSize: 16, lineHeight: 24 },
  strong: { fontFamily: 'IBMPlexSans_500Medium', fontSize: 16, lineHeight: 24 },
  muted: { fontFamily: 'IBMPlexSans_400Regular', fontSize: 15, lineHeight: 22 },
  mono: { fontFamily: 'JetBrainsMono_400Regular', fontSize: 14, lineHeight: 20 },
  button: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 12, gap: 8, borderRadius: RADIUS.control, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  buttonLarge: { minHeight: 56 },
  buttonQuiet: { borderColor: 'transparent', alignSelf: 'flex-start', paddingHorizontal: 0 },
  buttonText: { fontFamily: 'IBMPlexSans_500Medium', fontSize: 16, lineHeight: 24, textAlign: 'center', flexShrink: 1 },
  underline: { textDecorationLine: 'underline' },
  dim: { opacity: 0.5 },
  field: { minHeight: 52, borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: 12, fontFamily: 'IBMPlexSans_400Regular', fontSize: 16 },
  multiline: { minHeight: 96, paddingVertical: 12, textAlignVertical: 'top' },
  card: { borderWidth: 1, borderRadius: RADIUS.card, padding: 16, gap: 8 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderWidth: 1, borderRadius: RADIUS.tag, paddingHorizontal: 8, paddingVertical: 4 },
  tagText: { fontFamily: 'IBMPlexSans_500Medium', fontSize: 14, lineHeight: 20 },
  dot: { width: 8, height: 8, borderRadius: 2 },
  banner: { flexDirection: 'row', gap: 12, padding: 12, borderWidth: 1, borderLeftWidth: 4, borderRadius: RADIUS.control },
  accordionHead: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8 },
  accordionBody: { gap: 8, paddingBottom: 12 },
  timelineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  timelineMark: { width: 12, height: 12, borderRadius: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  photo: { width: '100%', height: 192, borderRadius: RADIUS.card },
  gap4: { gap: 4 },
  gap8: { gap: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fill: { flex: 1 }
});
