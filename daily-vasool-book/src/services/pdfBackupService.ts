import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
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

export async function exportBackupPdfReport(
  authEmail?: string,
  period?: PdfReportPeriod,
  authName?: string
): Promise<string> {
  const [settings, categories, borrowers, loans, transactions] = await Promise.all([
    getSettings(),
    listDcCategories(),
    listBorrowers(),
    listLoans(),
    listTransactions(),
  ]);

  const t = getTranslations(settings.language);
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

  // Render on A4 Landscape (72 PPI: 842 x 595) so Android WebView renders
  // 16-column Day -> Given Date ledger tables cleanly without clipping.
  const { uri } = await Print.printToFileAsync({
    html,
    width: 842,
    height: 595,
  });

  const fileName = buildPdfFileName(period, todayIso);
  const namedFile = new File(Paths.cache, fileName);
  if (namedFile.exists) {
    namedFile.delete();
  }
  const printedFile = new File(uri);
  await printedFile.move(namedFile);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error(t.settings.exportPdfUnavailable);
  }

  await Sharing.shareAsync(namedFile.uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: t.settings.exportPdfShareTitle,
  });

  return namedFile.uri;
}
