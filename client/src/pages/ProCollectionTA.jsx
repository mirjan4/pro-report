import React, { useState, useEffect, useMemo } from 'react';
import client from '../api/client';
import * as XLSXStyleModule from 'xlsx-js-style';
import XLSXStyleDefault from 'xlsx-js-style';
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import {
  Calculator,
  Plus,
  Trash2,
  Save,
  X,
  RotateCcw,
  Check,
  AlertCircle,
  Loader2,
  FileText,
  FileSpreadsheet,
  Download,
  Lock,
  Unlock
} from 'lucide-react';

// Resolve xlsx-js-style safely across Vite dev (ESM) and production (CJS/Rolldown)
const getXLSX = () => {
  if (typeof window !== 'undefined' && window.XLSX && window.XLSX.utils) return window.XLSX;
  for (const src of [XLSXStyleDefault, XLSXStyleModule]) {
    if (!src) continue;
    if (src.utils && src.write) return src;
    if (src.default && src.default.utils && src.default.write) return src.default;
  }
  return XLSXStyleDefault || XLSXStyleModule;
};

const sanitizeSheetName = (name, used = new Set()) => {
  const cleaned = String(name || 'Sheet')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet';
  let candidate = cleaned;
  let i = 1;
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${i++})`;
    candidate = cleaned.slice(0, 31 - tag.length) + tag;
  }
  used.add(candidate.toLowerCase());
  return candidate;
};

const safeFileSlug = (s) =>
  String(s || 'Report')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Report';

// Inject OOXML <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr> + <pageSetup paperSize="9" .../> (A4)
const patchA4PageSetup = (XLSX, excelBuffer, sheetOrientations) => {
  if (!XLSX.CFB) return excelBuffer;
  try {
    const cfb = XLSX.CFB.read(new Uint8Array(excelBuffer), { type: 'array' });
    const decoder = new TextDecoder('utf-8');
    const encoder = new TextEncoder();
    let changed = false;

    cfb.FullPaths.forEach((fullPath, idx) => {
      const m = fullPath.match(/\/xl\/worksheets\/sheet(\d+)\.xml$/i);
      if (!m) return;
      const sheetIdx = Number(m[1]) - 1;
      const orientation = sheetOrientations[sheetIdx] || 'portrait';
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
      const tag = `<pageSetup paperSize="9" orientation="${orientation}" fitToWidth="1" fitToHeight="0"/>`;
      if (/<pageSetup[^>]*\/>/.test(xml)) {
        xml = xml.replace(/<pageSetup[^>]*\/>/, tag);
      } else if (/<pageMargins[^>]*\/>/.test(xml)) {
        xml = xml.replace(/(<pageMargins[^>]*\/>)/, `$1${tag}`);
      } else {
        xml = xml.replace('</worksheet>', `${tag}</worksheet>`);
      }
      const bytes = encoder.encode(xml);
      entry.content = bytes;
      entry.size = bytes.length;
      changed = true;
    });

    return changed ? XLSX.CFB.write(cfb, { type: 'array', fileType: 'zip' }) : excelBuffer;
  } catch (err) {
    console.warn('Could not patch A4 page setup XML:', err);
    return excelBuffer;
  }
};

/**
 * Completely standalone PRO Collection & TA module.
 * Isolated from all existing modules — communicates exclusively with /api/pro-ta
 * and reads no shared business data from AppContext.
 */

const DEFAULT_PERIODS = [
  { key: 'p1', label: 'Period 1', shortLabel: 'P1', dateRange: '01–26 Dec 2026' },
  { key: 'p2', label: 'Period 2', shortLabel: 'P2', dateRange: '27 Dec 2026 – 26 Jan 2027' },
  { key: 'p3', label: 'Period 3', shortLabel: 'P3', dateRange: '27 Jan 2027 – 24 Feb 2027' },
  { key: 'p4', label: 'Period 4', shortLabel: 'P4', dateRange: '25 Feb 2027 – 26 Mar 2027' }
];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const parseNullable = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const numOrZero = (v) => (isNum(v) ? v : 0);

const mapTaRate = (vehicleAllowed) => {
  if (vehicleAllowed === 'Yes') return 0.5;
  if (vehicleAllowed === 'No') return 1.0;
  return null;
};

const sumEntries = (arr) => {
  if (!Array.isArray(arr)) return 0;
  return arr.reduce((s, v) => s + (isNum(v) ? v : 0), 0);
};

const fmtNum = (val, allowBlank = false) => {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return allowBlank ? '' : '0';
  }
  return val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
};

const fmtRate = (rate) => {
  if (rate === null || rate === undefined) return '';
  return `${Math.round(rate * 100)}%`;
};

const computeRow = (row) => {
  const basicSalary = numOrZero(parseNullable(row.basicSalary));
  const vehicleAllowed = row.vehicleAllowed === 'Yes' || row.vehicleAllowed === 'No' ? row.vehicleAllowed : '';
  const taRate = mapTaRate(vehicleAllowed);

  const cols = {
    p1: parseNullable(row.collections?.p1),
    p2: parseNullable(row.collections?.p2),
    p3: parseNullable(row.collections?.p3),
    p4: parseNullable(row.collections?.p4)
  };

  const basicOverrides = {
    p1: parseNullable(row.basicOverrides?.p1),
    p2: parseNullable(row.basicOverrides?.p2),
    p3: parseNullable(row.basicOverrides?.p3),
    p4: parseNullable(row.basicOverrides?.p4)
  };

  const taEntries = {
    p1: Array.isArray(row.taEntries?.p1) ? row.taEntries.p1.filter(isNum) : [],
    p2: Array.isArray(row.taEntries?.p2) ? row.taEntries.p2.filter(isNum) : [],
    p3: Array.isArray(row.taEntries?.p3) ? row.taEntries.p3.filter(isNum) : [],
    p4: Array.isArray(row.taEntries?.p4) ? row.taEntries.p4.filter(isNum) : []
  };

  // 3. Per-Period Tracker Logic ("TRACKER ." sheet logic)
  const trackerCollections = {
    p1: numOrZero(cols.p1),
    p2: numOrZero(cols.p2),
    p3: numOrZero(cols.p3),
    p4: numOrZero(cols.p4)
  };
  const trackerFourPeriodTotal =
    trackerCollections.p1 + trackerCollections.p2 + trackerCollections.p3 + trackerCollections.p4;

  const running = {
    p1: trackerCollections.p1 * 0.2,
    p2: trackerCollections.p2 * 0.2,
    p3: trackerCollections.p3 * 0.2,
    p4: trackerCollections.p4 * 0.2
  };

  const paid = {};
  for (const p of ['p1', 'p2', 'p3', 'p4']) {
    const basic = basicOverrides[p] !== null ? basicOverrides[p] : basicSalary;
    const ta = sumEntries(taEntries[p]);
    paid[p] = {
      basic,
      isBasicOverridden: basicOverrides[p] !== null,
      ta,
      total: basic + ta
    };
  }

  // Exact sheet formula: Running_P1 - Total_Paid_P1 - Total_Paid_P2 - Total_Paid_P3 - Total_Paid_P4
  const trackerBalance =
    running.p1 - paid.p1.total - paid.p2.total - paid.p3.total - paid.p4.total;
  const trackerMaxTaEligible = taRate === null ? null : trackerBalance * taRate;

  // 4. 4-Period Review Logic ("PRO Collection & TA" sheet logic)
  const numericCount = [cols.p1, cols.p2, cols.p3, cols.p4].filter(isNum).length;
  const reviewFourPeriodTotal =
    numericCount === 4 ? (cols.p1 + cols.p2 + cols.p3 + cols.p4) : null;
  const reviewAllocation20 = reviewFourPeriodTotal !== null ? reviewFourPeriodTotal * 0.2 : null;
  const totalFuelTa = paid.p1.ta + paid.p2.ta + paid.p3.ta + paid.p4.ta;
  const reviewBalance =
    reviewAllocation20 !== null ? (reviewAllocation20 - (basicSalary * 4) - totalFuelTa) : null;
  const reviewMaxTaEligible =
    reviewBalance === null || taRate === null ? null : reviewBalance * taRate;

  return {
    basicSalary,
    vehicleAllowed,
    cols,
    basicOverrides,
    taEntries,
    tracker: {
      collections: trackerCollections,
      fourPeriodTotal: trackerFourPeriodTotal,
      running,
      paid,
      balance: trackerBalance,
      taRate,
      maxTaEligible: trackerMaxTaEligible
    },
    review: {
      collections: cols,
      numericCount,
      fourPeriodTotal: reviewFourPeriodTotal,
      allocation20: reviewAllocation20,
      totalFuelTa,
      balance: reviewBalance,
      taRate,
      maxTaEligible: reviewMaxTaEligible
    }
  };
};

const sumNullable = (vals) => {
  const nums = vals.filter(isNum);
  return nums.length === 0 ? null : nums.reduce((s, v) => s + v, 0);
};

const toDraft = (doc) => ({
  _id: doc._id,
  proName: doc.proName || '',
  basicSalary: doc.basicSalary ?? 0,
  vehicleAllowed: doc.vehicleAllowed || '',
  cycleNumber: doc.cycleNumber || 1,
  taGiven: Boolean(doc.taGiven),
  taGivenAmount: doc.taGivenAmount ?? null,
  taGivenAt: doc.taGivenAt || null,
  collections: {
    p1: doc.collections?.p1 ?? '',
    p2: doc.collections?.p2 ?? '',
    p3: doc.collections?.p3 ?? '',
    p4: doc.collections?.p4 ?? ''
  },
  basicOverrides: {
    p1: doc.basicOverrides?.p1 ?? null,
    p2: doc.basicOverrides?.p2 ?? null,
    p3: doc.basicOverrides?.p3 ?? null,
    p4: doc.basicOverrides?.p4 ?? null
  },
  taEntries: {
    p1: Array.isArray(doc.taEntries?.p1) ? [...doc.taEntries.p1] : [],
    p2: Array.isArray(doc.taEntries?.p2) ? [...doc.taEntries.p2] : [],
    p3: Array.isArray(doc.taEntries?.p3) ? [...doc.taEntries.p3] : [],
    p4: Array.isArray(doc.taEntries?.p4) ? [...doc.taEntries.p4] : []
  },
  dirty: false
});

const ProCollectionTA = () => {
  const [activeTab, setActiveTab] = useState('tracker'); // 'tracker' | 'review'
  const [activeCycle, setActiveCycle] = useState(1);
  const [cycles, setCycles] = useState([{ cycleNumber: 1, label: 'Cycle 1', dateLabel: "Dec '26 – Mar '27", proCount: 0 }]);
  const [PERIODS, setPeriods] = useState(DEFAULT_PERIODS);
  const [lockedPeriods, setLockedPeriods] = useState({ p1: false, p2: false, p3: false, p4: false });
  const [togglingLockKey, setTogglingLockKey] = useState(null);
  const [startingCycle, setStartingCycle] = useState(false);
  const [deletingCycle, setDeletingCycle] = useState(false);
  const [togglingTaId, setTogglingTaId] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [savingAll, setSavingAll] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Add PRO form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPro, setNewPro] = useState({ proName: '', basicSalary: '', vehicleAllowed: '' });
  const [creating, setCreating] = useState(false);

  // Fuel/TA entries modal state
  const [taModal, setTaModal] = useState(null); // { rowId, periodKey }
  const [taInput, setTaInput] = useState('');

  // Individual PRO report modal state
  const [reportRowId, setReportRowId] = useState(null);

  // Focused single-period modal state (when clicking Period 1..4 cards)
  const [activePeriodKey, setActivePeriodKey] = useState(null); // 'p1' | 'p2' | 'p3' | 'p4' | null

  // Start Next 4 Periods review/edit modal state
  const [nextCycleModal, setNextCycleModal] = useState(null); // { nextNum, pros: [] }

  const activeCycleMeta = cycles.find((c) => c.cycleNumber === activeCycle);
  const cycleDateLabel = activeCycleMeta?.dateLabel || "Dec '26 – Mar '27";
  const cycleSubtitle = `Cycle ${activeCycle}: ${cycleDateLabel}`;
  const periodSub = PERIODS.map((p) => `${p.shortLabel}: ${p.dateRange}`).join(' | ');
  const hasAnyLockedPeriod = Boolean(
    lockedPeriods.p1 || lockedPeriods.p2 || lockedPeriods.p3 || lockedPeriods.p4
  );

  const showToast = (msg) => {
    setMessage(msg);
    setTimeout(() => setMessage(''), 2500);
  };

  const fetchRows = async (targetCycle = activeCycle) => {
    setLoading(true);
    setError('');
    try {
      const res = await client.get(`/api/pro-ta?cycle=${targetCycle}`);
      if (res.data?.success) {
        const d = res.data.data;
        setActiveCycle(d.activeCycle || targetCycle);
        if (Array.isArray(d.cycles) && d.cycles.length > 0) setCycles(d.cycles);
        if (Array.isArray(d.periods) && d.periods.length === 4) setPeriods(d.periods);
        if (d.lockedPeriods) {
          setLockedPeriods({
            p1: Boolean(d.lockedPeriods.p1),
            p2: Boolean(d.lockedPeriods.p2),
            p3: Boolean(d.lockedPeriods.p3),
            p4: Boolean(d.lockedPeriods.p4)
          });
        } else {
          setLockedPeriods({ p1: false, p2: false, p3: false, p4: false });
        }
        setRows((d.rows || []).map(toDraft));
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load PRO Collection & TA records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRows(1);
  }, []);

  const isActiveCycleEmpty = useMemo(() => {
    return rows.every((r) => {
      const hasCol = ['p1', 'p2', 'p3', 'p4'].some((k) => parseNullable(r.collections?.[k]) !== null);
      const hasOverride = ['p1', 'p2', 'p3', 'p4'].some((k) => parseNullable(r.basicOverrides?.[k]) !== null);
      const hasTa = ['p1', 'p2', 'p3', 'p4'].some((k) => Array.isArray(r.taEntries?.[k]) && r.taEntries[k].length > 0);
      return !hasCol && !hasOverride && !hasTa && !r.taGiven;
    });
  }, [rows]);

  const handleDeleteCycle = async () => {
    if (!isActiveCycleEmpty) {
      setError('Cannot delete this cycle because it has entered data.');
      return;
    }
    if (cycles.length <= 1) {
      setError('Cannot delete the only remaining cycle.');
      return;
    }
    if (!window.confirm(`Delete Cycle ${activeCycle} (${cycleDateLabel})? It has no entered data.`)) return;
    setDeletingCycle(true);
    setError('');
    try {
      const res = await client.delete(`/api/pro-ta/cycle/${activeCycle}`);
      if (res.data?.success) {
        const remaining = cycles.filter((c) => c.cycleNumber !== activeCycle);
        const fallbackCycle = remaining.length > 0 ? remaining[remaining.length - 1].cycleNumber : 1;
        await fetchRows(fallbackCycle);
        showToast(`Deleted Cycle ${activeCycle}`);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete cycle.');
    } finally {
      setDeletingCycle(false);
    }
  };

  const handleTogglePeriodLock = async (periodKey) => {
    const currentlyLocked = Boolean(lockedPeriods[periodKey]);
    const nextLocked = !currentlyLocked;
    const label = PERIODS.find((p) => p.key === periodKey)?.label || periodKey.toUpperCase();
    const confirmMsg = nextLocked
      ? `Lock ${label}? Once locked, collections, Basic Salary overrides, and Fuel/TA entries for ${label} cannot be changed until unlocked.`
      : `Unlock ${label} to allow editing again?`;
    if (!window.confirm(confirmMsg)) return;

    setTogglingLockKey(periodKey);
    setError('');
    try {
      const res = await client.put(`/api/pro-ta/cycle/${activeCycle}/lock`, {
        periodKey,
        locked: nextLocked
      });
      if (res.data?.success && res.data.data?.lockedPeriods) {
        setLockedPeriods(res.data.data.lockedPeriods);
        showToast(nextLocked ? `${label} locked` : `${label} unlocked`);
      }
    } catch (err) {
      setError(err.response?.data?.message || `Failed to ${nextLocked ? 'lock' : 'unlock'} ${label}.`);
    } finally {
      setTogglingLockKey(null);
    }
  };

  const handleSelectCycle = (cycleNum) => {
    if (cycleNum === activeCycle) return;
    if (dirtyCount > 0 && !window.confirm('You have unsaved changes in this cycle. Switch cycle anyway?')) return;
    fetchRows(cycleNum);
  };

  const handleStartNextCycle = () => {
    if (dirtyCount > 0 && !window.confirm('You have unsaved changes in this cycle. Continue to set up the next 4 periods anyway?')) return;
    const latestNum = cycles.length > 0 ? Math.max(...cycles.map((c) => c.cycleNumber)) : activeCycle;
    const nextNum = latestNum + 1;
    const seededPros = rows.map((r, idx) => ({
      tempId: `${r._id || idx}`,
      include: true,
      proName: r.proName || '',
      basicSalary: r.basicSalary ?? 0,
      vehicleAllowed: r.vehicleAllowed || ''
    }));
    setNextCycleModal({ nextNum, pros: seededPros });
  };

  const handleConfirmNextCycle = async (e) => {
    e.preventDefault();
    if (!nextCycleModal) return;
    const selectedPros = nextCycleModal.pros
      .filter((p) => p.include && String(p.proName || '').trim())
      .map((p) => ({
        proName: String(p.proName).trim(),
        basicSalary: numOrZero(parseNullable(p.basicSalary)),
        vehicleAllowed: p.vehicleAllowed === 'Yes' || p.vehicleAllowed === 'No' ? p.vehicleAllowed : ''
      }));

    if (nextCycleModal.pros.some((p) => p.include && !String(p.proName || '').trim())) {
      setError('PRO Name cannot be empty for any checked row.');
      return;
    }

    setStartingCycle(true);
    setError('');
    try {
      const res = await client.post('/api/pro-ta/next-cycle', {
        fromCycle: activeCycle,
        pros: selectedPros
      });
      if (res.data?.success) {
        const newCycleNum = res.data.data.cycleNumber;
        setNextCycleModal(null);
        await fetchRows(newCycleNum);
        showToast(`Started Cycle ${newCycleNum} (${res.data.data.dateLabel})`);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to start next 4 periods.');
    } finally {
      setStartingCycle(false);
    }
  };

  const handleToggleTaGiven = async (draft, calc) => {
    const nextGiven = !draft.taGiven;
    const amt = nextGiven ? calc.review.maxTaEligible : null;
    if (nextGiven && amt === null) {
      setError('Complete all 4 periods and set Vehicle Allowed before marking TA Given.');
      return;
    }
    setTogglingTaId(draft._id);
    setError('');
    try {
      const res = await client.put(`/api/pro-ta/${draft._id}`, {
        taGiven: nextGiven,
        taGivenAmount: amt,
        taGivenAt: nextGiven ? new Date().toISOString() : null
      });
      if (res.data?.success) {
        const updated = res.data.data;
        setRows((prev) =>
          prev.map((r) =>
            r._id === draft._id
              ? {
                  ...r,
                  taGiven: Boolean(updated.taGiven),
                  taGivenAmount: updated.taGivenAmount ?? null,
                  taGivenAt: updated.taGivenAt || null
                }
              : r
          )
        );
        showToast(nextGiven ? `Marked Maximum TA Given for ${draft.proName}` : `Unmarked TA Given for ${draft.proName}`);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update TA Given status.');
    } finally {
      setTogglingTaId(null);
    }
  };

  const computedRows = useMemo(
    () => rows.map((row) => ({ draft: row, calc: computeRow(row) })),
    [rows]
  );

  const totals = useMemo(() => {
    const sumAlways = (fn) => computedRows.reduce((s, r) => s + numOrZero(fn(r.calc)), 0);
    return {
      basicSalary: sumAlways((c) => c.basicSalary),
      tracker: {
        p1: sumAlways((c) => c.tracker.collections.p1),
        p2: sumAlways((c) => c.tracker.collections.p2),
        p3: sumAlways((c) => c.tracker.collections.p3),
        p4: sumAlways((c) => c.tracker.collections.p4),
        fourPeriodTotal: sumAlways((c) => c.tracker.fourPeriodTotal),
        runP1: sumAlways((c) => c.tracker.running.p1),
        runP2: sumAlways((c) => c.tracker.running.p2),
        runP3: sumAlways((c) => c.tracker.running.p3),
        runP4: sumAlways((c) => c.tracker.running.p4),
        paid: {
          p1: {
            basic: sumAlways((c) => c.tracker.paid.p1.basic),
            ta: sumAlways((c) => c.tracker.paid.p1.ta),
            total: sumAlways((c) => c.tracker.paid.p1.total)
          },
          p2: {
            basic: sumAlways((c) => c.tracker.paid.p2.basic),
            ta: sumAlways((c) => c.tracker.paid.p2.ta),
            total: sumAlways((c) => c.tracker.paid.p2.total)
          },
          p3: {
            basic: sumAlways((c) => c.tracker.paid.p3.basic),
            ta: sumAlways((c) => c.tracker.paid.p3.ta),
            total: sumAlways((c) => c.tracker.paid.p3.total)
          },
          p4: {
            basic: sumAlways((c) => c.tracker.paid.p4.basic),
            ta: sumAlways((c) => c.tracker.paid.p4.ta),
            total: sumAlways((c) => c.tracker.paid.p4.total)
          }
        },
        balance: sumAlways((c) => c.tracker.balance),
        maxTaEligible: sumNullable(computedRows.map((r) => r.calc.tracker.maxTaEligible))
      },
      review: {
        p1: sumNullable(computedRows.map((r) => r.calc.review.collections.p1)),
        p2: sumNullable(computedRows.map((r) => r.calc.review.collections.p2)),
        p3: sumNullable(computedRows.map((r) => r.calc.review.collections.p3)),
        p4: sumNullable(computedRows.map((r) => r.calc.review.collections.p4)),
        fourPeriodTotal: sumNullable(computedRows.map((r) => r.calc.review.fourPeriodTotal)),
        allocation20: sumNullable(computedRows.map((r) => r.calc.review.allocation20)),
        totalFuelTa: sumAlways((c) => c.review.totalFuelTa),
        balance: sumNullable(computedRows.map((r) => r.calc.review.balance)),
        maxTaEligible: sumNullable(computedRows.map((r) => r.calc.review.maxTaEligible)),
        taGivenCount: computedRows.filter((r) => r.draft.taGiven).length,
        taGivenAmount: sumNullable(
          computedRows
            .filter((r) => r.draft.taGiven)
            .map((r) => (isNum(r.draft.taGivenAmount) ? r.draft.taGivenAmount : r.calc.review.maxTaEligible))
        )
      }
    };
  }, [computedRows]);

  const dirtyCount = useMemo(() => rows.filter((r) => r.dirty).length, [rows]);

  const updateRowField = (rowId, updater) => {
    setRows((prev) =>
      prev.map((row) => (row._id === rowId ? { ...updater(row), dirty: true } : row))
    );
  };

  const buildSavePayload = (row) => ({
    proName: String(row.proName || '').trim(),
    basicSalary: numOrZero(parseNullable(row.basicSalary)),
    vehicleAllowed: row.vehicleAllowed === 'Yes' || row.vehicleAllowed === 'No' ? row.vehicleAllowed : '',
    collections: {
      p1: parseNullable(row.collections.p1),
      p2: parseNullable(row.collections.p2),
      p3: parseNullable(row.collections.p3),
      p4: parseNullable(row.collections.p4)
    },
    basicOverrides: {
      p1: parseNullable(row.basicOverrides.p1),
      p2: parseNullable(row.basicOverrides.p2),
      p3: parseNullable(row.basicOverrides.p3),
      p4: parseNullable(row.basicOverrides.p4)
    },
    taEntries: {
      p1: row.taEntries.p1,
      p2: row.taEntries.p2,
      p3: row.taEntries.p3,
      p4: row.taEntries.p4
    }
  });

  const handleSaveRow = async (row) => {
    if (!String(row.proName || '').trim()) {
      setError('PRO Name cannot be empty.');
      return;
    }
    setSavingId(row._id);
    setError('');
    try {
      const res = await client.put(`/api/pro-ta/${row._id}`, buildSavePayload(row));
      if (res.data?.success) {
        setRows((prev) =>
          prev.map((r) => (r._id === row._id ? toDraft(res.data.data) : r))
        );
        showToast(`Saved ${row.proName}`);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save record.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveAll = async () => {
    const dirtyRows = rows.filter((r) => r.dirty);
    if (dirtyRows.length === 0) return;
    setSavingAll(true);
    setError('');
    try {
      const updatedMap = {};
      await Promise.all(
        dirtyRows.map(async (row) => {
          const res = await client.put(`/api/pro-ta/${row._id}`, buildSavePayload(row));
          if (res.data?.success) updatedMap[row._id] = toDraft(res.data.data);
        })
      );
      setRows((prev) => prev.map((r) => updatedMap[r._id] || r));
      showToast(`Saved ${dirtyRows.length} row(s)`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save all changes.');
    } finally {
      setSavingAll(false);
    }
  };

  const handleAddPro = async (e) => {
    e.preventDefault();
    if (!newPro.proName.trim()) {
      setError('PRO Name is required.');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const res = await client.post('/api/pro-ta', {
        proName: newPro.proName.trim(),
        basicSalary: numOrZero(parseNullable(newPro.basicSalary)),
        vehicleAllowed: newPro.vehicleAllowed,
        cycleNumber: activeCycle
      });
      if (res.data?.success) {
        setRows((prev) => [...prev, toDraft(res.data.data)]);
        setNewPro({ proName: '', basicSalary: '', vehicleAllowed: '' });
        setShowAddForm(false);
        showToast(`Added ${res.data.data.proName}`);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to add PRO.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteRow = async (row) => {
    if (!window.confirm(`Delete "${row.proName}" from PRO Collection & TA?`)) return;
    setError('');
    try {
      const res = await client.delete(`/api/pro-ta/${row._id}`);
      if (res.data?.success) {
        setRows((prev) => prev.filter((r) => r._id !== row._id));
        showToast(`Deleted ${row.proName}`);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete record.');
    }
  };

  const activeTaRow = taModal ? rows.find((r) => r._id === taModal.rowId) : null;
  const activeTaPeriod = taModal ? PERIODS.find((p) => p.key === taModal.periodKey) : null;
  const activeTaEntries = activeTaRow && taModal ? (activeTaRow.taEntries[taModal.periodKey] || []) : [];

  const activeReportItem = reportRowId
    ? computedRows.find((r) => r.draft._id === reportRowId) || null
    : null;

  // =========================================================
  // EXCEL EXPORT HELPERS (A4 Narrow, zero ₹ symbol, cloned styles)
  // =========================================================
  const createExcelStyles = () => {
    const thin = { style: 'thin', color: { rgb: '94A3B8' } };
    const medNavy = { style: 'medium', color: { rgb: '0D1B2A' } };
    const slate = { style: 'thin', color: { rgb: '475569' } };
    const box = { top: thin, bottom: thin, left: thin, right: thin };
    return {
      title: {
        fill: { patternType: 'solid', fgColor: { rgb: '0D1B2A' } },
        font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: 'F5C518' } },
        alignment: { horizontal: 'center', vertical: 'center' }
      },
      subtitle: {
        fill: { patternType: 'solid', fgColor: { rgb: '0D1B2A' } },
        font: { name: 'Calibri', sz: 9.5, color: { rgb: 'E2E8F0' } },
        alignment: { horizontal: 'center', vertical: 'center' }
      },
      section: {
        fill: { patternType: 'solid', fgColor: { rgb: 'EEF2F7' } },
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0D1B2A' } },
        border: { top: slate, bottom: medNavy, left: slate, right: slate },
        alignment: { horizontal: 'left', vertical: 'center', indent: 1 }
      },
      th: {
        fill: { patternType: 'solid', fgColor: { rgb: 'E5E7EB' } },
        font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: '0D1B2A' } },
        border: { top: slate, bottom: medNavy, left: thin, right: thin },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
      },
      thL: {
        fill: { patternType: 'solid', fgColor: { rgb: 'E5E7EB' } },
        font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: '0D1B2A' } },
        border: { top: slate, bottom: medNavy, left: thin, right: thin },
        alignment: { horizontal: 'left', vertical: 'center', wrapText: true }
      },
      tdL: {
        fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
        font: { name: 'Calibri', sz: 9, color: { rgb: '111827' } },
        border: box,
        alignment: { horizontal: 'left', vertical: 'center' }
      },
      tdC: {
        fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
        font: { name: 'Calibri', sz: 9, color: { rgb: '111827' } },
        border: box,
        alignment: { horizontal: 'center', vertical: 'center' }
      },
      tdR: {
        fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
        font: { name: 'Calibri', sz: 9, color: { rgb: '111827' } },
        border: box,
        alignment: { horizontal: 'right', vertical: 'center' }
      },
      tdAltL: {
        fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
        font: { name: 'Calibri', sz: 9, color: { rgb: '111827' } },
        border: box,
        alignment: { horizontal: 'left', vertical: 'center' }
      },
      tdAltC: {
        fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
        font: { name: 'Calibri', sz: 9, color: { rgb: '111827' } },
        border: box,
        alignment: { horizontal: 'center', vertical: 'center' }
      },
      tdAltR: {
        fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
        font: { name: 'Calibri', sz: 9, color: { rgb: '111827' } },
        border: box,
        alignment: { horizontal: 'right', vertical: 'center' }
      },
      totL: {
        fill: { patternType: 'solid', fgColor: { rgb: 'FFF4C2' } },
        font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0D1B2A' } },
        border: { top: medNavy, bottom: medNavy, left: thin, right: thin },
        alignment: { horizontal: 'left', vertical: 'center' }
      },
      totC: {
        fill: { patternType: 'solid', fgColor: { rgb: 'FFF4C2' } },
        font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0D1B2A' } },
        border: { top: medNavy, bottom: medNavy, left: thin, right: thin },
        alignment: { horizontal: 'center', vertical: 'center' }
      },
      totR: {
        fill: { patternType: 'solid', fgColor: { rgb: 'FFF4C2' } },
        font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0D1B2A' } },
        border: { top: medNavy, bottom: medNavy, left: thin, right: thin },
        alignment: { horizontal: 'right', vertical: 'center' }
      },
      note: {
        font: { name: 'Calibri', sz: 8.5, italic: true, color: { rgb: '475569' } },
        alignment: { horizontal: 'left', vertical: 'center', wrapText: true }
      }
    };
  };

  const makeCell = (val, type = 's', style = null, z = null) => {
    const cell = { v: val, t: type };
    if (style) cell.s = JSON.parse(JSON.stringify(style));
    if (z) cell.z = z;
    return cell;
  };

  const makeNumOrBlank = (val, style, z = '#,##,##0') =>
    isNum(val) ? makeCell(val, 'n', style, z) : makeCell('', 's', style);

  const downloadWorkbook = (XLSX, wb, fileName, orientations) => {
    let buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    buf = patchA4PageSetup(XLSX, buf, orientations);
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  };

  const finalizeWs = (XLSX, aoa, merges, colWidths, rowHeights, orientation = 'portrait') => {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (merges?.length) ws['!merges'] = merges;
    if (colWidths?.length) ws['!cols'] = colWidths.map((wch) => ({ wch }));
    if (rowHeights?.length) ws['!rows'] = rowHeights.map((hpt) => ({ hpt }));
    ws['!margins'] = { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 };
    ws['!pageSetup'] = { orientation, paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
    ws['!views'] = [{ showGridLines: true }];
    return ws;
  };

  const buildIndividualSheet = (XLSX, styles, item) => {
    const { draft, calc } = item;
    const cols = 6;
    const aoa = [];
    const merges = [];
    const heights = [];
    const spanRow = (val, style, hpt = 20) => {
      const r = aoa.length;
      aoa.push(Array.from({ length: cols }, (_, c) => makeCell(c === 0 ? val : '', 's', style)));
      merges.push({ s: { r, c: 0 }, e: { r, c: cols - 1 } });
      heights.push(hpt);
    };

    spanRow(`PRO COLLECTION & TA — ${draft.proName}`, styles.title, 28);
    spanRow(`Individual 4-Period Report — ${cycleSubtitle}`, styles.subtitle, 18);
    aoa.push([]); heights.push(8);

    // Master PRO Info
    spanRow('MASTER PRO DETAILS', styles.section, 20);
    aoa.push([
      makeCell('PRO Name', 's', styles.thL),
      makeCell(draft.proName, 's', styles.tdL),
      makeCell('Basic Salary / Period', 's', styles.thL),
      makeNumOrBlank(calc.basicSalary, styles.tdR),
      makeCell('TA Rate', 's', styles.thL),
      makeCell(fmtRate(calc.tracker.taRate) || '—', 's', styles.tdC)
    ]);
    heights.push(20);
    aoa.push([]); heights.push(8);

    // Tracker Breakdown Table
    spanRow('PER-PERIOD TRACKER BREAKDOWN', styles.section, 20);
    aoa.push([
      makeCell('Period', 's', styles.thL),
      makeCell('Collection', 's', styles.th),
      makeCell('Running 20%', 's', styles.th),
      makeCell('Basic Paid', 's', styles.th),
      makeCell('Fuel / TA (Sum)', 's', styles.th),
      makeCell('Total Paid', 's', styles.th)
    ]);
    heights.push(22);

    PERIODS.forEach((p, idx) => {
      const alt = idx % 2 === 1;
      const paidP = calc.tracker.paid[p.key];
      const entries = draft.taEntries[p.key] || [];
      const taLabel = entries.length > 0 ? `${fmtNum(paidP.ta)} (${entries.join(' + ')})` : fmtNum(paidP.ta);
      aoa.push([
        makeCell(`${p.shortLabel}: ${p.dateRange}`, 's', alt ? styles.tdAltL : styles.tdL),
        makeNumOrBlank(calc.tracker.collections[p.key], alt ? styles.tdAltR : styles.tdR),
        makeNumOrBlank(calc.tracker.running[p.key], alt ? styles.tdAltR : styles.tdR),
        makeNumOrBlank(paidP.basic, alt ? styles.tdAltR : styles.tdR),
        entries.length > 1
          ? makeCell(taLabel, 's', alt ? styles.tdAltR : styles.tdR)
          : makeNumOrBlank(paidP.ta, alt ? styles.tdAltR : styles.tdR),
        makeNumOrBlank(paidP.total, alt ? styles.tdAltR : styles.tdR)
      ]);
      heights.push(19);
    });

    const sumBasic = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].basic, 0);
    const sumTa = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].ta, 0);
    const sumPaid = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].total, 0);
    const sumRun = PERIODS.reduce((s, p) => s + calc.tracker.running[p.key], 0);
    aoa.push([
      makeCell('TOTAL', 's', styles.totL),
      makeNumOrBlank(calc.tracker.fourPeriodTotal, styles.totR),
      makeNumOrBlank(sumRun, styles.totR),
      makeNumOrBlank(sumBasic, styles.totR),
      makeNumOrBlank(sumTa, styles.totR),
      makeNumOrBlank(sumPaid, styles.totR)
    ]);
    heights.push(21);

    aoa.push([
      makeCell('Tracker Balance', 's', styles.tdAltL),
      makeNumOrBlank(calc.tracker.balance, styles.tdAltR),
      makeCell('TA Rate', 's', styles.th),
      makeCell(fmtRate(calc.tracker.taRate), 's', styles.tdC),
      makeCell('Max TA Eligible', 's', styles.th),
      makeNumOrBlank(calc.tracker.maxTaEligible, styles.totR)
    ]);
    heights.push(20);
    aoa.push([]); heights.push(8);

    // 4-Period Review Summary
    spanRow('4-PERIOD REVIEW SUMMARY', styles.section, 20);
    const reviewPairs = [
      ['Entered Periods', `${calc.review.numericCount} / 4`, 's'],
      ['4-Period Total (only if all 4 entered)', calc.review.fourPeriodTotal, 'n'],
      ['20% Allocation', calc.review.allocation20, 'n'],
      ['Basic Salary x 4', calc.basicSalary * 4, 'n'],
      ['Total Fuel / TA (P1 + P2 + P3 + P4)', calc.review.totalFuelTa, 'n'],
      ['Balance After Salary & Fuel/TA', calc.review.balance, 'n'],
      ['TA Rate', fmtRate(calc.review.taRate), 's'],
      ['Maximum TA Eligible', calc.review.maxTaEligible, 'n'],
      ['Maximum TA Given', draft.taGiven ? `Yes (${fmtNum(isNum(draft.taGivenAmount) ? draft.taGivenAmount : calc.review.maxTaEligible, true)})` : 'No', 's']
    ];
    reviewPairs.forEach(([label, val, type], idx) => {
      const r = aoa.length;
      const isLast = idx === reviewPairs.length - 1;
      const lSt = isLast ? styles.totL : (idx % 2 === 1 ? styles.tdAltL : styles.tdL);
      const rSt = isLast ? styles.totR : (idx % 2 === 1 ? styles.tdAltR : styles.tdR);
      const row = Array.from({ length: cols }, (_, c) => {
        if (c === 0) return makeCell(label, 's', lSt);
        if (c < 4) return makeCell('', 's', lSt);
        if (c === 4) return type === 'n' ? makeNumOrBlank(val, rSt) : makeCell(val || '', 's', rSt);
        return makeCell('', 's', rSt);
      });
      aoa.push(row);
      merges.push({ s: { r, c: 0 }, e: { r, c: 3 } });
      merges.push({ s: { r, c: 4 }, e: { r, c: 5 } });
      heights.push(isLast ? 22 : 19);
    });

    return finalizeWs(XLSX, aoa, merges, [28, 16, 16, 16, 20, 16], heights, 'portrait');
  };

  const buildTrackerSheet = (XLSX, styles) => {
    const cols26 = 26;
    const aoa = [];
    const merges = [];
    const heights = [];

    const spanRow = (val, style, hpt) => {
      const r = aoa.length;
      aoa.push(Array.from({ length: cols26 }, (_, c) => makeCell(c === 0 ? val : '', 's', style)));
      merges.push({ s: { r, c: 0 }, e: { r, c: cols26 - 1 } });
      heights.push(hpt);
    };

    spanRow(`PRO COLLECTION & TA — TRACKER . (${cycleSubtitle})`, styles.title, 28);
    spanRow(periodSub, styles.subtitle, 18);
    aoa.push([]); heights.push(6);

    // Header Row 1 (grouped)
    const h1r = aoa.length;
    const h1 = Array.from({ length: cols26 }, () => makeCell('', 's', styles.th));
    h1[0] = makeCell('PRO Name', 's', styles.thL);
    h1[1] = makeCell('Basic Salary', 's', styles.th);
    h1[2] = makeCell('Collections', 's', styles.th);
    h1[6] = makeCell('4-Period Total', 's', styles.th);
    h1[7] = makeCell('Running 20% Allocation', 's', styles.th);
    h1[11] = makeCell('Paid P1', 's', styles.th);
    h1[14] = makeCell('Paid P2', 's', styles.th);
    h1[17] = makeCell('Paid P3', 's', styles.th);
    h1[20] = makeCell('Paid P4', 's', styles.th);
    h1[23] = makeCell('Balance After Salary & TA', 's', styles.th);
    h1[24] = makeCell('TA Rate', 's', styles.th);
    h1[25] = makeCell('Maximum TA Eligible', 's', styles.th);

    aoa.push(h1); heights.push(24);
    const h2 = Array.from({ length: cols26 }, () => makeCell('', 's', styles.th));
    ['P1', 'P2', 'P3', 'P4'].forEach((lbl, i) => { h2[2 + i] = makeCell(lbl, 's', styles.th); });
    ['P1 20%', 'P2 20%', 'P3 20%', 'P4 20%'].forEach((lbl, i) => { h2[7 + i] = makeCell(lbl, 's', styles.th); });
    for (let i = 0; i < 4; i++) {
      h2[11 + i * 3] = makeCell('Basic', 's', styles.th);
      h2[12 + i * 3] = makeCell('TA', 's', styles.th);
      h2[13 + i * 3] = makeCell('Total', 's', styles.th);
    }
    aoa.push(h2); heights.push(19);

    [0, 1, 6, 23, 24, 25].forEach((c) => merges.push({ s: { r: h1r, c }, e: { r: h1r + 1, c } }));
    merges.push({ s: { r: h1r, c: 2 }, e: { r: h1r, c: 5 } });
    merges.push({ s: { r: h1r, c: 7 }, e: { r: h1r, c: 10 } });
    for (let i = 0; i < 4; i++) {
      merges.push({ s: { r: h1r, c: 11 + i * 3 }, e: { r: h1r, c: 13 + i * 3 } });
    }

    computedRows.forEach(({ draft, calc }, idx) => {
      const alt = idx % 2 === 1;
      const l = alt ? styles.tdAltL : styles.tdL;
      const c = alt ? styles.tdAltC : styles.tdC;
      const r = alt ? styles.tdAltR : styles.tdR;
      const row = [
        makeCell(draft.proName, 's', l),
        makeNumOrBlank(calc.basicSalary, r),
        makeNumOrBlank(calc.tracker.collections.p1, r),
        makeNumOrBlank(calc.tracker.collections.p2, r),
        makeNumOrBlank(calc.tracker.collections.p3, r),
        makeNumOrBlank(calc.tracker.collections.p4, r),
        makeNumOrBlank(calc.tracker.fourPeriodTotal, r),
        makeNumOrBlank(calc.tracker.running.p1, r),
        makeNumOrBlank(calc.tracker.running.p2, r),
        makeNumOrBlank(calc.tracker.running.p3, r),
        makeNumOrBlank(calc.tracker.running.p4, r)
      ];
      PERIODS.forEach((p) => {
        row.push(
          makeNumOrBlank(calc.tracker.paid[p.key].basic, r),
          makeNumOrBlank(calc.tracker.paid[p.key].ta, r),
          makeNumOrBlank(calc.tracker.paid[p.key].total, r)
        );
      });
      row.push(
        makeNumOrBlank(calc.tracker.balance, r),
        makeCell(fmtRate(calc.tracker.taRate), 's', c),
        makeNumOrBlank(calc.tracker.maxTaEligible, r)
      );
      aoa.push(row); heights.push(18);
    });

    const totRow = [
      makeCell('TOTALS', 's', styles.totL),
      makeNumOrBlank(totals.basicSalary, styles.totR),
      makeNumOrBlank(totals.tracker.p1, styles.totR),
      makeNumOrBlank(totals.tracker.p2, styles.totR),
      makeNumOrBlank(totals.tracker.p3, styles.totR),
      makeNumOrBlank(totals.tracker.p4, styles.totR),
      makeNumOrBlank(totals.tracker.fourPeriodTotal, styles.totR),
      makeNumOrBlank(totals.tracker.runP1, styles.totR),
      makeNumOrBlank(totals.tracker.runP2, styles.totR),
      makeNumOrBlank(totals.tracker.runP3, styles.totR),
      makeNumOrBlank(totals.tracker.runP4, styles.totR)
    ];
    PERIODS.forEach((p) => {
      totRow.push(
        makeNumOrBlank(totals.tracker.paid[p.key].basic, styles.totR),
        makeNumOrBlank(totals.tracker.paid[p.key].ta, styles.totR),
        makeNumOrBlank(totals.tracker.paid[p.key].total, styles.totR)
      );
    });
    totRow.push(
      makeNumOrBlank(totals.tracker.balance, styles.totR),
      makeCell('', 's', styles.totC), // TA Rate total blank
      makeNumOrBlank(totals.tracker.maxTaEligible, styles.totR)
    );
    aoa.push(totRow); heights.push(21);

    const colWidths = [22, 12, 12, 12, 12, 12, 13, 11, 11, 11, 11, ...Array(12).fill(10), 14, 9, 14];
    return finalizeWs(XLSX, aoa, merges, colWidths, heights, 'landscape');
  };

  const buildReviewSheet = (XLSX, styles) => {
    const cols = 13;
    const aoa = [];
    const merges = [];
    const heights = [];

    const spanRow = (val, style, hpt) => {
      const r = aoa.length;
      aoa.push(Array.from({ length: cols }, (_, c) => makeCell(c === 0 ? val : '', 's', style)));
      merges.push({ s: { r, c: 0 }, e: { r, c: cols - 1 } });
      heights.push(hpt);
    };

    spanRow(`PRO COLLECTION & TA — 4-PERIOD REVIEW (${cycleSubtitle})`, styles.title, 28);
    spanRow(periodSub, styles.subtitle, 18);
    aoa.push([]); heights.push(6);

    aoa.push([
      makeCell('PRO Name', 's', styles.thL),
      makeCell('Basic Salary', 's', styles.th),
      makeCell(`${PERIODS[0].shortLabel}\n${PERIODS[0].dateRange}`, 's', styles.th),
      makeCell(`${PERIODS[1].shortLabel}\n${PERIODS[1].dateRange}`, 's', styles.th),
      makeCell(`${PERIODS[2].shortLabel}\n${PERIODS[2].dateRange}`, 's', styles.th),
      makeCell(`${PERIODS[3].shortLabel}\n${PERIODS[3].dateRange}`, 's', styles.th),
      makeCell('4-Period Total', 's', styles.th),
      makeCell('20% Allocation', 's', styles.th),
      makeCell('Total Fuel / TA', 's', styles.th),
      makeCell('Balance After Salary & Fuel/TA', 's', styles.th),
      makeCell('TA Rate', 's', styles.th),
      makeCell('Maximum TA Eligible', 's', styles.th),
      makeCell('TA Given', 's', styles.th)
    ]);
    heights.push(28);

    computedRows.forEach(({ draft, calc }, idx) => {
      const alt = idx % 2 === 1;
      const l = alt ? styles.tdAltL : styles.tdL;
      const c = alt ? styles.tdAltC : styles.tdC;
      const r = alt ? styles.tdAltR : styles.tdR;
      aoa.push([
        makeCell(draft.proName, 's', l),
        makeNumOrBlank(calc.basicSalary, r),
        makeNumOrBlank(calc.review.collections.p1, r),
        makeNumOrBlank(calc.review.collections.p2, r),
        makeNumOrBlank(calc.review.collections.p3, r),
        makeNumOrBlank(calc.review.collections.p4, r),
        makeNumOrBlank(calc.review.fourPeriodTotal, r),
        makeNumOrBlank(calc.review.allocation20, r),
        makeNumOrBlank(calc.review.totalFuelTa, r),
        makeNumOrBlank(calc.review.balance, r),
        makeCell(fmtRate(calc.review.taRate), 's', c),
        makeNumOrBlank(calc.review.maxTaEligible, r),
        makeCell(draft.taGiven ? 'Given' : 'No', 's', c)
      ]);
      heights.push(19);
    });

    aoa.push([
      makeCell('TOTALS', 's', styles.totL),
      makeNumOrBlank(totals.basicSalary, styles.totR),
      makeNumOrBlank(totals.review.p1, styles.totR),
      makeNumOrBlank(totals.review.p2, styles.totR),
      makeNumOrBlank(totals.review.p3, styles.totR),
      makeNumOrBlank(totals.review.p4, styles.totR),
      makeNumOrBlank(totals.review.fourPeriodTotal, styles.totR),
      makeNumOrBlank(totals.review.allocation20, styles.totR),
      makeNumOrBlank(totals.review.totalFuelTa, styles.totR),
      makeNumOrBlank(totals.review.balance, styles.totR),
      makeCell('', 's', styles.totC), // TA Rate total blank
      makeNumOrBlank(totals.review.maxTaEligible, styles.totR),
      makeCell(`${totals.review.taGivenCount}/${computedRows.length}`, 's', styles.totC)
    ]);
    heights.push(21);

    const colWidths = [24, 13, 14, 14, 14, 14, 14, 14, 14, 16, 10, 15, 10];
    return finalizeWs(XLSX, aoa, merges, colWidths, heights, 'landscape');
  };

  const handleExportAllExcel = () => {
    if (computedRows.length === 0) return;
    const XLSX = getXLSX();
    const styles = createExcelStyles();
    const wb = XLSX.utils.book_new();
    const used = new Set();
    const orientations = [];

    const s1 = sanitizeSheetName('TRACKER .', used);
    XLSX.utils.book_append_sheet(wb, buildTrackerSheet(XLSX, styles), s1);
    orientations.push('landscape');

    const s2 = sanitizeSheetName('PRO Collection & TA', used);
    XLSX.utils.book_append_sheet(wb, buildReviewSheet(XLSX, styles), s2);
    orientations.push('landscape');

    computedRows.forEach((item) => {
      const sName = sanitizeSheetName(item.draft.proName, used);
      XLSX.utils.book_append_sheet(wb, buildIndividualSheet(XLSX, styles, item), sName);
      orientations.push('portrait');
    });

    downloadWorkbook(XLSX, wb, `PRO_Collection_and_TA_Cycle_${activeCycle}.xlsx`, orientations);
    showToast('Exported Excel workbook');
  };

  const handleExportIndividualExcel = (item) => {
    if (!item) return;
    const XLSX = getXLSX();
    const styles = createExcelStyles();
    const wb = XLSX.utils.book_new();
    const used = new Set();
    const sName = sanitizeSheetName(item.draft.proName, used);
    XLSX.utils.book_append_sheet(wb, buildIndividualSheet(XLSX, styles, item), sName);
    downloadWorkbook(XLSX, wb, `PRO_TA_Cycle_${activeCycle}_${safeFileSlug(item.draft.proName)}.xlsx`, ['portrait']);
    showToast(`Exported Excel for ${item.draft.proName}`);
  };

  // =========================================================
  // PDF EXPORTS (A4 via jsPDF + jspdf-autotable)
  // =========================================================
  const handleExportAllPDF = () => {
    if (computedRows.length === 0) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

    // Standard corporate slate-navy palette
    const C = {
      banner: [30, 41, 59],      // #1E293B
      accent: [71, 85, 105],     // #475569
      headBg: [51, 65, 85],      // #334155
      headText: [255, 255, 255], // #FFFFFF
      subBg: [241, 245, 249],    // #F1F5F9
      zebra: [248, 250, 252],    // #F8FAFC
      border: [203, 213, 225],   // #CBD5E1
      text: [30, 41, 59],        // #1E293B
      muted: [100, 116, 139],    // #64748B
      footBg: [226, 232, 240],   // #E2E8F0
      footText: [15, 23, 42]     // #0F172A
    };

    const drawHeader = (title, subtitle) => {
      const w = doc.internal.pageSize.getWidth();
      doc.setFillColor(...C.banner);
      doc.rect(0, 0, w, 19, 'F');
      doc.setFillColor(...C.accent);
      doc.rect(0, 19, w, 0.8, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(13);
      doc.setFont(undefined, 'bold');
      doc.text(title, w / 2, 9, { align: 'center' });
      doc.setTextColor(203, 213, 225);
      doc.setFontSize(8);
      doc.setFont(undefined, 'normal');
      doc.text(subtitle, w / 2, 14.8, { align: 'center' });
    };

    const addFooters = () => {
      const pages = doc.internal.getNumberOfPages();
      const dateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i);
        const w = doc.internal.pageSize.getWidth();
        const h = doc.internal.pageSize.getHeight();
        doc.setDrawColor(...C.border);
        doc.setLineWidth(0.2);
        doc.line(6, h - 8, w - 6, h - 8);
        doc.setTextColor(...C.muted);
        doc.setFontSize(7);
        doc.setFont(undefined, 'normal');
        doc.text(`Generated on ${dateStr}`, 6, h - 4.2);
        doc.text(`Page ${i} of ${pages}`, w - 6, h - 4.2, { align: 'right' });
      }
    };

    // Page 1: TRACKER .
    drawHeader(`PRO COLLECTION & TA — TRACKER . (${cycleSubtitle})`, periodSub);
    doc.autoTable({
      startY: 23,
      theme: 'grid',
      margin: { left: 6, right: 6, bottom: 12 },
      styles: { fontSize: 5.5, cellPadding: 1.2, halign: 'right', valign: 'middle', textColor: C.text, lineColor: C.border, lineWidth: 0.15 },
      headStyles: { fillColor: C.headBg, textColor: C.headText, fontStyle: 'bold', halign: 'center' },
      alternateRowStyles: { fillColor: C.zebra },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' }, 24: { halign: 'center' } },
      head: [
        [
          { content: 'PRO Name', rowSpan: 2 },
          { content: 'Basic', rowSpan: 2 },
          { content: 'Collections', colSpan: 4 },
          { content: '4-Per Total', rowSpan: 2 },
          { content: 'Running 20%', colSpan: 4 },
          { content: 'Paid P1', colSpan: 3 },
          { content: 'Paid P2', colSpan: 3 },
          { content: 'Paid P3', colSpan: 3 },
          { content: 'Paid P4', colSpan: 3 },
          { content: 'Balance', rowSpan: 2 },
          { content: 'Rate', rowSpan: 2 },
          { content: 'Max TA', rowSpan: 2 }
        ],
        [
          'P1', 'P2', 'P3', 'P4',
          'P1', 'P2', 'P3', 'P4',
          'B', 'TA', 'Tot',
          'B', 'TA', 'Tot',
          'B', 'TA', 'Tot',
          'B', 'TA', 'Tot'
        ]
      ],
      body: computedRows.map(({ draft, calc }) => [
        draft.proName,
        fmtNum(calc.basicSalary),
        fmtNum(calc.tracker.collections.p1),
        fmtNum(calc.tracker.collections.p2),
        fmtNum(calc.tracker.collections.p3),
        fmtNum(calc.tracker.collections.p4),
        fmtNum(calc.tracker.fourPeriodTotal),
        fmtNum(calc.tracker.running.p1),
        fmtNum(calc.tracker.running.p2),
        fmtNum(calc.tracker.running.p3),
        fmtNum(calc.tracker.running.p4),
        ...PERIODS.flatMap((p) => [
          fmtNum(calc.tracker.paid[p.key].basic),
          fmtNum(calc.tracker.paid[p.key].ta),
          fmtNum(calc.tracker.paid[p.key].total)
        ]),
        fmtNum(calc.tracker.balance),
        fmtRate(calc.tracker.taRate),
        fmtNum(calc.tracker.maxTaEligible, true)
      ]),
      foot: [[
        'TOTALS',
        fmtNum(totals.basicSalary),
        fmtNum(totals.tracker.p1),
        fmtNum(totals.tracker.p2),
        fmtNum(totals.tracker.p3),
        fmtNum(totals.tracker.p4),
        fmtNum(totals.tracker.fourPeriodTotal),
        fmtNum(totals.tracker.runP1),
        fmtNum(totals.tracker.runP2),
        fmtNum(totals.tracker.runP3),
        fmtNum(totals.tracker.runP4),
        ...PERIODS.flatMap((p) => [
          fmtNum(totals.tracker.paid[p.key].basic),
          fmtNum(totals.tracker.paid[p.key].ta),
          fmtNum(totals.tracker.paid[p.key].total)
        ]),
        fmtNum(totals.tracker.balance),
        '',
        fmtNum(totals.tracker.maxTaEligible, true)
      ]],
      footStyles: { fillColor: C.footBg, textColor: C.footText, fontStyle: 'bold' }
    });

    // Page 2: 4-Period Review ("PRO Collection & TA")
    doc.addPage('a4', 'landscape');
    drawHeader(`PRO COLLECTION & TA — 4-PERIOD REVIEW (${cycleSubtitle})`, periodSub);
    doc.autoTable({
      startY: 23,
      theme: 'grid',
      margin: { left: 8, right: 8, bottom: 12 },
      styles: { fontSize: 7.2, cellPadding: 2, halign: 'right', valign: 'middle', textColor: C.text, lineColor: C.border, lineWidth: 0.15 },
      headStyles: { fillColor: C.headBg, textColor: C.headText, fontStyle: 'bold', halign: 'center' },
      alternateRowStyles: { fillColor: C.zebra },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' }, 10: { halign: 'center' } },
      head: [[
        'PRO Name',
        'Basic Salary',
        'P1',
        'P2',
        'P3',
        'P4',
        '4-Period Total',
        '20% Allocation',
        'Total Fuel / TA',
        'Balance After Salary & TA',
        'TA Rate',
        'Max TA Eligible'
      ]],
      body: computedRows.map(({ draft, calc }) => [
        draft.proName,
        fmtNum(calc.basicSalary),
        fmtNum(calc.review.collections.p1, true),
        fmtNum(calc.review.collections.p2, true),
        fmtNum(calc.review.collections.p3, true),
        fmtNum(calc.review.collections.p4, true),
        fmtNum(calc.review.fourPeriodTotal, true),
        fmtNum(calc.review.allocation20, true),
        fmtNum(calc.review.totalFuelTa),
        fmtNum(calc.review.balance, true),
        fmtRate(calc.review.taRate),
        fmtNum(calc.review.maxTaEligible, true)
      ]),
      foot: [[
        'TOTALS',
        fmtNum(totals.basicSalary),
        fmtNum(totals.review.p1, true),
        fmtNum(totals.review.p2, true),
        fmtNum(totals.review.p3, true),
        fmtNum(totals.review.p4, true),
        fmtNum(totals.review.fourPeriodTotal, true),
        fmtNum(totals.review.allocation20, true),
        fmtNum(totals.review.totalFuelTa),
        fmtNum(totals.review.balance, true),
        '',
        fmtNum(totals.review.maxTaEligible, true)
      ]],
      footStyles: { fillColor: C.footBg, textColor: C.footText, fontStyle: 'bold' }
    });

    addFooters();
    doc.save(`PRO_Collection_and_TA_Cycle_${activeCycle}.pdf`);
    showToast('Exported PDF report');
  };

  const handleExportIndividualPDF = (item) => {
    if (!item) return;
    const { draft, calc } = item;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const w = doc.internal.pageSize.getWidth();

    // Standard corporate slate-navy palette
    const C = {
      banner: [30, 41, 59],      // #1E293B
      accent: [71, 85, 105],     // #475569
      headBg: [51, 65, 85],      // #334155
      headText: [255, 255, 255], // #FFFFFF
      subBg: [241, 245, 249],    // #F1F5F9
      zebra: [248, 250, 252],    // #F8FAFC
      border: [203, 213, 225],   // #CBD5E1
      text: [30, 41, 59],        // #1E293B
      muted: [100, 116, 139],    // #64748B
      footBg: [226, 232, 240],   // #E2E8F0
      footText: [15, 23, 42]     // #0F172A
    };

    // Banner
    doc.setFillColor(...C.banner);
    doc.rect(0, 0, w, 23, 'F');
    doc.setFillColor(...C.accent);
    doc.rect(0, 23, w, 0.8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont(undefined, 'bold');
    doc.text(`PRO COLLECTION & TA — ${draft.proName}`, w / 2, 10.5, { align: 'center' });
    doc.setTextColor(203, 213, 225);
    doc.setFontSize(8.5);
    doc.setFont(undefined, 'normal');
    doc.text(`Individual 4-Period Report — ${cycleSubtitle}`, w / 2, 17.2, { align: 'center' });

    // Master Details
    doc.autoTable({
      startY: 30,
      theme: 'grid',
      margin: { left: 10, right: 10 },
      styles: { fontSize: 9, cellPadding: 2.8, textColor: C.text, lineColor: C.border, lineWidth: 0.2 },
      headStyles: { fillColor: C.headBg, textColor: C.headText, fontStyle: 'bold' },
      head: [['PRO Name', 'Basic Salary / Period', 'TA Rate']],
      body: [[
        draft.proName,
        fmtNum(calc.basicSalary),
        fmtRate(calc.tracker.taRate) || '—'
      ]]
    });

    // Tracker Breakdown
    const sec1Y = doc.lastAutoTable.finalY + 9;
    doc.setTextColor(...C.text);
    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');
    doc.text('Per-Period Tracker Breakdown', 10, sec1Y);
    doc.setDrawColor(...C.accent);
    doc.setLineWidth(0.35);
    doc.line(10, sec1Y + 1.5, w - 10, sec1Y + 1.5);

    const sumRun = PERIODS.reduce((s, p) => s + calc.tracker.running[p.key], 0);
    const sumBasic = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].basic, 0);
    const sumTa = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].ta, 0);
    const sumPaid = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].total, 0);

    doc.autoTable({
      startY: sec1Y + 3.5,
      theme: 'grid',
      margin: { left: 10, right: 10 },
      styles: { fontSize: 8.5, cellPadding: 2.4, halign: 'right', textColor: C.text, lineColor: C.border, lineWidth: 0.2 },
      headStyles: { fillColor: C.headBg, textColor: C.headText, fontStyle: 'bold', halign: 'center' },
      alternateRowStyles: { fillColor: C.zebra },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
      head: [['Period', 'Collection', 'Running 20%', 'Basic Paid', 'Fuel / TA', 'Total Paid']],
      body: PERIODS.map((p) => {
        const paidP = calc.tracker.paid[p.key];
        const entries = draft.taEntries[p.key] || [];
        return [
          `${p.shortLabel}: ${p.dateRange}`,
          fmtNum(calc.tracker.collections[p.key]),
          fmtNum(calc.tracker.running[p.key]),
          fmtNum(paidP.basic),
          entries.length > 1 ? `${fmtNum(paidP.ta)} (${entries.join(' + ')})` : fmtNum(paidP.ta),
          fmtNum(paidP.total)
        ];
      }),
      foot: [[
        'TOTAL',
        fmtNum(calc.tracker.fourPeriodTotal),
        fmtNum(sumRun),
        fmtNum(sumBasic),
        fmtNum(sumTa),
        fmtNum(sumPaid)
      ]],
      footStyles: { fillColor: C.footBg, textColor: C.footText, fontStyle: 'bold' }
    });

    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 4,
      theme: 'grid',
      margin: { left: 10, right: 10 },
      styles: { fontSize: 9, cellPadding: 2.6, textColor: C.text, lineColor: C.border, lineWidth: 0.2 },
      headStyles: { fillColor: C.subBg, textColor: C.footText, fontStyle: 'bold', halign: 'center' },
      columnStyles: { 0: { halign: 'right', fontStyle: 'bold' }, 1: { halign: 'center' }, 2: { halign: 'right', fontStyle: 'bold' } },
      head: [['Tracker Balance', 'TA Rate', 'Maximum TA Eligible']],
      body: [[
        fmtNum(calc.tracker.balance),
        fmtRate(calc.tracker.taRate) || '—',
        fmtNum(calc.tracker.maxTaEligible, true) || '—'
      ]]
    });

    // 4-Period Review Summary
    const sec2Y = doc.lastAutoTable.finalY + 10;
    doc.setTextColor(...C.text);
    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');
    doc.text('4-Period Review Summary', 10, sec2Y);
    doc.setDrawColor(...C.accent);
    doc.setLineWidth(0.35);
    doc.line(10, sec2Y + 1.5, w - 10, sec2Y + 1.5);

    doc.autoTable({
      startY: sec2Y + 3.5,
      theme: 'grid',
      margin: { left: 10, right: 10 },
      styles: { fontSize: 9, cellPadding: 2.6, textColor: C.text, lineColor: C.border, lineWidth: 0.2 },
      headStyles: { fillColor: C.headBg, textColor: C.headText, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: C.zebra },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      head: [['Metric', 'Value']],
      body: [
        ['Periods Entered (COUNT P1:P4)', `${calc.review.numericCount} / 4`],
        ['4-Period Total (only if all 4 entered)', fmtNum(calc.review.fourPeriodTotal, true) || '—'],
        ['20% Allocation', fmtNum(calc.review.allocation20, true) || '—'],
        ['Basic Salary x 4', fmtNum(calc.basicSalary * 4)],
        ['Total Fuel / TA (P1 + P2 + P3 + P4)', fmtNum(calc.review.totalFuelTa)],
        ['Balance After Salary & Fuel/TA', fmtNum(calc.review.balance, true) || '—'],
        ['TA Rate', fmtRate(calc.review.taRate) || '—'],
        ['Maximum TA Eligible', fmtNum(calc.review.maxTaEligible, true) || '—']
      ],
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.row.index === 7) {
          hookData.cell.styles.fillColor = C.footBg;
          hookData.cell.styles.textColor = C.footText;
          hookData.cell.styles.fontStyle = 'bold';
        }
      }
    });

    // Subtle standard footer
    const h = doc.internal.pageSize.getHeight();
    const dateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    doc.setDrawColor(...C.border);
    doc.setLineWidth(0.2);
    doc.line(10, h - 10, w - 10, h - 10);
    doc.setTextColor(...C.muted);
    doc.setFontSize(7.5);
    doc.setFont(undefined, 'normal');
    doc.text(`Generated on ${dateStr}`, 10, h - 5.5);
    doc.text('Page 1 of 1', w - 10, h - 5.5, { align: 'right' });

    doc.save(`PRO_TA_Cycle_${activeCycle}_${safeFileSlug(draft.proName)}.pdf`);
    showToast(`Exported PDF for ${draft.proName}`);
  };

  // =========================================================
  // SINGLE-PERIOD EXPORTS (Period 1..4 Modal)
  // =========================================================
  const handleExportPeriodExcel = (period) => {
    if (!period || computedRows.length === 0) return;
    const XLSX = getXLSX();
    const styles = createExcelStyles();
    const wb = XLSX.utils.book_new();
    const cols = 6;
    const aoa = [];
    const merges = [];
    const heights = [];

    const spanRow = (val, style, hpt) => {
      const r = aoa.length;
      aoa.push(Array.from({ length: cols }, (_, c) => makeCell(c === 0 ? val : '', 's', style)));
      merges.push({ s: { r, c: 0 }, e: { r, c: cols - 1 } });
      heights.push(hpt);
    };

    spanRow(`PRO COLLECTION & TA — ${period.label.toUpperCase()} (${period.dateRange})`, styles.title, 28);
    spanRow(cycleSubtitle, styles.subtitle, 18);
    aoa.push([]); heights.push(6);

    aoa.push([
      makeCell('PRO Name', 's', styles.thL),
      makeCell('Collection', 's', styles.th),
      makeCell('Running 20%', 's', styles.th),
      makeCell('Basic Paid', 's', styles.th),
      makeCell('Fuel / TA', 's', styles.th),
      makeCell('Total Paid', 's', styles.th)
    ]);
    heights.push(22);

    computedRows.forEach(({ draft, calc }, idx) => {
      const alt = idx % 2 === 1;
      const l = alt ? styles.tdAltL : styles.tdL;
      const r = alt ? styles.tdAltR : styles.tdR;
      const paidP = calc.tracker.paid[period.key];
      const entries = draft.taEntries[period.key] || [];
      const taText = entries.length > 1 ? `${fmtNum(paidP.ta)} (${entries.join(' + ')})` : paidP.ta;

      aoa.push([
        makeCell(draft.proName, 's', l),
        makeNumOrBlank(calc.tracker.collections[period.key], r),
        makeNumOrBlank(calc.tracker.running[period.key], r),
        makeNumOrBlank(paidP.basic, r),
        entries.length > 1 ? makeCell(taText, 's', r) : makeNumOrBlank(paidP.ta, r),
        makeNumOrBlank(paidP.total, r)
      ]);
      heights.push(19);
    });

    const pTotCol = totals.tracker[period.key];
    const pTotRun = totals.tracker[`run${period.shortLabel}`];
    const pTotPaid = totals.tracker.paid[period.key];
    aoa.push([
      makeCell('TOTALS', 's', styles.totL),
      makeNumOrBlank(pTotCol, styles.totR),
      makeNumOrBlank(pTotRun, styles.totR),
      makeNumOrBlank(pTotPaid.basic, styles.totR),
      makeNumOrBlank(pTotPaid.ta, styles.totR),
      makeNumOrBlank(pTotPaid.total, styles.totR)
    ]);
    heights.push(21);

    const used = new Set();
    const sName = sanitizeSheetName(`${period.shortLabel} Report`, used);
    XLSX.utils.book_append_sheet(
      wb,
      finalizeWs(XLSX, aoa, merges, [24, 14, 14, 13, 18, 14], heights, 'portrait'),
      sName
    );
    downloadWorkbook(XLSX, wb, `PRO_TA_Cycle_${activeCycle}_${period.shortLabel}.xlsx`, ['portrait']);
    showToast(`Exported ${period.label} Excel`);
  };

  const handleExportPeriodPDF = (period) => {
    if (!period || computedRows.length === 0) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    const C = {
      banner: [30, 41, 59],
      accent: [71, 85, 105],
      headBg: [51, 65, 85],
      headText: [255, 255, 255],
      zebra: [248, 250, 252],
      border: [203, 213, 225],
      text: [30, 41, 59],
      muted: [100, 116, 139],
      footBg: [226, 232, 240],
      footText: [15, 23, 42]
    };

    doc.setFillColor(...C.banner);
    doc.rect(0, 0, w, 23, 'F');
    doc.setFillColor(...C.accent);
    doc.rect(0, 23, w, 0.8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13.5);
    doc.setFont(undefined, 'bold');
    doc.text(`PRO COLLECTION & TA — ${period.label.toUpperCase()}`, w / 2, 10.5, { align: 'center' });
    doc.setTextColor(203, 213, 225);
    doc.setFontSize(8.5);
    doc.setFont(undefined, 'normal');
    doc.text(`${period.dateRange}  |  ${cycleSubtitle}`, w / 2, 17.2, { align: 'center' });

    const pTotCol = totals.tracker[period.key];
    const pTotRun = totals.tracker[`run${period.shortLabel}`];
    const pTotPaid = totals.tracker.paid[period.key];

    doc.autoTable({
      startY: 30,
      theme: 'grid',
      margin: { left: 10, right: 10, bottom: 14 },
      styles: { fontSize: 8.5, cellPadding: 2.5, halign: 'right', textColor: C.text, lineColor: C.border, lineWidth: 0.2 },
      headStyles: { fillColor: C.headBg, textColor: C.headText, fontStyle: 'bold', halign: 'center' },
      alternateRowStyles: { fillColor: C.zebra },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
      head: [['PRO Name', 'Collection', 'Running 20%', 'Basic Paid', 'Fuel / TA', 'Total Paid']],
      body: computedRows.map(({ draft, calc }) => {
        const paidP = calc.tracker.paid[period.key];
        const entries = draft.taEntries[period.key] || [];
        return [
          draft.proName,
          fmtNum(calc.tracker.collections[period.key]),
          fmtNum(calc.tracker.running[period.key]),
          fmtNum(paidP.basic),
          entries.length > 1 ? `${fmtNum(paidP.ta)} (${entries.join(' + ')})` : fmtNum(paidP.ta),
          fmtNum(paidP.total)
        ];
      }),
      foot: [[
        'TOTALS',
        fmtNum(pTotCol),
        fmtNum(pTotRun),
        fmtNum(pTotPaid.basic),
        fmtNum(pTotPaid.ta),
        fmtNum(pTotPaid.total)
      ]],
      footStyles: { fillColor: C.footBg, textColor: C.footText, fontStyle: 'bold' }
    });

    const pages = doc.internal.getNumberOfPages();
    const dateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setDrawColor(...C.border);
      doc.setLineWidth(0.2);
      doc.line(10, h - 10, w - 10, h - 10);
      doc.setTextColor(...C.muted);
      doc.setFontSize(7.5);
      doc.setFont(undefined, 'normal');
      doc.text(`Generated on ${dateStr}`, 10, h - 5.5);
      doc.text(`Page ${i} of ${pages}`, w - 10, h - 5.5, { align: 'right' });
    }

    doc.save(`PRO_TA_Cycle_${activeCycle}_${period.shortLabel}.pdf`);
    showToast(`Exported ${period.label} PDF`);
  };

  const handleAddTaEntry = (e) => {
    e.preventDefault();
    if (!taModal || !taInput.trim()) return;
    // Allow single number or "+" separated numbers (e.g. "13000+11000")
    const parts = taInput
      .split('+')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (parts.length === 0) return;

    updateRowField(taModal.rowId, (r) => ({
      ...r,
      taEntries: {
        ...r.taEntries,
        [taModal.periodKey]: [...(r.taEntries[taModal.periodKey] || []), ...parts]
      }
    }));
    setTaInput('');
  };

  const handleRemoveTaEntry = (entryIdx) => {
    if (!taModal) return;
    updateRowField(taModal.rowId, (r) => ({
      ...r,
      taEntries: {
        ...r.taEntries,
        [taModal.periodKey]: (r.taEntries[taModal.periodKey] || []).filter((_, i) => i !== entryIdx)
      }
    }));
  };

  const inputBase =
    'bg-[#070b16] border border-white/10 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-gold';

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-full">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-gradient-to-br from-gold to-gold-accent rounded-xl shadow-lg shadow-gold/20">
            <Calculator className="w-6 h-6 text-dark-bg" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">
              PRO Collection & <span className="gold-gradient-text">TA</span>
            </h1>
            <p className="text-xs text-gray-400 mt-0.5">
              Standalone 4-period tracker and review calculator (isolated module)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rows.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportAllExcel}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-emerald-400 hover:text-emerald-300 hover:border-emerald-500/30 text-xs font-bold transition cursor-pointer"
                title="Export Tracker, 4-Period Review & Individual sheets to Excel (A4 Narrow)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
              <button
                type="button"
                onClick={handleExportAllPDF}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sky-400 hover:text-sky-300 hover:border-sky-500/30 text-xs font-bold transition cursor-pointer"
                title="Export Tracker & 4-Period Review report to PDF (A4)"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export PDF</span>
              </button>
            </>
          )}
          {dirtyCount > 0 && (
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={savingAll}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-dark-bg text-xs font-bold transition cursor-pointer disabled:opacity-60"
            >
              {savingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save All ({dirtyCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-gold to-gold-accent text-dark-bg text-xs font-bold transition cursor-pointer hover:shadow-lg shadow-gold/15"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add PRO</span>
          </button>
        </div>
      </div>

      {/* Cycle Switcher Dropdown, Delete Empty Cycle & Start Next 4 Periods */}
      <div className="glass-card rounded-2xl p-3 border border-white/10 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="pro-ta-cycle-select" className="text-[10px] font-bold uppercase tracking-wider text-gray-400 px-1">
            4-Period Cycles:
          </label>
          <select
            id="pro-ta-cycle-select"
            value={activeCycle}
            onChange={(e) => handleSelectCycle(Number(e.target.value))}
            className="bg-[#070b16] border border-gold/40 text-gold text-xs font-bold rounded-xl px-3 py-1.5 focus:outline-none focus:border-gold cursor-pointer"
          >
            {cycles.map((c) => (
              <option key={c.cycleNumber} value={c.cycleNumber} className="bg-[#0b1326] text-white">
                {c.label} ({c.dateLabel})
              </option>
            ))}
          </select>
          {cycles.length > 1 && isActiveCycleEmpty && (
            <button
              type="button"
              onClick={handleDeleteCycle}
              disabled={deletingCycle}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-xs font-bold transition cursor-pointer disabled:opacity-60"
              title="Delete this empty cycle"
            >
              {deletingCycle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>Delete Cycle</span>
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={handleStartNextCycle}
          disabled={startingCycle}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold transition cursor-pointer disabled:opacity-60"
        >
          {startingCycle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>Start Next 4 Periods</span>
        </button>
      </div>

      {/* Period Definitions Strip (Click any period to open its dedicated view & options) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {PERIODS.map((p) => {
          const pTotCol = totals.tracker[p.key];
          const pTotPaid = totals.tracker.paid[p.key].total;
          const isSelected = activePeriodKey === p.key;
          const isLocked = Boolean(lockedPeriods[p.key]);
          return (
            <button
              key={p.key}
              type="button"
              onClick={() => setActivePeriodKey(p.key)}
              className={`glass-card rounded-xl px-3.5 py-2.5 border text-left transition cursor-pointer group ${
                isSelected
                  ? 'border-gold bg-gold/10 shadow-md shadow-gold/10'
                  : isLocked
                    ? 'border-amber-500/40 bg-amber-500/[0.04] hover:border-amber-400'
                    : 'border-white/10 hover:border-gold/50 hover:bg-white/[0.04]'
              }`}
              title={`Click to open ${p.label} entries, lock, report & exports`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gold flex items-center gap-1">
                  {p.label}
                  {isLocked && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[8px] font-bold normal-case">
                      <Lock className="w-2.5 h-2.5" /> Locked
                    </span>
                  )}
                </span>
                <span className="text-[9px] text-gray-500 group-hover:text-gold transition font-semibold">Open ↗</span>
              </div>
              <span className="text-xs font-semibold text-white block mt-0.5">{p.dateRange}</span>
              {rows.length > 0 && (
                <div className="flex items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-white/5 text-[10px] font-mono text-gray-400">
                  <span>Col: <strong className="text-gray-200">{fmtNum(pTotCol)}</strong></span>
                  <span>Paid: <strong className="text-emerald-400">{fmtNum(pTotPaid)}</strong></span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Status Messages */}
      {error && (
        <div className="flex items-center justify-between gap-2 bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs px-4 py-2.5 rounded-xl">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError('')} className="cursor-pointer hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {message && (
        <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs px-4 py-2.5 rounded-xl">
          <Check className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Add PRO Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddPro}
          className="glass-card rounded-2xl p-4 border border-gold/30 flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[180px]">
            <label className="text-[10px] text-gray-400 font-bold uppercase tracking-wider block mb-1">
              PRO Name
            </label>
            <input
              type="text"
              required
              value={newPro.proName}
              onChange={(e) => setNewPro((p) => ({ ...p, proName: e.target.value }))}
              placeholder="Enter PRO name"
              className="w-full bg-[#070b16] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-gold"
            />
          </div>
          <div className="w-40">
            <label className="text-[10px] text-gray-400 font-bold uppercase tracking-wider block mb-1">
              Basic Salary (per period)
            </label>
            <input
              type="number"
              step="any"
              value={newPro.basicSalary}
              onChange={(e) => setNewPro((p) => ({ ...p, basicSalary: e.target.value }))}
              placeholder="0"
              className="w-full bg-[#070b16] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-gold"
            />
          </div>
          <div className="w-40">
            <label className="text-[10px] text-gray-400 font-bold uppercase tracking-wider block mb-1">
              Vehicle Allowed
            </label>
            <select
              value={newPro.vehicleAllowed}
              onChange={(e) => setNewPro((p) => ({ ...p, vehicleAllowed: e.target.value }))}
              className="w-full bg-[#070b16] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-gold"
            >
              <option value="">— Select —</option>
              <option value="Yes">Yes (50% TA)</option>
              <option value="No">No (100% TA)</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-xl bg-gold text-dark-bg text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {creating ? 'Adding...' : 'Save PRO'}
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('tracker')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
            activeTab === 'tracker'
              ? 'bg-gold text-dark-bg shadow-sm shadow-gold/20'
              : 'bg-white/5 text-gray-400 hover:text-white'
          }`}
        >
          TRACKER .
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('review')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
            activeTab === 'review'
              ? 'bg-gold text-dark-bg shadow-sm shadow-gold/20'
              : 'bg-white/5 text-gray-400 hover:text-white'
          }`}
        >
          PRO Collection & TA
        </button>
      </div>

      {/* Loading / Empty */}
      {loading ? (
        <div className="glass-card rounded-2xl p-12 flex items-center justify-center border border-white/10">
          <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-gold" />
        </div>
      ) : rows.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center border border-white/10 space-y-2">
          <p className="text-sm font-semibold text-white">No PRO records yet</p>
          <p className="text-xs text-gray-400">
            Click <strong className="text-gold">Add PRO</strong> to start tracking 4-period collections, salary, fuel/TA, and eligibility.
          </p>
        </div>
      ) : activeTab === 'tracker' ? (
        /* ========================================================= */
        /* TAB 1: "TRACKER ." SHEET                                  */
        /* ========================================================= */
        <div className="space-y-2.5">
          <div className="glass-card rounded-2xl border border-white/10 overflow-x-auto custom-scrollbar">
            <table className="w-full text-[11px] border-collapse whitespace-nowrap">
              <thead>
                <tr className="bg-[#0e1830] text-gray-300 uppercase text-[10px] tracking-wider">
                  <th rowSpan={2} className="py-2.5 px-3 text-left border border-white/10 sticky left-0 z-20 bg-[#0e1830] min-w-[170px]">
                    PRO Name
                  </th>
                  <th rowSpan={2} className="py-2.5 px-2.5 text-right border border-white/10">
                    Basic Salary
                  </th>
                  <th rowSpan={2} className="py-2.5 px-2.5 text-center border border-white/10">
                    Vehicle<br />Allowed
                  </th>
                  <th colSpan={4} className="py-1.5 px-2 text-center border border-white/10 text-gold">
                    Collections
                  </th>
                  <th rowSpan={2} className="py-2.5 px-2.5 text-right border border-white/10 text-gold">
                    4-Period<br />Total
                  </th>
                  <th colSpan={4} className="py-1.5 px-2 text-center border border-white/10 text-sky-400">
                    Running 20% Allocation
                  </th>
                  {PERIODS.map((p) => (
                    <th key={`hdr_paid_${p.key}`} colSpan={3} className="py-1.5 px-2 text-center border border-white/10 text-emerald-400">
                      Paid {p.shortLabel}
                    </th>
                  ))}
                  <th rowSpan={2} className="py-2.5 px-2.5 text-right border border-white/10 text-amber-400">
                    Balance After<br />Salary & Fuel/TA *
                  </th>
                  <th rowSpan={2} className="py-2.5 px-2.5 text-center border border-white/10">
                    TA Rate
                  </th>
                  <th rowSpan={2} className="py-2.5 px-2.5 text-right border border-white/10 text-emerald-400">
                    Maximum TA<br />Eligible
                  </th>
                  <th rowSpan={2} className="py-2.5 px-2.5 text-center border border-white/10">
                    Actions
                  </th>
                </tr>
                <tr className="bg-[#0b1326] text-gray-400 text-[9px] uppercase">
                  {PERIODS.map((p) => (
                    <th key={`col_${p.key}`} className="py-1.5 px-2 text-right border border-white/10" title={p.dateRange}>
                      {p.shortLabel}
                    </th>
                  ))}
                  {PERIODS.map((p) => (
                    <th key={`run_${p.key}`} className="py-1.5 px-2 text-right border border-white/10">
                      {p.shortLabel} 20%
                    </th>
                  ))}
                  {PERIODS.map((p) => (
                    <React.Fragment key={`paid_sub_${p.key}`}>
                      <th className="py-1.5 px-2 text-right border border-white/10">Basic</th>
                      <th className="py-1.5 px-2 text-right border border-white/10">TA</th>
                      <th className="py-1.5 px-2 text-right border border-white/10">Total</th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {computedRows.map(({ draft, calc }) => (
                  <tr
                    key={draft._id}
                    className={`hover:bg-white/[0.03] transition-colors ${draft.dirty ? 'bg-gold/[0.04]' : ''}`}
                  >
                    <td className="py-1.5 px-2 border border-white/5 sticky left-0 z-10 bg-[#070b16]">
                      <input
                        type="text"
                        disabled={hasAnyLockedPeriod}
                        value={draft.proName}
                        onChange={(e) =>
                          updateRowField(draft._id, (r) => ({ ...r, proName: e.target.value }))
                        }
                        title={hasAnyLockedPeriod ? 'Locked because a period in this cycle is locked' : ''}
                        className={`${inputBase} w-full font-semibold disabled:opacity-55 disabled:cursor-not-allowed`}
                      />
                    </td>
                    <td className="py-1.5 px-1.5 border border-white/5 text-right">
                      <input
                        type="number"
                        step="any"
                        disabled={hasAnyLockedPeriod}
                        value={draft.basicSalary}
                        onChange={(e) =>
                          updateRowField(draft._id, (r) => ({ ...r, basicSalary: e.target.value }))
                        }
                        title={hasAnyLockedPeriod ? 'Basic Salary is locked while any period is locked' : ''}
                        className={`${inputBase} w-24 text-right font-mono disabled:opacity-55 disabled:cursor-not-allowed`}
                      />
                    </td>
                    <td className="py-1.5 px-1.5 border border-white/5 text-center">
                      <select
                        disabled={hasAnyLockedPeriod}
                        value={draft.vehicleAllowed}
                        onChange={(e) =>
                          updateRowField(draft._id, (r) => ({ ...r, vehicleAllowed: e.target.value }))
                        }
                        title={hasAnyLockedPeriod ? 'Vehicle Allowed is locked while any period is locked' : ''}
                        className={`${inputBase} w-16 text-center disabled:opacity-55 disabled:cursor-not-allowed`}
                      >
                        <option value="">—</option>
                        <option value="Yes">Yes</option>
                        <option value="No">No</option>
                      </select>
                    </td>

                    {/* Period Collections P1..P4 */}
                    {PERIODS.map((p) => {
                      const isLocked = Boolean(lockedPeriods[p.key]);
                      return (
                        <td key={`in_col_${draft._id}_${p.key}`} className="py-1.5 px-1.5 border border-white/5 text-right">
                          <input
                            type="number"
                            step="any"
                            disabled={isLocked}
                            value={draft.collections[p.key]}
                            placeholder="0"
                            onChange={(e) =>
                              updateRowField(draft._id, (r) => ({
                                ...r,
                                collections: { ...r.collections, [p.key]: e.target.value }
                              }))
                            }
                            title={isLocked ? `${p.label} is locked` : ''}
                            className={`${inputBase} w-24 text-right font-mono disabled:opacity-50 disabled:cursor-not-allowed`}
                          />
                        </td>
                      );
                    })}

                    {/* 4-Period Total */}
                    <td className="py-1.5 px-2.5 border border-white/5 text-right font-mono font-bold text-gold">
                      {fmtNum(calc.tracker.fourPeriodTotal)}
                    </td>

                    {/* Running 20% P1..P4 */}
                    {PERIODS.map((p) => (
                      <td key={`run_val_${draft._id}_${p.key}`} className="py-1.5 px-2.5 border border-white/5 text-right font-mono text-sky-400">
                        {fmtNum(calc.tracker.running[p.key])}
                      </td>
                    ))}

                    {/* Paid Every Period (Basic, TA entries, Total) */}
                    {PERIODS.map((p) => {
                      const paidP = calc.tracker.paid[p.key];
                      const entries = draft.taEntries[p.key] || [];
                      const isLocked = Boolean(lockedPeriods[p.key]);
                      return (
                        <React.Fragment key={`paid_val_${draft._id}_${p.key}`}>
                          <td className="py-1.5 px-1.5 border border-white/5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <input
                                type="number"
                                step="any"
                                disabled={isLocked}
                                value={
                                  draft.basicOverrides[p.key] !== null && draft.basicOverrides[p.key] !== undefined
                                    ? draft.basicOverrides[p.key]
                                    : calc.basicSalary
                                }
                                onChange={(e) =>
                                  updateRowField(draft._id, (r) => ({
                                    ...r,
                                    basicOverrides: {
                                      ...r.basicOverrides,
                                      [p.key]: e.target.value === '' ? null : e.target.value
                                    }
                                  }))
                                }
                                className={`${inputBase} w-20 text-right font-mono disabled:opacity-50 disabled:cursor-not-allowed ${
                                  paidP.isBasicOverridden ? 'border-amber-500/60 text-amber-300' : 'text-gray-300'
                                }`}
                                title={isLocked ? `${p.label} is locked` : (paidP.isBasicOverridden ? 'Overridden Basic Salary' : 'Defaults to Basic Salary')}
                              />
                              {paidP.isBasicOverridden && !isLocked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRowField(draft._id, (r) => ({
                                      ...r,
                                      basicOverrides: { ...r.basicOverrides, [p.key]: null }
                                    }))
                                  }
                                  title="Reset to Basic Salary"
                                  className="text-amber-400 hover:text-white cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 px-1.5 border border-white/5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setTaModal({ rowId: draft._id, periodKey: p.key });
                                setTaInput('');
                              }}
                              className="w-full min-w-[70px] px-2 py-1 rounded bg-[#070b16] border border-white/10 hover:border-gold text-right font-mono text-white transition cursor-pointer"
                              title={
                                entries.length > 0
                                  ? `Fuel/TA entries: ${entries.join(' + ')} (click to edit)`
                                  : 'Click to add Fuel/TA entries'
                              }
                            >
                              {fmtNum(paidP.ta)}
                              {entries.length > 1 && (
                                <span className="ml-1 text-[9px] text-gold">({entries.length})</span>
                              )}
                            </button>
                          </td>
                          <td className="py-1.5 px-2.5 border border-white/5 text-right font-mono font-semibold text-white">
                            {fmtNum(paidP.total)}
                          </td>
                        </React.Fragment>
                      );
                    })}

                    {/* Tracker Balance */}
                    <td
                      className={`py-1.5 px-2.5 border border-white/5 text-right font-mono font-bold ${
                        calc.tracker.balance < 0 ? 'text-rose-400' : 'text-amber-300'
                      }`}
                    >
                      {fmtNum(calc.tracker.balance)}
                    </td>

                    {/* TA Rate */}
                    <td className="py-1.5 px-2.5 border border-white/5 text-center font-mono text-gray-200">
                      {fmtRate(calc.tracker.taRate)}
                    </td>

                    {/* Maximum TA Eligible */}
                    <td
                      className={`py-1.5 px-2.5 border border-white/5 text-right font-mono font-bold ${
                        calc.tracker.maxTaEligible === null
                          ? 'text-gray-500'
                          : calc.tracker.maxTaEligible < 0
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {fmtNum(calc.tracker.maxTaEligible, true)}
                    </td>

                    {/* Actions */}
                    <td className="py-1.5 px-2 border border-white/5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setReportRowId(draft._id)}
                          className="p-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 transition cursor-pointer"
                          title="View individual report & export PDF/Excel"
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveRow(draft)}
                          disabled={savingId === draft._id || !draft.dirty}
                          className={`p-1.5 rounded-lg transition cursor-pointer ${
                            draft.dirty
                              ? 'bg-gold text-dark-bg hover:bg-amber-400'
                              : 'bg-white/5 text-gray-500 cursor-not-allowed'
                          }`}
                          title={draft.dirty ? 'Save row changes' : 'No unsaved changes'}
                        >
                          {savingId === draft._id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={hasAnyLockedPeriod}
                          onClick={() => handleDeleteRow(draft)}
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          title={hasAnyLockedPeriod ? 'Unlock all periods to delete this PRO' : 'Delete PRO row'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#0e1830] font-bold text-white border-t-2 border-gold/40">
                  <td className="py-2.5 px-3 border border-white/10 sticky left-0 z-10 bg-[#0e1830] uppercase">
                    Totals
                  </td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">
                    {fmtNum(totals.basicSalary)}
                  </td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-center" />
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(totals.tracker.p1)}</td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(totals.tracker.p2)}</td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(totals.tracker.p3)}</td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(totals.tracker.p4)}</td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-gold">
                    {fmtNum(totals.tracker.fourPeriodTotal)}
                  </td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-sky-400">{fmtNum(totals.tracker.runP1)}</td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-sky-400">{fmtNum(totals.tracker.runP2)}</td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-sky-400">{fmtNum(totals.tracker.runP3)}</td>
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-sky-400">{fmtNum(totals.tracker.runP4)}</td>
                  {PERIODS.map((p) => (
                    <React.Fragment key={`tot_paid_${p.key}`}>
                      <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(totals.tracker.paid[p.key].basic)}</td>
                      <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(totals.tracker.paid[p.key].ta)}</td>
                      <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(totals.tracker.paid[p.key].total)}</td>
                    </React.Fragment>
                  ))}
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-amber-300">
                    {fmtNum(totals.tracker.balance)}
                  </td>
                  {/* Leave TA Rate total blank */}
                  <td className="py-2.5 px-2.5 border border-white/10 text-center" />
                  <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-emerald-400">
                    {fmtNum(totals.tracker.maxTaEligible, true)}
                  </td>
                  <td className="py-2.5 px-2.5 border border-white/10" />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-[11px] text-amber-300/80 px-1">
            * Exact sheet formula applied: <span className="font-mono">Running_P1 − Total_Paid_P1 − Total_Paid_P2 − Total_Paid_P3 − Total_Paid_P4</span>.
            Verify with finance whether cumulative 20% across P1–P4 should be used instead.
          </p>
        </div>
      ) : (
        /* ========================================================= */
        /* TAB 2: "PRO Collection & TA" (4-Period Review) SHEET      */
        /* ========================================================= */
        <div className="space-y-2.5">
          <div className="glass-card rounded-2xl border border-white/10 overflow-x-auto custom-scrollbar">
            <table className="w-full text-xs border-collapse whitespace-nowrap">
              <thead>
                <tr className="bg-[#0e1830] text-gray-300 uppercase text-[10px] tracking-wider">
                  <th className="py-3 px-3 text-left border border-white/10 sticky left-0 z-20 bg-[#0e1830] min-w-[170px]">
                    PRO Name
                  </th>
                  <th className="py-3 px-3 text-right border border-white/10">Basic Salary</th>
                  {PERIODS.map((p) => (
                    <th key={`rev_hdr_${p.key}`} className="py-2.5 px-3 text-right border border-white/10">
                      <div>{p.shortLabel}</div>
                      <div className="text-[9px] font-normal normal-case text-gray-400">{p.dateRange}</div>
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right border border-white/10 text-gold">4-Period Total</th>
                  <th className="py-3 px-3 text-right border border-white/10 text-sky-400">20% Allocation</th>
                  <th className="py-3 px-3 text-right border border-white/10">Total Fuel / TA</th>
                  <th className="py-3 px-3 text-right border border-white/10 text-amber-400">
                    Balance After<br />Salary & Fuel/TA
                  </th>
                  <th className="py-3 px-3 text-center border border-white/10">TA Rate</th>
                  <th className="py-3 px-3 text-right border border-white/10 text-emerald-400">
                    Maximum TA<br />Eligible
                  </th>
                  <th className="py-3 px-3 text-center border border-white/10 text-emerald-300">
                    TA Given
                  </th>
                  <th className="py-3 px-3 text-center border border-white/10">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {computedRows.map(({ draft, calc }) => (
                  <tr key={`rev_${draft._id}`} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 px-3 border border-white/5 font-bold text-white sticky left-0 z-10 bg-[#070b16]">
                      {draft.proName}
                    </td>
                    <td className="py-2.5 px-3 border border-white/5 text-right font-mono text-gray-200">
                      {fmtNum(calc.basicSalary)}
                    </td>
                    {PERIODS.map((p) => (
                      <td key={`rev_val_${draft._id}_${p.key}`} className="py-2.5 px-3 border border-white/5 text-right font-mono text-gray-200">
                        {fmtNum(calc.review.collections[p.key], true)}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 border border-white/5 text-right font-mono font-bold text-gold">
                      {fmtNum(calc.review.fourPeriodTotal, true)}
                    </td>
                    <td className="py-2.5 px-3 border border-white/5 text-right font-mono font-semibold text-sky-400">
                      {fmtNum(calc.review.allocation20, true)}
                    </td>
                    <td className="py-2.5 px-3 border border-white/5 text-right font-mono text-gray-200">
                      {fmtNum(calc.review.totalFuelTa)}
                    </td>
                    <td
                      className={`py-2.5 px-3 border border-white/5 text-right font-mono font-bold ${
                        calc.review.balance === null
                          ? 'text-gray-500'
                          : calc.review.balance < 0
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }`}
                    >
                      {fmtNum(calc.review.balance, true)}
                    </td>
                    <td className="py-2.5 px-3 border border-white/5 text-center font-mono text-gray-200">
                      {fmtRate(calc.review.taRate)}
                    </td>
                    <td
                      className={`py-2.5 px-3 border border-white/5 text-right font-mono font-bold ${
                        calc.review.maxTaEligible === null
                          ? 'text-gray-500'
                          : calc.review.maxTaEligible < 0
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {fmtNum(calc.review.maxTaEligible, true)}
                    </td>
                    <td className="py-2.5 px-3 border border-white/5 text-center">
                      <label
                        className={`inline-flex items-center justify-center gap-1.5 select-none ${
                          calc.review.maxTaEligible === null && !draft.taGiven
                            ? 'opacity-40 cursor-not-allowed'
                            : 'cursor-pointer'
                        }`}
                        title={
                          draft.taGiven
                            ? `Marked Given${draft.taGivenAmount !== null ? ` (${fmtNum(draft.taGivenAmount)})` : ''}${draft.taGivenAt ? ` on ${new Date(draft.taGivenAt).toLocaleDateString('en-IN')}` : ''}`
                            : calc.review.maxTaEligible === null
                              ? 'Enter all 4 periods & Vehicle Allowed first'
                              : 'Tick to mark Maximum TA Eligible as given'
                        }
                      >
                        {togglingTaId === draft._id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                        ) : (
                          <input
                            type="checkbox"
                            checked={Boolean(draft.taGiven)}
                            disabled={calc.review.maxTaEligible === null && !draft.taGiven}
                            onChange={() => handleToggleTaGiven(draft, calc)}
                            className="w-4 h-4 accent-emerald-500 rounded cursor-pointer disabled:cursor-not-allowed"
                          />
                        )}
                        {draft.taGiven && (
                          <span className="text-[10px] font-bold text-emerald-400">Given</span>
                        )}
                      </label>
                    </td>
                    <td className="py-2.5 px-3 border border-white/5 text-center">
                      <button
                        type="button"
                        onClick={() => setReportRowId(draft._id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 text-[11px] font-bold transition cursor-pointer"
                        title="View individual report & export PDF/Excel"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#0e1830] font-bold text-white border-t-2 border-gold/40">
                  <td className="py-3 px-3 border border-white/10 sticky left-0 z-10 bg-[#0e1830] uppercase">
                    Totals
                  </td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono">{fmtNum(totals.basicSalary)}</td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono">{fmtNum(totals.review.p1, true)}</td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono">{fmtNum(totals.review.p2, true)}</td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono">{fmtNum(totals.review.p3, true)}</td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono">{fmtNum(totals.review.p4, true)}</td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono text-gold">
                    {fmtNum(totals.review.fourPeriodTotal, true)}
                  </td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono text-sky-400">
                    {fmtNum(totals.review.allocation20, true)}
                  </td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono">
                    {fmtNum(totals.review.totalFuelTa)}
                  </td>
                  <td className="py-3 px-3 border border-white/10 text-right font-mono text-amber-300">
                    {fmtNum(totals.review.balance, true)}
                  </td>
                  {/* Leave TA Rate total blank */}
                  <td className="py-3 px-3 border border-white/10" />
                  <td className="py-3 px-3 border border-white/10 text-right font-mono text-emerald-400">
                    {fmtNum(totals.review.maxTaEligible, true)}
                  </td>
                  <td className="py-3 px-3 border border-white/10 text-center text-[10px] text-emerald-300 font-bold">
                    {totals.review.taGivenCount}/{computedRows.length}
                  </td>
                  <td className="py-3 px-3 border border-white/10" />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-[11px] text-gray-400 px-1">
            4-Period Total, 20% Allocation, Balance, and Maximum TA Eligible remain blank until all 4 period collections (P1–P4) have numeric entries. Maximum TA Eligible also remains blank if Vehicle Allowed / TA Rate is unset.
          </p>
        </div>
      )}

      {/* Fuel / TA Entries Modal */}
      {taModal && activeTaRow && activeTaPeriod && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setTaModal(null)}
        >
          <div
            className="w-full max-w-md glass-card rounded-2xl border border-white/15 bg-[#0b1326] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Fuel / TA Entries — {activeTaPeriod.shortLabel}
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  {activeTaRow.proName} • {activeTaPeriod.dateRange}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTaModal(null)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {lockedPeriods[activeTaPeriod.key] ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{activeTaPeriod.label} is locked — Fuel/TA entries are read-only.</span>
              </div>
            ) : (
              <form onSubmit={handleAddTaEntry} className="flex items-center gap-2">
                <input
                  type="text"
                  autoFocus
                  value={taInput}
                  onChange={(e) => setTaInput(e.target.value)}
                  placeholder="e.g. 13000 or 13000+11000"
                  className="flex-1 bg-[#070b16] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-gold font-mono"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-xl bg-gold text-dark-bg text-xs font-bold cursor-pointer"
                >
                  Add
                </button>
              </form>
            )}

            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {activeTaEntries.length === 0 ? (
                <p className="text-xs text-gray-500 text-center py-4">No fuel/TA entries added yet.</p>
              ) : (
                activeTaEntries.map((amt, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] border border-white/5 text-xs"
                  >
                    <span className="text-gray-400">Entry #{idx + 1}</span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-white">{fmtNum(amt)}</span>
                      {!lockedPeriods[activeTaPeriod.key] && (
                        <button
                          type="button"
                          onClick={() => handleRemoveTaEntry(idx)}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          title="Remove entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-white/10 text-xs">
              <span className="text-gray-400 font-semibold">
                Sum ({activeTaEntries.length} {activeTaEntries.length === 1 ? 'entry' : 'entries'}):
              </span>
              <span className="text-base font-black text-gold font-mono">
                {fmtNum(sumEntries(activeTaEntries))}
              </span>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setTaModal(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Individual PRO Report Modal */}
      {activeReportItem && (() => {
        const { draft, calc } = activeReportItem;
        const sumRun = PERIODS.reduce((s, p) => s + calc.tracker.running[p.key], 0);
        const sumBasic = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].basic, 0);
        const sumTa = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].ta, 0);
        const sumPaid = PERIODS.reduce((s, p) => s + calc.tracker.paid[p.key].total, 0);

        return (
          <div
            className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setReportRowId(null)}
          >
            <div
              className="w-full max-w-4xl max-h-[90vh] overflow-y-auto glass-card rounded-2xl border border-white/15 bg-[#0b1326] p-5 sm:p-6 space-y-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <h3 className="text-lg sm:text-xl font-extrabold text-white">
                    {draft.proName} — Individual Report
                  </h3>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {cycleSubtitle} • Standalone PRO Collection & TA
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportIndividualExcel(activeReportItem)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold transition cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportIndividualPDF(activeReportItem)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-400 text-xs font-bold transition cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportRowId(null)}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Master Details */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Basic Salary / Period</span>
                  <span className="text-base font-black text-white font-mono mt-0.5 block">{fmtNum(calc.basicSalary)}</span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Vehicle Allowed</span>
                  <span className="text-base font-black text-white mt-0.5 block">{calc.vehicleAllowed || '—'}</span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">TA Rate</span>
                  <span className="text-base font-black text-gold font-mono mt-0.5 block">{fmtRate(calc.tracker.taRate) || '—'}</span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Periods Entered</span>
                  <span className="text-base font-black text-sky-400 font-mono mt-0.5 block">{calc.review.numericCount} / 4</span>
                </div>
              </div>

              {/* Per-Period Tracker Table */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gold">
                  Per-Period Tracker Breakdown
                </h4>
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#0e1830] text-gray-300 uppercase text-[10px]">
                        <th className="py-2 px-3 text-left border border-white/10">Period</th>
                        <th className="py-2 px-3 text-right border border-white/10">Collection</th>
                        <th className="py-2 px-3 text-right border border-white/10">Running 20%</th>
                        <th className="py-2 px-3 text-right border border-white/10">Basic Paid</th>
                        <th className="py-2 px-3 text-right border border-white/10">Fuel / TA</th>
                        <th className="py-2 px-3 text-right border border-white/10">Total Paid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {PERIODS.map((p) => {
                        const paidP = calc.tracker.paid[p.key];
                        const entries = draft.taEntries[p.key] || [];
                        return (
                          <tr key={`ind_${p.key}`} className="hover:bg-white/[0.03]">
                            <td className="py-2 px-3 border border-white/5 font-semibold text-white">
                              {p.shortLabel}: <span className="text-gray-400 font-normal">{p.dateRange}</span>
                            </td>
                            <td className="py-2 px-3 border border-white/5 text-right font-mono text-gray-200">
                              {fmtNum(calc.tracker.collections[p.key])}
                            </td>
                            <td className="py-2 px-3 border border-white/5 text-right font-mono text-sky-400">
                              {fmtNum(calc.tracker.running[p.key])}
                            </td>
                            <td className="py-2 px-3 border border-white/5 text-right font-mono text-gray-200">
                              {fmtNum(paidP.basic)}
                              {paidP.isBasicOverridden && <span className="ml-1 text-[9px] text-amber-400">*</span>}
                            </td>
                            <td className="py-2 px-3 border border-white/5 text-right font-mono text-gray-200">
                              {fmtNum(paidP.ta)}
                              {entries.length > 1 && (
                                <span className="block text-[9px] text-gray-400">{entries.join(' + ')}</span>
                              )}
                            </td>
                            <td className="py-2 px-3 border border-white/5 text-right font-mono font-bold text-white">
                              {fmtNum(paidP.total)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#0e1830] font-bold text-white">
                        <td className="py-2 px-3 border border-white/10 uppercase">Total</td>
                        <td className="py-2 px-3 border border-white/10 text-right font-mono text-gold">
                          {fmtNum(calc.tracker.fourPeriodTotal)}
                        </td>
                        <td className="py-2 px-3 border border-white/10 text-right font-mono text-sky-400">{fmtNum(sumRun)}</td>
                        <td className="py-2 px-3 border border-white/10 text-right font-mono">{fmtNum(sumBasic)}</td>
                        <td className="py-2 px-3 border border-white/10 text-right font-mono">{fmtNum(sumTa)}</td>
                        <td className="py-2 px-3 border border-white/10 text-right font-mono">{fmtNum(sumPaid)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-between text-xs">
                    <span className="text-gray-400">Tracker Balance *</span>
                    <span className={`font-mono font-bold ${calc.tracker.balance < 0 ? 'text-rose-400' : 'text-amber-300'}`}>
                      {fmtNum(calc.tracker.balance)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-between text-xs">
                    <span className="text-gray-400">TA Rate</span>
                    <span className="font-mono font-bold text-white">{fmtRate(calc.tracker.taRate) || '—'}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-between text-xs">
                    <span className="text-gray-400">Max TA Eligible</span>
                    <span className={`font-mono font-bold ${calc.tracker.maxTaEligible !== null && calc.tracker.maxTaEligible < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {fmtNum(calc.tracker.maxTaEligible, true) || '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 4-Period Review Summary */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-400">
                  4-Period Review Summary
                </h4>
                <div className="overflow-hidden rounded-xl border border-white/10">
                  <table className="w-full text-xs border-collapse">
                    <tbody className="divide-y divide-white/5">
                      {[
                        ['4-Period Total (only if all 4 entered)', fmtNum(calc.review.fourPeriodTotal, true) || '—', 'text-gold'],
                        ['20% Allocation', fmtNum(calc.review.allocation20, true) || '—', 'text-sky-400'],
                        ['Basic Salary × 4', fmtNum(calc.basicSalary * 4), 'text-gray-200'],
                        ['Total Fuel / TA (P1 + P2 + P3 + P4)', fmtNum(calc.review.totalFuelTa), 'text-gray-200'],
                        ['Balance After Salary & Fuel/TA', fmtNum(calc.review.balance, true) || '—', calc.review.balance !== null && calc.review.balance < 0 ? 'text-rose-400' : 'text-amber-300'],
                        ['TA Rate', fmtRate(calc.review.taRate) || '—', 'text-white'],
                        ['Maximum TA Eligible', fmtNum(calc.review.maxTaEligible, true) || '—', calc.review.maxTaEligible !== null && calc.review.maxTaEligible < 0 ? 'text-rose-400' : 'text-emerald-400']
                      ].map(([label, val, color]) => (
                        <tr key={label} className="hover:bg-white/[0.03]">
                          <td className="py-2 px-3 text-gray-300">{label}</td>
                          <td className={`py-2 px-3 text-right font-mono font-bold ${color}`}>{val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mark Maximum TA Eligible Given */}
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-emerald-500/25 flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div>
                  <span className="text-xs font-bold text-white block">Maximum TA Eligible Payout Status</span>
                  <span className="text-[11px] text-gray-400">
                    {draft.taGiven
                      ? `Marked as Given (${fmtNum(isNum(draft.taGivenAmount) ? draft.taGivenAmount : calc.review.maxTaEligible, true)})${draft.taGivenAt ? ` on ${new Date(draft.taGivenAt).toLocaleDateString('en-IN')}` : ''}`
                      : calc.review.maxTaEligible === null
                        ? 'Complete all 4 period entries and Vehicle Allowed to enable ticking.'
                        : 'Tick the checkbox once Maximum TA Eligible has been paid.'}
                  </span>
                </div>
                <label
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition select-none ${
                    draft.taGiven
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 cursor-pointer'
                      : calc.review.maxTaEligible === null
                        ? 'bg-white/5 border-white/10 text-gray-500 opacity-50 cursor-not-allowed'
                        : 'bg-white/5 border-white/15 text-gray-200 hover:border-gold cursor-pointer'
                  }`}
                >
                  {togglingTaId === draft._id ? (
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  ) : (
                    <input
                      type="checkbox"
                      checked={Boolean(draft.taGiven)}
                      disabled={calc.review.maxTaEligible === null && !draft.taGiven}
                      onChange={() => handleToggleTaGiven(draft, calc)}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer disabled:cursor-not-allowed"
                    />
                  )}
                  <span>{draft.taGiven ? 'TA Given' : 'Mark TA Given'}</span>
                </label>
              </div>

              <p className="text-[11px] text-amber-300/80">
                * Exact sheet formula: <span className="font-mono">Running_P1 − Total_Paid_P1 − Total_Paid_P2 − Total_Paid_P3 − Total_Paid_P4</span>.
                Verify with finance whether cumulative 20% across P1–P4 should be used instead.
              </p>

              <div className="flex justify-end pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setReportRowId(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Focused Single-Period Options & Edit Modal (Period 1..4) */}
      {activePeriodKey && (() => {
        const period = PERIODS.find((p) => p.key === activePeriodKey);
        if (!period) return null;
        const isLocked = Boolean(lockedPeriods[period.key]);
        const pTotCol = totals.tracker[period.key];
        const pTotRun = totals.tracker[`run${period.shortLabel}`];
        const pTotPaid = totals.tracker.paid[period.key];

        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setActivePeriodKey(null)}
          >
            <div
              className="w-full max-w-5xl max-h-[90vh] overflow-y-auto glass-card rounded-2xl border border-white/15 bg-[#0b1326] p-5 sm:p-6 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg sm:text-xl font-extrabold text-white">
                      {period.label} — <span className="text-gold">{period.dateRange}</span>
                    </h3>
                    {isLocked && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                        <Lock className="w-3 h-3" /> Locked
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {cycleSubtitle} • {isLocked ? 'Locked — read-only until unlocked' : 'Edit collections, Basic Salary, Fuel/TA entries & export report'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleTogglePeriodLock(period.key)}
                    disabled={togglingLockKey === period.key}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-60 ${
                      isLocked
                        ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 text-amber-300'
                        : 'bg-white/5 hover:bg-white/15 border-white/15 text-gray-200'
                    }`}
                    title={isLocked ? `Unlock ${period.label} to allow editing` : `Lock ${period.label} to prevent changes`}
                  >
                    {togglingLockKey === period.key ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isLocked ? (
                      <Unlock className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>{isLocked ? 'Unlock Period' : 'Lock Period'}</span>
                  </button>
                  {dirtyCount > 0 && !isLocked && (
                    <button
                      type="button"
                      onClick={handleSaveAll}
                      disabled={savingAll}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-dark-bg text-xs font-bold transition cursor-pointer disabled:opacity-60"
                    >
                      {savingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>Save All ({dirtyCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleExportPeriodExcel(period)}
                    disabled={rows.length === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportPeriodPDF(period)}
                    disabled={rows.length === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-400 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePeriodKey(null)}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 4 Summary Tiles for This Period */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Total Collection</span>
                  <span className="text-base font-black text-gold font-mono mt-0.5 block">{fmtNum(pTotCol)}</span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Running 20%</span>
                  <span className="text-base font-black text-sky-400 font-mono mt-0.5 block">{fmtNum(pTotRun)}</span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Total Fuel / TA</span>
                  <span className="text-base font-black text-white font-mono mt-0.5 block">{fmtNum(pTotPaid.ta)}</span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Total Paid (Basic + TA)</span>
                  <span className="text-base font-black text-emerald-400 font-mono mt-0.5 block">{fmtNum(pTotPaid.total)}</span>
                </div>
              </div>

              {/* Single-Period Table */}
              {computedRows.length === 0 ? (
                <div className="p-8 text-center rounded-xl bg-white/[0.02] border border-white/10 text-xs text-gray-400">
                  No PRO records in this cycle yet. Add a PRO first.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-xs border-collapse whitespace-nowrap">
                    <thead>
                      <tr className="bg-[#0e1830] text-gray-300 uppercase text-[10px]">
                        <th className="py-2.5 px-3 text-left border border-white/10">PRO Name</th>
                        <th className="py-2.5 px-2.5 text-center border border-white/10">Vehicle</th>
                        <th className="py-2.5 px-2.5 text-right border border-white/10 text-gold">Collection</th>
                        <th className="py-2.5 px-2.5 text-right border border-white/10 text-sky-400">Running 20%</th>
                        <th className="py-2.5 px-2.5 text-right border border-white/10">Basic Paid</th>
                        <th className="py-2.5 px-2.5 text-right border border-white/10">Fuel / TA</th>
                        <th className="py-2.5 px-2.5 text-right border border-white/10 text-emerald-400">Total Paid</th>
                        <th className="py-2.5 px-2.5 text-center border border-white/10">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {computedRows.map(({ draft, calc }) => {
                        const paidP = calc.tracker.paid[period.key];
                        const entries = draft.taEntries[period.key] || [];
                        return (
                          <tr key={`pm_${draft._id}`} className={`hover:bg-white/[0.03] ${draft.dirty ? 'bg-gold/[0.04]' : ''}`}>
                            <td className="py-2 px-3 border border-white/5 font-bold text-white">{draft.proName}</td>
                            <td className="py-2 px-2.5 border border-white/5 text-center text-gray-300">
                              {calc.vehicleAllowed || '—'}
                            </td>
                            <td className="py-1.5 px-2 border border-white/5 text-right">
                              <input
                                type="number"
                                step="any"
                                disabled={isLocked}
                                value={draft.collections[period.key]}
                                placeholder="0"
                                onChange={(e) =>
                                  updateRowField(draft._id, (r) => ({
                                    ...r,
                                    collections: { ...r.collections, [period.key]: e.target.value }
                                  }))
                                }
                                className={`${inputBase} w-28 text-right font-mono disabled:opacity-50 disabled:cursor-not-allowed`}
                              />
                            </td>
                            <td className="py-2 px-2.5 border border-white/5 text-right font-mono text-sky-400">
                              {fmtNum(calc.tracker.running[period.key])}
                            </td>
                            <td className="py-1.5 px-2 border border-white/5 text-right">
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  step="any"
                                  disabled={isLocked}
                                  value={
                                    draft.basicOverrides[period.key] !== null && draft.basicOverrides[period.key] !== undefined
                                      ? draft.basicOverrides[period.key]
                                      : calc.basicSalary
                                  }
                                  onChange={(e) =>
                                    updateRowField(draft._id, (r) => ({
                                      ...r,
                                      basicOverrides: {
                                        ...r.basicOverrides,
                                        [period.key]: e.target.value === '' ? null : e.target.value
                                      }
                                    }))
                                  }
                                  className={`${inputBase} w-24 text-right font-mono disabled:opacity-50 disabled:cursor-not-allowed ${
                                    paidP.isBasicOverridden ? 'border-amber-500/60 text-amber-300' : 'text-gray-200'
                                  }`}
                                />
                                {paidP.isBasicOverridden && !isLocked && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRowField(draft._id, (r) => ({
                                        ...r,
                                        basicOverrides: { ...r.basicOverrides, [period.key]: null }
                                      }))
                                    }
                                    title="Reset to Basic Salary"
                                    className="text-amber-400 hover:text-white cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-1.5 px-2 border border-white/5 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setTaModal({ rowId: draft._id, periodKey: period.key });
                                  setTaInput('');
                                }}
                                className="min-w-[80px] px-2.5 py-1 rounded bg-[#070b16] border border-white/10 hover:border-gold text-right font-mono text-white transition cursor-pointer"
                                title={entries.length > 0 ? `${entries.join(' + ')} (click to edit)` : 'Click to add Fuel/TA entries'}
                              >
                                {fmtNum(paidP.ta)}
                                {entries.length > 1 && <span className="ml-1 text-[9px] text-gold">({entries.length})</span>}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 border border-white/5 text-right font-mono font-bold text-emerald-400">
                              {fmtNum(paidP.total)}
                            </td>
                            <td className="py-1.5 px-2 border border-white/5 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setReportRowId(draft._id)}
                                  className="p-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 transition cursor-pointer"
                                  title="View individual report"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveRow(draft)}
                                  disabled={savingId === draft._id || !draft.dirty}
                                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                                    draft.dirty
                                      ? 'bg-gold text-dark-bg hover:bg-amber-400'
                                      : 'bg-white/5 text-gray-500 cursor-not-allowed'
                                  }`}
                                  title={draft.dirty ? 'Save changes' : 'No unsaved changes'}
                                >
                                  {savingId === draft._id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#0e1830] font-bold text-white border-t-2 border-gold/40">
                        <td className="py-2.5 px-3 border border-white/10 uppercase">Totals</td>
                        <td className="py-2.5 px-2.5 border border-white/10" />
                        <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-gold">{fmtNum(pTotCol)}</td>
                        <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-sky-400">{fmtNum(pTotRun)}</td>
                        <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(pTotPaid.basic)}</td>
                        <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono">{fmtNum(pTotPaid.ta)}</td>
                        <td className="py-2.5 px-2.5 border border-white/10 text-right font-mono text-emerald-400">{fmtNum(pTotPaid.total)}</td>
                        <td className="py-2.5 px-2.5 border border-white/10" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {/* Footer */}
              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <span className="text-[11px] text-gray-400">
                  Switch period:
                  {' '}
                  {PERIODS.map((p) => (
                    <button
                      key={`sw_${p.key}`}
                      type="button"
                      onClick={() => setActivePeriodKey(p.key)}
                      className={`ml-1.5 px-2 py-0.5 rounded font-bold cursor-pointer transition ${
                        p.key === activePeriodKey ? 'bg-gold text-dark-bg' : 'bg-white/5 text-gray-300 hover:bg-white/15'
                      }`}
                    >
                      {p.shortLabel}
                    </button>
                  ))}
                </span>
                <button
                  type="button"
                  onClick={() => setActivePeriodKey(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Start Next 4 Periods Confirmation & Edit Modal */}
      {nextCycleModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !startingCycle && setNextCycleModal(null)}
        >
          <form
            onSubmit={handleConfirmNextCycle}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[88vh] flex flex-col glass-card rounded-2xl border border-white/15 bg-[#0b1326] p-5 sm:p-6 gap-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-white">
                  Start <span className="text-gold">Cycle {nextCycleModal.nextNum}</span> (Next 4 Periods)
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Confirm or edit PRO Name, Basic Salary, and Vehicle Allowed for the new cycle. Collections and Fuel/TA start blank.
                </p>
              </div>
              <button
                type="button"
                disabled={startingCycle}
                onClick={() => setNextCycleModal(null)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto overflow-x-auto flex-1 rounded-xl border border-white/10">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-[#0e1830] z-10">
                  <tr className="text-gray-300 uppercase text-[10px]">
                    <th className="py-2.5 px-2.5 text-center border border-white/10 w-10">
                      <input
                        type="checkbox"
                        checked={nextCycleModal.pros.length > 0 && nextCycleModal.pros.every((p) => p.include)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setNextCycleModal((prev) => ({
                            ...prev,
                            pros: prev.pros.map((p) => ({ ...p, include: checked }))
                          }));
                        }}
                        className="w-3.5 h-3.5 accent-emerald-500 cursor-pointer"
                        title="Select / deselect all"
                      />
                    </th>
                    <th className="py-2.5 px-3 text-left border border-white/10">PRO Name</th>
                    <th className="py-2.5 px-3 text-right border border-white/10 w-36">Basic Salary</th>
                    <th className="py-2.5 px-3 text-center border border-white/10 w-36">Vehicle Allowed</th>
                    <th className="py-2.5 px-2 text-center border border-white/10 w-12" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {nextCycleModal.pros.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-gray-400">
                        No PRO rows yet. Click <strong className="text-gold">+ Add PRO Row</strong> below or create an empty cycle.
                      </td>
                    </tr>
                  ) : (
                    nextCycleModal.pros.map((p, idx) => (
                      <tr key={p.tempId} className={p.include ? 'hover:bg-white/[0.03]' : 'opacity-45'}>
                        <td className="py-1.5 px-2.5 text-center border border-white/5">
                          <input
                            type="checkbox"
                            checked={p.include}
                            onChange={(e) =>
                              setNextCycleModal((prev) => ({
                                ...prev,
                                pros: prev.pros.map((row, i) => (i === idx ? { ...row, include: e.target.checked } : row))
                              }))
                            }
                            className="w-3.5 h-3.5 accent-emerald-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-1.5 px-2 border border-white/5">
                          <input
                            type="text"
                            value={p.proName}
                            onChange={(e) =>
                              setNextCycleModal((prev) => ({
                                ...prev,
                                pros: prev.pros.map((row, i) => (i === idx ? { ...row, proName: e.target.value } : row))
                              }))
                            }
                            placeholder="PRO Name"
                            className={`${inputBase} w-full font-semibold`}
                          />
                        </td>
                        <td className="py-1.5 px-2 border border-white/5 text-right">
                          <input
                            type="number"
                            step="any"
                            value={p.basicSalary}
                            onChange={(e) =>
                              setNextCycleModal((prev) => ({
                                ...prev,
                                pros: prev.pros.map((row, i) => (i === idx ? { ...row, basicSalary: e.target.value } : row))
                              }))
                            }
                            placeholder="0"
                            className={`${inputBase} w-full text-right font-mono`}
                          />
                        </td>
                        <td className="py-1.5 px-2 border border-white/5 text-center">
                          <select
                            value={p.vehicleAllowed}
                            onChange={(e) =>
                              setNextCycleModal((prev) => ({
                                ...prev,
                                pros: prev.pros.map((row, i) => (i === idx ? { ...row, vehicleAllowed: e.target.value } : row))
                              }))
                            }
                            className={`${inputBase} w-full text-center`}
                          >
                            <option value="">—</option>
                            <option value="Yes">Yes (50%)</option>
                            <option value="No">No (100%)</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2 border border-white/5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setNextCycleModal((prev) => ({
                                ...prev,
                                pros: prev.pros.filter((_, i) => i !== idx)
                              }))
                            }
                            className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                            title="Remove row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() =>
                  setNextCycleModal((prev) => ({
                    ...prev,
                    pros: [
                      ...prev.pros,
                      { tempId: `new_${Date.now()}_${Math.random()}`, include: true, proName: '', basicSalary: '', vehicleAllowed: '' }
                    ]
                  }))
                }
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 text-xs font-bold transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-gold" />
                <span>Add PRO Row</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={startingCycle}
                  onClick={() => setNextCycleModal(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/15 text-gray-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={startingCycle}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-dark-bg text-xs font-bold transition cursor-pointer disabled:opacity-60"
                >
                  {startingCycle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>Create Cycle {nextCycleModal.nextNum}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ProCollectionTA;
