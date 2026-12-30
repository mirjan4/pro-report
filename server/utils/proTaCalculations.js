/**
 * Pure calculation engine for the standalone PRO Collection & TA module.
 * Zero dependencies on any existing software module or database model.
 */

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Generates the 4 consecutive periods for any cycle number (1, 2, 3, ...).
 * Cycle 1: 01–26 Dec 2026, 27 Dec 2026 – 26 Jan 2027, 27 Jan 2027 – 24 Feb 2027, 25 Feb 2027 – 26 Mar 2027
 * Cycle 2+: 27th to 26th consecutively, except February uses 24th as cutoff (27 Jan – 24 Feb, 25 Feb – 26 Mar).
 */
function getPeriodsForCycle(cycleNumber = 1) {
  const c = Math.max(1, parseInt(cycleNumber, 10) || 1);
  if (c === 1) {
    return [
      { key: 'p1', label: 'Period 1', shortLabel: 'P1', dateRange: '01–26 Dec 2026' },
      { key: 'p2', label: 'Period 2', shortLabel: 'P2', dateRange: '27 Dec 2026 – 26 Jan 2027' },
      { key: 'p3', label: 'Period 3', shortLabel: 'P3', dateRange: '27 Jan 2027 – 24 Feb 2027' },
      { key: 'p4', label: 'Period 4', shortLabel: 'P4', dateRange: '25 Feb 2027 – 26 Mar 2027' }
    ];
  }
  const monthOffset = (c - 2) * 4;
  return ['p1', 'p2', 'p3', 'p4'].map((key, i) => {
    const startRef = new Date(Date.UTC(2027, 2 + monthOffset + i, 1));
    const endRef = new Date(Date.UTC(2027, 2 + monthOffset + i + 1, 1));
    // February cutoff is the 24th (next period starts on the 25th)
    const startDay = startRef.getUTCMonth() === 1 ? 25 : 27;
    const endDay = endRef.getUTCMonth() === 1 ? 24 : 26;
    const sLbl = `${startDay} ${SHORT_MONTHS[startRef.getUTCMonth()]} ${startRef.getUTCFullYear()}`;
    const eLbl = `${endDay} ${SHORT_MONTHS[endRef.getUTCMonth()]} ${endRef.getUTCFullYear()}`;
    return {
      key,
      label: `Period ${i + 1}`,
      shortLabel: `P${i + 1}`,
      dateRange: `${sLbl} – ${eLbl}`
    };
  });
}

function getCycleSummaryLabel(cycleNumber = 1) {
  const c = Math.max(1, parseInt(cycleNumber, 10) || 1);
  if (c === 1) return `Dec '26 – Mar '27`;
  const monthOffset = (c - 2) * 4;
  const start = new Date(Date.UTC(2027, 2 + monthOffset, 1));
  const end = new Date(Date.UTC(2027, 2 + monthOffset + 4, 1));
  return `${SHORT_MONTHS[start.getUTCMonth()]} '${String(start.getUTCFullYear()).slice(2)} – ${SHORT_MONTHS[end.getUTCMonth()]} '${String(end.getUTCFullYear()).slice(2)}`;
}

const PERIODS = getPeriodsForCycle(1);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const parseNullableNumber = (v) => {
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
  return arr.reduce((sum, val) => sum + (isNum(val) ? val : 0), 0);
};

