import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { AppText as Text } from './ScaledText';
import { COLORS } from '../theme/colors';

const CARD_HEIGHT = 68;
const CARD_GAP = 8;
const SLOT_HEIGHT = CARD_HEIGHT + CARD_GAP;
const EDGE_SCROLL_ZONE = 68;
const EDGE_SCROLL_STEP = 7;

export interface DraggableRowInfo {
  name: string;
  meta: string;
}

interface Props {
  orderedIds: string[];
  headerHint: string;
  getRowInfo: (borrowerId: string) => DraggableRowInfo | null;
  onChangeOrder: (nextOrderedIds: string[]) => void;
}

interface DragSession {
  startIdx: number;
  startPageY: number | null;
  lastPageY: number | null;
  startScrollY: number;
  totalDy: number;
  source: 'HANDLE' | 'LONG_PRESS';
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function moveArrayItem<T>(arr: T[], fromIdx: number, toIdx: number): T[] {
  const next = [...arr];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function DraggableRouteList({
  orderedIds,
  headerHint,
  getRowInfo,
  onChangeOrder,
}: Props) {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);

  const orderedIdsRef = useRef(orderedIds);
  orderedIdsRef.current = orderedIds;

  const onChangeOrderRef = useRef(onChangeOrder);
  onChangeOrderRef.current = onChangeOrder;

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollContainerRef = useRef<React.ComponentRef<typeof View>>(null);
  const scrollOffsetRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const viewportTopPageYRef = useRef(0);
  const contentHeightRef = useRef(0);

  const dragSessionRef = useRef<DragSession | null>(null);
  const targetIndexRef = useRef<number | null>(null);
  const dragOffsetY = useRef(new Animated.Value(0)).current;
  const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopAutoScroll = () => {
    if (autoScrollTimerRef.current) {
      clearInterval(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
  };

  useEffect(() => stopAutoScroll, []);

  const updateDragPosition = (pageY: number) => {
    const session = dragSessionRef.current;
    if (!session) return;

    if (session.startPageY === null) {
      session.startPageY = pageY;
    }
    session.lastPageY = pageY;

    const scrollDelta = scrollOffsetRef.current - session.startScrollY;
    const dy = pageY - session.startPageY + scrollDelta;
    session.totalDy = dy;
    dragOffsetY.setValue(dy);

    const maxIdx = Math.max(0, orderedIdsRef.current.length - 1);
    const nextTarget = clamp(
      Math.round(session.startIdx + dy / SLOT_HEIGHT),
      0,
      maxIdx
    );
    if (nextTarget !== targetIndexRef.current) {
      targetIndexRef.current = nextTarget;
      setTargetIndex(nextTarget);
    }
  };

  const ensureAutoScroll = () => {
    if (autoScrollTimerRef.current) return;
    autoScrollTimerRef.current = setInterval(() => {
      const session = dragSessionRef.current;
      if (!session || session.lastPageY === null) return;

      const viewH = viewportHeightRef.current;
      const viewTop = viewportTopPageYRef.current;
      const maxScroll = Math.max(0, contentHeightRef.current - viewH);
      if (viewH <= 0 || maxScroll <= 0) return;

      const relY = session.lastPageY - viewTop;
      let delta = 0;
      if (relY < EDGE_SCROLL_ZONE && scrollOffsetRef.current > 0) {
        delta = -EDGE_SCROLL_STEP;
      } else if (
        relY > viewH - EDGE_SCROLL_ZONE &&
        scrollOffsetRef.current < maxScroll
      ) {
        delta = EDGE_SCROLL_STEP;
      }

      if (delta !== 0) {
        const nextY = clamp(scrollOffsetRef.current + delta, 0, maxScroll);
        scrollOffsetRef.current = nextY;
        scrollRef.current?.scrollTo({ y: nextY, animated: false });
        updateDragPosition(session.lastPageY);
      }
    }, 16);
  };

  const startDrag = (index: number, source: 'HANDLE' | 'LONG_PRESS') => {
    stopAutoScroll();
    scrollContainerRef.current?.measureInWindow((_x, y, _w, h) => {
      viewportTopPageYRef.current = y;
      if (h > 0) viewportHeightRef.current = h;
    });

    dragOffsetY.setValue(0);
    dragSessionRef.current = {
      startIdx: index,
      startPageY: null,
      lastPageY: null,
      startScrollY: scrollOffsetRef.current,
      totalDy: 0,
      source,
    };
    targetIndexRef.current = index;
    setDraggingIndex(index);
    setTargetIndex(index);
    Vibration.vibrate(15);
    ensureAutoScroll();
  };

  const finishDrag = () => {
    stopAutoScroll();
    const session = dragSessionRef.current;
    const fromIdx = session?.startIdx ?? null;
    const toIdx = targetIndexRef.current;

    dragSessionRef.current = null;
    targetIndexRef.current = null;
    dragOffsetY.setValue(0);
    setDraggingIndex(null);
    setTargetIndex(null);

    if (fromIdx !== null && toIdx !== null && fromIdx !== toIdx) {
      onChangeOrderRef.current(
        moveArrayItem(orderedIdsRef.current, fromIdx, toIdx)
      );
    }
  };

  const outerPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponderCapture: () =>
          dragSessionRef.current?.source === 'LONG_PRESS',
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (evt) => {
          updateDragPosition(evt.nativeEvent.pageY);
        },
        onPanResponderRelease: () => finishDrag(),
        onPanResponderTerminate: () => finishDrag(),
      }),
    []
  );

