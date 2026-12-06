import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CollectionModal } from '../components/CollectionModal';
import { WeekdayPickerModal } from '../components/WeekdayPickerModal';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { Borrower, Loan, LoanTransaction, WeekdayIndex } from '../types/domain';
import { getWeekdayName, isoToDmy } from '../utils/format';
import { computeLoanProgress } from '../utils/loanMath';
import { buildCollectionSheetSections } from '../utils/sheetMath';

const BASE_NAME1_W = 76;
const BASE_NAME2_W = 76;
const BASE_DUE_W = 86;
const BASE_WEEK_W = 78;
const BASE_HEADER_H = 46;
const BASE_ROW_H = 40;
const BASE_TOTAL_H = 40;
const BASE_BANNER_H = 34;

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.0;

function formatPlainAmount(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  return rounded.toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  });
}

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(value.toFixed(2))));
}

function getTouchDistance(
  touches: readonly { pageX: number; pageY: number }[]
): number {
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.sqrt(dx * dx + dy * dy);
}

export function CollectionSheetScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { settings, t, borrowers, loans, transactions } = useApp();

  const initialDay = (route.params?.day ?? new Date().getDay()) as WeekdayIndex;
  const [selectedDay, setSelectedDay] = useState<WeekdayIndex>(initialDay);
  const [dayPickerVisible, setDayPickerVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [collectingTarget, setCollectingTarget] = useState<{
    loan: Loan;
    borrower: Borrower;
    txs: LoanTransaction[];
    initialDateIso: string;
  } | null>(null);

  const isLandscape = width > height;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: tFormat(t.collections.sheetTitle, {
        day: getWeekdayName(selectedDay, settings.language),
      }),
    });
  }, [navigation, selectedDay, settings.language, t]);

  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers]
  );

  const txByLoan = useMemo(() => {
    const map = new Map<string, LoanTransaction[]>();
    for (const tx of transactions) {
      const list = map.get(tx.loanId) || [];
      list.push(tx);
      map.set(tx.loanId, list);
    }
    return map;
  }, [transactions]);

  const sections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const eligible = loans
      .filter(
        (l) =>
          l.status === 'ACTIVE' &&
          l.loanType !== 'MONTHLY_INTEREST' &&
          l.collectionDay === selectedDay
      )
      .map((loan) => {
        const borrower = borrowerMap.get(loan.borrowerId);
        if (!borrower) return null;
        if (q) {
          const hay = `${borrower.name} ${borrower.secondName} ${borrower.notes}`.toLowerCase();
          if (!hay.includes(q)) return null;
        }
        const txs = txByLoan.get(loan.id) || [];
        const progress = computeLoanProgress(loan, txs);
        return { loan, borrower, txs, progress };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return buildCollectionSheetSections(eligible, selectedDay);
  }, [loans, borrowerMap, txByLoan, selectedDay, search]);

  const maxWeekColumns = useMemo(
    () =>
      sections.reduce(
        (maxCols, sec) => Math.max(maxCols, sec.weekDates.length),
        10
      ),
    [sections]
  );

  const availableWidth = Math.max(
    260,
    width - (isLandscape ? insets.left + insets.right : 0) - 20
  );
  const maxBaseTableWidth =
    BASE_NAME1_W + BASE_NAME2_W + BASE_DUE_W + maxWeekColumns * BASE_WEEK_W;
  const fitZoom = clampZoom(Math.min(1, availableWidth / maxBaseTableWidth));

  const [isFitMode, setIsFitMode] = useState(true);
  const [zoom, setZoom] = useState<number>(fitZoom);

  useEffect(() => {
    if (isFitMode) {
      setZoom(fitZoom);
    }
  }, [fitZoom, isFitMode]);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(zoom);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt) =>
          evt.nativeEvent.touches.length === 2,
        onStartShouldSetPanResponderCapture: (evt) =>
          evt.nativeEvent.touches.length === 2,
        onMoveShouldSetPanResponder: (evt) =>
          evt.nativeEvent.touches.length === 2,
        onMoveShouldSetPanResponderCapture: (evt) =>
          evt.nativeEvent.touches.length === 2,
        onPanResponderGrant: (evt) => {
          if (evt.nativeEvent.touches.length >= 2) {
            pinchStartDistRef.current = getTouchDistance(evt.nativeEvent.touches);
            pinchStartZoomRef.current = zoomRef.current;
          }
        },
        onPanResponderMove: (evt) => {
          if (evt.nativeEvent.touches.length >= 2) {
            const dist = getTouchDistance(evt.nativeEvent.touches);
            if (pinchStartDistRef.current === null || pinchStartDistRef.current <= 0) {
              pinchStartDistRef.current = dist;
              pinchStartZoomRef.current = zoomRef.current;
              return;
            }
            const next = clampZoom(
              pinchStartZoomRef.current * (dist / pinchStartDistRef.current)
            );
            setIsFitMode(false);
            setZoom(next);
          }
        },
        onPanResponderRelease: () => {
          pinchStartDistRef.current = null;
        },
        onPanResponderTerminate: () => {
          pinchStartDistRef.current = null;
        },
      }),
    []
  );

  const handleStepZoom = (delta: number) => {
    setIsFitMode(false);
    setZoom((prev) => clampZoom(prev + delta));
  };

  const handleFitZoom = () => {
    setIsFitMode(true);
    setZoom(fitZoom);
  };

  const handleFullZoom = () => {
    setIsFitMode(false);
    setZoom(1);
  };

  const name1W = Math.round(BASE_NAME1_W * zoom);
  const name2W = Math.round(BASE_NAME2_W * zoom);
  const dueW = Math.round(BASE_DUE_W * zoom);
  const weekW = Math.round(BASE_WEEK_W * zoom);
  const headerH = Math.max(22, Math.round(BASE_HEADER_H * zoom));
  const rowH = Math.max(20, Math.round(BASE_ROW_H * zoom));
  const totalH = Math.max(20, Math.round(BASE_TOTAL_H * zoom));
  const bannerH = Math.max(18, Math.round(BASE_BANNER_H * zoom));
  const padH = Math.max(2, Math.round(5 * zoom));

  const fsBanner = Math.max(7.5, Number((14 * zoom).toFixed(1)));
  const fsHeader = Math.max(6.5, Number((11.5 * zoom).toFixed(1)));
  const fsWeekDate = Math.max(6, Number((10 * zoom).toFixed(1)));
  const fsBody = Math.max(6.5, Number((12 * zoom).toFixed(1)));

  const scaledMaxTableWidth =
    name1W + name2W + dueW + maxWeekColumns * weekW;
  const needsHorizontalPan = scaledMaxTableWidth > availableWidth + 2;

  return (
    <View
      style={[
        styles.container,
        {
          paddingLeft: isLandscape ? insets.left : 0,
          paddingRight: isLandscape ? insets.right : 0,
        },
      ]}
      {...panResponder.panHandlers}
    >
      <View style={styles.toolbar}>
        <TouchableOpacity
          style={styles.dayBtn}
          onPress={() => setDayPickerVisible(true)}
        >
          <Ionicons name="calendar-outline" size={16} color={COLORS.primary} />
          <Text style={styles.dayBtnText} numberOfLines={1}>
            {getWeekdayName(selectedDay, settings.language)}
          </Text>
          <Ionicons name="chevron-down" size={15} color={COLORS.textSecondary} />
        </TouchableOpacity>

        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder={t.collections.searchPlaceholder}
          placeholderTextColor={COLORS.textMuted}
        />

        <View style={styles.zoomBar}>
          <TouchableOpacity
            style={styles.zoomIconBtn}
            onPress={() => handleStepZoom(-0.15)}
          >
            <Ionicons name="remove" size={16} color={COLORS.textPrimary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.zoomPresetBtn, isFitMode && styles.zoomPresetBtnActive]}
            onPress={handleFitZoom}
          >
            <Text
              style={[
                styles.zoomPresetText,
                isFitMode && styles.zoomPresetTextActive,
              ]}
            >
              {t.collections.sheetZoomFit}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.zoomPresetBtn,
              !isFitMode && Math.abs(zoom - 1) < 0.03 && styles.zoomPresetBtnActive,
            ]}
            onPress={handleFullZoom}
          >
            <Text
              style={[
                styles.zoomPresetText,
                !isFitMode &&
                  Math.abs(zoom - 1) < 0.03 &&
                  styles.zoomPresetTextActive,
              ]}
            >
              {Math.round(zoom * 100)}%
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.zoomIconBtn}
            onPress={() => handleStepZoom(0.15)}
          >
            <Ionicons name="add" size={16} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.hintBar}>{t.collections.sheetTapHint}</Text>

      <ScrollView
        contentContainerStyle={[
          styles.verticalScrollContent,
          { paddingBottom: Math.max(24, insets.bottom + 12) },
        ]}
      >
        {sections.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{t.collections.sheetEmpty}</Text>
          </View>
        ) : (
          <ScrollView
            horizontal
            scrollEnabled={needsHorizontalPan}
            showsHorizontalScrollIndicator={needsHorizontalPan}
            bounces={false}
          >
            <View style={styles.sheetStack}>
              {sections.map((section) => {
                const sectionWidth =
                  name1W + name2W + dueW + section.weekDates.length * weekW;
                return (
                  <View
                    key={section.startDate}
                    style={[styles.sectionCard, { width: sectionWidth }]}
                  >
                    <View style={[styles.givenBanner, { height: bannerH }]}>
                      <Text
                        style={[styles.givenBannerText, { fontSize: fsBanner }]}
                        numberOfLines={1}
                        allowFontScaling={false}
                        adjustsFontSizeToFit
                        minimumFontScale={0.72}
                      >
                        {tFormat(t.collections.sheetBannerGiven, {
                          date: isoToDmy(section.startDate, '/'),
                        })}
                      </Text>
                    </View>

                    {/* Unified Header Row */}
                    <View style={[styles.row, styles.headerRow, { height: headerH }]}>
                      <View
                        style={[styles.cell, { width: name1W, paddingHorizontal: padH }]}
                      >
                        <Text
                          style={[styles.headerText, { fontSize: fsHeader }]}
                          numberOfLines={2}
                          allowFontScaling={false}
                          adjustsFontSizeToFit
                          minimumFontScale={0.72}
                        >
                          {t.collections.sheetColName1}
                        </Text>
                      </View>
                      <View
                        style={[styles.cell, { width: name2W, paddingHorizontal: padH }]}
                      >
                        <Text
                          style={[styles.headerText, { fontSize: fsHeader }]}
                          numberOfLines={2}
                          allowFontScaling={false}
                          adjustsFontSizeToFit
                          minimumFontScale={0.72}
                        >
                          {t.collections.sheetColName2}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.cell,
                          styles.numCell,
                          { width: dueW, paddingHorizontal: padH },
                        ]}
                      >
                        <Text
                          style={[styles.headerTextNum, { fontSize: fsHeader }]}
                          numberOfLines={2}
                          allowFontScaling={false}
                          adjustsFontSizeToFit
                          minimumFontScale={0.72}
                        >
                          {t.collections.sheetColAmountToBePaid}
                        </Text>
                      </View>
                      {section.weekDates.map((wIso, wIdx) => (
                        <View
                          key={wIso}
                          style={[
                            styles.cell,
                            styles.numCell,
                            { width: weekW, paddingHorizontal: padH },
                          ]}
                        >
                          <Text
                            style={[styles.weekColTag, { fontSize: fsWeekDate }]}
                            numberOfLines={1}
                            allowFontScaling={false}
                            adjustsFontSizeToFit
                            minimumFontScale={0.72}
                          >
                            {tFormat(t.collections.sheetColWeek, { num: wIdx + 1 })}
                          </Text>
                          <Text
                            style={[styles.weekColDate, { fontSize: fsWeekDate }]}
                            numberOfLines={1}
                            allowFontScaling={false}
                            adjustsFontSizeToFit
                            minimumFontScale={0.72}
                          >
                            {isoToDmy(wIso, '/')}
                          </Text>
                        </View>
                      ))}
                    </View>

                    {/* Unified Borrower Rows */}
                    {section.rows.map((row, idx) => (
                      <View
                        key={row.loan.id}
                        style={[
                          styles.row,
                          idx % 2 === 1 && styles.rowAlt,
                          { height: rowH },
                        ]}
                      >
                        <TouchableOpacity
                          style={[
                            styles.nameCellGroup,
                            { width: name1W + name2W },
                          ]}
                          onPress={() =>
                            navigation.navigate('LoanDetail', { loanId: row.loan.id })
                          }
                        >
                          <View
                            style={[
                              styles.cell,
                              { width: name1W, paddingHorizontal: padH },
                            ]}
                          >
                            <Text
                              style={[styles.nameText, { fontSize: fsBody }]}
                              numberOfLines={1}
                              allowFontScaling={false}
                              adjustsFontSizeToFit
                              minimumFontScale={0.72}
                            >
                              {row.name1}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.cell,
                              { width: name2W, paddingHorizontal: padH },
                            ]}
                          >
                            <Text
                              style={[styles.name2Text, { fontSize: fsBody }]}
                              numberOfLines={1}
                              allowFontScaling={false}
                              adjustsFontSizeToFit
                              minimumFontScale={0.72}
                            >
                              {row.name2 || '—'}
                            </Text>
                          </View>
                        </TouchableOpacity>

                        <View
                          style={[
                            styles.cell,
                            styles.numCell,
                            { width: dueW, paddingHorizontal: padH },
                          ]}
                        >
                          <Text
                            style={[styles.dueText, { fontSize: fsBody }]}
                            numberOfLines={1}
                            allowFontScaling={false}
                            adjustsFontSizeToFit
                            minimumFontScale={0.72}
                          >
                            {formatPlainAmount(row.amountToBePaid)}
                          </Text>
                        </View>

                        {row.cells.map((cell) => {
                          if (!cell.inRowSpan) {
                            return (
                              <View
                                key={cell.weekIndex}
                                style={[
                                  styles.cell,
                                  styles.numCell,
                                  styles.outSpanCell,
                                  { width: weekW, paddingHorizontal: padH },
                                ]}
                              />
                            );
                          }
                          return (
                            <TouchableOpacity
                              key={cell.weekIndex}
                              style={[
                                styles.cell,
                                styles.numCell,
                                { width: weekW, paddingHorizontal: padH },
                              ]}
                              onPress={() =>
                                setCollectingTarget({
                                  loan: row.loan,
                                  borrower: row.borrower,
                                  txs: row.txs,
                                  initialDateIso: cell.weekDateIso,
                                })
                              }
                            >
                              <Text
                                style={[
                                  styles.weekValText,
                                  { fontSize: fsBody },
                                  cell.paidAmount > 0 && styles.weekValPaid,
                                  cell.paidAmount === 0 &&
                                    cell.hasMissed &&
                                    styles.weekValMissed,
                                ]}
                                numberOfLines={1}
                                allowFontScaling={false}
                                adjustsFontSizeToFit
                                minimumFontScale={0.72}
                              >
                                {cell.paidAmount > 0
                                  ? formatPlainAmount(cell.paidAmount)
                                  : '--'}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ))}

                    {/* Unified Total Footer Row */}
                    <View style={[styles.row, styles.totalRow, { height: totalH }]}>
                      <View
                        style={[
                          styles.cell,
                          {
                            width: name1W + name2W,
                            alignItems: 'center',
                            paddingHorizontal: padH,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.totalLabel, { fontSize: fsBody }]}
                          numberOfLines={1}
                          allowFontScaling={false}
                          adjustsFontSizeToFit
                          minimumFontScale={0.72}
                        >
                          {t.collections.sheetTotalRow}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.cell,
                          styles.numCell,
                          { width: dueW, paddingHorizontal: padH },
                        ]}
                      >
                        <Text
                          style={[styles.totalVal, { fontSize: fsBody }]}
                          numberOfLines={1}
                          allowFontScaling={false}
                          adjustsFontSizeToFit
                          minimumFontScale={0.72}
                        >
                          {formatPlainAmount(section.totalAmountToBePaid)}
                        </Text>
                      </View>
                      {section.weeklyTotals.map((tot, wIdx) => (
                        <View
                          key={wIdx}
                          style={[
                            styles.cell,
                            styles.numCell,
                            { width: weekW, paddingHorizontal: padH },
                          ]}
                        >
                          <Text
                            style={[styles.totalVal, { fontSize: fsBody }]}
                            numberOfLines={1}
                            allowFontScaling={false}
                            adjustsFontSizeToFit
                            minimumFontScale={0.72}
                          >
                            {tot > 0 ? formatPlainAmount(tot) : '--'}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          </ScrollView>
        )}
      </ScrollView>

      <WeekdayPickerModal
        visible={dayPickerVisible}
        selectedDay={selectedDay}
        todayIndex={new Date().getDay() as WeekdayIndex}
        title={t.borrowers.selectDayTitle}
        onSelect={setSelectedDay}
        onClose={() => setDayPickerVisible(false)}
      />

      <CollectionModal
        visible={collectingTarget !== null}
        loan={collectingTarget?.loan || null}
        borrower={collectingTarget?.borrower || null}
        loanTransactions={collectingTarget?.txs || []}
        initialDateIso={collectingTarget?.initialDateIso}
        onClose={() => setCollectingTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  dayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: COLORS.bg,
  },
  dayBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  searchInput: {
    flex: 1,
    minWidth: 110,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 2,
    gap: 2,
  },
  zoomIconBtn: {
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomPresetBtn: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 7,
  },
  zoomPresetBtnActive: {
    backgroundColor: COLORS.primary,
  },
  zoomPresetText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  zoomPresetTextActive: {
    color: COLORS.white,
  },
  hintBar: {
    fontSize: 11.5,
    color: COLORS.textMuted,
    fontWeight: '600',
    paddingHorizontal: 12,
    paddingTop: 6,
  },
  verticalScrollContent: {
    padding: 10,
  },
  sheetStack: {
    gap: 14,
  },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    marginTop: 14,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    overflow: 'hidden',
  },
  givenBanner: {
    backgroundColor: COLORS.primaryLight,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  givenBannerText: {
    fontWeight: '800',
    color: COLORS.primary,
  },
  row: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  rowAlt: {
    backgroundColor: COLORS.bg,
  },
  headerRow: {
    backgroundColor: COLORS.surfaceMuted,
  },
  totalRow: {
    backgroundColor: COLORS.accentLight,
    borderBottomWidth: 0,
  },
  nameCellGroup: {
    flexDirection: 'row',
  },
  cell: {
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
    justifyContent: 'center',
  },
  numCell: {
    alignItems: 'flex-end',
  },
  outSpanCell: {
    backgroundColor: COLORS.surfaceMuted,
  },
  headerText: {
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  headerTextNum: {
    fontWeight: '800',
    color: COLORS.textPrimary,
    textAlign: 'right',
  },
  weekColTag: {
    fontWeight: '800',
    color: COLORS.primary,
  },
  weekColDate: {
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  nameText: {
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  name2Text: {
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  dueText: {
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  weekValText: {
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  weekValPaid: {
    fontWeight: '700',
    color: COLORS.success,
  },
  weekValMissed: {
    fontWeight: '700',
    color: COLORS.warning,
  },
  totalLabel: {
    fontWeight: '800',
    color: COLORS.accent,
  },
  totalVal: {
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
});
