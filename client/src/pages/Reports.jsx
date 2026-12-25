import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import client from '../api/client';
import { 
  FileText, Download, Award, Calendar, FileSpreadsheet, 
  Sparkles, CheckCircle, Sliders, CalendarDays, AlertTriangle,
  Printer, TrendingUp, DollarSign, Users, RefreshCw, Share2
} from 'lucide-react';
import * as XLSXStyleModule from 'xlsx-js-style';
import XLSXStyleDefault from 'xlsx-js-style';

// Resolves the XLSX library correctly across Vite dev (ESM) and Vite production build (CJS / Rolldown bundle)
const getXLSX = () => {
  if (typeof window !== 'undefined' && window.XLSX && window.XLSX.utils) {
    return window.XLSX;
  }
  const sources = [XLSXStyleDefault, XLSXStyleModule];
  for (const src of sources) {
    if (!src) continue;
    if (src.utils && src.write) return src;
    if (src.default && src.default.utils && src.default.write) return src.default;
    if (typeof src === 'function') {
      try {
        const val = src();
        if (val && val.utils && val.write) return val;
      } catch (e) {}
    }
    if (typeof src.default === 'function') {
      try {
        const val = src.default();
        if (val && val.utils && val.write) return val;
      } catch (e) {}
    }
  }
  return XLSXStyleDefault || XLSXStyleModule;
};
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import { ROBOTO_FONT_BASE64 } from '../assets/font';
import markazLogo from '../assets/markaz-logo.png';
import logo2 from '../assets/logo2.png';

const MONTHS = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March'
];

const getProPeriodLabels = (report) => {
  if (!report) return { current: 'Current', previous: 'Previous' };
  if (report.proCurrentColLabel && report.proPrevColLabel) {
    const cleanCurrent = report.proCurrentColLabel.replace(/\s+Current$/i, '');
    const cleanPrev = report.proPrevColLabel.replace(/\s+Previous$/i, '');
    return { current: cleanCurrent, previous: cleanPrev };
  }
  const pType = report.periodType;
  if (pType === 'month') {
    const curr = report.month || (report.currentPeriodLabel ? report.currentPeriodLabel.split(' ')[0] : 'Current Month');
    const prev = report.prevMonth || (report.prevPeriodLabel ? report.prevPeriodLabel.split(' ')[0] : 'Prev Month');
    return { current: curr, previous: prev };
  }
  if (pType === 'year') {
    const curr = report.year || report.currentPeriodLabel || 'Current Year';
    const prev = report.prevYear || report.prevPeriodLabel || 'Prev Year';
    return { current: String(curr), previous: String(prev) };
  }
  if (pType === 'fy' || pType === 'financial_year') {
    return {
      current: report.currentPeriodLabel || 'Current FY',
      previous: report.prevPeriodLabel || 'Prev FY'
    };
  }
  return {
    current: report.currentPeriodLabel || 'Current Period',
    previous: report.prevPeriodLabel || 'Prev Period'
  };
};

