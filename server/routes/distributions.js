const express = require('express');
const router = express.Router();
const Distribution = require('../models/Distribution');
const Collection = require('../models/Collection');
const { protect, adminOnly } = require('../middleware/auth');

const MONTHS_CALENDAR_MAP = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function getDistributionDate(doc) {
  if (doc.date) return new Date(doc.date);
  const mIdx = MONTHS_CALENDAR_MAP.indexOf(doc.month);
  const yr = Number(doc.year) || 2024;
  return new Date(Date.UTC(yr, mIdx >= 0 ? mIdx : 0, 1));
}

function resolveDistributionDuration(query = {}) {
  const { periodType = 'financialYear', financialYear, startMonth, endMonth } = query;
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonthIdx = now.getUTCMonth(); // 0-11

  // 1. thisMonth
  if (periodType === 'thisMonth') {
    const start = new Date(Date.UTC(currentYear, currentMonthIdx, 1, 0, 0, 0));
    const end = new Date(Date.UTC(currentYear, currentMonthIdx + 1, 0, 23, 59, 59, 999));
    const mName = MONTHS_CALENDAR_MAP[currentMonthIdx];
    return {
      periodType: 'thisMonth',
      startDate: start,
      endDate: end,
      periodLabel: `${mName} ${currentYear}`,
      monthsList: [{ month: mName, year: currentYear }]
    };
  }

  // 2. prevMonth
  if (periodType === 'prevMonth') {
    const prevDate = new Date(Date.UTC(currentYear, currentMonthIdx - 1, 1, 0, 0, 0));
    const start = prevDate;
    const end = new Date(Date.UTC(currentYear, currentMonthIdx, 0, 23, 59, 59, 999));
    const mName = MONTHS_CALENDAR_MAP[prevDate.getUTCMonth()];
    const y = prevDate.getUTCFullYear();
    return {
      periodType: 'prevMonth',
      startDate: start,
      endDate: end,
      periodLabel: `${mName} ${y}`,
      monthsList: [{ month: mName, year: y }]
    };
  }

  // 3. last3Months / last6Months / last12Months (completed months, excluding current month)
  if (periodType === 'last3Months' || periodType === 'last6Months' || periodType === 'last12Months') {
    const num = periodType === 'last3Months' ? 3 : (periodType === 'last6Months' ? 6 : 12);
    const start = new Date(Date.UTC(currentYear, currentMonthIdx - num, 1, 0, 0, 0));
    const end = new Date(Date.UTC(currentYear, currentMonthIdx, 0, 23, 59, 59, 999));
    const monthsList = [];
    for (let i = 0; i < num; i++) {
      const d = new Date(Date.UTC(currentYear, currentMonthIdx - num + i, 1));
      const mName = MONTHS_CALENDAR_MAP[d.getUTCMonth()];
      const y = d.getUTCFullYear();
      monthsList.push({ month: mName, year: y });
    }
    const firstM = monthsList[0];
    const lastM = monthsList[monthsList.length - 1];
    return {
      periodType,
      startDate: start,
      endDate: end,
      periodLabel: `Last ${num} Months (${firstM.month.substring(0, 3)} '${String(firstM.year).substring(2)} - ${lastM.month.substring(0, 3)} '${String(lastM.year).substring(2)})`,
      monthsList
    };
  }

  // 4. custom (Month Range)
  if (periodType === 'custom') {
    let start, end;
    if (startMonth && endMonth) {
      const [sY, sM] = startMonth.split('-').map(Number);
      const [eY, eM] = endMonth.split('-').map(Number);
      start = new Date(Date.UTC(sY, sM - 1, 1, 0, 0, 0));
      end = new Date(Date.UTC(eY, eM, 0, 23, 59, 59, 999));
    } else {
      start = new Date(Date.UTC(currentYear, 0, 1, 0, 0, 0));
      end = new Date(Date.UTC(currentYear, 11, 31, 23, 59, 59, 999));
    }

    const monthsList = [];
    const cur = new Date(start);
    while (cur <= end) {
      const mName = MONTHS_CALENDAR_MAP[cur.getUTCMonth()];
      const y = cur.getUTCFullYear();
      monthsList.push({ month: mName, year: y });
      cur.setUTCMonth(cur.getUTCMonth() + 1);
    }
    return {
      periodType: 'custom',
      startDate: start,
      endDate: end,
      periodLabel: `Custom Range (${startMonth || ''} to ${endMonth || ''})`,
      monthsList
    };
  }

  // 5. financialYear / Default
  if (financialYear === 'all') {
    return {
      periodType: 'financialYear',
      isAll: true,
      periodLabel: 'All Financial Years',
      monthsList: []
    };
  }

  let startYear;
  if (financialYear) {
    startYear = parseInt(financialYear);
    if (isNaN(startYear)) startYear = currentMonthIdx >= 3 ? currentYear : currentYear - 1;
  } else {
    startYear = currentMonthIdx >= 3 ? currentYear : currentYear - 1;
  }

  const endYear = startYear + 1;
  const start = new Date(Date.UTC(startYear, 3, 1, 0, 0, 0)); // April 1
  const end = new Date(Date.UTC(endYear, 2, 31, 23, 59, 59, 999)); // March 31
  const monthsList = [];
  for (let i = 0; i < 12; i++) {
    const calIdx = (3 + i) % 12;
    const y = calIdx >= 3 ? startYear : endYear;
    monthsList.push({
      month: MONTHS_CALENDAR_MAP[calIdx],
      year: y
    });
  }

  return {
    periodType: 'financialYear',
    startDate: start,
    endDate: end,
    periodLabel: `FY ${startYear}-${String(endYear).substring(2)}`,
    monthsList
  };
}

