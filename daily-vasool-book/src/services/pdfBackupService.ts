import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import {
  getSettings,
  listBorrowers,
  listDcCategories,
  listLoans,
  listTransactions,
} from '../db/repository';
import { getTranslations } from '../i18n';
import { isoToDmy, toIsoDate } from '../utils/format';
import {
  buildBackupReportHtml,
  PdfReportPeriod,
} from '../utils/pdfReportBuilder';

export type PdfExportMode = 'SHARE' | 'DOWNLOAD';

export interface PdfExportProgress {
  percent: number;
  stageLabel: string;
}

export interface PdfExportResult {
  uri: string;
  fileName: string;
  cancelled?: boolean;
}

function buildPdfFileName(period: PdfReportPeriod | undefined, todayIso: string): string {
  if (!period || period.granularity === 'ALL') {
    return `Daily_Vasool_Book_AllTime_${isoToDmy(todayIso, '-')}.pdf`;
  }
  if (period.granularity === 'YEAR') {
    const year = period.window.startIso.slice(0, 4);
    return `Daily_Vasool_Book_Year_${year}.pdf`;
  }
  if (period.granularity === 'MONTH') {
    const [y, m] = period.window.startIso.split('-');
    return `Daily_Vasool_Book_Month_${m}-${y}.pdf`;
  }
  return `Daily_Vasool_Book_Week_${isoToDmy(period.window.startIso, '-')}_to_${isoToDmy(period.window.endIso, '-')}.pdf`;
}

function isCancelledPickerError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  return msg.includes('cancel') || msg.includes('abort');
}

export async function exportBackupPdfReport(
  authEmail?: string,
  period?: PdfReportPeriod,
  authName?: string,
  options?: {
    mode?: PdfExportMode;
    onProgress?: (progress: PdfExportProgress) => void;
  }
): Promise<PdfExportResult> {
  const mode: PdfExportMode = options?.mode || 'SHARE';
  const emit = (percent: number, stageLabel: string) => {
    options?.onProgress?.({
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      stageLabel,
    });
  };

  const settings = await getSettings();
  const t = getTranslations(settings.language);
  emit(8, t.settings.pdfProgressLoadingData);

  const [categories, borrowers, loans, transactions] = await Promise.all([
    listDcCategories(),
    listBorrowers(),
    listLoans(),
    listTransactions(),
  ]);

  emit(32, t.settings.pdfProgressBuildingHtml);
  const todayIso = toIsoDate();

  const html = buildBackupReportHtml({
    settings,
    authEmail,
    authName,
    categories,
    borrowers,
    loans,
    transactions,
    period,
    anchorIso: todayIso,
  });

  emit(48, t.settings.pdfProgressGeneratingPdf);

  // Smoothly advance 48% -> 88% while native WebView prints the PDF
  let currentPct = 48;
  const progressTimer = setInterval(() => {
    currentPct = Math.min(88, currentPct + 5);
    emit(currentPct, t.settings.pdfProgressGeneratingPdf);
  }, 180);

  let printedUri: string;
  try {
    // Render on A4 Landscape (72 PPI: 842 x 595) cleanly without clipping
    const result = await Print.printToFileAsync({
      html,
      width: 842,
      height: 595,
    });
    printedUri = result.uri;
  } finally {
    clearInterval(progressTimer);
  }

  emit(92, t.settings.pdfProgressFinalizing);

  const fileName = buildPdfFileName(period, todayIso);
  const namedFile = new File(Paths.cache, fileName);
  if (namedFile.exists) {
    namedFile.delete();
  }
  const printedFile = new File(printedUri);
  await printedFile.move(namedFile);

  if (mode === 'DOWNLOAD') {
    if (Platform.OS === 'android' && typeof Directory.pickDirectoryAsync === 'function') {
      let pickedDir: Directory;
      try {
        pickedDir = await Directory.pickDirectoryAsync();
      } catch (err) {
        if (isCancelledPickerError(err)) {
          return { uri: namedFile.uri, fileName, cancelled: true };
        }
        throw err;
      }

      const uniqueName = `${fileName.replace(/\.pdf$/i, '')}_${Date.now().toString().slice(-4)}.pdf`;
      let targetFile: File;
      try {
        targetFile = pickedDir.createFile(fileName, 'application/pdf');
      } catch {
        targetFile = pickedDir.createFile(uniqueName, 'application/pdf');
      }
      const bytes = await namedFile.bytes();
      await targetFile.write(bytes);
      emit(100, t.settings.pdfProgressFinalizing);
      await new Promise((r) => setTimeout(r, 150));
      return { uri: targetFile.uri, fileName: targetFile.name || fileName };
    }

    // iOS / non-SAF fallback: save into app documents directory & share/save dialog
    const docFile = new File(Paths.document, fileName);
    if (docFile.exists) {
      docFile.delete();
    }
    await namedFile.copy(docFile);
    emit(100, t.settings.pdfProgressFinalizing);
    await new Promise((r) => setTimeout(r, 150));
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(docFile.uri, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
        dialogTitle: t.settings.exportPdfShareTitle,
      });
    }
    return { uri: docFile.uri, fileName };
  }

  emit(100, t.settings.pdfProgressFinalizing);
  await new Promise((r) => setTimeout(r, 150));

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error(t.settings.exportPdfUnavailable);
  }

  await Sharing.shareAsync(namedFile.uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: t.settings.exportPdfShareTitle,
  });

  return { uri: namedFile.uri, fileName };
}
