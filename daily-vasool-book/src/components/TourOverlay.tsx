import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { TourViewRef, useTour } from '../context/TourContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { AppText as Text } from './ScaledText';

interface SpotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DIM_COLOR = 'rgba(15, 23, 42, 0.72)';
const SPOT_PAD = 6;

export function TourOverlay() {
  const { t } = useApp();
  const {
    isTourActive,
    pausedForModal,
    stepIndex,
    totalSteps,
    currentStep,
    layoutNonce,
    nextStep,
    prevStep,
    endTour,
    getTargetRef,
    getScrollViewRef,
    getTabScrollY,
  } = useTour();
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();

  const overlayRef = useRef<TourViewRef | null>(null);
  const [spotRect, setSpotRect] = useState<SpotRect | null>(null);
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const scrollAdjustedStepRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isTourActive || pausedForModal) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isTourActive, pausedForModal, pulseAnim]);

  const measureTarget = useCallback(
    (attempt = 0) => {
      if (!isTourActive || pausedForModal || !currentStep) return;

      const targetRef = getTargetRef(currentStep.targetId);
      const targetNode = targetRef?.current;
      const overlayNode = overlayRef.current;

      if (!targetNode || !overlayNode) {
        if (attempt < 10) {
          setTimeout(() => measureTarget(attempt + 1), 90);
        } else {
          setSpotRect(null);
        }
        return;
      }

      overlayNode.measureInWindow((ox, oy) => {
        targetNode.measureInWindow((tx, ty, tw, th) => {
          if (tw <= 0 || th <= 0) {
            if (attempt < 10) {
              setTimeout(() => measureTarget(attempt + 1), 90);
            }
            return;
          }

          const topVisibleBound = Math.max(82, insets.top + 64);
          const bottomVisibleBound = screenH - Math.max(104, insets.bottom + 90);
          const isOffscreen =
            ty < topVisibleBound || ty + th > bottomVisibleBound;

          if (
            isOffscreen &&
            scrollAdjustedStepRef.current !== currentStep.id
          ) {
            const scrollRef = getScrollViewRef(currentStep.tab);
            if (scrollRef?.current) {
              scrollAdjustedStepRef.current = currentStep.id;
              const currentY = getTabScrollY(currentStep.tab);
              const desiredScreenY = Math.round(screenH * 0.28);
              const nextY = Math.max(0, currentY + (ty - desiredScreenY));
              scrollRef.current.scrollTo({ y: nextY, animated: true });
              setTimeout(() => measureTarget(attempt + 1), 340);
              return;
            }
          }

          const x = Math.max(4, tx - ox - SPOT_PAD);
          const y = Math.max(4, ty - oy - SPOT_PAD);
          const width = Math.min(screenW - x - 4, tw + SPOT_PAD * 2);
          const height = Math.min(screenH - y - 4, th + SPOT_PAD * 2);
          setSpotRect({ x, y, width, height });
        });
      });
    },
    [
      isTourActive,
      pausedForModal,
      currentStep,
      getTargetRef,
      getScrollViewRef,
      getTabScrollY,
      insets.top,
      insets.bottom,
      screenW,
      screenH,
    ]
  );

  useEffect(() => {
    if (!isTourActive || pausedForModal || !currentStep) {
      setSpotRect(null);
      return;
    }
    scrollAdjustedStepRef.current = null;
    setSpotRect(null);
    const timer = setTimeout(() => {
      measureTarget(0);
    }, 140);
    return () => clearTimeout(timer);
  }, [isTourActive, pausedForModal, currentStep, layoutNonce, measureTarget]);

  if (!isTourActive || pausedForModal || !currentStep) {
    return null;
  }

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === totalSteps - 1;
  const actionHintText =
    currentStep.actionMode === 'TAP_NAV'
      ? t.tour.tapToContinueHint
      : currentStep.actionMode === 'MODAL'
        ? t.tour.tapHighlightedHint
        : t.tour.tapNextHint;

  const estimatedCardH = 228;
  const canPlaceBelow = spotRect
    ? spotRect.y + spotRect.height + 14 + estimatedCardH <
      screenH - Math.max(16, insets.bottom + 8)
    : false;
  const canPlaceAbove = spotRect
    ? spotRect.y - 14 - estimatedCardH > Math.max(16, insets.top + 8)
    : false;

  const cardPositionStyle = !spotRect
    ? { top: Math.max(96, Math.round((screenH - estimatedCardH) / 2)) }
    : canPlaceBelow
      ? { top: spotRect.y + spotRect.height + 12 }
      : canPlaceAbove
        ? {
            bottom: Math.max(
              16,
              screenH - spotRect.y + 12
            ),
          }
        : {
            bottom: Math.max(20, insets.bottom + 14),
          };

  const pulseBorderColor = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [COLORS.white, '#60A5FA'],
  });

  return (
    <View
      ref={overlayRef}
      collapsable={false}
      style={styles.root}
      pointerEvents="box-none"
    >
      {spotRect ? (
        <>
          {/* Top dim blocker */}
          <View
            pointerEvents="auto"
            style={[
              styles.dimBlock,
              { top: 0, left: 0, right: 0, height: Math.max(0, spotRect.y) },
            ]}
          />
          {/* Left dim blocker */}
          <View
            pointerEvents="auto"
            style={[
              styles.dimBlock,
              {
                top: spotRect.y,
                left: 0,
                width: Math.max(0, spotRect.x),
                height: spotRect.height,
              },
            ]}
          />
          {/* Right dim blocker */}
          <View
            pointerEvents="auto"
            style={[
              styles.dimBlock,
              {
                top: spotRect.y,
                left: spotRect.x + spotRect.width,
                right: 0,
                height: spotRect.height,
              },
            ]}
          />
          {/* Bottom dim blocker */}
          <View
            pointerEvents="auto"
            style={[
              styles.dimBlock,
              {
                top: spotRect.y + spotRect.height,
                left: 0,
                right: 0,
                bottom: 0,
              },
            ]}
          />
          {/* Pulsing highlight border around untouched spotlight hole */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.highlightRing,
              {
                top: spotRect.y,
                left: spotRect.x,
                width: spotRect.width,
                height: spotRect.height,
                borderColor: pulseBorderColor,
              },
            ]}
          />
        </>
      ) : (
        <View pointerEvents="auto" style={[styles.dimBlock, StyleSheet.absoluteFill]} />
      )}

      <View
        style={[styles.tooltipCard, cardPositionStyle]}
        pointerEvents="auto"
      >
        <View style={styles.topRow}>
          <View style={styles.stepPill}>
            <Text style={styles.stepPillText}>
              {tFormat(t.tour.stepCounter, {
                current: stepIndex + 1,
                total: totalSteps,
              })}
            </Text>
          </View>
          <TouchableOpacity onPress={endTour} hitSlop={8}>
            <Text style={styles.skipText}>{t.tour.skip}</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.title}>{t.tour[currentStep.titleKey]}</Text>
        <Text style={styles.body}>{t.tour[currentStep.bodyKey]}</Text>

        <View style={styles.hintRow}>
          <Ionicons
            name={
              currentStep.actionMode === 'NEXT_ONLY'
                ? 'information-circle-outline'
                : 'hand-left-outline'
            }
            size={14}
            color={COLORS.primary}
          />
          <Text style={styles.hintText}>{actionHintText}</Text>
        </View>

        <View style={styles.actionsRow}>
          {!isFirst ? (
            <TouchableOpacity style={styles.backBtn} onPress={prevStep}>
              <Ionicons name="arrow-back" size={15} color={COLORS.textPrimary} />
              <Text style={styles.backBtnText}>{t.tour.back}</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ flex: 0.7 }} />
          )}

          <TouchableOpacity style={styles.nextBtn} onPress={nextStep}>
            <Text style={styles.nextBtnText}>
              {isLast ? t.tour.finish : t.tour.next}
            </Text>
            <Ionicons
              name={isLast ? 'checkmark-circle' : 'arrow-forward'}
              size={16}
              color={COLORS.white}
            />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 999,
    elevation: 30,
  },
  dimBlock: {
    position: 'absolute',
    backgroundColor: DIM_COLOR,
  },
  highlightRing: {
    position: 'absolute',
    borderWidth: 2.5,
    borderRadius: 14,
    backgroundColor: 'transparent',
  },
  tooltipCard: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    elevation: 14,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  stepPill: {
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  stepPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  title: {
    fontSize: 16.5,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.textSecondary,
    marginBottom: 10,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 12,
  },
  hintText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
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
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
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
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
  },
  nextBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.white,
  },
});
