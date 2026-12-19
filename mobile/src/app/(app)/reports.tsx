/**
 * Reports Screen
 * Premium road reports screen in Arabic — Frosted Dark redesign with smooth entrance
 */

import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  TextInput,
  Pressable,
  ActivityIndicator,
  Keyboard,
  Platform,
  Animated,
  Easing,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';

interface IncidentType {
  id: string;
  labelAr: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}

const DEEP_TEAL = '#142627';
const FROST_CARD = 'rgba(228, 238, 236, 0.14)';
const FROST_PILL = 'rgba(235, 244, 242, 0.18)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.16)';

const INCIDENT_TYPES: IncidentType[] = [
  { id: 'accident', labelAr: 'حادث 🚗', icon: 'car-sport', color: colors.error },
  { id: 'traffic', labelAr: 'ازدحام 🚦', icon: 'trail-sign', color: colors.warning },
  { id: 'hazard', labelAr: 'خطر طريق ⚠', icon: 'warning', color: colors.warning },
  { id: 'roadwork', labelAr: 'أعمال طرق 🚧', icon: 'construct', color: colors.primary },
  { id: 'camera', labelAr: 'كاميرا مراقبة 📷', icon: 'camera', color: colors.info },
  { id: 'radar', labelAr: 'رادار سرعة 📡', icon: 'radio', color: colors.error },
  { id: 'closed', labelAr: 'طريق مغلق 🚫', icon: 'close-circle', color: colors.error },
];