function computeProRow(record) {
  const basicSalary = numOrZero(record.basicSalary);
  const vehicleAllowed = record.vehicleAllowed === 'Yes' || record.vehicleAllowed === 'No'
    ? record.vehicleAllowed
    : '';
  const taRate = mapTaRate(vehicleAllowed);

  const cols = {
    p1: parseNullableNumber(record.collections?.p1),
    p2: parseNullableNumber(record.collections?.p2),
    p3: parseNullableNumber(record.collections?.p3),
    p4: parseNullableNumber(record.collections?.p4)
  };

  const basicOverrides = {
    p1: parseNullableNumber(record.basicOverrides?.p1),
    p2: parseNullableNumber(record.basicOverrides?.p2),
    p3: parseNullableNumber(record.basicOverrides?.p3),
    p4: parseNullableNumber(record.basicOverrides?.p4)
  };

  const taEntries = {
    p1: Array.isArray(record.taEntries?.p1) ? record.taEntries.p1.filter(isNum) : [],
    p2: Array.isArray(record.taEntries?.p2) ? record.taEntries.p2.filter(isNum) : [],
    p3: Array.isArray(record.taEntries?.p3) ? record.taEntries.p3.filter(isNum) : [],
    p4: Array.isArray(record.taEntries?.p4) ? record.taEntries.p4.filter(isNum) : []
  };

  // =========================================================
  // 3. Per-Period Tracker Logic ("TRACKER ." sheet logic)
  // =========================================================
  const trackerCollections = {
    p1: numOrZero(cols.p1),
    p2: numOrZero(cols.p2),
    p3: numOrZero(cols.p3),
    p4: numOrZero(cols.p4)
  };

  const trackerFourPeriodTotal =
    trackerCollections.p1 +
    trackerCollections.p2 +
    trackerCollections.p3 +
    trackerCollections.p4;

  const runningAllocation = {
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

  // Exact sheet formula:
  // Running_P1 - Total_Paid_P1 - Total_Paid_P2 - Total_Paid_P3 - Total_Paid_P4
  // (Verify with finance whether cumulative 20% across P1..P4 should be used instead.)
  const trackerBalance =
    runningAllocation.p1 -
    paid.p1.total -
    paid.p2.total -
    paid.p3.total -
    paid.p4.total;

  const trackerTaRate = taRate;
  const trackerMaxTaEligible =
    trackerTaRate === null ? null : trackerBalance * trackerTaRate;

  // =========================================================
  // 4. 4-Period Review Logic ("PRO Collection & TA" sheet logic)
  // =========================================================
  const numericCount = [cols.p1, cols.p2, cols.p3, cols.p4].filter(isNum).length;

  const reviewFourPeriodTotal =
    numericCount === 4 ? (cols.p1 + cols.p2 + cols.p3 + cols.p4) : null;

  const reviewAllocation20 =
    reviewFourPeriodTotal !== null ? reviewFourPeriodTotal * 0.2 : null;

  const totalFuelTa = paid.p1.ta + paid.p2.ta + paid.p3.ta + paid.p4.ta;

  const reviewBalance =
    reviewAllocation20 !== null
      ? reviewAllocation20 - (basicSalary * 4) - totalFuelTa
      : null;

  const reviewTaRate = taRate;

  const reviewMaxTaEligible =
    reviewBalance === null || reviewTaRate === null
      ? null
      : reviewBalance * reviewTaRate;

  return {
    _id: record._id,
    proName: record.proName,
    basicSalary,
    vehicleAllowed,
    sortOrder: record.sortOrder || 0,
    cycleNumber: record.cycleNumber || 1,
    taGiven: Boolean(record.taGiven),
    taGivenAmount: parseNullableNumber(record.taGivenAmount),
    taGivenAt: record.taGivenAt || null,
    collections: cols,
    basicOverrides,
    taEntries,
    tracker: {
      collections: trackerCollections,
      fourPeriodTotal: trackerFourPeriodTotal,
      running: runningAllocation,
      paid,
      balanceAfterSalaryAndTa: trackerBalance,
      taRate: trackerTaRate,
      maxTaEligible: trackerMaxTaEligible
    },
    review: {
      collections: cols,
      enteredPeriodCount: numericCount,
      fourPeriodTotal: reviewFourPeriodTotal,
      allocation20: reviewAllocation20,
      totalFuelTa,
      balanceAfterSalaryAndTa: reviewBalance,
      taRate: reviewTaRate,
      maxTaEligible: reviewMaxTaEligible
    }
  };
}

function sumNullable(values) {
  const nums = values.filter(isNum);
  if (nums.length === 0) return null;
  return nums.reduce((s, v) => s + v, 0);
}

function computeTotals(rows) {
  const sumAlways = (getter) => rows.reduce((s, r) => s + numOrZero(getter(r)), 0);

  return {
    basicSalary: sumAlways((r) => r.basicSalary),
    tracker: {
      collections: {
        p1: sumAlways((r) => r.tracker.collections.p1),
        p2: sumAlways((r) => r.tracker.collections.p2),
        p3: sumAlways((r) => r.tracker.collections.p3),
        p4: sumAlways((r) => r.tracker.collections.p4)
      },
      fourPeriodTotal: sumAlways((r) => r.tracker.fourPeriodTotal),
      running: {
        p1: sumAlways((r) => r.tracker.running.p1),
        p2: sumAlways((r) => r.tracker.running.p2),
        p3: sumAlways((r) => r.tracker.running.p3),
        p4: sumAlways((r) => r.tracker.running.p4)
      },
      paid: {
        p1: {
          basic: sumAlways((r) => r.tracker.paid.p1.basic),
          ta: sumAlways((r) => r.tracker.paid.p1.ta),
          total: sumAlways((r) => r.tracker.paid.p1.total)
        },
        p2: {
          basic: sumAlways((r) => r.tracker.paid.p2.basic),
          ta: sumAlways((r) => r.tracker.paid.p2.ta),
          total: sumAlways((r) => r.tracker.paid.p2.total)
        },
        p3: {
          basic: sumAlways((r) => r.tracker.paid.p3.basic),
          ta: sumAlways((r) => r.tracker.paid.p3.ta),
          total: sumAlways((r) => r.tracker.paid.p3.total)
        },
        p4: {
          basic: sumAlways((r) => r.tracker.paid.p4.basic),
          ta: sumAlways((r) => r.tracker.paid.p4.ta),
          total: sumAlways((r) => r.tracker.paid.p4.total)
        }
      },
      balanceAfterSalaryAndTa: sumAlways((r) => r.tracker.balanceAfterSalaryAndTa),
      taRate: null, // Leave TA Rate total blank/null
      maxTaEligible: sumNullable(rows.map((r) => r.tracker.maxTaEligible))
    },
    review: {
      collections: {
        p1: sumNullable(rows.map((r) => r.review.collections.p1)),
        p2: sumNullable(rows.map((r) => r.review.collections.p2)),
        p3: sumNullable(rows.map((r) => r.review.collections.p3)),
        p4: sumNullable(rows.map((r) => r.review.collections.p4))
      },
      fourPeriodTotal: sumNullable(rows.map((r) => r.review.fourPeriodTotal)),
      allocation20: sumNullable(rows.map((r) => r.review.allocation20)),
      totalFuelTa: sumAlways((r) => r.review.totalFuelTa),
      balanceAfterSalaryAndTa: sumNullable(rows.map((r) => r.review.balanceAfterSalaryAndTa)),
      taRate: null, // Leave TA Rate total blank/null
      maxTaEligible: sumNullable(rows.map((r) => r.review.maxTaEligible)),
      taGivenCount: rows.filter((r) => r.taGiven).length,
      taGivenAmount: sumNullable(rows.filter((r) => r.taGiven).map((r) => (
        isNum(r.taGivenAmount) ? r.taGivenAmount : r.review.maxTaEligible
      )))
    }
  };
}

module.exports = {
  PERIODS,
  getPeriodsForCycle,
  getCycleSummaryLabel,
  mapTaRate,
  parseNullableNumber,
  computeProRow,
  computeTotals
};