// GET /api/distributions/report - Aggregated Distribution Report with Collections & Balances
router.get('/report', protect, async (req, res) => {
  try {
    const { sort = 'desc' } = req.query;
    const duration = resolveDistributionDuration(req.query);

    // 1. Fetch distribution documents
    const rawDistDocs = await Distribution.find({}).lean();

    // Ensure valid date on all docs and compute totalDistributed
    const allDistDocs = rawDistDocs.map(doc => {
      const date = getDistributionDate(doc);
      const totalDistributed = (doc.distributions || []).reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
      return {
        ...doc,
        date,
        totalDistributed
      };
    });

    // Filter distributions matching duration
    const distDocs = allDistDocs.filter(doc => {
      if (duration.isAll) return true;
      if (!duration.startDate || !duration.endDate) return true;
      const t = doc.date.getTime();
      return t >= duration.startDate.getTime() && t <= duration.endDate.getTime();
    });

    // 2. Query collections (Takaful 'amount', 'additionalAmount', and grand 'totalAmount')
    const colFilter = {};
    if (!duration.isAll && duration.startDate && duration.endDate) {
      const orClauses = [
        { date: { $gte: duration.startDate, $lte: duration.endDate } }
      ];
      if (duration.monthsList && duration.monthsList.length > 0) {
        duration.monthsList.forEach(m => {
          if (m.year && m.month) {
            orClauses.push({ year: m.year, month: m.month });
          }
        });
      }
      colFilter.$or = orClauses;
    }
    const collections = await Collection.find(colFilter, 'month year amount additionalAmount totalAmount date').lean();

    // Map: "Month_Year" -> sum of takaful amounts & grand total amounts
    const takafulMap = {};
    const grandTotalMap = {};
    const additionalMap = {};

    collections.forEach(c => {
      const key = `${c.month}_${c.year}`;
      const takafulAmt = Number(c.amount) || 0;
      const additionalAmt = Number(c.additionalAmount) || 0;
      const totalAmt = Number(c.totalAmount) || (takafulAmt + additionalAmt);

      takafulMap[key] = (takafulMap[key] || 0) + takafulAmt;
      grandTotalMap[key] = (grandTotalMap[key] || 0) + totalAmt;
      additionalMap[key] = (additionalMap[key] || 0) + additionalAmt;
    });

    // 3. Combine distributions with monthly collections
    const enrichedRecords = distDocs.map(doc => {
      const key = `${doc.month}_${doc.year}`;
      const takafulCollection = takafulMap[key] || 0;
      const grandTotalCollection = grandTotalMap[key] || 0;
      const additionalCollection = additionalMap[key] || 0;
      
      // Accounting principle: Distributions are made strictly from Takaful Collection.
      // Remaining Takaful Balance is retained in the core Takaful fund.
      const remainingBalance = takafulCollection - doc.totalDistributed;
      const distributionRate = takafulCollection > 0
        ? Number(((doc.totalDistributed / takafulCollection) * 100).toFixed(1))
        : 0;

      // Find top project/head for this month
      let topHead = null;
      if (doc.distributions && doc.distributions.length > 0) {
        const sortedHeads = [...doc.distributions].sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
        if (sortedHeads[0] && Number(sortedHeads[0].amount) > 0) {
          topHead = {
            head: sortedHeads[0].head,
            amount: Number(sortedHeads[0].amount) || 0
          };
        }
      }

      return {
        ...doc,
        distributions: (doc.distributions || []).filter(d => Number(d.amount || 0) > 0),
        takafulCollection,
        grandTotalCollection,
        additionalCollection,
        remainingBalance,
        distributionRate,
        topHead
      };
    });

    // 4. Sort records by date according to requested direction
    const sortDir = sort === 'asc' ? 1 : -1;
    enrichedRecords.sort((a, b) => {
      const timeA = new Date(a.date).getTime();
      const timeB = new Date(b.date).getTime();
      return sortDir === 1 ? timeA - timeB : timeB - timeA;
    });

    // Chronological order for trend charts (oldest to newest)
    const chronologicalRecords = [...enrichedRecords].sort((a, b) => {
      return new Date(a.date).getTime() - new Date(b.date).getTime();
    });

    // 5. Calculate Summary & Averages
    const distributionCount = enrichedRecords.length;
    const totalDistributed = enrichedRecords.reduce((sum, r) => sum + r.totalDistributed, 0);
    const totalTakafulCollection = enrichedRecords.reduce((sum, r) => sum + r.takafulCollection, 0);
    const totalGrandCollection = enrichedRecords.reduce((sum, r) => sum + r.grandTotalCollection, 0);
    const totalRemainingBalance = totalTakafulCollection - totalDistributed;

    const monthlyAverageDistributed = distributionCount > 0
      ? Math.round(totalDistributed / distributionCount)
      : 0;
    const monthlyAverageTakafulCollection = distributionCount > 0
      ? Math.round(totalTakafulCollection / distributionCount)
      : 0;
    const monthlyAverageGrandCollection = distributionCount > 0
      ? Math.round(totalGrandCollection / distributionCount)
      : 0;
    const averageDistributionRate = totalTakafulCollection > 0
      ? Number(((totalDistributed / totalTakafulCollection) * 100).toFixed(1))
      : 0;

    // Highest and lowest distributed month
    let highestMonth = null;
    let lowestMonth = null;
    if (enrichedRecords.length > 0) {
      const sortedByAmount = [...enrichedRecords].sort((a, b) => b.totalDistributed - a.totalDistributed);
      highestMonth = {
        month: sortedByAmount[0].month,
        year: sortedByAmount[0].year,
        amount: sortedByAmount[0].totalDistributed,
        takafulCollection: sortedByAmount[0].takafulCollection,
        grandTotalCollection: sortedByAmount[0].grandTotalCollection
      };
      const nonZero = sortedByAmount.filter(r => r.totalDistributed > 0);
      const lowestDoc = nonZero.length > 0 ? nonZero[nonZero.length - 1] : sortedByAmount[sortedByAmount.length - 1];
      lowestMonth = {
        month: lowestDoc.month,
        year: lowestDoc.year,
        amount: lowestDoc.totalDistributed,
        takafulCollection: lowestDoc.takafulCollection,
        grandTotalCollection: lowestDoc.grandTotalCollection
      };
    }

    // 6. Aggregate Project / Head Breakdown
    const headTotals = {};
    enrichedRecords.forEach(r => {
      (r.distributions || []).forEach(d => {
        headTotals[d.head] = (headTotals[d.head] || 0) + (Number(d.amount) || 0);
      });
    });

    const headBreakdown = Object.entries(headTotals).map(([head, totalAmount]) => {
      const monthlyAverage = distributionCount > 0 ? Math.round(totalAmount / distributionCount) : 0;
      const percentage = totalDistributed > 0 ? Number(((totalAmount / totalDistributed) * 100).toFixed(1)) : 0;
      return {
        head,
        totalAmount,
        monthlyAverage,
        percentage
      };
    }).sort((a, b) => b.totalAmount - a.totalAmount);

    // Full breakdown including Takaful Fund (Remaining Balance)
    // Mirrors Reports.jsx where { head: 'Takaful', amount: remainingBalance }
    const headBreakdownWithBalance = [
      {
        head: 'Takaful',
        totalAmount: totalRemainingBalance,
        monthlyAverage: distributionCount > 0 ? Math.round(totalRemainingBalance / distributionCount) : 0,
        percentage: totalTakafulCollection > 0 ? Number(((totalRemainingBalance / totalTakafulCollection) * 100).toFixed(1)) : 0,
        isBalance: true
      },
      ...headBreakdown.map(h => ({
        ...h,
        takafulPercentage: totalTakafulCollection > 0 ? Number(((h.totalAmount / totalTakafulCollection) * 100).toFixed(1)) : 0
      }))
    ];

    res.json({
      success: true,
      data: {
        summary: {
          totalDistributed,
          totalTakafulCollection,
          totalGrandCollection,
          totalRemainingBalance,
          distributionCount,
          monthlyAverageDistributed,
          monthlyAverageTakafulCollection,
          monthlyAverageGrandCollection,
          averageDistributionRate,
          highestMonth,
          lowestMonth
        },
        monthlyTrend: chronologicalRecords,
        headBreakdown,
        headBreakdownWithBalance,
        records: enrichedRecords,
        periodLabel: duration.periodLabel,
        reportingPeriod: {
          periodType: duration.periodType,
          label: duration.periodLabel,
          startDate: duration.startDate,
          endDate: duration.endDate
        }
      }
    });
  } catch (err) {
    console.error('Error generating distribution report:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/distributions
router.get('/', protect, async (req, res) => {
  try {
    const { month, year, financialYear, sort = 'asc' } = req.query;
    const filter = {};

    if (financialYear && financialYear !== 'all') {
      const startYear = parseInt(financialYear);
      const endYear = startYear + 1;
      const start = new Date(Date.UTC(startYear, 3, 1, 0, 0, 0)); // April 1
      const end = new Date(Date.UTC(endYear, 2, 31, 23, 59, 59, 999)); // March 31
      filter.$or = [
        { date: { $gte: start, $lte: end } },
        {
          year: startYear,
          month: { $in: ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] }
        },
        {
          year: endYear,
          month: { $in: ['January', 'February', 'March'] }
        }
      ];
    }

    if (month) filter.month = month;
    if (year) filter.year = Number(year);

    if (month && year) {
      // Find single monthly record
      const doc = await Distribution.findOne({ month, year: Number(year) }).lean();
      return res.json({ success: true, data: doc });
    }

    const sortDir = sort === 'desc' ? -1 : 1;
    const docs = await Distribution.find(filter).sort({ date: sortDir, year: sortDir }).lean();
    res.json({ success: true, data: docs });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/distributions (admin only) - Create or Update allocations
router.post('/', protect, adminOnly, async (req, res) => {
  try {
    const { month, year, distributions } = req.body;
    if (!month || !year) {
      return res.status(400).json({ success: false, message: 'Month and Year are required' });
    }
    if (!distributions || !Array.isArray(distributions)) {
      return res.status(400).json({ success: false, message: 'distributions array is required' });
    }

    // Clean distributions list (ensure numbers are parsed and head is present)
    const cleanedDistributions = distributions
      .map(d => ({ head: d.head, amount: Number(d.amount) || 0 }))
      .filter(d => d.head && d.amount >= 0);

    let doc = await Distribution.findOne({ month, year: Number(year) });
    if (doc) {
      doc.distributions = cleanedDistributions;
      doc.enteredBy = req.user._id;
      await doc.save();
    } else {
      doc = await Distribution.create({
        month,
        year: Number(year),
        distributions: cleanedDistributions,
        enteredBy: req.user._id
      });
    }

    res.json({ success: true, data: doc });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
