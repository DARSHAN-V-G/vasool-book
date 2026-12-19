import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { AppText as Text } from './ScaledText';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function AppTourModal({ visible, onClose }: Props) {
  const { t } = useApp();
  const insets = useSafeAreaInsets();
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (visible) {
      setStepIndex(0);
    }
  }, [visible]);

  const slides: Array<{
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    bg: string;
    title: string;
    body: string;
  }> = [
    {
      icon: 'stats-chart',
      color: COLORS.primary,
      bg: COLORS.primaryLight,
      title: t.tour.slide1Title,
      body: t.tour.slide1Body,
    },
    {
      icon: 'navigate',
      color: COLORS.accent,
      bg: COLORS.accentLight,
      title: t.tour.slide2Title,
      body: t.tour.slide2Body,
    },
    {
      icon: 'people',
      color: COLORS.success,
      bg: COLORS.successLight,
      title: t.tour.slide3Title,
      body: t.tour.slide3Body,
    },
    {
      icon: 'cloud-done',
      color: COLORS.primary,
      bg: COLORS.primaryLight,
      title: t.tour.slide4Title,
      body: t.tour.slide4Body,
    },
  ];

  const current = slides[stepIndex] || slides[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === slides.length - 1;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            { marginBottom: Math.max(12, insets.bottom) },
          ]}
        >
          <View style={styles.topRow}>
            <View style={styles.stepPill}>
              <Text style={styles.stepPillText}>
                {tFormat(t.tour.stepCounter, {
                  current: stepIndex + 1,
                  total: slides.length,
                })}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Text style={styles.skipText}>{t.tour.skip}</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.heroIconWrap, { backgroundColor: current.bg }]}>
            <Ionicons name={current.icon} size={42} color={current.color} />
          </View>

          <Text style={styles.title}>{current.title}</Text>
          <Text style={styles.body}>{current.body}</Text>

          <View style={styles.dotsRow}>
            {slides.map((_, idx) => (
              <View
                key={idx}
                style={[styles.dot, idx === stepIndex && styles.dotActive]}
              />
            ))}
          </View>

          <View style={styles.actionsRow}>
            {!isFirst ? (
              <TouchableOpacity
                style={styles.backBtn}
                onPress={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              >
                <Ionicons name="arrow-back" size={16} color={COLORS.textPrimary} />
                <Text style={styles.backBtnText}>{t.tour.back}</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ flex: 0.7 }} />
            )}

            <TouchableOpacity
              style={styles.nextBtn}
              onPress={() => {
                if (isLast) {
                  onClose();
                } else {
                  setStepIndex((prev) => Math.min(slides.length - 1, prev + 1));
                }
              }}
            >
              <Text style={styles.nextBtnText}>
                {isLast ? t.tour.done : t.tour.next}
              </Text>
              <Ionicons
                name={isLast ? 'checkmark-circle' : 'arrow-forward'}
                size={17}
                color={COLORS.white}
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.56)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  stepPill: {
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  stepPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  heroIconWrap: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 7,
    marginBottom: 20,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.border,
  },
  dotActive: {
    width: 22,
    backgroundColor: COLORS.primary,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    flex: 0.7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  backBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  nextBtn: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
  },
  nextBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.white,
  },
});