const Reports = () => {
  const { financialYears, selectedFY, selectedModule, modules, setSelectedModule } = useApp();
  
  // Filtering Criteria
  const [periodType, setPeriodType] = useState('fy'); // 'month', 'year', 'fy', 'custom'
  
  // Period values
  const [selectedMonth, setSelectedMonth] = useState('April');
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedFYId, setSelectedFYId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Report details state
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exportingPDF, setExportingPDF] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  // Sync default financial year
  useEffect(() => {
    if (selectedFY?._id) {
      if (selectedFY._id !== 'all') {
        setSelectedFYId(selectedFY._id);
      } else {
        const activeFY = financialYears.find(fy => fy.isActive);
        if (activeFY) setSelectedFYId(activeFY._id);
      }
    }
  }, [selectedFY, financialYears]);

  // Fetch Report Data
  const fetchReport = async () => {
    if (periodType === 'custom' && (!fromDate || !toDate)) {
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.append('periodType', periodType);

      if (selectedModule && selectedModule.code !== 'all') {
        params.append('module', selectedModule._id);
      }

      if (periodType === 'month') {
        params.append('month', selectedMonth);
        params.append('year', selectedYear);
      } else if (periodType === 'year') {
        params.append('year', selectedYear);
      } else if (periodType === 'fy') {
        const fyObj = financialYears.find(fy => fy._id === selectedFYId);
        const startYr = fyObj ? fyObj.startYear : new Date().getFullYear();
        params.append('financialYear', startYr);
      } else if (periodType === 'custom') {
        params.append('fromDate', fromDate);
        params.append('toDate', toDate);
      }

      const res = await client.get(`/api/reports/generate?${params.toString()}`);
      if (res.data.success) {
        setReport({
          ...res.data.data,
          allContributors: res.data.allContributors || []
        });
      }
    } catch (err) {
      console.error('Failed to generate report', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [periodType, selectedMonth, selectedYear, selectedFYId, fromDate, toDate, selectedModule]);

  // Helper: sanitize Excel worksheet tab names (max 31 chars, no invalid chars)
  const sanitizeSheetName = (name, usedNames = new Set()) => {
    const cleaned = String(name || 'Sheet')
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Sheet';
    let candidate = cleaned;
    let suffix = 1;
    while (usedNames.has(candidate.toLowerCase())) {
      const tag = ` (${suffix++})`;
      candidate = cleaned.slice(0, 31 - tag.length) + tag;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
  };

  // Helper: resolve chronological list of { month, year, label } for multi-month reports
  const getMonthsForRange = () => {
    const CALENDAR_MONTHS = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    if (periodType === 'fy') {
      const fyObj = financialYears.find(fy => fy._id === selectedFYId);
      const startYr = fyObj ? fyObj.startYear : new Date().getFullYear();
      return MONTHS.map((m, idx) => {
        const yr = idx >= 9 ? startYr + 1 : startYr;
        return { month: m, year: yr, label: `${m.slice(0, 3)} ${yr}` };
      });
    }
    if (periodType === 'year') {
      const yr = Number(selectedYear) || new Date().getFullYear();
      return CALENDAR_MONTHS.map((m) => ({
        month: m,
        year: yr,
        label: `${m.slice(0, 3)} ${yr}`
      }));
    }
    if (periodType === 'custom' && fromDate && toDate) {
      const [sY, sM] = fromDate.split('-').map(Number);
      const [eY, eM] = toDate.split('-').map(Number);
      if (!sY || !sM || !eY || !eM) return [];
      const cur = new Date(Date.UTC(sY, sM - 1, 1));
      const end = new Date(Date.UTC(eY, eM - 1, 1));
      const list = [];
      let safety = 0;
      while (cur <= end && safety < 60) {
        const mIdx = cur.getUTCMonth();
        const yr = cur.getUTCFullYear();
        const mName = CALENDAR_MONTHS[mIdx];
        list.push({ month: mName, year: yr, label: `${mName.slice(0, 3)} ${yr}` });
        cur.setUTCMonth(cur.getUTCMonth() + 1);
        safety++;
      }
      // Only create separate monthly tabs if the custom range covers multiple months
      return list.length > 1 ? list : [];
    }
    return [];
  };

  // EXPORT TO EXCEL (Executive A4 Narrow Layout + Multi-Sheet Monthly Tabs for Yearly/Range)
  const handleExportExcel = async () => {
    if (!report) return;
    setExportingExcel(true);
    try {
      const XLSX = getXLSX();
      if (!XLSX || !XLSX.utils) {
        throw new Error('Excel library (xlsx-js-style) could not be initialized.');
      }

      // Reusable Executive Borders
      const thinBorder = { style: 'thin', color: { rgb: '94A3B8' } };
      const navyMed = { style: 'medium', color: { rgb: '0D1B2A' } };
      const slateThin = { style: 'thin', color: { rgb: '475569' } };
      const cellBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

      // Excel Styles Definition (xlsx-js-style format)
      const styles = {
        title: {
          fill: { patternType: 'solid', fgColor: { rgb: '0D1B2A' } },
          font: { name: 'Calibri', sz: 15, bold: true, color: { rgb: 'F5C518' } },
          alignment: { horizontal: 'center', vertical: 'center' }
        },
        subtitle: {
          fill: { patternType: 'solid', fgColor: { rgb: '0D1B2A' } },
          font: { name: 'Calibri', sz: 10, color: { rgb: 'E2E8F0' } },
          alignment: { horizontal: 'center', vertical: 'center' }
        },
        sectionHeader: {
          fill: { patternType: 'solid', fgColor: { rgb: 'EEF2F7' } },
          font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '0D1B2A' } },
          border: { top: slateThin, bottom: navyMed, left: slateThin, right: slateThin },
          alignment: { horizontal: 'left', vertical: 'center', indent: 1 }
        },
        sideSectionTitle: {
          fill: { patternType: 'solid', fgColor: { rgb: 'EEF2F7' } },
          font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '0D1B2A' } },
          border: { top: slateThin, bottom: navyMed, left: slateThin, right: slateThin },
          alignment: { horizontal: 'left', vertical: 'center', indent: 1 }
        },
        tableHeader: {
          fill: { patternType: 'solid', fgColor: { rgb: 'E5E7EB' } },
          font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0D1B2A' } },
          border: { top: slateThin, bottom: navyMed, left: thinBorder, right: thinBorder },
          alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
        },
        tableHeaderLeft: {
          fill: { patternType: 'solid', fgColor: { rgb: 'E5E7EB' } },
          font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0D1B2A' } },
          border: { top: slateThin, bottom: navyMed, left: thinBorder, right: thinBorder },
          alignment: { horizontal: 'left', vertical: 'center', wrapText: true }
        },
        cellNormal: {
          fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
          font: { name: 'Calibri', sz: 9.5, color: { rgb: '111827' } },
          border: cellBorders,
          alignment: { horizontal: 'left', vertical: 'center' }
        },
        cellNormalRight: {
          fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
          font: { name: 'Calibri', sz: 9.5, color: { rgb: '111827' } },
          border: cellBorders,
          alignment: { horizontal: 'right', vertical: 'center' }
        },
        cellNormalCenter: {
          fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
          font: { name: 'Calibri', sz: 9.5, color: { rgb: '111827' } },
          border: cellBorders,
          alignment: { horizontal: 'center', vertical: 'center' }
        },
        cellShadedNormal: {
          fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
          font: { name: 'Calibri', sz: 9.5, color: { rgb: '111827' } },
          border: cellBorders,
          alignment: { horizontal: 'left', vertical: 'center' }
        },
        cellShadedRight: {
          fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
          font: { name: 'Calibri', sz: 9.5, color: { rgb: '111827' } },
          border: cellBorders,
          alignment: { horizontal: 'right', vertical: 'center' }
        },
        cellShadedCenter: {
          fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
          font: { name: 'Calibri', sz: 9.5, color: { rgb: '111827' } },
          border: cellBorders,
          alignment: { horizontal: 'center', vertical: 'center' }
        },
        cellBoldNormal: {
          fill: { patternType: 'solid', fgColor: { rgb: 'F1F5F9' } },
          font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0D1B2A' } },
          border: { top: slateThin, bottom: navyMed, left: thinBorder, right: thinBorder },
          alignment: { horizontal: 'left', vertical: 'center' }
        },
        cellBoldRight: {
          fill: { patternType: 'solid', fgColor: { rgb: 'F1F5F9' } },
          font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0D1B2A' } },
          border: { top: slateThin, bottom: navyMed, left: thinBorder, right: thinBorder },
          alignment: { horizontal: 'right', vertical: 'center' }
        },
        financialSummary: {
          fill: { patternType: 'solid', fgColor: { rgb: 'E2E8F0' } },
          font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0D1B2A' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: { top: navyMed, bottom: navyMed, left: navyMed, right: navyMed }
        },
        grandTotal: {
          fill: { patternType: 'solid', fgColor: { rgb: 'FFF4C2' } },
          font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: '0D1B2A' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: { top: navyMed, bottom: navyMed, left: navyMed, right: navyMed }
        }
      };

      const cloneStyle = (style) => (style ? JSON.parse(JSON.stringify(style)) : undefined);

      const makeCell = (val, type = 's', style = null, numFmt = null) => {
        const cell = { v: val, t: type };
        if (style) cell.s = cloneStyle(style);
        if (numFmt) cell.z = numFmt;
        return cell;
      };

      // Fills merged cells with identical border/fill so Excel renders complete boxes cleanly
      const makeMergedRow = (totalCols, startCol, endCol, val, style) => {
        const row = Array.from({ length: totalCols }, () => ({}));
        for (let c = startCol; c <= endCol; c++) {
          row[c] = makeCell(c === startCol ? val : '', 's', style);
        }
        return row;
      };

      const setMergedSpan = (row, merges, rowIdx, startCol, endCol, val, type, style, numFmt = null) => {
        for (let c = startCol; c <= endCol; c++) {
          row[c] = c === startCol
            ? makeCell(val, type, style, numFmt)
            : makeCell('', 's', style);
        }
        if (endCol > startCol) {
          merges.push({ s: { r: rowIdx, c: startCol }, e: { r: rowIdx, c: endCol } });
        }
      };

      // Build a complete formatted worksheet from any report object
      const buildReportWorksheet = (sheetReport, monthlySummaryItems = null) => {
        const addCols = sheetReport.additionalColumns || [];
        const maxCols = Math.max(5, addCols.length + 2);
        const rows = [];
        const merges = [];
        const rowHeights = [];

        const pushRow = (rowArr, heightPt = 19) => {
          rows.push(rowArr);
          rowHeights.push({ hpt: heightPt });
          return rows.length - 1;
        };

        const pushSpacer = (heightPt = 9) => {
          pushRow(Array.from({ length: maxCols }, () => ({})), heightPt);
        };

        // Title & Subtitle Banner
        const titleIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, sheetReport.title || 'TAKAFUL REPORT', styles.title), 30);
        merges.push({ s: { r: titleIdx, c: 0 }, e: { r: titleIdx, c: maxCols - 1 } });

        const subIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, sheetReport.subtitle || '', styles.subtitle), 20);
        merges.push({ s: { r: subIdx, c: 0 }, e: { r: subIdx, c: maxCols - 1 } });

        pushSpacer(10);

        // =====================================================================
        // SECTION 1: NEW SPONSORS ADDED & COLLECTION SUMMARY (side-by-side)
        // =====================================================================
        const sideRow1 = Array.from({ length: maxCols }, () => ({}));
        const sideTitleIdx1 = rows.length;
        setMergedSpan(sideRow1, merges, sideTitleIdx1, 0, 1, 'NEW SPONSORS ADDED', 's', styles.sideSectionTitle);
        setMergedSpan(sideRow1, merges, sideTitleIdx1, 3, maxCols - 1, 'COLLECTION SUMMARY', 's', styles.sideSectionTitle);
        pushRow(sideRow1, 22);

        const sponsorsRows = [
          ['Premium', sheetReport.sponsorsSummary?.premium ?? 0, false, false],
          ['Smart', sheetReport.sponsorsSummary?.smart ?? 0, true, false],
          ['Standard', sheetReport.sponsorsSummary?.standard ?? 0, false, false],
          ['Total New Sponsors', sheetReport.sponsorsSummary?.total ?? 0, false, true]
        ];

        const collectionRows = [
          ['Global Collection', sheetReport.collectionSummary?.global ?? 0, false, false],
          ['PRO Collection', sheetReport.collectionSummary?.pro ?? 0, true, false],
          ['Office Collection', sheetReport.collectionSummary?.office ?? 0, false, false],
          ['Total Collection', sheetReport.collectionSummary?.total ?? 0, false, true]
        ];

        for (let i = 0; i < 4; i++) {
          const row = Array.from({ length: maxCols }, () => ({}));
          const rIdx = rows.length;
          const sRow = sponsorsRows[i];
          const cRow = collectionRows[i];

          const sStyleL = sRow[3] ? styles.cellBoldNormal : (sRow[2] ? styles.cellShadedNormal : styles.cellNormal);
          const sStyleR = sRow[3] ? styles.cellBoldRight : (sRow[2] ? styles.cellShadedRight : styles.cellNormalRight);
          row[0] = makeCell(sRow[0], 's', sStyleL);
          row[1] = makeCell(sRow[1], 'n', sStyleR, '#,##0');

          const cStyleL = cRow[3] ? styles.cellBoldNormal : (cRow[2] ? styles.cellShadedNormal : styles.cellNormal);
          const cStyleR = cRow[3] ? styles.cellBoldRight : (cRow[2] ? styles.cellShadedRight : styles.cellNormalRight);
          row[3] = makeCell(cRow[0], 's', cStyleL);
          setMergedSpan(row, merges, rIdx, 4, maxCols - 1, cRow[1], 'n', cStyleR, '#,##,##0');

          pushRow(row, sRow[3] ? 21 : 19);
        }

        pushSpacer(10);

        // =====================================================================
        // SECTION 2: SPONSORS ADDED & DISTRIBUTIONS (side-by-side)
        // =====================================================================
        const validRecruiters = (sheetReport.sponsorsByRecruiter || []).filter(s => s.count > 0);
        const recruitersRows = validRecruiters.length > 0
          ? validRecruiters.map(s => [s.name, s.count])
          : [['No sponsors added', 0]];

        const distRemaining = sheetReport.collectionDistribution?.remainingTakafulBalance || 0;
        const otherDists = (sheetReport.collectionDistribution?.distributions || []).filter(item => item.amount > 0);
        const allocRows = [
          ['Takaful', distRemaining],
          ...otherDists.map(item => [item.head, item.amount])
        ];

        const maxRowsSection2 = Math.max(recruitersRows.length, allocRows.length);
        const paddedRecruiters = [...recruitersRows];
        while (paddedRecruiters.length < maxRowsSection2) paddedRecruiters.push(['', '']);
        const paddedAlloc = [...allocRows];
        while (paddedAlloc.length < maxRowsSection2) paddedAlloc.push(['', '']);

        const sideRow2 = Array.from({ length: maxCols }, () => ({}));
        const sideTitleIdx2 = rows.length;
        setMergedSpan(sideRow2, merges, sideTitleIdx2, 0, 1, 'SPONSORS ADDED', 's', styles.sideSectionTitle);
        setMergedSpan(sideRow2, merges, sideTitleIdx2, 3, maxCols - 1, 'DISTRIBUTIONS', 's', styles.sideSectionTitle);
        pushRow(sideRow2, 22);

        const rowHeaders2 = Array.from({ length: maxCols }, () => ({}));
        const hdr2Idx = rows.length;
        rowHeaders2[0] = makeCell('PRO / OFFICE', 's', styles.tableHeaderLeft);
        rowHeaders2[1] = makeCell('SPONSORS COUNT', 's', styles.tableHeader);
        rowHeaders2[3] = makeCell('HEAD', 's', styles.tableHeaderLeft);
        setMergedSpan(rowHeaders2, merges, hdr2Idx, 4, maxCols - 1, 'AMOUNT', 's', styles.tableHeader);
        pushRow(rowHeaders2, 22);

        for (let i = 0; i < maxRowsSection2; i++) {
          const row = Array.from({ length: maxCols }, () => ({}));
          const rIdx = rows.length;
          const rec = paddedRecruiters[i];
          const alloc = paddedAlloc[i];
          const isShaded = i % 2 === 1;

          const styleL = isShaded ? styles.cellShadedNormal : styles.cellNormal;
          const styleR = isShaded ? styles.cellShadedRight : styles.cellNormalRight;

          row[0] = makeCell(rec[0], 's', styleL);
          row[1] = rec[1] === '' ? makeCell('', 's', styleR) : makeCell(rec[1], 'n', styleR, '#,##0');

          row[3] = makeCell(alloc[0], 's', styleL);
          if (alloc[1] === '') {
            setMergedSpan(row, merges, rIdx, 4, maxCols - 1, '', 's', styleR);
          } else {
            setMergedSpan(row, merges, rIdx, 4, maxCols - 1, alloc[1], 'n', styleR, '#,##,##0');
          }

          pushRow(row, 18.5);
        }

        pushSpacer(10);

        // =====================================================================
        // SECTION 2.5: FINANCIAL SUMMARY BAR
        // =====================================================================
        const totalCol = sheetReport.collectionSummary?.total || 0;
        const finSummaryText = `TOTAL COLLECTION: ${totalCol.toLocaleString('en-IN')}   |   TOTAL EXPENSE: ${(sheetReport.totalExpense || 0).toLocaleString('en-IN')}   |   NET BALANCE: ${(sheetReport.netBalance || 0).toLocaleString('en-IN')}`;
        const finIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, finSummaryText, styles.financialSummary), 24);
        merges.push({ s: { r: finIdx, c: 0 }, e: { r: finIdx, c: maxCols - 1 } });

        pushSpacer(10);

        // =====================================================================
        // SECTION 3: OTHER COLLECTIONS THROUGH PROs (Full-width pivot)
        // =====================================================================
        const displayColName = (col) => {
          if (!col) return '';
          if (col.toLowerCase() === 'markaz') return 'MKZ';
          return col.toUpperCase();
        };

        const validPivotRows = (sheetReport.additionalPivotRows || []).filter(r => {
          const total = addCols.reduce((sum, col) => sum + (r[col] || 0), 0);
          return total > 0;
        });

        const pivotTitleIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, 'OTHER COLLECTIONS THROUGH PROs', styles.sectionHeader), 22);
        merges.push({ s: { r: pivotTitleIdx, c: 0 }, e: { r: pivotTitleIdx, c: maxCols - 1 } });

        const pivotHeaderRow = Array.from({ length: maxCols }, (_, i) => makeCell('', 's', styles.tableHeader));
        pivotHeaderRow[0] = makeCell('PRO NAME', 's', styles.tableHeaderLeft);
        addCols.forEach((col, idx) => {
          pivotHeaderRow[idx + 1] = makeCell(displayColName(col), 's', styles.tableHeader);
        });
        pivotHeaderRow[addCols.length + 1] = makeCell('TOTAL AMOUNT', 's', styles.tableHeader);
        pushRow(pivotHeaderRow, 22);

        if (validPivotRows.length > 0) {
          validPivotRows.forEach((r, idx) => {
            const isShaded = idx % 2 === 1;
            const styleL = isShaded ? styles.cellShadedNormal : styles.cellNormal;
            const styleR = isShaded ? styles.cellShadedRight : styles.cellNormalRight;
            const row = Array.from({ length: maxCols }, () => makeCell('', 's', styleR));

            row[0] = makeCell(r.proName, 's', styleL);
            addCols.forEach((col, cIdx) => {
              row[cIdx + 1] = makeCell(r[col] || 0, 'n', styleR, '#,##,##0');
            });
            const rowTotal = addCols.reduce((sum, col) => sum + (r[col] || 0), 0);
            row[addCols.length + 1] = makeCell(rowTotal, 'n', styleR, '#,##,##0');
            pushRow(row, 18.5);
          });

          // Subtotal Row
          const subtotalRow = Array.from({ length: maxCols }, () => makeCell('', 's', styles.cellBoldRight));
          subtotalRow[0] = makeCell('Subtotal', 's', styles.cellBoldNormal);
          addCols.forEach((col, cIdx) => {
            const colSum = validPivotRows.reduce((sum, r) => sum + (r[col] || 0), 0);
            subtotalRow[cIdx + 1] = makeCell(colSum, 'n', styles.cellBoldRight, '#,##,##0');
          });
          subtotalRow[addCols.length + 1] = makeCell(sheetReport.additionalSubtotal || 0, 'n', styles.cellBoldRight, '#,##,##0');
          pushRow(subtotalRow, 21);
        } else {
          const row = Array.from({ length: maxCols }, () => makeCell('', 's', styles.cellNormalRight));
          row[0] = makeCell('No direct collections', 's', styles.cellNormal);
          row[1] = makeCell(0, 'n', styles.cellNormalRight, '#,##,##0');
          pushRow(row, 18.5);
        }

        pushSpacer(10);

        // =====================================================================
        // SECTION 4: PRO COLLECTION DETAIL
        // =====================================================================
        const proDetailTitleIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, 'PRO COLLECTION DETAIL', styles.sectionHeader), 22);
        merges.push({ s: { r: proDetailTitleIdx, c: 0 }, e: { r: proDetailTitleIdx, c: maxCols - 1 } });

        const proDetailHeaderRow = Array.from({ length: maxCols }, () => ({}));
        const proHdrIdx = rows.length;
        proDetailHeaderRow[0] = makeCell('PRO NAME', 's', styles.tableHeaderLeft);
        proDetailHeaderRow[1] = makeCell('COLLECTION (TAKAFUL)', 's', styles.tableHeader);
        proDetailHeaderRow[2] = makeCell('ADDITIONAL COLLECTION', 's', styles.tableHeader);
        setMergedSpan(proDetailHeaderRow, merges, proHdrIdx, 3, maxCols - 1, 'TOTAL PERFORMANCE', 's', styles.tableHeader);
        pushRow(proDetailHeaderRow, 24);

        const contributors = sheetReport.allContributors || [];
        if (contributors.length > 0) {
          contributors.forEach((c, idx) => {
            const row = Array.from({ length: maxCols }, () => ({}));
            const rIdx = rows.length;
            const isShaded = idx % 2 === 1;
            const styleL = isShaded ? styles.cellShadedNormal : styles.cellNormal;
            const styleR = isShaded ? styles.cellShadedRight : styles.cellNormalRight;

            row[0] = makeCell(c.name, 's', styleL);
            row[1] = makeCell(c.takafulAmount || 0, 'n', styleR, '#,##,##0');
            row[2] = makeCell(c.additionalAmount || 0, 'n', styleR, '#,##,##0');
            setMergedSpan(row, merges, rIdx, 3, maxCols - 1, c.amount || 0, 'n', styleR, '#,##,##0');
            pushRow(row, 18.5);
          });
        } else {
          const row = Array.from({ length: maxCols }, () => ({}));
          const rIdx = rows.length;
          row[0] = makeCell('No contributor detail available', 's', styles.cellNormal);
          row[1] = makeCell(0, 'n', styles.cellNormalRight, '#,##,##0');
          row[2] = makeCell(0, 'n', styles.cellNormalRight, '#,##,##0');
          setMergedSpan(row, merges, rIdx, 3, maxCols - 1, 0, 'n', styles.cellNormalRight, '#,##,##0');
          pushRow(row, 18.5);
        }

        pushSpacer(10);

        // =====================================================================
        // SECTION 5: RANKINGS / PRO COLLECTION DETAILS
        // =====================================================================
        const isProReport = sheetReport.collectionFilterCode === 'pro';
        const proLabels = getProPeriodLabels(sheetReport);
        const rankTitle = isProReport
          ? 'PRO COLLECTION DETAILS'
          : (sheetReport.collectionFilterCode === 'all' ? 'CATEGORY RANKINGS' : 'RANKINGS');
        const isAllFilter = sheetReport.collectionFilterCode === 'all';

        const rankTitleIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, rankTitle, styles.sectionHeader), 22);
        merges.push({ s: { r: rankTitleIdx, c: 0 }, e: { r: rankTitleIdx, c: maxCols - 1 } });

        const rankHeaderRow = Array.from({ length: maxCols }, () => ({}));
        const rankHdrIdx = rows.length;
        rankHeaderRow[0] = makeCell(isProReport ? 'SL NO' : 'RANK', 's', styles.tableHeader);
        rankHeaderRow[1] = makeCell(isAllFilter ? 'CATEGORY' : 'PRO NAME', 's', styles.tableHeaderLeft);
        rankHeaderRow[2] = makeCell(isProReport ? proLabels.current.toUpperCase() : 'COLLECTION AMOUNT', 's', styles.tableHeader);
        setMergedSpan(
          rankHeaderRow, merges, rankHdrIdx, 3, maxCols - 1,
          isProReport ? proLabels.previous.toUpperCase() : 'CONTRIBUTION %',
          's', styles.tableHeader
        );
        pushRow(rankHeaderRow, 22);

        const detailedRows = sheetReport.detailedReport?.rows || [];
        const sortedDetailedRows = isProReport ? detailedRows : [...detailedRows].sort((a, b) => (b.amount || 0) - (a.amount || 0));
        sortedDetailedRows.forEach((r, idx) => {
          const row = Array.from({ length: maxCols }, () => ({}));
          const rIdx = rows.length;
          const isShaded = idx % 2 === 1;
          const styleL = isShaded ? styles.cellShadedNormal : styles.cellNormal;
          const styleR = isShaded ? styles.cellShadedRight : styles.cellNormalRight;
          const styleC = isShaded ? styles.cellShadedCenter : styles.cellNormalCenter;

          row[0] = makeCell(r.rank, 'n', styleC, '#,##0');
          row[1] = makeCell(r.name, 's', styleL);
          row[2] = makeCell(isProReport ? (r.takafulAmount || 0) : (r.amount || 0), 'n', styleR, '#,##,##0');
          if (isProReport) {
            if (r.prevAmount === null || r.prevAmount === undefined) {
              setMergedSpan(row, merges, rIdx, 3, maxCols - 1, 'N/A', 's', styleC);
            } else {
              setMergedSpan(row, merges, rIdx, 3, maxCols - 1, r.prevAmount, 'n', styleR, '#,##,##0');
            }
          } else {
            setMergedSpan(row, merges, rIdx, 3, maxCols - 1, `${r.pct || 0}%`, 's', styleR);
          }
          pushRow(row, 18.5);
        });

        pushSpacer(10);

        // =====================================================================
        // SECTION 6 (Summary Sheet Only): MONTHLY BREAKDOWN SUMMARY
        // =====================================================================
        if (monthlySummaryItems && monthlySummaryItems.length > 0) {
          const mTitleIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, 'MONTHLY BREAKDOWN SUMMARY', styles.sectionHeader), 22);
          merges.push({ s: { r: mTitleIdx, c: 0 }, e: { r: mTitleIdx, c: maxCols - 1 } });

          const mHeaderRow = Array.from({ length: maxCols }, () => ({}));
          const mHdrIdx = rows.length;
          mHeaderRow[0] = makeCell('MONTH', 's', styles.tableHeaderLeft);
          mHeaderRow[1] = makeCell('COLLECTION', 's', styles.tableHeader);
          mHeaderRow[2] = makeCell('EXPENSE', 's', styles.tableHeader);
          mHeaderRow[3] = makeCell('NET BALANCE', 's', styles.tableHeader);
          setMergedSpan(mHeaderRow, merges, mHdrIdx, 4, maxCols - 1, 'NEW SPONSORS', 's', styles.tableHeader);
          pushRow(mHeaderRow, 22);

          let sumCol = 0;
          let sumExp = 0;
          let sumNet = 0;
          let sumSpn = 0;

          monthlySummaryItems.forEach((m, idx) => {
            const row = Array.from({ length: maxCols }, () => ({}));
            const rIdx = rows.length;
            const isShaded = idx % 2 === 1;
            const styleL = isShaded ? styles.cellShadedNormal : styles.cellNormal;
            const styleR = isShaded ? styles.cellShadedRight : styles.cellNormalRight;

            const mCol = m.report.collectionSummary?.total || 0;
            const mExp = m.report.totalExpense || 0;
            const mNet = m.report.netBalance || 0;
            const mSpn = m.report.sponsorsSummary?.total || 0;

            sumCol += mCol;
            sumExp += mExp;
            sumNet += mNet;
            sumSpn += mSpn;

            row[0] = makeCell(m.label, 's', styleL);
            row[1] = makeCell(mCol, 'n', styleR, '#,##,##0');
            row[2] = makeCell(mExp, 'n', styleR, '#,##,##0');
            row[3] = makeCell(mNet, 'n', styleR, '#,##,##0');
            setMergedSpan(row, merges, rIdx, 4, maxCols - 1, mSpn, 'n', styleR, '#,##0');
            pushRow(row, 18.5);
          });

          const mTotalRow = Array.from({ length: maxCols }, () => ({}));
          const mTotIdx = rows.length;
          mTotalRow[0] = makeCell('TOTAL', 's', styles.cellBoldNormal);
          mTotalRow[1] = makeCell(sumCol, 'n', styles.cellBoldRight, '#,##,##0');
          mTotalRow[2] = makeCell(sumExp, 'n', styles.cellBoldRight, '#,##,##0');
          mTotalRow[3] = makeCell(sumNet, 'n', styles.cellBoldRight, '#,##,##0');
          setMergedSpan(mTotalRow, merges, mTotIdx, 4, maxCols - 1, sumSpn, 'n', styles.cellBoldRight, '#,##0');
          pushRow(mTotalRow, 21);

          pushSpacer(10);
        }

        // =====================================================================
        // GRAND TOTAL FOOTER BANNER
        // =====================================================================
        const grandTotalVal = sheetReport.grandTotal || 0;
        const gtIdx = pushRow(makeMergedRow(maxCols, 0, maxCols - 1, `GRAND TOTAL : ${grandTotalVal.toLocaleString('en-IN')}`, styles.grandTotal), 28);
        merges.push({ s: { r: gtIdx, c: 0 }, e: { r: gtIdx, c: maxCols - 1 } });

        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws['!merges'] = merges;
        ws['!rows'] = rowHeights;

        // Auto-fit column widths so Excel never shows ### truncation on A4 Narrow portrait
        const mergedStarts = new Map();
        merges.forEach(m => {
          if (m.e.c > m.s.c) mergedStarts.set(`${m.s.r}:${m.s.c}`, m.e.c - m.s.c + 1);
        });
        const colWidths = Array.from({ length: maxCols }, () => 10);
        rows.forEach((row, rIdx) => {
          if (rIdx === 0 || rIdx === 1) return;
          row.forEach((cell, cIdx) => {
            if (!cell || cell.v === undefined || cell.v === null || String(cell.v).trim() === '') return;
            // Skip wide single-row banners when sizing individual columns
            if (mergedStarts.has(`${rIdx}:${cIdx}`) && mergedStarts.get(`${rIdx}:${cIdx}`) >= maxCols - 1) return;
            let text = '';
            if (cell.t === 'n') {
              text = Number(cell.v).toLocaleString('en-IN');
            } else {
              text = String(cell.v);
            }
            const span = mergedStarts.get(`${rIdx}:${cIdx}`) || 1;
            const effectiveLen = Math.ceil(text.length / span);
            if (effectiveLen > colWidths[cIdx]) {
              colWidths[cIdx] = effectiveLen;
            }
          });
        });
        ws['!cols'] = colWidths.map((w, idx) => {
          if (idx === 0) return { wch: Math.min(Math.max(w + 3, 22), 36) };
          return { wch: Math.min(Math.max(w + 3, 13), 24) };
        });

        // Narrow margins preset (Excel standard Narrow: 0.25" L/R, 0.75" T/B, 0.3" header/footer)
        ws['!margins'] = { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 };
        ws['!pageSetup'] = { orientation: 'portrait', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
        ws['!views'] = [{ showGridLines: true }];

        return ws;
      };

      // Resolve monthly sheets when exporting FY / Yearly / multi-month Custom range
      const rangeMonths = getMonthsForRange();
      let monthlySheetsData = [];
      if (rangeMonths.length > 0) {
        const fetched = await Promise.all(
          rangeMonths.map(async (mObj) => {
            try {
              const params = new URLSearchParams();
              params.append('periodType', 'month');
              params.append('month', mObj.month);
              params.append('year', String(mObj.year));
              if (selectedModule && selectedModule.code !== 'all') {
                params.append('module', selectedModule._id);
              }
              const res = await client.get(`/api/reports/generate?${params.toString()}`);
              if (res.data?.success && res.data.data) {
                const mReport = {
                  ...res.data.data,
                  allContributors: res.data.allContributors || []
                };
                const hasActivity =
                  (mReport.collectionSummary?.total || 0) > 0 ||
                  (mReport.sponsorsSummary?.total || 0) > 0 ||
                  (mReport.totalExpense || 0) > 0 ||
                  (mReport.allContributors?.length || 0) > 0 ||
                  (mReport.collectionDistribution?.distributions || []).some(d => (d.amount || 0) > 0);
                if (hasActivity) {
                  return { label: mObj.label, report: mReport };
                }
              }
            } catch (fetchErr) {
              console.warn(`Skipping monthly sheet ${mObj.label}:`, fetchErr);
            }
            return null;
          })
        );
        monthlySheetsData = fetched.filter(Boolean);
      }

      const workbook = XLSX.utils.book_new();
      const usedSheetNames = new Set();
      const printTitleNames = [];

      // Sheet 1: Total / Summary sheet (always first)
      const firstSheetName = sanitizeSheetName(
        monthlySheetsData.length > 0 ? 'TOTAL REPORT' : 'TAKAFUL REPORT',
        usedSheetNames
      );
      const summaryWs = buildReportWorksheet(report, monthlySheetsData.length > 0 ? monthlySheetsData : null);
      XLSX.utils.book_append_sheet(workbook, summaryWs, firstSheetName);
      printTitleNames.push({
        Name: '_xlnm.Print_Titles',
        Ref: `'${firstSheetName.replace(/'/g, "''")}'!$1:$2`,
        Sheet: 0
      });

      // Subsequent Sheets: All active months in the selected range
      monthlySheetsData.forEach((mItem, idx) => {
        const mSheetName = sanitizeSheetName(mItem.label, usedSheetNames);
        const mWs = buildReportWorksheet(mItem.report, null);
        XLSX.utils.book_append_sheet(workbook, mWs, mSheetName);
        printTitleNames.push({
          Name: '_xlnm.Print_Titles',
          Ref: `'${mSheetName.replace(/'/g, "''")}'!$1:$2`,
          Sheet: idx + 1
        });
      });

      if (!workbook.Workbook) workbook.Workbook = {};
      workbook.Workbook.Names = printTitleNames;

      const fileFilter = selectedModule ? (selectedModule.name || 'All').replace(/\s+/g, '_') : 'All';
      const safeSubtitle = (report.subtitle || 'Report').replace(/[^a-zA-Z0-9]/g, '_');
      const fileName = `Takaful_Report_${safeSubtitle}_${fileFilter}.xlsx`;

      // Export using binary array buffer and Blob for 100% reliable cross-browser file download
      let excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });

      // Inject real OOXML <sheetPr> + <pageSetup> (A4 portrait, fit-to-1-page-wide) on EVERY sheet
      if (XLSX.CFB) {
        try {
          const cfb = XLSX.CFB.read(new Uint8Array(excelBuffer), { type: 'array' });
          const decoder = new TextDecoder('utf-8');
          const encoder = new TextEncoder();
          let patchedAny = false;

          cfb.FullPaths.forEach((fullPath, idx) => {
            if (!/\/xl\/worksheets\/sheet\d+\.xml$/i.test(fullPath)) return;
            const entry = cfb.FileIndex[idx];
            if (!entry || !entry.content) return;

            let xml = decoder.decode(new Uint8Array(entry.content));
            if (!xml.includes('<pageSetUpPr')) {
              if (xml.includes('</sheetPr>')) {
                xml = xml.replace('</sheetPr>', '<pageSetUpPr fitToPage="1"/></sheetPr>');
              } else {
                xml = xml.replace('<dimension', '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension');
              }
            }
            const pageSetupTag = '<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>';
            if (/<pageSetup[^>]*\/>/.test(xml)) {
              xml = xml.replace(/<pageSetup[^>]*\/>/, pageSetupTag);
            } else if (/<pageMargins[^>]*\/>/.test(xml)) {
              xml = xml.replace(/(<pageMargins[^>]*\/>)/, `$1${pageSetupTag}`);
            } else {
              xml = xml.replace('</worksheet>', `${pageSetupTag}</worksheet>`);
            }
            const updatedBytes = encoder.encode(xml);
            entry.content = updatedBytes;
            entry.size = updatedBytes.length;
            patchedAny = true;
          });

          if (patchedAny) {
            excelBuffer = XLSX.CFB.write(cfb, { type: 'array', fileType: 'zip' });
          }
        } catch (patchErr) {
          console.warn('Could not patch Excel A4 page setup XML:', patchErr);
        }
      }

      const blob = new Blob([excelBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8'
      });
      const downloadUrl = URL.createObjectURL(blob);
      const downloadLink = document.createElement('a');
      downloadLink.href = downloadUrl;
      downloadLink.download = fileName;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      setTimeout(() => {
        document.body.removeChild(downloadLink);
        URL.revokeObjectURL(downloadUrl);
      }, 200);
    } catch (err) {
      console.error('Failed to export Excel:', err);
      alert(`Failed to generate Excel sheet: ${err?.message || 'Unknown error'}`);
    } finally {
      setExportingExcel(false);
    }
  };

  // Helper to load image as HTMLImageElement
  const loadImage = (src) => {
    return new Promise((resolve) => {
      const img = new Image();
      img.src = src;
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null); // Fallback gracefully if logo is missing
    });
  };

  // EXPORT TO PDF
  const handleExportPDF = async () => {
    if (!report) return;
    setExportingPDF(true);
    try {
      const [imgMarkaz, imgLogo2] = await Promise.all([
        loadImage(markazLogo),
        loadImage(logo2)
      ]);

      const doc = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4'
      });

      // Register Roboto font in jsPDF VFS
      doc.addFileToVFS('Roboto-Regular.ttf', ROBOTO_FONT_BASE64);
      doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
      doc.addFont('Roboto-Regular.ttf', 'Roboto', 'bold');
      doc.setFont('Roboto', 'normal');

      const pageWidth = doc.internal.pageSize.width; // 210
      const pageHeight = doc.internal.pageSize.height; // 297
      let currentY = 38; // Content starts below Y=32 divider (around 38mm)

      // Spacing checker helper to prevent widow/orphan rows and section splits
      const checkTableSpacing = (rowCount, hasTitle = true) => {
        const tableHeight = 8 + (rowCount * 6.5); // header (8) + rows
        const sectionHeight = tableHeight + (hasTitle ? (8 + 4) : 0);
        
        // If it fits entirely on current page
        if (currentY + sectionHeight <= pageHeight - 25) {
          return;
        }
        
        // If it can't fit on a single page anyway
        if (sectionHeight > (pageHeight - 25 - 38)) {
          const minHeight = (hasTitle ? (8 + 4) : 0) + 8 + (3 * 6.5);
          if (currentY + minHeight > pageHeight - 25) {
            doc.addPage();
            currentY = 38;
          }
        } else {
          // Move the whole section to next page
          doc.addPage();
          currentY = 38;
        }
      };

      // Table outer border drawing helper
      const drawTableOuterBorder = (table, startPage, startY, width = 190) => {
        const endPage = doc.internal.getCurrentPageInfo().pageNumber;
        const endY = table.finalY;
        const left = table.settings.margin.left;
        
        doc.setDrawColor(102, 102, 102); // #666
        doc.setLineWidth(0.6); // 2px equivalent border
        
        for (let p = startPage; p <= endPage; p++) {
          doc.setPage(p);
          let topY = (p === startPage) ? startY : 38;
          let bottomY = (p === endPage) ? endY : (pageHeight - 25);
          doc.rect(left, topY, width, bottomY - topY);
        }
      };

      // Helper to draw outer border for side-by-side tables
      const drawSideBySideOuterBorder = (startX, startY, width, height) => {
        doc.setDrawColor(102, 102, 102); // #666
        doc.setLineWidth(0.6); // 2px equivalent border
        doc.rect(startX, startY, width, height);
      };

      // Helper to render section title text
      const renderSectionHeader = (title, rowCount) => {
        checkTableSpacing(rowCount, true);
        doc.setFont('Roboto', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(13, 27, 42); // Dark Blue
        
        if (currentY > 38) {
          currentY += 8; // 8mm margin above title
        }
        
        doc.text(title, 10, currentY);
        currentY += 4; // 4mm below title (table startY)
      };

      // Shared table style rules (Print-first, dark gray borders, light gray headers)
      const tableOptions = {
        theme: 'grid',
        styles: { 
          fontSize: 10, 
          cellPadding: 2.1, // ~6px padding
          valign: 'middle', 
          lineColor: [102, 102, 102], // #666
          lineWidth: 0.25,
          textColor: [0, 0, 0],
          font: 'Roboto'
        },
        headStyles: { 
          fillColor: [243, 244, 246], // #F3F4F6
          textColor: [0, 0, 0], 
          fontStyle: 'bold', 
          halign: 'center',
          lineColor: [102, 102, 102], 
          lineWidth: 0.25,
          font: 'Roboto'
        },
        alternateRowStyles: {
          fillColor: [250, 250, 250] // #FAFAFA
        },
        margin: { left: 10, right: 10, top: 38, bottom: 25 },
        tableWidth: 190,
        didParseCell: function(data) {
          if (data.section === 'body') {
            const text = data.cell.text.join('').trim();
            if (text.startsWith('₹') || data.column.dataKey === 'amount' || data.column.dataKey === 'total') {
              data.cell.styles.fontStyle = 'bold';
              data.cell.styles.halign = 'right';
            }
          }
        }
      };

      const isProReport = report.collectionFilterCode === 'pro';

      if (isProReport) {
        // =========================================================================
        // PAGE 1: PRO COLLECTION DETAILS
        // =========================================================================
        const proLabels = getProPeriodLabels(report);
        renderSectionHeader('PRO COLLECTION DETAILS', 1);
        const p1StartY = currentY;
        const p1Headers = [['Sl No', 'PRO NAME', proLabels.current.toUpperCase(), proLabels.previous.toUpperCase()]];
        const p1Rows = report.detailedReport.rows.map(r => [
          String(r.rank),
          r.name,
          '₹' + r.takafulAmount.toLocaleString('en-IN'),
          r.prevAmount === null || r.prevAmount === undefined ? 'N/A' : '₹' + r.prevAmount.toLocaleString('en-IN')
        ]);

        doc.autoTable({
          ...tableOptions,
          head: p1Headers,
          body: p1Rows,
          startY: currentY,
          columnStyles: {
            0: { halign: 'center', cellWidth: 15 },
            1: { fontStyle: 'bold' },
            2: { halign: 'right', fontStyle: 'bold', cellWidth: 50 },
            3: { halign: 'right', fontStyle: 'bold', cellWidth: 40 }
          }
        });
        drawTableOuterBorder(doc.lastAutoTable, 1, p1StartY, 190);

        // =========================================================================
        // PAGE 2: PRO COLLECTION COMPARISON
        // =========================================================================
        doc.addPage();
        currentY = 38;
        renderSectionHeader('PRO COLLECTION COMPARISON WITH PREVIOUS PERIOD', 1);
        const p2StartY = currentY;
        const p2Headers = [[
          'Sl No', 
          'PRO NAME', 
          report.prevPeriodLabel ? report.prevPeriodLabel.toUpperCase() : 'PREV COLLECTION', 
          report.currentPeriodLabel ? report.currentPeriodLabel.toUpperCase() : 'CURRENT COLLECTION', 
          'DIFFERENCE', 
          'GROWTH %'
        ]];
        const p2Rows = report.detailedReport.rows.map(r => {
          const prevStr = r.prevAmount === null ? 'N/A' : '₹' + r.prevAmount.toLocaleString('en-IN');
          const changeStr = r.change === null ? (r.takafulAmount > 0 ? 'New' : 'N/A') : ((r.change >= 0 ? '+' : '') + '₹' + r.change.toLocaleString('en-IN'));
          const growthStr = r.growthPct === null ? (r.takafulAmount > 0 ? 'New' : 'N/A') : ((r.change >= 0 ? '▲ ' : '▼ ') + r.growthPct + '%');
          return [
            String(r.rank),
            r.name,
            prevStr,
            '₹' + r.takafulAmount.toLocaleString('en-IN'),
            changeStr,
            growthStr
          ];
        });

        doc.autoTable({
          ...tableOptions,
          head: p2Headers,
          body: p2Rows,
          startY: currentY,
          columnStyles: {
            0: { halign: 'center', cellWidth: 15 },
            1: { fontStyle: 'bold' },
            2: { halign: 'right', cellWidth: 35 },
            3: { halign: 'right', fontStyle: 'bold', cellWidth: 35 },
            4: { halign: 'right', fontStyle: 'bold', cellWidth: 35 },
            5: { halign: 'right', fontStyle: 'bold', cellWidth: 35 }
          },
          didParseCell: function(data) {
            if (data.section === 'body') {
              if (data.column.index === 4 || data.column.index === 5) {
                const text = data.cell.text.join('');
                if (text.startsWith('+') || text.includes('▲')) {
                  data.cell.styles.textColor = [16, 185, 129];
                } else if (text.startsWith('-') || text.includes('▼')) {
                  data.cell.styles.textColor = [239, 68, 68];
                }
              }
            }
          }
        });
        drawTableOuterBorder(doc.lastAutoTable, 2, p2StartY, 190);

        // =========================================================================
        // PAGE 3: DETAILS WITH EXPENSE
        // =========================================================================
        doc.addPage();
        currentY = 38;
        renderSectionHeader('PRO COLLECTION DETAILS', 1);
        const p3StartY = currentY;
        const p3Headers = [['Sl No', 'PRO NAME', 'TOTAL COLLECTION', 'EXPENSE', 'NET BALANCE']];
        const p3Rows = report.detailedReport.rows.map(r => [
          String(r.rank),
          r.name,
          '₹' + r.takafulAmount.toLocaleString('en-IN'),
          '₹' + r.expenseAmount.toLocaleString('en-IN'),
          '₹' + r.netBalance.toLocaleString('en-IN')
        ]);

        doc.autoTable({
          ...tableOptions,
          head: p3Headers,
          body: p3Rows,
          startY: currentY,
          columnStyles: {
            0: { halign: 'center', cellWidth: 15 },
            1: { fontStyle: 'bold' },
            2: { halign: 'right', fontStyle: 'bold', cellWidth: 42 },
            3: { halign: 'right', fontStyle: 'bold', textColor: [239, 68, 68], cellWidth: 42 },
            4: { halign: 'right', fontStyle: 'bold', textColor: [212, 175, 55], cellWidth: 42 }
          }
        });
        drawTableOuterBorder(doc.lastAutoTable, 3, p3StartY, 190);

        // =========================================================================
        // PAGE 4: COMPARISON WITH INCOME AND EXPENSE
        // =========================================================================
        doc.addPage();
        currentY = 38;
        renderSectionHeader('INCOME VS EXPENSE COMPARISON', 1);
        const p4StartY = currentY;
        const p4Headers = [['Sl No', 'PRO NAME', 'INCOME (TOTAL)', 'EXPENSE', 'NET BALANCE', 'EXPENSE RATIO']];
        const p4Rows = report.detailedReport.rows.map(r => [
          String(r.rank),
          r.name,
          '₹' + r.takafulAmount.toLocaleString('en-IN'),
          '₹' + r.expenseAmount.toLocaleString('en-IN'),
          '₹' + r.netBalance.toLocaleString('en-IN'),
          r.expenseRatio + '%'
        ]);

        doc.autoTable({
          ...tableOptions,
          head: p4Headers,
          body: p4Rows,
          startY: currentY,
          columnStyles: {
            0: { halign: 'center', cellWidth: 15 },
            1: { fontStyle: 'bold' },
            2: { halign: 'right', cellWidth: 35 },
            3: { halign: 'right', fontStyle: 'bold', textColor: [239, 68, 68], cellWidth: 35 },
            4: { halign: 'right', fontStyle: 'bold', textColor: [13, 27, 42], cellWidth: 35 },
            5: { halign: 'right', fontStyle: 'bold', cellWidth: 35 }
          }
        });
        drawTableOuterBorder(doc.lastAutoTable, 4, p4StartY, 190);
        currentY = doc.lastAutoTable.finalY;

        // Render Summary Block at bottom of Page 4
        if (currentY + 22 > pageHeight - 25) {
          doc.addPage();
          currentY = 38;
        } else {
          currentY += 8;
        }

        const summaryWidth = 190;
        const summaryHeight = 14;
        doc.setDrawColor(13, 27, 42); // Dark Blue border
        doc.setLineWidth(0.5);
        doc.setFillColor(250, 250, 250); // White-ish gray background
        doc.rect(10, currentY, summaryWidth, summaryHeight, 'FD');

        doc.setFont('Roboto', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(13, 27, 42);

        const incText = `Total Income: ₹${report.collectionSummary.total.toLocaleString('en-IN')}`;
        const expText = `Total Expense: ₹${(report.totalExpense || 0).toLocaleString('en-IN')}`;
        const balText = `Net Balance: ₹${(report.netBalance || 0).toLocaleString('en-IN')}`;
        const ratioPct = report.collectionSummary.total > 0 ? ((report.totalExpense || 0) / report.collectionSummary.total * 100).toFixed(1) : '0.0';
        const ratioText = `Expense Ratio: ${ratioPct}%`;

        doc.text(incText, 15, currentY + 9);
        doc.text(expText, 65, currentY + 9);
        doc.text(balText, 115, currentY + 9);
        doc.text(ratioText, 160, currentY + 9);

      } else {
        // =========================================================================
        // PAGE 1 - ROW 1: NEW SPONSORS ADDED & COLLECTION SUMMARY (2-column layout)
        // =========================================================================
        // Title layout spacing
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(13, 27, 42);
      doc.text('NEW SPONSORS ADDED', 10, currentY);
      doc.text('COLLECTION SUMMARY', 110, currentY);
      currentY += 4;

      const pageBeforeSec1 = doc.internal.getCurrentPageInfo().pageNumber;

      const sponsorsRows = [
        ['Premium Tier', String(report.sponsorsSummary.premium)],
        ['Smart Tier', String(report.sponsorsSummary.smart)],
        ['Standard Tier', String(report.sponsorsSummary.standard)],
        ['Total New Sponsors', String(report.sponsorsSummary.total)]
      ];

      const collectionRows = [
        ['Global Collection', '₹' + report.collectionSummary.global.toLocaleString('en-IN')],
        ['PRO Collection', '₹' + report.collectionSummary.pro.toLocaleString('en-IN')],
        ['Office Collection', '₹' + report.collectionSummary.office.toLocaleString('en-IN')],
        ['Total Collection', '₹' + report.collectionSummary.total.toLocaleString('en-IN')]
      ];

      // Left Table: New Sponsors
      doc.autoTable({
        ...tableOptions,
        body: sponsorsRows,
        startY: currentY,
        margin: { left: 10 },
        tableWidth: 90,
        columnStyles: {
          0: { fontStyle: 'normal' },
          1: { fontStyle: 'bold', halign: 'right', cellWidth: 25 }
        },
        rowPageBreak: 'avoid'
      });
      const leftY1 = doc.lastAutoTable.finalY;

      // Switch back to start page
      doc.setPage(pageBeforeSec1);

      // Right Table: Collection Summary
      doc.autoTable({
        ...tableOptions,
        body: collectionRows,
        startY: currentY,
        margin: { left: 110 },
        tableWidth: 90,
        columnStyles: {
          0: { fontStyle: 'normal' },
          1: { fontStyle: 'bold', halign: 'right', cellWidth: 35 }
        },
        rowPageBreak: 'avoid'
      });
      const rightY1 = doc.lastAutoTable.finalY;

      // Draw borders for Row 1
      const height1 = leftY1 - currentY;
      drawSideBySideOuterBorder(10, currentY, 90, height1);
      drawSideBySideOuterBorder(110, currentY, 90, height1);

      currentY = leftY1;

      // =========================================================================
      // PAGE 1 - ROW 2: RECRUITERS & PROJECT DISTRIBUTIONS (2-column layout)
      // =========================================================================
      const validRecruiters = (report.sponsorsByRecruiter || []).filter(s => s.count > 0);
      const recruitersRows = validRecruiters.length > 0 
        ? validRecruiters.map(s => [s.name, String(s.count)])
        : [['No sponsors added', '0']];
      
      const distRemaining = report.collectionDistribution?.remainingTakafulBalance || 0;
      const otherDists = (report.collectionDistribution?.distributions || []).filter(item => item.amount > 0);
      const allocRows = [
        ['Takaful', '₹' + distRemaining.toLocaleString('en-IN')],
        ...otherDists.map(item => [item.head, '₹' + item.amount.toLocaleString('en-IN')])
      ];

      // Pad arrays with empty cells to keep side-by-side box heights equal
      const maxRowsSection2 = Math.max(recruitersRows.length, allocRows.length);
      const paddedRecruiters = [...recruitersRows];
      while (paddedRecruiters.length < maxRowsSection2) {
        paddedRecruiters.push(['', '']);
      }
      const paddedAlloc = [...allocRows];
      while (paddedAlloc.length < maxRowsSection2) {
        paddedAlloc.push(['', '']);
      }

      // Check if Row 2 fits on Page 1.
      // Margin above (8), Title (4), Table margin (4), Header (8), rows (maxRowsSection2 * 6.5)
      const heightNeededRow2 = 24 + maxRowsSection2 * 6.5;
      if (currentY + heightNeededRow2 > pageHeight - 25) {
        doc.addPage();
        currentY = 38;
      } else {
        currentY += 8; // 8mm margin above title
      }

      doc.setFont('Roboto', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(13, 27, 42);
      doc.text('SPONSORS ADDED ', 10, currentY);
      doc.text('DISTRIBUTIONS', 110, currentY);
      currentY += 4;

      const pageBeforeSec2 = doc.internal.getCurrentPageInfo().pageNumber;

      // Left Table: Recruiters
      doc.autoTable({
        ...tableOptions,
        head: [['PRO / OFFICE', 'SPONSORS COUNT']],
        body: paddedRecruiters,
        startY: currentY,
        margin: { left: 10 },
        tableWidth: 90,
        columnStyles: {
          0: { fontStyle: 'normal' },
          1: { fontStyle: 'bold', halign: 'right', cellWidth: 25 }
        },
        rowPageBreak: 'avoid'
      });
      const leftY2 = doc.lastAutoTable.finalY;

      // Switch back to start page
      doc.setPage(pageBeforeSec2);

      // Right Table: Project Distributions
      doc.autoTable({
        ...tableOptions,
        head: [['HEAD', 'AMOUNT']],
        body: paddedAlloc,
        startY: currentY,
        margin: { left: 110 },
        tableWidth: 90,
        columnStyles: {
          0: { fontStyle: 'normal' },
          1: { fontStyle: 'bold', halign: 'right', cellWidth: 35 }
        },
        rowPageBreak: 'avoid'
      });
      const rightY2 = doc.lastAutoTable.finalY;

      // Draw borders for Row 2
      const height2 = leftY2 - currentY;
      drawSideBySideOuterBorder(10, currentY, 90, height2);
      drawSideBySideOuterBorder(110, currentY, 90, height2);

      // Force page break to Page 2
      doc.addPage();
      currentY = 38;

      // =========================================================================
      // PAGE 2: FINANCIAL SUMMARY (Expense & Balance)
      // =========================================================================
      renderSectionHeader('FINANCIAL SUMMARY', 1);
      const pageBeforeSummary = doc.internal.getCurrentPageInfo().pageNumber;
      const summaryStartY = currentY;

      const summaryRows = [[
        'Total Collection\n₹' + report.collectionSummary.total.toLocaleString('en-IN'),
        'Total Expense\n₹' + (report.totalExpense || 0).toLocaleString('en-IN'),
        'Net Balance\n₹' + (report.netBalance || 0).toLocaleString('en-IN')
      ]];

      doc.autoTable({
        ...tableOptions,
        body: summaryRows,
        startY: currentY,
        theme: 'grid',
        styles: { 
          fontSize: 10, 
          cellPadding: 3, 
          valign: 'middle', 
          lineColor: [102, 102, 102], // Gray internal borders
          lineWidth: 0.25,
          textColor: [0, 0, 0],
          font: 'Roboto',
          fillColor: [243, 244, 246], // Light gray background
          fontStyle: 'bold',
          halign: 'center'
        },
        columnStyles: {
          0: { cellWidth: 63.3 },
          1: { cellWidth: 63.3 },
          2: { cellWidth: 63.3 }
        }
      });
      // Draw dark blue outer border
      const endPageSummary = doc.internal.getCurrentPageInfo().pageNumber;
      const endYSummary = doc.lastAutoTable.finalY;
      const leftSummary = doc.lastAutoTable.settings.margin.left;
      doc.setDrawColor(13, 27, 42); // Dark Blue border
      doc.setLineWidth(0.6); // 2px equivalent border
      for (let p = pageBeforeSummary; p <= endPageSummary; p++) {
        doc.setPage(p);
        let topY = (p === pageBeforeSummary) ? summaryStartY : 38;
        let bottomY = (p === endPageSummary) ? endYSummary : (pageHeight - 25);
        doc.rect(leftSummary, topY, 190, bottomY - topY);
      }
      doc.setPage(endPageSummary);
      currentY = doc.lastAutoTable.finalY + 6; // Spacing below summary is 6mm

      // =========================================================================
      // PAGE 2: OTHER COLLECTIONS THROUGH PROs (Full width pivot)
      // =========================================================================
      const displayColName = (col) => {
        if (col.toLowerCase() === 'markaz') return 'MKZ';
        return col.toUpperCase();
      };

      const pivotHeaders = [['PRO NAME', ...report.additionalColumns.map(displayColName), 'TOTAL AMOUNT']];
      const validPivotRows = (report.additionalPivotRows || []).filter(r => {
        const total = report.additionalColumns.reduce((sum, col) => sum + (r[col] || 0), 0);
        return total > 0;
      });

      const pivotRows = validPivotRows.map(r => {
        const rowTotal = report.additionalColumns.reduce((sum, col) => sum + (r[col] || 0), 0);
        return [
          r.proName,
          ...report.additionalColumns.map(col => '₹' + (r[col] || 0).toLocaleString('en-IN')),
          '₹' + rowTotal.toLocaleString('en-IN')
        ];
      });

      const subtotalRowIdx = pivotRows.length;
      if (pivotRows.length > 0) {
        pivotRows.push([
          'Subtotal',
          ...report.additionalColumns.map(col => {
            const colSum = validPivotRows.reduce((sum, r) => sum + (r[col] || 0), 0);
            return '₹' + colSum.toLocaleString('en-IN');
          }),
          '₹' + report.additionalSubtotal.toLocaleString('en-IN')
        ]);
      }

      const pivotColumnStyles = {
        0: { fontStyle: 'bold' }
      };
      report.additionalColumns.forEach((col, idx) => {
        pivotColumnStyles[idx + 1] = { halign: 'right' };
      });
      pivotColumnStyles[report.additionalColumns.length + 1] = { halign: 'right', fontStyle: 'bold' };

      const pivotBody = pivotRows.length > 0 ? pivotRows : [['No direct collections', '₹0']];
      
      renderSectionHeader('OTHER COLLECTIONS THROUGH PROs', pivotBody.length);
      const pageBeforePivot = doc.internal.getCurrentPageInfo().pageNumber;
      const pivotStartY = currentY;

      doc.autoTable({
        ...tableOptions,
        head: pivotHeaders,
        body: pivotBody,
        startY: currentY,
        columnStyles: pivotColumnStyles,
        didParseCell: function(data) {
          if (pivotRows.length > 0 && data.row.index === subtotalRowIdx && data.section === 'body') {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [245, 245, 245];
          }
          // Default cell amount formatting logic
          if (data.section === 'body') {
            const text = data.cell.text.join('').trim();
            if (text.startsWith('₹') || data.column.dataKey === 'amount' || data.column.dataKey === 'total') {
              data.cell.styles.fontStyle = 'bold';
              data.cell.styles.halign = 'right';
            }
          }
        }
      });
      drawTableOuterBorder(doc.lastAutoTable, pageBeforePivot, pivotStartY, 190);
      currentY = doc.lastAutoTable.finalY;

      // =========================================================================
      // PAGE 2: PRO COLLECTION DETAIL (No STATUS column)
      // =========================================================================
      const proDetailRows = (report.allContributors && report.allContributors.length > 0)
        ? report.allContributors.map(c => [
            c.name,
            '₹' + (c.takafulAmount || 0).toLocaleString('en-IN'),
            '₹' + (c.additionalAmount || 0).toLocaleString('en-IN'),
            '₹' + (c.amount || 0).toLocaleString('en-IN')
          ])
        : [['No contributor detail available', '₹0', '₹0', '₹0']];

      renderSectionHeader('PRO COLLECTION DETAIL', proDetailRows.length);
      const pageBeforeDetail = doc.internal.getCurrentPageInfo().pageNumber;
      const detailStartY = currentY;

      doc.autoTable({
        ...tableOptions,
        head: [['PRO NAME', 'COLLECTION (TAKAFUL)', 'ADDITIONAL COLLECTION', 'TOTAL PERFORMANCE']],
        body: proDetailRows,
        startY: currentY,
        columnStyles: {
          0: { fontStyle: 'bold' },
          1: { cellWidth: 45 },
          2: { cellWidth: 45 },
          3: { cellWidth: 45 }
        }
      });
      drawTableOuterBorder(doc.lastAutoTable, pageBeforeDetail, detailStartY, 190);
      currentY = doc.lastAutoTable.finalY;

      // =========================================================================
      // PAGE 2: RANKINGS (No STATUS column)
      // =========================================================================
      const rankTitle = report.collectionFilterCode === 'all' ? 'CATEGORY RANKINGS' : 'RANKINGS';
      const isAllFilter = report.collectionFilterCode === 'all';
      const detailedHeaders = isAllFilter
        ? [['RANK', 'CATEGORY', 'COLLECTION AMOUNT', 'CONTRIBUTION %']]
        : [['RANK', 'PRO NAME', 'COLLECTION AMOUNT', 'CONTRIBUTION %']];

      const sortedDetailedRows = [...report.detailedReport.rows].sort((a, b) => b.amount - a.amount);
      const detailedRows = sortedDetailedRows.map(r => {
        return [String(r.rank), r.name, '₹' + r.amount.toLocaleString('en-IN'), `${r.pct}%`];
      });

      renderSectionHeader(rankTitle, detailedRows.length);
      const pageBeforeRankings = doc.internal.getCurrentPageInfo().pageNumber;
      const rankingsStartY = currentY;

      doc.autoTable({
        ...tableOptions,
        head: detailedHeaders,
        body: detailedRows,
        startY: currentY,
        columnStyles: {
          0: { halign: 'center', cellWidth: 20 },
          1: { fontStyle: 'bold' },
          2: { halign: 'right', fontStyle: 'bold', cellWidth: 50 },
          3: { halign: 'right', cellWidth: 35 }
        }
      });
      drawTableOuterBorder(doc.lastAutoTable, pageBeforeRankings, rankingsStartY, 190);
      currentY = doc.lastAutoTable.finalY;

      // =========================================================================
      // GRAND TOTAL FOOTER BLOCK
      // =========================================================================
      // Check space for Grand Total
      if (currentY + 18 > pageHeight - 25) {
        doc.addPage();
        currentY = 38;
      } else {
        currentY += 6; // Spacing between sections is 6mm
      }

      const totalText = `GRAND TOTAL : ₹${report.grandTotal.toLocaleString('en-IN')}`;
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(16);
      const textWidth = doc.getTextWidth(totalText);
      const boxWidth = textWidth + 20; // compact padding
      const boxHeight = 12;
      const boxX = 105 - (boxWidth / 2);

      doc.setDrawColor(13, 27, 42); // Dark Blue border
      doc.setLineWidth(0.6); // ~2px border
      doc.setFillColor(255, 253, 230); // Light Yellow #FFFDE6
      doc.rect(boxX, currentY, boxWidth, boxHeight, 'FD'); // Filled and stroked

      doc.setTextColor(13, 27, 42); // Dark Blue text
      doc.text(totalText, 105, currentY + 8.5, { align: 'center' }); // Centered text
      } // isProReport else end

      // =========================================================================
      // POST-PROCESSING: Dynamic Headers, Footers, and Page Numbers
      // =========================================================================
      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        
        // 1. Dark Blue Header Strip
        doc.setFillColor(13, 27, 42); // Dark Blue
        doc.rect(10, 10, 190, 18, 'F');
        
        // Draw Logos in both corners inside header strip
        if (imgMarkaz) {
          doc.addImage(imgMarkaz, 'PNG', 12, 12, 14, 14);
        }
        if (imgLogo2) {
          doc.addImage(imgLogo2, 'PNG', 184, 12, 14, 14);
        }
        
        // 2. Centered Gold Title
        doc.setFont('Roboto', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(245, 197, 24); // Gold #F5C518
        doc.text(report.title || 'TAKAFUL FINANCIAL YEAR REPORT', 105, 17, { align: 'center' });
        
        // 3. Centered Small Gray Subtitle
        doc.setFont('Roboto', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(220, 220, 220); // Light Gray
        doc.text(report.subtitle || 'FY 2026-27', 105, 23, { align: 'center' });
        
        // 4. Horizontal Divider Line
        doc.setDrawColor(102, 102, 102); // Dark Gray #666
        doc.setLineWidth(0.4);
        doc.line(10, 32, 200, 32);
        
        // 5. Footer Details
        doc.setFont('Roboto', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(80, 80, 80);
        
        // Left: Verified By
        doc.text('Verified By ___________________', 10, 287);
        
        // Center: Generated On: Date & Time
        const genTime = new Date(report.generatedAt || new Date()).toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        });
        doc.text(`Generated On: ${genTime}`, 105, 287, { align: 'center' });
        
        // Right: Page: X of N
        doc.text(`Page: ${i} of ${pageCount}`, 200, 287, { align: 'right' });
      }

      const fileFilter = selectedModule ? selectedModule.name.replace(/\s+/g, '_') : 'All';
      doc.save(`Takaful_Report_${report.subtitle.replace(/[^a-zA-Z0-9]/g, '_')}_${fileFilter}.pdf`);
    } catch (err) {
      console.error(err);
      alert('Failed to generate PDF');
    } finally {
      setExportingPDF(false);
    }
  };

  // TRIGGER BROWSER PRINT
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="p-6 space-y-6">
      {/* Print Page Styles Override */}
      <style dangerouslySetInnerHTML={{ __html: `
        @page {
          size: A4 portrait;
          margin: 19.1mm 6.4mm;
        }
        @media print {
          body {
            background: white !important;
            color: black !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          aside, header, nav, .no-print, button, select, input, label, .debug-panel {
            display: none !important;
          }
          main {
            padding: 0 !important;
            margin: 0 !important;
            background: white !important;
          }
          .print-container {
            width: 197.2mm !important;
            min-height: 258.8mm !important;
            page-break-after: always !important;
            page-break-inside: avoid !important;
            border: none !important;
            box-shadow: none !important;
            background: white !important;
            color: black !important;
            padding: 0 !important;
            margin: 0 auto !important;
            box-sizing: border-box !important;
          }
          .page-break {
            page-break-before: always !important;
            break-before: page !important;
          }
          /* Clean borders and typography for white paper print out */
          .print-container * {
            color: black !important;
            border-color: #444 !important;
          }
          .print-container text, .print-container span, .print-container div, .print-container td {
            color: black !important;
          }
          .print-container th {
            background-color: #f3f4f6 !important;
            color: black !important;
            border-bottom: 2px solid #222 !important;
          }
          .print-container table, .print-container th, .print-container td {
            border: 1px solid #444 !important;
          }
          .print-container .print-grand-total {
            border: 2px solid #f5c518 !important;
            background-color: #0d1b2a !important;
            padding: 6px 20px !important;
          }
          .print-container .print-grand-total * {
            color: white !important;
          }
          .print-container .print-grand-total .text-gold {
            color: #f5c518 !important;
          }
          .report-scroll-container {
            overflow: visible !important;
            max-height: none !important;
            height: auto !important;
          }
        }
      `}} />

      {/* Title */}
      <div className="no-print">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-3xl font-bold text-white">
            Reports <span className="gold-gradient-text">Generator Hub</span>
          </h1>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full border border-gold/30 bg-gold/10 text-gold">
            <span className="w-1.5 h-1.5 rounded-full bg-gold" />
            Report Builder
          </span>
        </div>
        <p className="text-gray-400 text-sm mt-1">
          Compile, preview, print, or export multi-period financial & sponsor recruiting statements.
        </p>
      </div>

      {/* Filters Setup Card */}
      <div className="glass-card rounded-2xl p-6 space-y-6 no-print">
        <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-white/5 pb-4 gap-4">
          <h2 className="text-md font-bold text-white flex items-center">
            <Sliders className="w-5 h-5 text-gold mr-2.5" />
            Report Criteria Setup
          </h2>
          {/* Period Type Buttons */}
          <div className="flex flex-wrap bg-[#0a0f1d] border border-white/10 rounded-xl p-1 shrink-0 gap-1">
            {[
              { id: 'month', label: 'Monthly' },
              { id: 'year', label: 'Yearly' },
              { id: 'fy', label: 'Financial Year' },
              { id: 'custom', label: 'Custom Range' }
            ].map(p => (
              <button
                key={p.id}
                onClick={() => setPeriodType(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  periodType === p.id ? 'bg-gold text-dark-bg font-extrabold shadow-sm' : 'text-gray-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Period Inputs & Category selection */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* 1. Category/Collection Filter */}
          <div className="flex flex-col">
            <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-gold" />
              Collection Filter
            </label>
            <select
              value={selectedModule?._id || 'all'}
              onChange={e => {
                const mod = modules.find(m => m._id === e.target.value);
                if (mod) setSelectedModule(mod);
              }}
              className="w-full bg-[#0a0f1d] border border-white/10 hover:border-gold/30 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-gold/50 transition-colors cursor-pointer"
            >
              {modules.map(mod => (
                <option key={mod._id} value={mod._id} style={{ color: mod.color }}>
                  {mod.name}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Contextual Period Selectors */}
          {periodType === 'month' && (
            <>
              <div className="flex flex-col">
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-gold" />
                  Select Month
                </label>
                <select
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value)}
                  className="w-full bg-[#0a0f1d] border border-white/10 hover:border-gold/30 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-gold/50 transition-colors cursor-pointer"
                >
                  {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="flex flex-col">
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-gold" />
                  Select Year
                </label>
                <input
                  type="number"
                  value={selectedYear}
                  onChange={e => setSelectedYear(Number(e.target.value))}
                  min="2000" max="2100"
                  className="w-full bg-[#0a0f1d] border border-white/10 hover:border-gold/30 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-gold/50 transition-colors"
                />
              </div>
            </>
          )}

          {periodType === 'year' && (
            <div className="flex flex-col col-span-2">
              <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 text-gold" />
                Select Year
              </label>
              <input
                type="number"
                value={selectedYear}
                onChange={e => setSelectedYear(Number(e.target.value))}
                min="2000" max="2100"
                className="w-full bg-[#0a0f1d] border border-white/10 hover:border-gold/30 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-gold/50 transition-colors"
              />
            </div>
          )}

          {periodType === 'fy' && (
            <div className="flex flex-col col-span-2">
              <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-gold" />
                Select Financial Year
              </label>
              <select
                value={selectedFYId}
                onChange={e => setSelectedFYId(e.target.value)}
                className="w-full bg-[#0a0f1d] border border-white/10 hover:border-gold/30 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-gold/50 transition-colors cursor-pointer"
              >
                {financialYears.filter(fy => fy._id !== 'all').map(fy => (
                  <option key={fy._id} value={fy._id}>
                    {fy.label} {fy.isArchived ? '(Archived)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {periodType === 'custom' && (
            <>
              <div className="flex flex-col">
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-gold" />
                  From Date
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={e => setFromDate(e.target.value)}
                  className="w-full bg-[#0a0f1d] border border-white/10 hover:border-gold/30 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-gold/50 transition-colors"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-gold" />
                  To Date
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={e => setToDate(e.target.value)}
                  className="w-full bg-[#0a0f1d] border border-white/10 hover:border-gold/30 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-gold/50 transition-colors"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Content Premise */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white/[0.01] border border-white/5 rounded-2xl no-print">
          <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-gold" />
          <p className="text-xs text-gray-500 mt-4 font-bold uppercase tracking-widest">Building Document...</p>
        </div>
      ) : !report ? (
        <div className="p-16 text-center text-gray-500 bg-white/[0.01] border border-white/5 rounded-2xl italic text-sm no-print">
          Please complete your date range filter selection above to compile reports.
        </div>
      ) : (
        <div className="space-y-6 animate-fadeIn">
          {/* Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white/5 border border-white/10 p-4 rounded-2xl no-print">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-gold animate-spin" style={{ animationDuration: '4s' }} />
              <span className="text-xs text-gray-300 font-bold uppercase tracking-wider">Report Compiled successfully</span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                onClick={handlePrint}
                className="flex items-center space-x-2 px-4 py-2 bg-slate-900 border border-white/10 text-gray-200 hover:text-white rounded-xl text-xs font-bold transition-all cursor-pointer hover:border-white/20"
              >
                <Printer className="w-4 h-4 text-gold" />
                <span>Print Report</span>
              </button>
              <button
                onClick={handleExportExcel}
                disabled={exportingExcel}
                className="flex items-center space-x-2 px-4 py-2 bg-slate-900 border border-white/10 text-emerald-400 hover:text-emerald-300 rounded-xl text-xs font-bold transition-all cursor-pointer hover:border-emerald-500/20 disabled:opacity-60"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>{exportingExcel ? 'Exporting...' : 'Export Excel'}</span>
              </button>
              <button
                onClick={handleExportPDF}
                disabled={exportingPDF}
                className="flex items-center space-x-2 px-4 py-2 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-bold rounded-xl text-xs transition-all cursor-pointer hover:shadow-lg shadow-gold/10"
              >
                <FileText className="w-4 h-4" />
                <span>Export PDF</span>
              </button>
            </div>
          </div>

          {/* totalPages definition helper */}
          {(() => {
            const isProReport = report.collectionFilterCode === 'pro';
            const totalPages = isProReport ? 4 : 3;

            if (isProReport) {
              const proLabels = getProPeriodLabels(report);
              return (
                <div className="flex flex-col items-center gap-8 w-full">
                  {/* PAGE 1: PRO COLLECTION DETAILS */}
                  <div className="print-container w-full max-w-[800px] bg-gradient-to-b from-[#0a1128] to-[#040814] border border-white/10 shadow-2xl p-8 sm:p-12 rounded-2xl text-white space-y-6 flex flex-col justify-between">
                    <div>
                      {/* Header Section */}
                      <div className="border-b border-white/10 pb-4 mb-6 flex items-center justify-between gap-4">
                        <img src={markazLogo} alt="Markaz Logo" className="w-12 h-12 object-contain shrink-0" />
                        <div className="text-center flex-1">
                          <h2 className="text-lg sm:text-xl font-extrabold tracking-wider text-gold uppercase">PRO COLLECTION DETAILS</h2>
                          <h3 className="text-xs font-bold text-gray-300 mt-1 uppercase">{report.subtitle}</h3>
                        </div>
                        <img src={logo2} alt="Logo 2" className="w-12 h-12 object-contain shrink-0" />
                      </div>

                      {/* Content Table */}
                      <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                        <table className="w-full text-[12.5px] border-collapse border border-[#444] text-left">
                          <thead className="bg-[#e5e7eb] text-[#0a151e] uppercase text-[12.5px] font-bold">
                            <tr className="border-b-2 border-[#222]">
                              <th className="p-[7px_8px] border border-[#444] text-center w-14">Sl No</th>
                              <th className="p-[7px_8px] border border-[#444] text-left">PRO Name</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[130px]">{proLabels.current}</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[130px]">{proLabels.previous}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {report.detailedReport.rows.map((row) => (
                              <tr key={row.rank} className="border-b border-[#444] hover:bg-white/[0.02] align-middle">
                                <td className="p-[7px_8px] border border-[#444] text-center text-gray-400">{row.rank}</td>
                                <td className="p-[7px_8px] border border-[#444] text-white font-semibold">{row.name}</td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-white font-bold">₹{row.takafulAmount.toLocaleString('en-IN')}</td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-gray-300 font-semibold">{row.prevAmount === null || row.prevAmount === undefined ? 'N/A' : '₹' + row.prevAmount.toLocaleString('en-IN')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Page Footer */}
                    <div className="border-t border-white/5 pt-5 mt-6 flex justify-between items-end gap-4">
                      <div className="text-left">
                        <span className="text-[8px] text-gray-500 font-semibold uppercase block">Verified by</span>
                        <span className="text-xs font-bold text-white block mt-1.5">_________________________</span>
                        <span className="text-[8px] text-gray-400 block mt-0.5"></span>
                      </div>
                      <div className="text-right text-[8px] text-gray-500 font-medium">
                       
                      </div>
                    </div>
                  </div>

                  {/* PAGE 2: PRO COLLECTION DETAILS COMPARISON */}
                  <div className="print-container w-full max-w-[800px] bg-gradient-to-b from-[#0a1128] to-[#040814] border border-white/10 shadow-2xl p-8 sm:p-12 rounded-2xl text-white space-y-6 flex flex-col justify-between page-break">
                    <div>
                      {/* Header Section */}
                      <div className="border-b border-white/10 pb-4 mb-6 flex items-center justify-between gap-4">
                        <img src={markazLogo} alt="Markaz Logo" className="w-12 h-12 object-contain shrink-0" />
                        <div className="text-center flex-1">
                          <h2 className="text-lg sm:text-xl font-extrabold tracking-wider text-gold uppercase">PRO COLLECTION COMPARISON</h2>
                          <h3 className="text-xs font-bold text-gray-300 mt-1 uppercase">{report.subtitle} (VS PREVIOUS)</h3>
                        </div>
                        <img src={logo2} alt="Logo 2" className="w-12 h-12 object-contain shrink-0" />
                      </div>

                      {/* Content Table */}
                      <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                        <table className="w-full text-[12.5px] border-collapse border border-[#444] text-left">
                          <thead className="bg-[#e5e7eb] text-[#0a151e] uppercase text-[12.5px] font-bold">
                            <tr className="border-b-2 border-[#222]">
                              <th className="p-[7px_8px] border border-[#444] text-center w-12">Rank</th>
                              <th className="p-[7px_8px] border border-[#444] text-left">PRO Name</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[100px]">{report.prevPeriodLabel || 'Prev Collection'}</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[100px]">{report.currentPeriodLabel || 'Current Collection'}</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[90px]">Difference</th>
                              <th className="p-[7px_8px] border border-[#444] text-right w-24">Growth %</th>
                            </tr>
                          </thead>
                          <tbody>
                            {report.detailedReport.rows.map((row) => (
                              <tr key={row.rank} className="border-b border-[#444] hover:bg-white/[0.02] align-middle">
                                <td className="p-[7px_8px] border border-[#444] text-center text-gray-400">{row.rank}</td>
                                <td className="p-[7px_8px] border border-[#444] text-white font-semibold">
                                  {row.name}
                                </td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-gray-300 font-semibold">
                                  {row.prevAmount === null ? 'N/A' : '₹' + row.prevAmount.toLocaleString('en-IN')}
                                </td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-white font-bold">₹{row.takafulAmount.toLocaleString('en-IN')}</td>
                                <td className={`p-[7px_8px] border border-[#444] text-right font-bold ${row.change === null ? 'text-emerald-400' : (row.change >= 0 ? 'text-emerald-400' : 'text-rose-400')}`}>
                                  {row.change === null ? (row.takafulAmount > 0 ? 'New' : 'N/A') : ((row.change >= 0 ? '+' : '') + '₹' + row.change.toLocaleString('en-IN'))}
                                </td>
                                <td className={`p-[7px_8px] border border-[#444] text-right font-bold ${row.growthPct === null ? 'text-emerald-400' : (row.change >= 0 ? 'text-emerald-400' : 'text-rose-400')}`}>
                                  {row.growthPct === null ? (row.takafulAmount > 0 ? 'New' : 'N/A') : ((row.change >= 0 ? '▲' : '▼') + ' ' + row.growthPct + '%')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Page Footer */}
                    <div className="border-t border-white/5 pt-5 mt-6 flex justify-between items-end gap-4">
                      <div className="text-left">
                        <span className="text-[8px] text-gray-500 font-semibold uppercase block">Verified by</span>
                        <span className="text-xs font-bold text-white block mt-1.5">_________________________</span>
                        <span className="text-[8px] text-gray-400 block mt-0.5"></span>
                      </div>
                      <div className="text-right text-[8px] text-gray-500 font-medium">
                        
                      </div>
                    </div>
                  </div>

                  {/* PAGE 3: DETAILS WITH EXPENSE */}
                  <div className="print-container w-full max-w-[800px] bg-gradient-to-b from-[#0a1128] to-[#040814] border border-white/10 shadow-2xl p-8 sm:p-12 rounded-2xl text-white space-y-6 flex flex-col justify-between page-break">
                    <div>
                      {/* Header Section */}
                      <div className="border-b border-white/10 pb-4 mb-6 flex items-center justify-between gap-4">
                        <img src={markazLogo} alt="Markaz Logo" className="w-12 h-12 object-contain shrink-0" />
                        <div className="text-center flex-1">
                          <h2 className="text-lg sm:text-xl font-extrabold tracking-wider text-gold uppercase">PRO COLLECTION WITH EXPENSE</h2>
                          <h3 className="text-xs font-bold text-gray-300 mt-1 uppercase">{report.subtitle}</h3>
                        </div>
                        <img src={logo2} alt="Logo 2" className="w-12 h-12 object-contain shrink-0" />
                      </div>

                      {/* Content Table */}
                      <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                        <table className="w-full text-[12.5px] border-collapse border border-[#444] text-left">
                          <thead className="bg-[#e5e7eb] text-[#0a151e] uppercase text-[12.5px] font-bold">
                            <tr className="border-b-2 border-[#222]">
                              <th className="p-[7px_8px] border border-[#444] text-center w-12">Rank</th>
                              <th className="p-[7px_8px] border border-[#444] text-left">PRO Name</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[120px]">Total Collection</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[120px]">Expense</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[120px]">Net Balance</th>
                            </tr>
                          </thead>
                          <tbody>
                            {report.detailedReport.rows.map((row) => (
                              <tr key={row.rank} className="border-b border-[#444] hover:bg-white/[0.02] align-middle">
                                <td className="p-[7px_8px] border border-[#444] text-center text-gray-400">{row.rank}</td>
                                <td className="p-[7px_8px] border border-[#444] text-white font-semibold">
                                  {row.name}
                                </td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-white font-bold">₹{row.takafulAmount.toLocaleString('en-IN')}</td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-rose-400 font-bold">₹{row.expenseAmount.toLocaleString('en-IN')}</td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-gold font-bold">₹{row.netBalance.toLocaleString('en-IN')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Page Footer */}
                    <div className="border-t border-white/5 pt-5 mt-6 flex justify-between items-end gap-4">
                      <div className="text-left">
                        <span className="text-[8px] text-gray-500 font-semibold uppercase block">Verified by</span>
                        <span className="text-xs font-bold text-white block mt-1.5">_________________________</span>
                        <span className="text-[8px] text-gray-400 block mt-0.5"></span>
                      </div>
                      <div className="text-right text-[8px] text-gray-500 font-medium">
                       
                      </div>
                    </div>
                  </div>

                  {/* PAGE 4: COMPARISON WITH INCOME AND EXPENSE */}
                  <div className="print-container w-full max-w-[800px] bg-gradient-to-b from-[#0a1128] to-[#040814] border border-white/10 shadow-2xl p-8 sm:p-12 rounded-2xl text-white space-y-6 flex flex-col justify-between page-break">
                    <div>
                      {/* Header Section */}
                      <div className="border-b border-white/10 pb-4 mb-6 flex items-center justify-between gap-4">
                        <img src={markazLogo} alt="Markaz Logo" className="w-12 h-12 object-contain shrink-0" />
                        <div className="text-center flex-1">
                          <h2 className="text-lg sm:text-xl font-extrabold tracking-wider text-gold uppercase">INCOME VS EXPENSE COMPARISON</h2>
                          <h3 className="text-xs font-bold text-gray-300 mt-1 uppercase">{report.subtitle}</h3>
                        </div>
                        <img src={logo2} alt="Logo 2" className="w-12 h-12 object-contain shrink-0" />
                      </div>

                      {/* Content Table */}
                      <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                        <table className="w-full text-[12.5px] border-collapse border border-[#444] text-left">
                          <thead className="bg-[#e5e7eb] text-[#0a151e] uppercase text-[12.5px] font-bold">
                            <tr className="border-b-2 border-[#222]">
                              <th className="p-[7px_8px] border border-[#444] text-center w-12">Rank</th>
                              <th className="p-[7px_8px] border border-[#444] text-left">PRO Name</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[100px]">Income (Total)</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[100px]">Expense</th>
                              <th className="p-[7px_8px] border border-[#444] text-right min-w-[100px]">Net Balance</th>
                              <th className="p-[7px_8px] border border-[#444] text-right w-24">Expense Ratio</th>
                            </tr>
                          </thead>
                          <tbody>
                            {report.detailedReport.rows.map((row) => (
                              <tr key={row.rank} className="border-b border-[#444] hover:bg-white/[0.02] align-middle">
                                <td className="p-[7px_8px] border border-[#444] text-center text-gray-400">{row.rank}</td>
                                <td className="p-[7px_8px] border border-[#444] text-white font-semibold">
                                  {row.name}
                                </td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-white font-bold">₹{row.takafulAmount.toLocaleString('en-IN')}</td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-rose-400 font-bold">₹{row.expenseAmount.toLocaleString('en-IN')}</td>
                                <td className="p-[7px_8px] border border-[#444] text-right text-gold font-bold">₹{row.netBalance.toLocaleString('en-IN')}</td>
                                <td className="p-[7px_8px] border border-[#444] text-right font-bold text-gray-300">
                                  {row.expenseRatio}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      
                      {/* Overall Summary Row */}
                      <div className="border border-dashed border-white/20 p-4 rounded-xl mt-6 flex justify-around text-center gap-4 bg-white/[0.01]">
                        <div>
                          <span className="text-[9px] text-gray-400 uppercase tracking-widest font-bold block">Total Income</span>
                          <span className="text-sm font-extrabold text-white mt-1 block">₹{report.collectionSummary.total.toLocaleString('en-IN')}</span>
                        </div>
                        <div className="h-6 w-[1px] bg-white/10" />
                        <div>
                          <span className="text-[9px] text-gray-400 uppercase tracking-widest font-bold block">Total Expense</span>
                          <span className="text-sm font-extrabold text-rose-400 mt-1 block">₹{(report.totalExpense || 0).toLocaleString('en-IN')}</span>
                        </div>
                        <div className="h-6 w-[1px] bg-white/10" />
                        <div>
                          <span className="text-[9px] text-gray-400 uppercase tracking-widest font-bold block">Net Balance</span>
                          <span className="text-sm font-extrabold text-gold mt-1 block">₹{(report.netBalance || 0).toLocaleString('en-IN')}</span>
                        </div>
                        <div className="h-6 w-[1px] bg-white/10" />
                        <div>
                          <span className="text-[9px] text-gray-400 uppercase tracking-widest font-bold block">Expense Ratio</span>
                          <span className="text-sm font-extrabold text-gray-300 mt-1 block">
                            {report.collectionSummary.total > 0 ? ((report.totalExpense || 0) / report.collectionSummary.total * 100).toFixed(1) : '0.0'}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Page Footer */}
                    <div className="border-t border-white/5 pt-5 mt-6 flex justify-between items-end gap-4">
                      <div className="text-left">
                        <span className="text-[8px] text-gray-500 font-semibold uppercase block">Verified by</span>
                        <span className="text-xs font-bold text-white block mt-1.5">_________________________</span>
                        <span className="text-[8px] text-gray-400 block mt-0.5"></span>
                      </div>
                      <div className="text-right text-[8px] text-gray-500 font-medium">
                       
                      </div>
                    </div>
                  </div>
                </div>
              );
            } else {
              return (
                <div className="flex flex-col items-center gap-8 w-full">
                  {/* PAGE 1: Management Summary Report */}
                  <div className="print-container w-full max-w-[800px] bg-gradient-to-b from-[#0a1128] to-[#040814] border border-white/10 shadow-2xl p-8 sm:p-12 rounded-2xl text-white space-y-6 flex flex-col justify-between">
                    <div>
                      {/* Header Section */}
                      <div className="border-b border-white/10 pb-4 mb-6 flex items-center justify-between gap-4">
                        <img src={markazLogo} alt="Markaz Logo" className="w-12 h-12 object-contain shrink-0" />
                        <div className="text-center flex-1">
                          <h2 className="text-lg sm:text-xl font-extrabold tracking-wider text-gold uppercase">{report.title}</h2>
                          <h3 className="text-xs font-bold text-gray-300 mt-1 uppercase">{report.subtitle}</h3>
                        </div>
                        <img src={logo2} alt="Logo 2" className="w-12 h-12 object-contain shrink-0" />
                      </div>

                      {/* Grid layout for Sections 1 to 4 */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Left Column: Sponsors */}
                        <div className="space-y-6">
                          {/* Section 1: New Sponsors Added */}
                          <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                            <h4 className="text-[14px] font-bold uppercase text-gold mb-[8px] print:text-[#0a0f1d]">NEW SPONSORS ADDED</h4>
                            <div className="grid grid-cols-2 gap-2 text-[13.5px]">
                              <div className="text-gray-400">Premium :</div>
                              <div className="font-semibold text-right text-white min-w-[100px] whitespace-nowrap">{report.sponsorsSummary.premium}</div>
                              <div className="text-gray-400">Smart :</div>
                              <div className="font-semibold text-right text-white min-w-[100px] whitespace-nowrap">{report.sponsorsSummary.smart}</div>
                              <div className="text-gray-400">Standard :</div>
                              <div className="font-semibold text-right text-white min-w-[100px] whitespace-nowrap">{report.sponsorsSummary.standard}</div>
                              <div className="border-t border-white/10 pt-1 text-gold font-bold">Total Sponsors :</div>
                              <div className="border-t border-white/10 pt-1 font-bold text-right text-gold min-w-[100px] whitespace-nowrap">{report.sponsorsSummary.total}</div>
                            </div>
                          </div>

                          {/* Section 2: Sponsors Added by Recruiter */}
                          <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                            <h4 className="text-[14px] font-bold uppercase text-gold mb-[8px] print:text-[#0a0f1d]">SPONSORS ADDED </h4>
                            <div className="overflow-x-auto report-scroll-container">
                              <table className="w-full text-[12.5px] border-collapse border border-[#444] text-left">
                                <thead className="bg-[#e5e7eb] text-[#0a151e] uppercase text-[12.5px] font-bold">
                                  <tr className="border-b-2 border-[#222]">
                                    <th className="p-[7px_8px] border border-[#444] text-center">Pro/Office</th>
                                    <th className="p-[7px_8px] border border-[#444] text-center min-w-[60px] whitespace-nowrap">Count</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {report.sponsorsByRecruiter && report.sponsorsByRecruiter.filter(s => s.count > 0).length > 0 ? (
                                    report.sponsorsByRecruiter.filter(s => s.count > 0).map((s, idx) => (
                                      <tr key={idx} className="border-b border-[#444] hover:bg-white/[0.02] align-middle">
                                        <td className="p-[7px_8px] border border-[#444] text-gray-300 font-medium">{s.name}</td>
                                        <td className="p-[7px_8px] border border-[#444] text-right text-white font-bold min-w-[60px] whitespace-nowrap">{s.count}</td>
                                      </tr>
                                    ))
                                  ) : (
                                    <tr className="border-b border-[#444]">
                                      <td className="p-[7px_8px] border border-[#444] text-gray-500 italic">No Sponsors Added</td>
                                      <td className="p-[7px_8px] border border-[#444] text-right font-bold text-white min-w-[60px] whitespace-nowrap">0</td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>

                        {/* Right Column: Collections */}
                        <div className="space-y-6">
                          {/* Section 3: Collection Summary */}
                          <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                            <h4 className="text-[14px] font-bold uppercase text-gold mb-[8px] print:text-[#0a0f1d]">COLLECTION SUMMARY</h4>
                            <div className="grid grid-cols-2 gap-2 text-[13.5px]">
                              <div className="text-gray-400">Global Collection :</div>
                              <div className="font-semibold text-right text-white min-w-[100px] whitespace-nowrap">₹{report.collectionSummary.global.toLocaleString('en-IN')}</div>
                              <div className="text-gray-400">PRO Collection :</div>
                              <div className="font-semibold text-right text-white min-w-[100px] whitespace-nowrap">₹{report.collectionSummary.pro.toLocaleString('en-IN')}</div>
                              <div className="text-gray-400">Office Collection :</div>
                              <div className="font-semibold text-right text-white min-w-[100px] whitespace-nowrap">₹{report.collectionSummary.office.toLocaleString('en-IN')}</div>
                              <div className="border-t border-white/10 pt-1 text-gold font-bold">Total Collection :</div>
                              <div className="border-t border-white/10 pt-1 font-bold text-right text-gold min-w-[100px] whitespace-nowrap">₹{report.collectionSummary.total.toLocaleString('en-IN')}</div>
                            </div>
                          </div>

                          {/* Section 4: Allocated Project Distributions */}
                          <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02]">
                            <h4 className="text-[14px] font-bold uppercase text-gold mb-[8px] print:text-[#0a0f1d]"> DISTRIBUTIONS</h4>
                            {(() => {
                              const remaining = report.collectionDistribution?.remainingTakafulBalance || 0;
                              const otherDists = (report.collectionDistribution?.distributions || []).filter(item => item.amount > 0);
                              const distList = [
                                { head: 'Takaful', amount: remaining },
                                ...otherDists
                              ];

                              return (
                                <table className="w-full text-[12.5px] border-collapse border border-[#444] text-left">
                                  <thead className="bg-[#e5e7eb] text-[#0a151e] uppercase text-[12.5px] font-bold">
                                    <tr className="border-b-2 border-[#222]">
                                      <th className="p-[7px_8px] border border-[#444] text-center">Head</th>
                                      <th className="p-[7px_8px] border border-[#444] text-center min-w-[100px] whitespace-nowrap">Amount</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {distList.map((item, idx) => (
                                      <tr key={idx} className="border-b border-[#444] hover:bg-white/[0.02] align-middle">
                                        <td className="p-[7px_8px] border border-[#444] text-gray-300 font-medium">{item.head}</td>
                                        <td className="p-[7px_8px] border border-[#444] text-right text-white font-bold min-w-[100px] whitespace-nowrap">₹{item.amount.toLocaleString('en-IN')}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      {/* Financial Summary (Expense & Balance) */}
                      <div className="border border-white/10 rounded-xl py-3.5 px-6 bg-white/[0.02] mt-6 flex flex-wrap justify-around items-center text-center gap-4">
                        <div>
                          <span className="text-[11.5px] text-gray-400 font-bold uppercase block tracking-wider">Total Collection</span>
                          <span className="text-[15.5px] font-extrabold text-white mt-1 block">
                            ₹{report.collectionSummary.total.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="h-8 w-[1px] bg-white/10 hidden sm:block" />
                        <div>
                          <span className="text-[11.5px] text-gray-400 font-bold uppercase block tracking-wider">Total Expense</span>
                          <span className="text-[15.5px] font-extrabold text-rose-400 mt-1 block">
                            ₹{(report.totalExpense || 0).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="h-8 w-[1px] bg-white/10 hidden sm:block" />
                        <div>
                          <span className="text-[11.5px] text-gray-400 font-bold uppercase block tracking-wider">Net Balance</span>
                          <span className="text-[15.5px] font-extrabold text-gold mt-1 block">
                            ₹{(report.netBalance || 0).toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>

                      {/* Section 5: Detailed OTHER COLLECTIONS THROUGH PROs */}
                      {report.additionalPivotRows && report.additionalPivotRows.length > 0 && (
                        <div className="border border-white/10 rounded-xl py-[12px] px-[14px] bg-white/[0.02] mt-6">
                          <h4 className="text-[14px] font-bold uppercase text-gold mb-[8px] print:text-[#0a0f1d]">
                            OTHER COLLECTIONS THROUGH PROs
                          </h4>
                          <div className="overflow-x-auto report-scroll-container">
                            <table className="w-full text-[12.5px] border-collapse border border-[#444] text-left">
                              <thead className="bg-[#e5e7eb] text-[#0a151e] uppercase text-[12.5px] font-bold">
                                <tr className="border-b-2 border-[#222]">
                                  <th className="p-[7px_8px] border border-[#444] text-center">PRO Name</th>
                                  {report.additionalColumns.map(col => (
                                    <th key={col} className="p-[7px_8px] border border-[#444] text-center min-w-[80px] whitespace-nowrap">{col}</th>
                                  ))}
                                  <th className="p-[7px_8px] border border-[#444] text-center min-w-[100px] whitespace-nowrap">Total Amount</th>
                                </tr>
                              </thead>
                              <tbody>
                                {report.additionalPivotRows.slice(0, 6).map((r, idx) => {
                                  const rowTotal = report.additionalColumns.reduce((sum, col) => sum + (r[col] || 0), 0);
                                  return (
                                    <tr key={idx} className="border-b border-[#444] hover:bg-white/[0.01] align-middle">
                                      <td className="p-[7px_8px] border border-[#444] font-semibold text-white">{r.proName}</td>
                                      {report.additionalColumns.map(col => (
                                        <td key={col} className="p-[7px_8px] border border-[#444] text-right text-gray-300 min-w-[80px] whitespace-nowrap">
                                          ₹{(r[col] || 0).toLocaleString('en-IN')}
                                        </td>
                                      ))}
                                      <td className="p-[7px_8px] border border-[#444] text-right font-bold text-gold min-w-[100px] whitespace-nowrap">
                                        ₹{rowTotal.toLocaleString('en-IN')}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Section 6: Grand Total Highlight Box */}
                      <div className="print-grand-total border-2 border-[#f5c518] bg-[#0d1b2a] rounded-lg py-[6px] px-[20px] text-center mt-6 flex items-center justify-center gap-3">
                        <span className="text-[14px] sm:text-[16px] font-bold text-gold uppercase tracking-wider">
                          GRAND TOTAL :
                        </span>
                        <span className="text-[16px] sm:text-[20px] font-bold text-gold tracking-wide">
                          ₹{report.grandTotal.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>

                    {/* Page Footer */}
                    <div className="border-t border-white/5 pt-5 mt-6 flex justify-between items-end gap-4">
                      <div className="text-left">
                        <span className="text-[8px] text-gray-500 font-semibold uppercase block">Verified by</span>
                        <span className="text-xs font-bold text-white block mt-1.5">_________________________</span>
                        <span className="text-[8px] text-gray-400 block mt-0.5"></span>
                      </div>
                      <div className="text-right text-[8px] text-gray-500 font-medium">
                        
                      </div>
                    </div>
                  </div>

                  </div>
                );
              }
            })()}
        </div>
      )}
    </div>
  );
};

export default Reports;