  // One PanResponder per slot index so handle touches claim responder before ScrollView steals them.
  const handleResponders = useMemo(
    () =>
      orderedIds.map((_, idx) =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onStartShouldSetPanResponderCapture: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderTerminationRequest: () => false,
          onPanResponderGrant: (evt) => {
            startDrag(idx, 'HANDLE');
            if (dragSessionRef.current) {
              dragSessionRef.current.startPageY = evt.nativeEvent.pageY;
              dragSessionRef.current.lastPageY = evt.nativeEvent.pageY;
            }
          },
          onPanResponderMove: (evt) => {
            updateDragPosition(evt.nativeEvent.pageY);
          },
          onPanResponderRelease: () => finishDrag(),
          onPanResponderTerminate: () => finishDrag(),
        })
      ),
    [orderedIds.length]
  );

  return (
    <View
      ref={scrollContainerRef}
      style={styles.container}
      {...outerPanResponder.panHandlers}
    >
      <ScrollView
        ref={scrollRef}
        scrollEnabled={draggingIndex === null}
        scrollEventThrottle={16}
        onLayout={(e) => {
          viewportHeightRef.current = e.nativeEvent.layout.height;
        }}
        onContentSizeChange={(_w, h) => {
          contentHeightRef.current = h;
        }}
        onScroll={(e) => {
          scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
        }}
        contentContainerStyle={styles.listContent}
      >
        <View style={styles.hintBanner}>
          <Ionicons
            name="information-circle-outline"
            size={16}
            color={COLORS.primary}
          />
          <Text style={styles.hintText}>{headerHint}</Text>
        </View>

        <View
          style={{
            height: Math.max(0, orderedIds.length * SLOT_HEIGHT),
            position: 'relative',
          }}
        >
          {orderedIds.map((borrowerId, idx) => {
            const info = getRowInfo(borrowerId);
            if (!info) return null;

            const isDragging = draggingIndex === idx;
            let visualSlot = idx;
            if (draggingIndex !== null && targetIndex !== null) {
              if (isDragging) {
                visualSlot = targetIndex;
              } else if (
                draggingIndex < targetIndex &&
                idx > draggingIndex &&
                idx <= targetIndex
              ) {
                visualSlot = idx - 1;
              } else if (
                draggingIndex > targetIndex &&
                idx >= targetIndex &&
                idx < draggingIndex
              ) {
                visualSlot = idx + 1;
              }
            }

            const slotDeltaY = isDragging
              ? dragOffsetY
              : (visualSlot - idx) * SLOT_HEIGHT;

            return (
              <Animated.View
                key={borrowerId}
                style={[
                  styles.cardSlot,
                  {
                    top: idx * SLOT_HEIGHT,
                    zIndex: isDragging ? 50 : 1,
                    elevation: isDragging ? 8 : 0,
                    transform: [
                      { translateY: slotDeltaY },
                      { scale: isDragging ? 1.02 : 1 },
                    ],
                  },
                ]}
              >
                <TouchableOpacity
                  activeOpacity={0.95}
                  delayLongPress={180}
                  onLongPress={() => startDrag(idx, 'LONG_PRESS')}
                  onPressOut={() => {
                    if (
                      dragSessionRef.current?.source === 'LONG_PRESS' &&
                      dragSessionRef.current.startPageY === null
                    ) {
                      finishDrag();
                    }
                  }}
                  style={[styles.card, isDragging && styles.cardActive]}
                >
                  <View style={styles.rankBadge}>
                    <Text style={styles.rankText}>#{visualSlot + 1}</Text>
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={styles.nameText} numberOfLines={1}>
                      {info.name}
                    </Text>
                    {Boolean(info.meta) && (
                      <Text style={styles.metaText} numberOfLines={1}>
                        {info.meta}
                      </Text>
                    )}
                  </View>

                  <View
                    style={styles.dragHandle}
                    {...(handleResponders[idx]?.panHandlers || {})}
                  >
                    <Ionicons
                      name="reorder-three"
                      size={22}
                      color={isDragging ? COLORS.primary : COLORS.textSecondary}
                    />
                  </View>
                </TouchableOpacity>
              </Animated.View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    padding: 14,
    paddingBottom: 32,
  },
  hintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  hintText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.primary,
  },
  cardSlot: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: CARD_HEIGHT,
  },
  card: {
    height: CARD_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
    borderWidth: 1.5,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  rankBadge: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    marginRight: 10,
  },
  rankText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.primary,
  },
  nameText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  metaText: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  dragHandle: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
  },
});