export default function ReportsScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const horizontalPadding = width < 370 ? spacing.sm + 4 : spacing.md;
  const contentWidth = Math.max(0, Math.min(width, 720) - horizontalPadding * 2);
  const gapSize = width < 370 ? spacing.sm : spacing.md;
  const cardWidth = width < 360 ? contentWidth : (contentWidth - gapSize) / 2;

  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [headerOpacity] = useState(() => new Animated.Value(0));
  const [headerTranslateY] = useState(() => new Animated.Value(16));
  const [gridOpacity] = useState(() => new Animated.Value(0));
  const [gridTranslateY] = useState(() => new Animated.Value(20));
  const [formOpacity] = useState(() => new Animated.Value(0));
  const [formTranslateY] = useState(() => new Animated.Value(22));

  useEffect(() => {
    const easeOut = Easing.out(Easing.cubic);

    Animated.stagger(95, [
      Animated.parallel([
        Animated.timing(headerOpacity, {
          toValue: 1,
          duration: 400,
          easing: easeOut,
          useNativeDriver: true,
        }),
        Animated.timing(headerTranslateY, {
          toValue: 0,
          duration: 400,
          easing: easeOut,
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(gridOpacity, {
          toValue: 1,
          duration: 420,
          easing: easeOut,
          useNativeDriver: true,
        }),
        Animated.timing(gridTranslateY, {
          toValue: 0,
          duration: 420,
          easing: easeOut,
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(formOpacity, {
          toValue: 1,
          duration: 420,
          easing: easeOut,
          useNativeDriver: true,
        }),
        Animated.timing(formTranslateY, {
          toValue: 0,
          duration: 420,
          easing: easeOut,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [
    headerOpacity,
    headerTranslateY,
    gridOpacity,
    gridTranslateY,
    formOpacity,
    formTranslateY,
  ]);

  const handleSubmit = () => {
    if (!selectedType) return;

    Keyboard.dismiss();
    setIsSubmitting(true);

    // Simulate API call
    setTimeout(() => {
      setIsSubmitting(false);
      const selectedLabel = INCIDENT_TYPES.find((t) => t.id === selectedType)?.labelAr;
      alert(`تم إرسال بلاغك (${selectedLabel}) بنجاح! شكراً لمساعدتك في الحفاظ على سلامة الطرق 🚨`);

      // Reset form
      setSelectedType(null);
      setDescription('');
    }, 1500);
  };

  const bottomPadding = Math.max(insets.bottom, 12) + 28;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoid}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingHorizontal: horizontalPadding,
              paddingTop: Math.max(insets.top * 0.25, spacing.sm),
              paddingBottom: bottomPadding,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.screen}>
            {/* Header */}
            <Animated.View
              style={[
                styles.headerCard,
                {
                  opacity: headerOpacity,
                  transform: [{ translateY: headerTranslateY }],
                },
              ]}
            >
              <View style={styles.headerTopRow}>
                <View style={styles.headerBadge}>
                  <Ionicons name="alert-circle" size={22} color="#FCA5A5" />
                </View>
                <View style={styles.headerTextWrap}>
                  <Text style={styles.title}>الإبلاغ عن بلاغ مروري 🚨</Text>
                  <Text style={styles.subtitle}>
                    ساعد السائقين الآخرين من خلال الإبلاغ عن الأحداث والمخاطر على الطريق فوراً.
                  </Text>
                </View>
              </View>
            </Animated.View>

            {/* Incident Types Grid */}
            <Animated.View
              style={[
                styles.section,
                {
                  opacity: gridOpacity,
                  transform: [{ translateY: gridTranslateY }],
                },
              ]}
            >
              <Text style={styles.sectionTitle}>اختر نوع البلاغ:</Text>
              <View style={[styles.grid, { gap: gapSize }]}>
                {INCIDENT_TYPES.map((type) => {
                  const isSelected = selectedType === type.id;
                  return (
                    <Pressable
                      key={type.id}
                      onPress={() => setSelectedType(type.id)}
                      style={({ pressed }) => [
                        styles.card,
                        { width: cardWidth },
                        isSelected && {
                          borderColor: type.color,
                          backgroundColor: `${type.color}22`,
                        },
                        pressed && styles.cardPressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.iconCircle,
                          { backgroundColor: `${type.color}24` },
                          isSelected && { backgroundColor: type.color },
                        ]}
                      >
                        <Ionicons
                          name={type.icon}
                          size={22}
                          color={isSelected ? colors.white : type.color}
                        />
                      </View>
                      <Text
                        style={[
                          styles.cardLabel,
                          isSelected && { color: colors.white, fontWeight: '700' },
                        ]}
                      >
                        {type.labelAr}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Animated.View>

            {/* Details & Submit */}
            <Animated.View
              style={[
                styles.section,
                {
                  opacity: formOpacity,
                  transform: [{ translateY: formTranslateY }],
                },
              ]}
            >
              <Text style={styles.sectionTitle}>تفاصيل إضافية (اختياري):</Text>
              <View style={styles.inputCard}>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  placeholder="اكتب تفاصيل إضافية حول موقع البلاغ أو حالته..."
                  placeholderTextColor="rgba(220, 234, 232, 0.55)"
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  style={styles.textInput}
                />
              </View>

              <View style={styles.submitContainer}>
                <Pressable
                  onPress={handleSubmit}
                  disabled={!selectedType || isSubmitting}
                  style={({ pressed }) => [
                    styles.submitButton,
                    (!selectedType || isSubmitting) && styles.submitButtonDisabled,
                    pressed && styles.submitButtonPressed,
                  ]}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <>
                      <Ionicons
                        name="send"
                        size={18}
                        color={colors.white}
                        style={{ marginLeft: 8 }}
                      />
                      <Text style={styles.submitButtonText}>إرسال البلاغ</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </Animated.View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  screen: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    flexGrow: 1,
  },
  headerCard: {
    width: '100%',
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    marginBottom: spacing.lg,
  },
  headerTopRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    alignItems: 'flex-end',
  },
  title: {
    ...typography.heading2,
    color: colors.white,
    textAlign: 'right',
    fontWeight: '700',
  },
  subtitle: {
    ...typography.caption,
    color: '#DCEAE8',
    textAlign: 'right',
    marginTop: 4,
    lineHeight: 20,
  },
  section: {
    marginBottom: spacing.lg,
    width: '100%',
  },
  sectionTitle: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '700',
    textAlign: 'right',
    marginBottom: spacing.sm + 2,
  },
  grid: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  card: {
    backgroundColor: FROST_CARD,
    borderRadius: 18,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: FROST_BORDER,
    minHeight: 108,
  },
  cardPressed: {
    opacity: 0.85,
    backgroundColor: FROST_PILL,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs + 2,
  },
  cardLabel: {
    ...typography.caption,
    fontWeight: '600',
    color: '#DCEAE8',
    textAlign: 'center',
  },
  inputCard: {
    backgroundColor: FROST_CARD,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    padding: spacing.xs,
  },
  textInput: {
    padding: spacing.sm + 2,
    color: colors.white,
    minHeight: 104,
    textAlign: 'right',
    ...typography.body,
  },
  submitContainer: {
    marginTop: spacing.lg,
    marginBottom: Platform.OS === 'ios' ? spacing.md : spacing.xs,
    width: '100%',
  },
  submitButton: {
    height: 54,
    borderRadius: 18,
    backgroundColor: '#2563EB',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonDisabled: {
    opacity: 0.55,
    backgroundColor: 'rgba(235, 244, 242, 0.14)',
    borderColor: FROST_BORDER,
  },
  submitButtonPressed: {
    opacity: 0.86,
  },
  submitButtonText: {
    color: colors.white,
    ...typography.bodyMedium,
    fontWeight: '700',
  },
});