const express = require('express');
const router = express.Router();
const Collection = require('../models/Collection');
const Pro = require('../models/Pro');
const Module = require('../models/Module');
const { protect } = require('../middleware/auth');

const MONTHS = ['April','May','June','July','August','September','October','November','December','January','February','March'];
const CALENDAR_MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

// ── Get calendar year for a fiscal month within a given FY start year ──
function getMonthCalendarYear(month, fyStartYear) {
  const idx = MONTHS.indexOf(month);
  return (idx >= 0 && idx <= 8) ? fyStartYear : fyStartYear + 1;
}

// ── Check if entry month/year is >= PRO joining month/year ──
function isMonthEligible(month, calYear, joiningMonth, joiningYear) {
  if (!joiningMonth || !joiningYear) return true;
  const entryDate   = new Date(Date.UTC(calYear,             CALENDAR_MONTHS.indexOf(month),        1));
  const joiningDate = new Date(Date.UTC(Number(joiningYear), CALENDAR_MONTHS.indexOf(joiningMonth), 1));
  return entryDate >= joiningDate;
}

// ── Get eligible fiscal months for a PRO in a given FY ──
function getEligibleMonths(fyStartYear, joiningMonth, joiningYear) {
  if (!joiningMonth || !joiningYear) return [...MONTHS];
  return MONTHS.filter(m => {
    const calYear = getMonthCalendarYear(m, fyStartYear);
    return isMonthEligible(m, calYear, joiningMonth, joiningYear);
  });
}
// ── Get date range for a financial year ──
function getFYDateRange(fyId) {
  if (!fyId || fyId === 'all') {
    const startDate = new Date(Date.UTC(2000, 0, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(2100, 11, 31, 23, 59, 59, 999));
    return { startDate, endDate };
  }
  const startYear = parseInt(fyId);
  const endYear = startYear + 1;
  const startDate = new Date(Date.UTC(startYear, 3, 1, 0, 0, 0)); // April 1
  const endDate = new Date(Date.UTC(endYear, 2, 31, 23, 59, 59, 999)); // March 31
  return { startDate, endDate };
}

const CALENDAR_MONTHS_ORDER = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function resolveAnalyticsDuration(query = {}) {
  const { periodType, financialYear, startDate: qStart, endDate: qEnd, startMonth, endMonth } = query;
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonthIdx = now.getUTCMonth(); // 0-11

  // 1. thisMonth
  if (periodType === 'thisMonth') {
    const start = new Date(Date.UTC(currentYear, currentMonthIdx, 1, 0, 0, 0));
    const end = new Date(Date.UTC(currentYear, currentMonthIdx + 1, 0, 23, 59, 59, 999));
    const mName = CALENDAR_MONTHS_ORDER[currentMonthIdx];
    return {
      startDate: start,
      endDate: end,
      periodLabel: `${mName} ${currentYear}`,
      months: [mName],
      monthsList: [{ month: mName, year: currentYear, label: `${mName} ${currentYear}` }]
    };
  }

  // 2. prevMonth
  if (periodType === 'prevMonth') {
    const prevDate = new Date(Date.UTC(currentYear, currentMonthIdx - 1, 1, 0, 0, 0));
    const start = prevDate;
    const end = new Date(Date.UTC(currentYear, currentMonthIdx, 0, 23, 59, 59, 999));
    const mName = CALENDAR_MONTHS_ORDER[prevDate.getUTCMonth()];
    const y = prevDate.getUTCFullYear();
    return {
      startDate: start,
      endDate: end,
      periodLabel: `${mName} ${y}`,
      months: [mName],
      monthsList: [{ month: mName, year: y, label: `${mName} ${y}` }]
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
      const mName = CALENDAR_MONTHS_ORDER[d.getUTCMonth()];
      const y = d.getUTCFullYear();
      monthsList.push({
        month: mName,
        year: y,
        label: `${mName.substring(0, 3)} '${String(y).substring(2)}`
      });
    }
    return {
      startDate: start,
      endDate: end,
      periodLabel: `Last ${num} Months (${monthsList[0].label} - ${monthsList[monthsList.length - 1].label})`,
      months: monthsList.map(m => m.month),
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
    } else if (qStart && qEnd) {
      start = new Date(qStart);
      end = new Date(qEnd);
    } else {
      start = new Date(Date.UTC(currentYear, 0, 1, 0, 0, 0));
      end = new Date(Date.UTC(currentYear, 11, 31, 23, 59, 59, 999));
    }

    const monthsList = [];
    const cur = new Date(start);
    while (cur <= end) {
      const mName = CALENDAR_MONTHS_ORDER[cur.getUTCMonth()];
      const y = cur.getUTCFullYear();
      monthsList.push({
        month: mName,
        year: y,
        label: `${mName.substring(0, 3)} '${String(y).substring(2)}`
      });
      cur.setUTCMonth(cur.getUTCMonth() + 1);
    }
    return {
      startDate: start,
      endDate: end,
      periodLabel: `Custom Range (${startMonth || ''} to ${endMonth || ''})`,
      months: monthsList.map(m => m.month),
      monthsList
    };
  }

  // 5. financialYear / Default
  if (financialYear === 'all') {
    return {
      startDate: new Date(Date.UTC(2000, 0, 1)),
      endDate: new Date(Date.UTC(2100, 11, 31)),
      periodLabel: 'All Years',
      months: MONTHS,
      monthsList: MONTHS.map(m => ({ month: m, label: m }))
    };
  }

  let startYear;
  if (financialYear) {
    startYear = parseInt(financialYear);
    if (isNaN(startYear)) startYear = currentMonthIdx >= 3 ? currentYear : currentYear - 1;
  } else if (periodType === 'financialYear') {
    startYear = currentMonthIdx >= 3 ? currentYear : currentYear - 1;
  } else {
    // all years
    return {
      startDate: new Date(Date.UTC(2000, 0, 1)),
      endDate: new Date(Date.UTC(2100, 11, 31)),
      periodLabel: 'All Years',
      months: MONTHS,
      monthsList: MONTHS.map(m => ({ month: m, label: m }))
    };
  }

  const endYear = startYear + 1;
  const start = new Date(Date.UTC(startYear, 3, 1, 0, 0, 0));
  const end = new Date(Date.UTC(endYear, 2, 31, 23, 59, 59, 999));
  const monthsList = [];
  for (let i = 0; i < 12; i++) {
    const calIdx = (3 + i) % 12;
    const y = calIdx >= 3 ? startYear : endYear;
    monthsList.push({
      month: CALENDAR_MONTHS_ORDER[calIdx],
      year: y,
      label: CALENDAR_MONTHS_ORDER[calIdx]
    });
  }

  return {
    startDate: start,
    endDate: end,
    periodLabel: `FY ${startYear}-${String(endYear).substring(2)}`,
    months: MONTHS,
    monthsList
  };
}

function getModuleId(m) {
  if (!m) return '';
  return m._id ? m._id.toString() : m.toString();
}

function getProId(p) {
  if (!p) return '';
  return p._id ? p._id.toString() : p.toString();
}

async function getModuleCollections(fyId, moduleId, duration) {
  let filter = {};
  if (duration && duration.startDate && duration.endDate) {
    filter.date = { $gte: duration.startDate, $lte: duration.endDate };
  } else if (fyId && fyId !== 'all') {
    const { startDate, endDate } = getFYDateRange(fyId);
    filter.date = { $gte: startDate, $lte: endDate };
  }
  if (moduleId && moduleId !== 'all') filter.module = moduleId;
  return Collection.find(filter).populate('pro').populate('module').lean();
}

// GET /api/analytics/kpi?financialYear=id&module=id
router.get('/kpi', protect, async (req, res) => {
  try {
    const { financialYear, module: moduleId } = req.query;
    let fyId = financialYear || 'all';

    let currentFY;
    if (fyId === 'all') {
      currentFY = {
        _id: 'all',
        year: 'All Years',
        label: 'All Years',
        isActive: true
      };
    } else {
      const startYear = parseInt(fyId);
      const endYear = startYear + 1;
      currentFY = {
        _id: fyId,
        year: `${startYear}-${String(endYear).substring(2)}`,
        label: `${startYear}-${String(endYear).substring(2)}`,
        startYear,
        endYear,
        isActive: true
      };
    }

    // Fetch collections for all modules (for the KPI cards breakdown)
    const collectionsAll = await getModuleCollections(fyId, null);
    const totalAll = collectionsAll.reduce((s, c) => s + (c.totalAmount || 0), 0);

    // Fetch previous year collections for all modules
    let prevColsAll = [];
    let prevTotalAll = 0;
    if (fyId !== 'all' && currentFY && currentFY.startYear) {
      const prevStartYear = currentFY.startYear - 1;
      prevColsAll = await getModuleCollections(prevStartYear.toString(), null);
      prevTotalAll = prevColsAll.reduce((s, c) => s + (c.totalAmount || 0), 0);
    }

    // If moduleId is filtered, we compute total/prevTotal for that module
    const collections = moduleId 
      ? collectionsAll.filter(c => c.module && getModuleId(c.module) === moduleId.toString())
      : collectionsAll;
    const total = collections.reduce((s, c) => s + (c.totalAmount || 0), 0);

    const prevCols = moduleId
      ? prevColsAll.filter(c => c.module && getModuleId(c.module) === moduleId.toString())
      : prevColsAll;
    const prevTotal = prevCols.reduce((s, c) => s + (c.totalAmount || 0), 0);

    const growthPct = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : 0;
    const growthPctAll = prevTotalAll > 0 ? ((totalAll - prevTotalAll) / prevTotalAll) * 100 : 0;

    const proFilter = { status: 'active' };
    if (moduleId) proFilter.module = moduleId;
    const activeProsList = await Pro.find(proFilter);
    let activePros = activeProsList.length;
    if (fyId !== 'all') {
      const startYear = parseInt(fyId);
      activePros = activeProsList.filter(p => getEligibleMonths(startYear, p.joiningMonth, p.joiningYear).length > 0).length;
    }
    const contributingPros = [...new Set(collections.filter(c => c.pro).map(c => c.pro._id ? c.pro._id.toString() : c.pro.toString()))].length;

    // Calculate breakdown for all modules
    const modulesData = [];
    const modules = await Module.find({}).sort({ sortOrder: 1, name: 1 }).lean();
    modules.forEach(mod => {
      const modIdStr = mod._id.toString();
      const currModCols = collectionsAll.filter(c => c.module && getModuleId(c.module) === modIdStr);
      const currModSum = currModCols.reduce((s, c) => s + (c.totalAmount || 0), 0);

      const prevModCols = prevColsAll.filter(c => c.module && getModuleId(c.module) === modIdStr);
      const prevModSum = prevModCols.reduce((s, c) => s + (c.totalAmount || 0), 0);

      const modGrowth = prevModSum > 0 ? ((currModSum - prevModSum) / prevModSum) * 100 : 0;

      modulesData.push({
        _id: modIdStr,
        name: mod.name,
        code: mod.code,
        color: mod.color || '#d4af37',
        total: currModSum,
        prevTotal: prevModSum,
        growthPct: Math.round(modGrowth * 100) / 100
      });
    });

    res.json({ success: true, data: {
      total, growthPct: Math.round(growthPct * 100) / 100,
      prevTotal, activePros, contributingPros,
      zeroPros: Math.max(0, activePros - contributingPros), fyLabel: currentFY?.label,
      totalAll, prevTotalAll, growthPctAll: Math.round(growthPctAll * 100) / 100,
      modules: modulesData
    }});
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/analytics/monthly?financialYear=id&module=id&periodType=type
router.get('/monthly', protect, async (req, res) => {
  try {
    const { financialYear, module: moduleId } = req.query;
    const duration = resolveAnalyticsDuration(req.query);
    const collections = await getModuleCollections(financialYear, moduleId, duration);
    
    const targetMonths = duration.months || MONTHS;
    const monthsList = duration.monthsList || targetMonths.map(m => ({ month: m, label: m }));

    const monthlyData = monthsList.map((mObj, idx) => {
      const monthCols = collections.filter(c => {
        if (mObj.year && c.year) {
          return c.month === mObj.month && Number(c.year) === Number(mObj.year);
        }
        return c.month === mObj.month;
      });
      return {
        month: mObj.label,
        rawMonth: mObj.month,
        index: idx,
        total: monthCols.reduce((s, c) => s + (c.totalAmount || 0), 0),
        amount: monthCols.reduce((s, c) => s + (c.totalAmount || 0), 0),
        count: monthCols.length
      };
    });
    const totals = monthlyData.map(m => m.total);
    const maxVal = Math.max(...totals, 0);
    const nonZero = totals.filter(t => t > 0);
    const minVal = nonZero.length ? Math.min(...nonZero) : 0;
    res.json({ success: true, data: {
      periodLabel: duration.periodLabel,
      monthlyData,
      highestMonth: monthlyData.find(m => m.total === maxVal),
      lowestMonth: monthlyData.find(m => m.total === minVal)
    }});
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/analytics/category?financialYear=id&periodType=type
router.get('/category', protect, async (req, res) => {
  try {
    const { financialYear } = req.query;
    const duration = resolveAnalyticsDuration(req.query);
    const [collections, modules] = await Promise.all([
      getModuleCollections(financialYear, null, duration),
      Module.find({}).sort({ sortOrder: 1, name: 1 })
    ]);
    const total = collections.reduce((s, c) => s + (c.totalAmount || 0), 0);
    const breakdown = modules.map(mod => {
      const modCols = collections.filter(c => c.module && getModuleId(c.module) === mod._id.toString());
      const value = modCols.reduce((s, c) => s + (c.totalAmount || 0), 0);
      return { name: mod.name, code: mod.code, color: mod.color, value, pct: total > 0 ? (value / total * 100).toFixed(1) : 0 };
    });
    res.json({ success: true, data: breakdown });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/analytics/category-monthly?financialYear=id&month=MonthName
router.get('/category-monthly', protect, async (req, res) => {
  try {
    const { financialYear, month: filterMonth } = req.query;
    let fyId = financialYear;
    if (!fyId) {
      const today = new Date();
      const currentYear = today.getFullYear();
      const currentMonth = today.getMonth();
      fyId = (currentMonth >= 3 ? currentYear : currentYear - 1).toString();
    }

    const [collections, modules] = await Promise.all([
      getModuleCollections(fyId, null),
      Module.find({ $or: [{ isActive: true }, { code: { $in: ['pro', 'ofc', 'glb', 'office', 'global'] } }] }).sort({ sortOrder: 1, name: 1 })
    ]);

    const grandTotal = collections.reduce((s, c) => s + (c.totalAmount || 0), 0);

    const categoryBreakdown = modules.map(mod => {
      const modCols = filterMonth
        ? collections.filter(c => c.module && getModuleId(c.module) === mod._id.toString() && c.month === filterMonth)
        : collections.filter(c => c.module && getModuleId(c.module) === mod._id.toString());
      const value = modCols.reduce((s, c) => s + (c.totalAmount || 0), 0);
      return {
        name: mod.name,
        code: mod.code,
        color: mod.color || '#d4af37',
        value,
        pct: grandTotal > 0 ? parseFloat((value / grandTotal * 100).toFixed(1)) : 0
      };
    });

    const monthlyByCategory = MONTHS.map(m => {
      const entry = { month: m };
      modules.forEach(mod => {
        const modMonthCols = collections.filter(c =>
          c.module && getModuleId(c.module) === mod._id.toString() && c.month === m
        );
        entry[mod.code] = modMonthCols.reduce((s, c) => s + (c.totalAmount || 0), 0);
        entry[`${mod.code}_name`] = mod.name;
        entry[`${mod.code}_color`] = mod.color || '#d4af37';
      });
      entry.total = modules.reduce((s, mod) => s + (entry[mod.code] || 0), 0);
      return entry;
    });

    const sortedCats = [...categoryBreakdown].sort((a, b) => b.value - a.value);
    const highest = sortedCats[0] || null;
    const lowest = sortedCats.filter(c => c.value > 0).pop() || null;

    res.json({
      success: true,
      data: {
        selectedMonth: filterMonth || 'All',
        categoryBreakdown,
        monthlyByCategory,
        grandTotal,
        highest,
        lowest,
        modules: modules.map(m => ({ _id: m._id, name: m.name, code: m.code, color: m.color || '#d4af37' }))
      }
    });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/analytics/rankings?financialYear=id&module=id
router.get('/rankings', protect, async (req, res) => {
  try {
    const { financialYear, module: moduleId } = req.query;
    let fyId = financialYear || 'all';
    const collections = await getModuleCollections(fyId, moduleId);
    
    let currentFY;
    let prevCollections = [];
    if (fyId === 'all') {
      currentFY = {
        _id: 'all',
        year: 'All Years',
        label: 'All Years'
      };
    } else {
      const startYear = parseInt(fyId);
      const endYear = startYear + 1;
      currentFY = {
        _id: fyId,
        startYear,
        endYear,
        year: `${startYear}-${String(endYear).substring(2)}`,
        label: `${startYear}-${String(endYear).substring(2)}`
      };
      const prevStartYear = startYear - 1;
      prevCollections = await getModuleCollections(prevStartYear.toString(), moduleId);
    }
    if (!moduleId || moduleId === 'all') {
      const modules = await Module.find({ $or: [{ isActive: true }, { code: { $in: ['pro', 'ofc', 'glb', 'office', 'global'] } }] }).sort({ sortOrder: 1, name: 1 });
      const rankingsList = modules.map(mod => {
        const curr = collections.filter(c => c.module && getModuleId(c.module) === mod._id.toString()).reduce((s, c) => s + (c.totalAmount || 0), 0);
        const prev = prevCollections.filter(c => c.module && getModuleId(c.module) === mod._id.toString()).reduce((s, c) => s + (c.totalAmount || 0), 0);
        const growth = prev > 0 ? ((curr - prev) / prev * 100) : (curr > 0 ? 100 : 0);
        return {
          proId: mod._id.toString(),
          name: mod.name,
          total: curr,
          prevTotal: prev,
          growth: Math.round(growth * 100) / 100,
          status: 'active',
          isCategory: true
        };
      });

      const categoryRankings = rankingsList
        .sort((a, b) => b.total - a.total)
        .map((r, idx) => ({ ...r, rank: idx + 1 }));

      console.log('categoryRankings:', categoryRankings);

      return res.json({ success: true, data: { rankings: categoryRankings, zeroPros: [], totalPros: modules.length } });
    }

    const proMap = {};
    for (const c of collections) {
      if (!c.pro) continue;
      const pid = c.pro._id ? c.pro._id.toString() : c.pro.toString();
      if (!proMap[pid]) proMap[pid] = { proId: pid, name: c.proName || (c.pro.name || pid), total: 0 };
      proMap[pid].total += (c.totalAmount || 0);
    }
    const prevMap = {};
    for (const c of prevCollections) {
      if (!c.pro) continue;
      const pid = c.pro._id ? c.pro._id.toString() : c.pro.toString();
      if (!prevMap[pid]) prevMap[pid] = 0;
      prevMap[pid] += (c.totalAmount || 0);
    }

    const proFilter = {};
    if (moduleId) proFilter.module = moduleId;
    const allPros = await Pro.find(proFilter);
    const pros = fyId !== 'all'
      ? allPros.filter(p => getEligibleMonths(parseInt(fyId), p.joiningMonth, p.joiningYear).length > 0)
      : allPros;
    const proStatusMap = {};
    pros.forEach(p => proStatusMap[p._id.toString()] = p.status);

    let rankings = Object.values(proMap)
      .map(p => {
        const prev = prevMap[p.proId] || 0;
        const growth = prev > 0 ? ((p.total - prev) / prev * 100) : (p.total > 0 ? 100 : 0);
        return { ...p, prevTotal: prev, growth: Math.round(growth * 100) / 100, status: proStatusMap[p.proId] || 'active', isCategory: false };
      })
      .sort((a, b) => b.total - a.total)
      .map((p, i) => ({ ...p, rank: i + 1 }));

    const contributingIds = new Set(Object.keys(proMap));
    const zeroPros = pros.filter(p => !contributingIds.has(p._id.toString()))
      .map(p => ({ proId: p._id.toString(), name: p.name, total: 0, rank: null, status: p.status, growth: 0, isCategory: false }));

    res.json({ success: true, data: { rankings, zeroPros, totalPros: pros.length } });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/analytics/pro/:proId?financialYear=id&module=id&month=MonthName
router.get('/pro/:proId', protect, async (req, res) => {
  try {
    const { financialYear, module: moduleId, month: filterMonth } = req.query;
    let fyId = financialYear || 'all';

    const colFilter = { pro: req.params.proId };
    if (fyId !== 'all') {
      const { startDate, endDate } = getFYDateRange(fyId);
      colFilter.date = { $gte: startDate, $lte: endDate };
    }
    if (moduleId) colFilter.module = moduleId;
    if (filterMonth && MONTHS.includes(filterMonth)) colFilter.month = filterMonth;

    const [pro, collections] = await Promise.all([
      Pro.findById(req.params.proId).populate('module', 'name code color'),
      Collection.find(colFilter).sort({ date: 1 })
    ]);
    if (!pro) return res.status(404).json({ success: false, message: 'PRO not found' });

    let currentFY;
    let prevCollections = [];
    let allPrevCollections = [];
    let growth = 0;
    let prevTotal = 0;

    if (fyId === 'all') {
      currentFY = {
        _id: 'all',
        year: 'All Years',
        label: 'All Years'
      };
    } else {
      const startYear = parseInt(fyId);
      const endYear = startYear + 1;
      currentFY = {
        _id: fyId,
        startYear,
        endYear,
        year: `${startYear}-${String(endYear).substring(2)}`,
        label: `${startYear}-${String(endYear).substring(2)}`
      };

      const prevStartYear = startYear - 1;
      const prevFYDateRange = getFYDateRange(prevStartYear.toString());
      const prevFilter = { date: { $gte: prevFYDateRange.startDate, $lte: prevFYDateRange.endDate }, pro: req.params.proId };
      if (moduleId) prevFilter.module = moduleId;
      if (filterMonth && MONTHS.includes(filterMonth)) prevFilter.month = filterMonth;
      prevCollections = await Collection.find(prevFilter).sort({ date: 1 });

      prevTotal = prevCollections.reduce((s, c) => s + (c.totalAmount || 0), 0);
      const totalCol = collections.reduce((s, c) => s + (c.totalAmount || 0), 0);
      growth = prevTotal > 0 ? ((totalCol - prevTotal) / prevTotal * 100) : (totalCol > 0 ? 100 : 0);

      if (filterMonth) {
        const prevAllFilter = { date: { $gte: prevFYDateRange.startDate, $lte: prevFYDateRange.endDate }, pro: req.params.proId };
        if (moduleId) prevAllFilter.module = moduleId;
        allPrevCollections = await Collection.find(prevAllFilter).sort({ date: 1 });
      } else {
        allPrevCollections = prevCollections;
      }
    }

    const total = collections.reduce((s, c) => s + (c.totalAmount || 0), 0);
    const allColFilter = { pro: req.params.proId };
    if (fyId !== 'all') {
      const { startDate, endDate } = getFYDateRange(fyId);
      allColFilter.date = { $gte: startDate, $lte: endDate };
    }
    if (moduleId) allColFilter.module = moduleId;

    let allCollections = collections;
    let allPrevCollectionsFinal = allPrevCollections;

    if (filterMonth) {
      allCollections = await Collection.find(allColFilter).sort({ date: 1 });
      if (fyId !== 'all') {
        const prevStartYear = currentFY.startYear - 1;
        const prevFYDateRange = getFYDateRange(prevStartYear.toString());
        const prevAllFilter = { date: { $gte: prevFYDateRange.startDate, $lte: prevFYDateRange.endDate }, pro: req.params.proId };
        if (moduleId) prevAllFilter.module = moduleId;
        allPrevCollectionsFinal = await Collection.find(prevAllFilter).sort({ date: 1 });
      }
    }

    const monthlyBreakdown = MONTHS.map((month, idx) => {
      const currCols = allCollections.filter(c => c.month === month);
      const prevCols = allPrevCollections.filter(c => c.month === month);
      const currentSum = currCols.reduce((sum, c) => sum + (c.totalAmount || 0), 0);
      const previousSum = prevCols.reduce((sum, c) => sum + (c.totalAmount || 0), 0);

      const calYear = fyId !== 'all' ? getMonthCalendarYear(month, currentFY.startYear) : null;
      const eligible = fyId !== 'all' ? isMonthEligible(month, calYear, pro.joiningMonth, pro.joiningYear) : true;

      return {
        month,
        index: idx,
        current: currentSum,
        previous: previousSum,
        amount: currentSum,
        eligible
      };
    });

    const amounts = monthlyBreakdown.map(m => m.current);
    const maxAmt = Math.max(...amounts);
    const nonZero = amounts.filter(a => a > 0);
    const minAmt = nonZero.length ? Math.min(...nonZero) : 0;
    const filled = monthlyBreakdown.filter(m => m.current > 0);
    const recentAvg = filled.slice(-3).reduce((s, m) => s + m.current, 0) / (filled.slice(-3).length || 1);
    const earlyAvg = filled.slice(0, 3).reduce((s, m) => s + m.current, 0) / (filled.slice(0, 3).length || 1);
    const trend = recentAvg > earlyAvg ? 'improving' : recentAvg < earlyAvg ? 'declining' : 'stable';

    const denominator = fyId !== 'all' ? (getEligibleMonths(currentFY.startYear, pro.joiningMonth, pro.joiningYear).length || 1) : 12;

    res.json({ success: true, data: {
      pro: pro.toObject(), total, prevTotal,
      growth: Math.round(growth * 100) / 100, monthlyBreakdown,
      peakMonth: monthlyBreakdown.find(m => m.current === maxAmt)?.month,
      lowestMonth: monthlyBreakdown.find(m => m.current === minAmt)?.month,
      trend, consistencyScore: (filled.length / denominator * 100).toFixed(0),
      filterMonth: filterMonth || null
    }});
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/analytics/comparison?year1=id&year2=id&module=id
router.get('/comparison', protect, async (req, res) => {
  try {
    const { year1, year2, module: moduleId } = req.query;
    if (!year1 || !year2) return res.status(400).json({ success: false, message: 'year1 and year2 required' });

    const startYear1 = parseInt(year1);
    const endYear1 = startYear1 + 1;
    const fy1 = {
      _id: year1,
      year: `${startYear1}-${String(endYear1).substring(2)}`,
      label: `FY ${startYear1}-${String(endYear1).substring(2)}`
    };

    const startYear2 = parseInt(year2);
    const endYear2 = startYear2 + 1;
    const fy2 = {
      _id: year2,
      year: `${startYear2}-${String(endYear2).substring(2)}`,
      label: `FY ${startYear2}-${String(endYear2).substring(2)}`
    };

    const [cols1, cols2] = await Promise.all([
      getModuleCollections(year1, moduleId),
      getModuleCollections(year2, moduleId)
    ]);

    const proIds = [...new Set([...cols1, ...cols2].filter(c => c.pro).map(c => getProId(c.pro)))];

    const proFilter = {};
    if (moduleId && moduleId !== 'all') {
      proFilter.module = moduleId;
    }
    const allPros = await Pro.find(proFilter).sort({ name: 1 }).lean();
    const proMap = {};
    allPros.forEach(p => {
      proMap[p._id.toString()] = p;
    });

    const proNameMap = {};
    allPros.forEach(p => { proNameMap[p._id.toString()] = p.name; });

    const monthly1 = MONTHS.map(m => ({ month: m, total: cols1.filter(c => c.month === m).reduce((s, c) => s + (c.totalAmount || 0), 0) }));
    const monthly2 = MONTHS.map(m => ({ month: m, total: cols2.filter(c => c.month === m).reduce((s, c) => s + (c.totalAmount || 0), 0) }));

    const allPids = [...new Set([...allPros.map(p => p._id.toString()), ...proIds])];

    const proMonthlyComparison = allPids.map(pid => {
      const p = proMap[pid];
      const name = p?.name || proNameMap[pid] || pid;
      const area = p?.area || '—';
      const designation = p?.designation || 'PRO Officer';
      const status = p?.status || 'active';

      const yearData1 = MONTHS.map(m => ({
        month: m,
        total: cols1.filter(c => c.pro && getProId(c.pro) === pid && c.month === m).reduce((s, c) => s + (c.totalAmount || 0), 0)
      }));
      const yearData2 = MONTHS.map(m => ({
        month: m,
        total: cols2.filter(c => c.pro && getProId(c.pro) === pid && c.month === m).reduce((s, c) => s + (c.totalAmount || 0), 0)
      }));

      const t1 = yearData1.reduce((s, m) => s + m.total, 0);
      const t2 = yearData2.reduce((s, m) => s + m.total, 0);
      const diff = t2 - t1;
      const growth = t1 > 0 ? ((t2 - t1) / t1 * 100) : (t2 > 0 ? 100 : 0);
      const avg1 = Math.round(t1 / 12);
      const avg2 = Math.round(t2 / 12);

      const monthlyAmounts1 = {};
      const monthlyAmounts2 = {};
      const monthlyGrowth = {};
      MONTHS.forEach(m => {
        const v1 = yearData1.find(x => x.month === m)?.total || 0;
        const v2 = yearData2.find(x => x.month === m)?.total || 0;
        monthlyAmounts1[m] = v1;
        monthlyAmounts2[m] = v2;
        monthlyGrowth[m] = v1 > 0 ? Math.round(((v2 - v1) / v1 * 100) * 10) / 10 : (v2 > 0 ? 100 : 0);
      });

      return {
        proId: pid,
        name,
        area,
        designation,
        status,
        year1Monthly: yearData1,
        year2Monthly: yearData2,
        monthlyAmounts1,
        monthlyAmounts2,
        monthlyGrowth,
        total1: t1,
        total2: t2,
        diff,
        growth: Math.round(growth * 100) / 100,
        avg1,
        avg2
      };
    });

    proMonthlyComparison.sort((a, b) => b.total2 - a.total2);
    proMonthlyComparison.forEach((p, idx) => {
      p.rank = idx + 1;
    });

    const total1 = cols1.reduce((s, c) => s + (c.totalAmount || 0), 0);
    const total2 = cols2.reduce((s, c) => s + (c.totalAmount || 0), 0);
    const diff = total2 - total1;
    const growthPct = total1 > 0 ? (diff / total1 * 100) : 0;

    let categoryComparison = null;
    if (!moduleId || moduleId === 'all') {
      const modules = await Module.find({ $or: [{ isActive: true }, { code: { $in: ['pro', 'ofc', 'glb', 'office', 'global'] } }] }).sort({ sortOrder: 1, name: 1 });
      const categoryComparisonList = modules.map(mod => {
        const val1 = cols1.filter(c => c.module && getModuleId(c.module) === mod._id.toString()).reduce((s, c) => s + (c.totalAmount || 0), 0);
        const val2 = cols2.filter(c => c.module && getModuleId(c.module) === mod._id.toString()).reduce((s, c) => s + (c.totalAmount || 0), 0);
        const diff = val2 - val1;
        const growthPct = val1 > 0 ? ((val2 - val1) / val1 * 100) : (val2 > 0 ? 100 : 0);
        const contributionPct = total2 > 0 ? (val2 / total2 * 100) : 0;

        const monthlyAmounts1 = {};
        const monthlyAmounts2 = {};
        const monthlyGrowth = {};
        MONTHS.forEach(m => {
          const v1 = cols1.filter(c => c.module && getModuleId(c.module) === mod._id.toString() && c.month === m).reduce((s, c) => s + (c.totalAmount || 0), 0);
          const v2 = cols2.filter(c => c.module && getModuleId(c.module) === mod._id.toString() && c.month === m).reduce((s, c) => s + (c.totalAmount || 0), 0);
          monthlyAmounts1[m] = v1;
          monthlyAmounts2[m] = v2;
          monthlyGrowth[m] = v1 > 0 ? Math.round(((v2 - v1) / v1 * 100) * 10) / 10 : (v2 > 0 ? 100 : 0);
        });

        return {
          _id: mod._id.toString(),
          name: mod.name,
          code: mod.code,
          color: mod.color || '#d4af37',
          monthlyAmounts1,
          monthlyAmounts2,
          monthlyGrowth,
          avg1: Math.round(val1 / 12),
          avg2: Math.round(val2 / 12),
          year1Val: val1,
          year2Val: val2,
          diff,
          growthPct: Math.round(growthPct * 100) / 100,
          contributionPct: Math.round(contributionPct * 100) / 100
        };
      });

      const sortedCats = [...categoryComparisonList].sort((a, b) => b.year2Val - a.year2Val);
      const highest = sortedCats[0]?.year2Val > 0 ? sortedCats[0] : null;
      const lowest = sortedCats.filter(c => c.year2Val > 0).pop() || null;

      categoryComparison = {
        categories: categoryComparisonList,
        highest,
        lowest
      };
    }

    res.json({ success: true, data: {
      year1: { label: fy1?.label, total: total1, monthly: monthly1 },
      year2: { label: fy2?.label, total: total2, monthly: monthly2 },
      diff, growthPct: Math.round(growthPct * 100) / 100,
      months: MONTHS,
      proMonthlyComparison,
      categoryComparison
    }});
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/analytics/insights?financialYear=id&module=id
router.get('/insights', protect, async (req, res) => {
  try {
    const { financialYear, module: moduleId } = req.query;
    let fyId = financialYear || 'all';

    const proFilter = {};
    if (moduleId && moduleId !== 'all') proFilter.module = moduleId;

    // Fetch current FY collections & PROs
    const [collections, pros, modules] = await Promise.all([
      getModuleCollections(fyId, moduleId && moduleId !== 'all' ? moduleId : null),
      Pro.find(proFilter).lean(),
      Module.find({ $or: [{ isActive: true }, { code: { $in: ['pro', 'ofc', 'glb', 'office', 'global'] } }] }).lean()
    ]);

    let currentFY;
    let prevCollections = [];
    let prevStartYear = null;

    if (fyId === 'all') {
      currentFY = {
        _id: 'all',
        label: 'All Years',
        year: 'All Years'
      };
    } else {
      const startYear = parseInt(fyId);
      const endYear = startYear + 1;
      currentFY = {
        _id: fyId,
        label: `${startYear}-${String(endYear).substring(2)}`,
        year: `${startYear}-${String(endYear).substring(2)}`,
        startYear,
        endYear
      };
      prevStartYear = startYear - 1;
      prevCollections = await getModuleCollections(prevStartYear.toString(), moduleId && moduleId !== 'all' ? moduleId : null);
    }

    const total = collections.reduce((s, c) => s + (c.totalAmount || 0), 0);
    const prevTotal = prevCollections.reduce((s, c) => s + (c.totalAmount || 0), 0);
    const growthYoY = prevTotal > 0 ? Number((((total - prevTotal) / prevTotal) * 100).toFixed(1)) : (total > 0 ? 100 : 0);

    // Current PRO aggregates
    const proMap = {};
    for (const c of collections) {
      if (!c.pro) continue;
      const pid = c.pro._id ? c.pro._id.toString() : c.pro.toString();
      if (!proMap[pid]) {
        proMap[pid] = {
          proId: pid,
          name: c.proName || (c.pro && c.pro.name) || pid,
          designation: c.pro?.designation || 'PRO Officer',
          area: c.pro?.area || '—',
          status: c.pro?.status || 'active',
          total: 0,
          monthsActive: new Set(),
          monthlyAmounts: {}
        };
      }
      proMap[pid].total += (c.totalAmount || 0);
      if (c.month) {
        proMap[pid].monthsActive.add(c.month);
        proMap[pid].monthlyAmounts[c.month] = (proMap[pid].monthlyAmounts[c.month] || 0) + (c.totalAmount || 0);
      }
    }

    // Previous year PRO aggregates for growth analysis
    const prevProMap = {};
    for (const c of prevCollections) {
      if (!c.pro) continue;
      const pid = c.pro._id ? c.pro._id.toString() : c.pro.toString();
      prevProMap[pid] = (prevProMap[pid] || 0) + (c.totalAmount || 0);
    }

    // Combine with all PRO records
    const prosById = {};
    pros.forEach(p => {
      prosById[p._id.toString()] = p;
    });

    const activePros = fyId !== 'all'
      ? pros.filter(p => p.status === 'active' && getEligibleMonths(parseInt(fyId), p.joiningMonth, p.joiningYear).length > 0)
      : pros.filter(p => p.status === 'active');

    const contributingIds = new Set(Object.keys(proMap));
    
    // Detailed Zero PROs
    const detailedZeroPros = activePros
      .filter(p => !contributingIds.has(p._id.toString()))
      .map(p => ({
        proId: p._id.toString(),
        name: p.name,
        designation: p.designation || 'PRO Officer',
        area: p.area || '—',
        mobile: p.mobile || '—',
        email: p.email || '—',
        status: p.status,
        joiningMonth: p.joiningMonth || '—',
        joiningYear: p.joiningYear || null,
        prevYearTotal: prevProMap[p._id.toString()] || 0
      }));

    // Formatted ranked PRO list with growth and run rates
    const rankedPros = Object.values(proMap)
      .map(p => {
        const prev = prevProMap[p.proId] || 0;
        const growth = prev > 0 ? Number((((p.total - prev) / prev) * 100).toFixed(1)) : (p.total > 0 ? 100 : 0);
        const monthsCount = p.monthsActive.size || 1;
        const avgMonthly = Math.round(p.total / monthsCount);
        const proDetails = prosById[p.proId];

        return {
          proId: p.proId,
          name: p.name,
          designation: proDetails?.designation || p.designation,
          area: proDetails?.area || p.area,
          status: proDetails?.status || p.status,
          total: p.total,
          prevTotal: prev,
          growth,
          monthsActiveCount: p.monthsActive.size,
          avgMonthly,
          share: total > 0 ? Number(((p.total / total) * 100).toFixed(1)) : 0
        };
      })
      .sort((a, b) => b.total - a.total)
      .map((p, idx) => ({ ...p, rank: idx + 1 }));

    // Concentration Risk Analysis (Pareto 80/20 & Top N Share)
    const top1Total = rankedPros[0]?.total || 0;
    const top3Total = rankedPros.slice(0, 3).reduce((s, p) => s + p.total, 0);
    const top5Total = rankedPros.slice(0, 5).reduce((s, p) => s + p.total, 0);
    const top10Total = rankedPros.slice(0, 10).reduce((s, p) => s + p.total, 0);

    const top1Share = total > 0 ? Number(((top1Total / total) * 100).toFixed(1)) : 0;
    const top3Share = total > 0 ? Number(((top3Total / total) * 100).toFixed(1)) : 0;
    const top5Share = total > 0 ? Number(((top5Total / total) * 100).toFixed(1)) : 0;
    const top10Share = total > 0 ? Number(((top10Total / total) * 100).toFixed(1)) : 0;

    let concentrationLevel = 'LOW';
    let concentrationDesc = 'Healthy and well-distributed portfolio across active contributors.';
    if (top5Share > 70) {
      concentrationLevel = 'HIGH';
      concentrationDesc = `Severe key-person dependency: Top 5 PROs drive ${top5Share}% of all collections.`;
    } else if (top5Share > 45) {
      concentrationLevel = 'MODERATE';
      concentrationDesc = `Moderate concentration: Top 5 PROs account for ${top5Share}% of total collections.`;
    }

    // Monthly seasonality & volatility
    const monthlyTotals = MONTHS.map(m => {
      const monthCols = collections.filter(c => c.month === m);
      const amt = monthCols.reduce((s, c) => s + (c.totalAmount || 0), 0);
      return {
        month: m,
        total: amt,
        count: monthCols.length
      };
    });

    const activeMonths = monthlyTotals.filter(m => m.total > 0);
    const monthlyAvg = activeMonths.length > 0 ? Math.round(total / activeMonths.length) : 0;
    const projectedYearEnd = monthlyAvg * 12;

    const sortedMonths = [...activeMonths].sort((a, b) => b.total - a.total);
    const bestMonth = sortedMonths[0] || { month: 'N/A', total: 0 };
    const lowestMonth = sortedMonths[sortedMonths.length - 1] || { month: 'N/A', total: 0 };

    // Performance Trajectory Quadrants
    const avgCollectionPerPro = rankedPros.length > 0 ? Math.round(total / rankedPros.length) : 0;

    const stars = rankedPros.filter(p => p.total >= avgCollectionPerPro && p.growth >= 0);
    const pillars = rankedPros.filter(p => p.total >= avgCollectionPerPro && p.growth < 0);
    const risingStars = rankedPros.filter(p => p.total < avgCollectionPerPro && p.growth >= 10);
    const atRiskPros = [
      ...rankedPros.filter(p => p.growth <= -20 || (p.prevTotal > 50000 && p.total < p.prevTotal * 0.5)),
      ...detailedZeroPros.filter(p => p.prevYearTotal > 0).map(p => ({
        ...p,
        total: 0,
        growth: -100,
        isZeroDropped: true
      }))
    ];

    // AI Health Score Calculation (0 - 100)
    const activeRatio = activePros.length > 0 ? (contributingIds.size / activePros.length) : 0;
    const scoreParticipation = Math.min(30, Math.round(activeRatio * 30));

    let scoreGrowth = 15;
    if (growthYoY > 20) scoreGrowth = 25;
    else if (growthYoY > 0) scoreGrowth = 20;
    else if (growthYoY > -10) scoreGrowth = 12;
    else scoreGrowth = 5;

    const activeMonthsRatio = Math.min(1, activeMonths.length / 12);
    const scoreConsistency = Math.min(25, Math.round(activeMonthsRatio * 25));

    let scoreConcentration = 15;
    if (top5Share <= 50) scoreConcentration = 20;
    else if (top5Share <= 65) scoreConcentration = 14;
    else scoreConcentration = 8;

    const overallHealthScore = Math.min(100, Math.max(10, scoreParticipation + scoreGrowth + scoreConsistency + scoreConcentration));
    const healthGrade = overallHealthScore >= 85 ? 'OPTIMAL' : overallHealthScore >= 70 ? 'STABLE' : overallHealthScore >= 50 ? 'NEEDS ATTENTION' : 'CRITICAL';

    // Structured Action Cards (AI Recommendations & Risk Analysis)
    const actionCards = [];

    // Card 1: Zero Contributors Alert
    if (detailedZeroPros.length > 0) {
      actionCards.push({
        id: 'zero-pros',
        category: 'risk',
        priority: 'P0',
        title: `${detailedZeroPros.length} Active Officers with Zero Collections`,
        description: `Currently ${detailedZeroPros.length} designated active PROs have recorded zero contribution for ${currentFY.label}. This leaves unrealized field potential and immediate operational gap.`,
        action: `Execute immediate 1-on-1 performance review with field officers (${detailedZeroPros.slice(0, 3).map(p => p.name).join(', ')}${detailedZeroPros.length > 3 ? ` +${detailedZeroPros.length - 3} more` : ''}) to resolve logistics or target misalignments.`,
        impact: `Potential recovery of ₹${Math.round(detailedZeroPros.length * (monthlyAvg > 0 ? monthlyAvg * 0.5 : 50000)).toLocaleString('en-IN')}`,
        target: detailedZeroPros.slice(0, 4).map(p => p.name).join(', ')
      });
    }

    // Card 2: Concentration Dependency
    if (top3Share > 40) {
      actionCards.push({
        id: 'concentration',
        category: 'risk',
        priority: top3Share > 60 ? 'P0' : 'P1',
        title: `High Revenue Concentration in Top 3 PROs (${top3Share}%)`,
        description: `Top 3 performers (${rankedPros.slice(0, 3).map(p => p.name).join(', ')}) account for ₹${top3Total.toLocaleString('en-IN')} (${top3Share}%) of total funds. An unexpected drop in their pipeline will heavily impact total reserves.`,
        action: `Nurture the mid-tier cohort of ${rankedPros.slice(3, 8).length} officers with targeted donor leads and campaign incentives to distribute collection weight evenly.`,
        impact: `Diversify ₹${Math.round(top3Total * 0.25).toLocaleString('en-IN')} across tier-2 contributors`,
        target: rankedPros.slice(0, 3).map(p => p.name).join(', ')
      });
    }

    // Card 3: Top Performer Momentum & Recognition
    if (rankedPros[0]) {
      actionCards.push({
        id: 'top-star',
        category: 'growth',
        priority: 'P1',
        title: `Pacesetter Momentum: ${rankedPros[0].name} Leading with ₹${rankedPros[0].total.toLocaleString('en-IN')}`,
        description: `${rankedPros[0].name} has delivered ${rankedPros[0].share}% of all collections (${rankedPros[0].growth >= 0 ? `+${rankedPros[0].growth}% YoY growth` : 'stable'}).`,
        action: `Document best practices, outreach scripts, and donor engagement schedules used by ${rankedPros[0].name} as standard training playbook for all PROs.`,
        impact: `Cross-team benchmarking uplift of 15-20%`,
        target: rankedPros[0].name
      });
    }

    // Card 4: Rising Stars Pipeline
    if (risingStars.length > 0) {
      actionCards.push({
        id: 'rising-stars',
        category: 'growth',
        priority: 'P2',
        title: `${risingStars.length} Accelerating High-Growth PROs Identified`,
        description: `${risingStars.map(p => p.name).slice(0, 3).join(', ')} demonstrate top tier growth rates (>+10% YoY), showing strong field momentum despite lower absolute totals.`,
        action: `Assign higher-tier donor lists and institutional CSR matching programs to accelerate these high-velocity officers into core pillars.`,
        impact: `Estimated +₹${Math.round(risingStars.reduce((s, p) => s + p.total, 0) * 0.35).toLocaleString('en-IN')} expansion`,
        target: risingStars.map(p => p.name).slice(0, 3).join(', ')
      });
    }

    // Card 5: Seasonality & Peak Month Strategy
    if (bestMonth.total > 0) {
      actionCards.push({
        id: 'seasonality',
        category: 'tactical',
        priority: 'P2',
        title: `Seasonal Spike in ${bestMonth.month} (₹${bestMonth.total.toLocaleString('en-IN')})`,
        description: `${bestMonth.month} accounted for ${total > 0 ? Math.round((bestMonth.total / total) * 100) : 0}% of collections, while ${lowestMonth.month} recorded ₹${lowestMonth.total.toLocaleString('en-IN')}.`,
        action: `Implement recurring pledge programs and quarterly standing instructions to smooth out seasonal collection troughs.`,
        impact: `Stabilize ₹${Math.round(monthlyAvg * 0.4).toLocaleString('en-IN')} monthly variance`,
        target: `${bestMonth.month} vs ${lowestMonth.month}`
      });
    }

    // Card 6: Declining or At-Risk Officers
    if (atRiskPros.length > 0) {
      actionCards.push({
        id: 'at-risk',
        category: 'risk',
        priority: 'P1',
        title: `${atRiskPros.length} Officers Showing Significant Volume Contraction`,
        description: `Historical contributors have experienced greater than 20% decline compared to previous cycles, representing an active leak in retention.`,
        action: `Conduct donor retention audits to ascertain whether drop is due to donor churn, geographic transfer, or reduced activity.`,
        impact: `Stemming ₹${Math.round(atRiskPros.reduce((s, p) => s + (p.prevTotal || 0) - (p.total || 0), 0)).toLocaleString('en-IN')} attrition`,
        target: atRiskPros.slice(0, 3).map(p => p.name).join(', ')
      });
    }

    // Key Findings, Growth Opportunities, Weak Areas, Recommendations (Backward Compatibility)
    const keyFindings = [
      `Total collection stands at ₹${total.toLocaleString('en-IN')} for ${currentFY?.label} (${growthYoY >= 0 ? `+${growthYoY}% YoY` : `${growthYoY}% YoY`})`,
      rankedPros[0] ? `Top performer is ${rankedPros[0].name} contributing ₹${rankedPros[0].total.toLocaleString('en-IN')} (${rankedPros[0].share}%)` : null,
      `${contributingIds.size} of ${activePros.length} active PROs (${Math.round(activeRatio * 100)}%) are currently contributing`,
      `Overall portfolio health score is rated at ${overallHealthScore}/100 (${healthGrade})`,
      `Top 5 PROs account for ₹${top5Total.toLocaleString('en-IN')} (${top5Share}% concentration)`
    ].filter(Boolean);

    const growthOpportunities = [
      detailedZeroPros.length > 0 ? `Re-engaging ${detailedZeroPros.length} zero-collection PROs can inject an estimated ₹${Math.round(detailedZeroPros.length * 50000).toLocaleString('en-IN')}+ into the pool` : null,
      risingStars.length > 0 ? `Accelerating ${risingStars.length} rising officers (${risingStars.slice(0, 3).map(p => p.name).join(', ')}) with warm donor allocations` : null,
      `Standardizing top performer playbooks can elevate ${rankedPros.filter(p => p.total < avgCollectionPerPro).length} below-average contributors`,
      `Projected annualized run-rate stands at ₹${projectedYearEnd.toLocaleString('en-IN')} at current monthly pace`
    ].filter(Boolean);

    const weakAreas = [
      detailedZeroPros.length > 0 ? `${detailedZeroPros.length} zero-collection active PROs represent a direct coverage and engagement gap` : null,
      concentrationLevel === 'HIGH' ? `Critical concentration risk: ${top5Share}% of all collections depend on just 5 officers` : null,
      atRiskPros.length > 0 ? `${atRiskPros.length} officers show volume decline exceeding 20% vs prior periods` : null,
      activeMonths.length < 12 ? `${12 - activeMonths.length} calendar months have zero recorded entries in this fiscal cycle` : null
    ].filter(Boolean);

    const recommendations = [
      ...detailedZeroPros.slice(0, 4).map(p => `Schedule priority 1-on-1 check-in with ${p.name} (${p.area}) to reactivate monthly receipts`),
      concentrationLevel !== 'LOW' ? `Initiate donor redistribution program to build resilience below the top 5 contributors` : null,
      `Establish minimum baseline performance milestones of ₹${Math.round(monthlyAvg * 0.4).toLocaleString('en-IN')}/mo per active officer`,
      `Replicate top donor outreach strategies from ${rankedPros[0]?.name || 'top officers'} across all team members`
    ].filter(Boolean);

    res.json({
      success: true,
      data: {
        financialYear: currentFY,
        total,
        prevTotal,
        growthYoY,
        health: {
          score: overallHealthScore,
          grade: healthGrade,
          participationScore: scoreParticipation,
          growthScore: scoreGrowth,
          consistencyScore: scoreConsistency,
          concentrationScore: scoreConcentration
        },
        concentrationRisk: {
          level: concentrationLevel,
          description: concentrationDesc,
          top1: { amount: top1Total, share: top1Share, name: rankedPros[0]?.name || '—' },
          top3: { amount: top3Total, share: top3Share },
          top5: { amount: top5Total, share: top5Share },
          top10: { amount: top10Total, share: top10Share },
          others: {
            amount: Math.max(0, total - top5Total),
            share: total > 0 ? Number((((total - top5Total) / total) * 100).toFixed(1)) : 0
          }
        },
        proMetrics: {
          totalPros: pros.length,
          activeProsCount: activePros.length,
          contributingCount: contributingIds.size,
          zeroProsCount: detailedZeroPros.length,
          participationRate: Math.round(activeRatio * 100),
          avgCollectionPerPro: Math.round(avgCollectionPerPro)
        },
        seasonality: {
          monthlyTotals,
          activeMonthsCount: activeMonths.length,
          monthlyAvg,
          projectedYearEnd,
          bestMonth,
          lowestMonth
        },
        quadrants: {
          stars,
          pillars,
          risingStars,
          atRiskPros
        },
        actionCards,
        detailedZeroPros,
        rankedPros,
        keyFindings,
        growthOpportunities,
        weakAreas,
        recommendations
      }
    });
  } catch (err) {
    console.error('Insights error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/analytics/monthly-comparison
router.get('/monthly-comparison', protect, async (req, res) => {
  try {
    const { financialYear, module: moduleId, month: selectedMonth } = req.query;
    
    let fyId = financialYear || 'all';

    let currentFY;
    if (fyId === 'all') {
      currentFY = {
        _id: 'all',
        label: 'All Years',
        year: 'All Years'
      };
    } else {
      const startYear = parseInt(fyId);
      const endYear = startYear + 1;
      currentFY = {
        _id: fyId,
        label: `${startYear}-${String(endYear).substring(2)}`,
        year: `${startYear}-${String(endYear).substring(2)}`,
        startYear,
        endYear
      };
    }
    
    const collections = await getModuleCollections(fyId, moduleId);
    
    const proFilter = {};
    if (moduleId) proFilter.module = moduleId;
    const pros = await Pro.find(proFilter);
    const fyStartYear = currentFY?._id !== 'all' ? (currentFY?.startYear || new Date().getFullYear()) : new Date().getFullYear();

    const proMap = {};
    pros.forEach(p => {
      proMap[p._id.toString()] = {
        proId: p._id.toString(),
        name: p.name,
        designation: p.designation || 'PRO Officer',
        area: p.area || 'N/A',
        status: p.status,
        joiningMonth: p.joiningMonth || null,
        joiningYear:  p.joiningYear  || null,
        monthlyAmounts: MONTHS.reduce((acc, m) => {
          acc[m] = 0;
          return acc;
        }, {})
      };
    });
    
    collections.forEach(c => {
      if (!c.pro) return;
      const pid = c.pro._id ? c.pro._id.toString() : c.pro.toString();
      if (proMap[pid]) {
        proMap[pid].monthlyAmounts[c.month] = (c.totalAmount || 0);
      }
    });

    const proList = Object.values(proMap);
    
    const targetMonth = selectedMonth || 'April';
    const targetMonthCalYear = getMonthCalendarYear(targetMonth, fyStartYear);

    const rankings = proList
      .map(p => {
        const eligible = isMonthEligible(targetMonth, targetMonthCalYear, p.joiningMonth, p.joiningYear);
        return {
          proId: p.proId,
          name: p.name,
          designation: p.designation,
          area: p.area,
          status: p.status,
          joiningMonth: p.joiningMonth,
          joiningYear:  p.joiningYear,
          eligible,
          amount: eligible ? (p.monthlyAmounts[targetMonth] || 0) : 0
        };
      })
      .sort((a, b) => b.amount - a.amount)
      .map((p, idx) => ({ ...p, rank: p.eligible ? idx + 1 : null }));

    const monthlyWinners = MONTHS.map(m => {
      const mCalYear = getMonthCalendarYear(m, fyStartYear);
      let bestPro = null;
      let maxAmount = 0;
      
      proList.forEach(p => {
        if (!isMonthEligible(m, mCalYear, p.joiningMonth, p.joiningYear)) return;
        const amt = p.monthlyAmounts[m] || 0;
        if (amt > maxAmount) {
          maxAmount = amt;
          bestPro = {
            proId: p.proId,
            name: p.name,
            designation: p.designation,
            area: p.area,
            amount: amt
          };
        }
      });
      
      return {
        month: m,
        winner: bestPro
      };
    });

    const monthIdx = MONTHS.indexOf(targetMonth);
    let prevMonth = null;
    let prevMonthTotal = 0;
    
    const currentMonthTotal = rankings.filter(p => p.eligible).reduce((s, p) => s + p.amount, 0);

    if (monthIdx > 0) {
      prevMonth = MONTHS[monthIdx - 1];
      prevMonthTotal = proList.reduce((s, p) => s + (p.monthlyAmounts[prevMonth] || 0), 0);
    } else {
      if (currentFY && currentFY._id !== 'all') {
        const prevStartYear = currentFY.startYear - 1;
        const prevFYDateRange = getFYDateRange(prevStartYear.toString());
        const prevQuery = { date: { $gte: prevFYDateRange.startDate, $lte: prevFYDateRange.endDate }, month: 'March' };
        if (moduleId) prevQuery.module = moduleId;
        const prevCols = await Collection.find(prevQuery);
        prevMonthTotal = prevCols.reduce((s, c) => s + (c.totalAmount || 0), 0);
      }
      prevMonth = 'March (Prev FY)';
    }

    const growthDiff = currentMonthTotal - prevMonthTotal;
    const growthPct = prevMonthTotal > 0 ? (growthDiff / prevMonthTotal) * 100 : (currentMonthTotal > 0 ? 100 : 0);

    res.json({
      success: true,
      data: {
        financialYearLabel: currentFY?.label || '',
        selectedMonth: targetMonth,
        rankings,
        monthlyWinners,
        growthAnalysis: {
          currentMonth: targetMonth,
          prevMonth,
          currentTotal: currentMonthTotal,
          prevTotal: prevMonthTotal,
          diff: growthDiff,
          pct: Math.round(growthPct * 100) / 100
        },
        allProsTrend: proList
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/analytics/pro-monthly-report — PRO-wise individual collection month-by-month & average
router.get('/pro-monthly-report', protect, async (req, res) => {
  try {
    const { financialYear, module: moduleId } = req.query;
    const duration = resolveAnalyticsDuration(req.query);

    let effectiveModuleId = moduleId;
    if (!effectiveModuleId || effectiveModuleId === 'all') {
      const proModule = await Module.findOne({ code: 'pro' });
      if (proModule) {
        effectiveModuleId = proModule._id.toString();
      }
    }

    const collections = await getModuleCollections(financialYear, effectiveModuleId, duration);

    const proFilter = {};
    if (effectiveModuleId && effectiveModuleId !== 'all') {
      proFilter.module = effectiveModuleId;
    }
    const pros = await Pro.find(proFilter).sort({ name: 1 }).lean();

    const targetMonths = duration.months || MONTHS;
    const monthsList = duration.monthsList || targetMonths.map(m => ({ month: m, label: m }));
    const monthLabels = monthsList.map(m => m.label);

    const proMap = {};
    pros.forEach(p => {
      const pid = p._id.toString();
      proMap[pid] = {
        proId: pid,
        name: p.name,
        designation: p.designation || 'PRO Officer',
        area: p.area || '—',
        status: p.status || 'active',
        joiningMonth: p.joiningMonth || null,
        joiningYear: p.joiningYear || null,
        monthlyAmounts: monthLabels.reduce((acc, lbl) => {
          acc[lbl] = 0;
          return acc;
        }, {}),
        total: 0,
        activeMonthsCount: 0,
        average: 0
      };
    });

    collections.forEach(c => {
      if (!c.pro) return;
      const pid = c.pro._id ? c.pro._id.toString() : c.pro.toString();
      if (!proMap[pid]) {
        proMap[pid] = {
          proId: pid,
          name: c.proName || (c.pro.name || 'PRO Officer'),
          designation: (c.pro && c.pro.designation) || 'PRO Officer',
          area: (c.pro && c.pro.area) || '—',
          status: (c.pro && c.pro.status) || 'active',
          joiningMonth: (c.pro && c.pro.joiningMonth) || null,
          joiningYear: (c.pro && c.pro.joiningYear) || null,
          monthlyAmounts: monthLabels.reduce((acc, lbl) => {
            acc[lbl] = 0;
            return acc;
          }, {}),
          total: 0,
          activeMonthsCount: 0,
          average: 0
        };
      }

      const mMatch = monthsList.find(m => {
        if (m.year && c.year) {
          return m.month === c.month && Number(m.year) === Number(c.year);
        }
        return m.month === c.month;
      }) || monthsList.find(m => m.month === c.month);

      if (mMatch && c.month) {
        const amt = (c.totalAmount !== undefined && c.totalAmount !== null) ? c.totalAmount : ((c.amount || 0) + (c.additionalAmount || 0));
        proMap[pid].monthlyAmounts[mMatch.label] = (proMap[pid].monthlyAmounts[mMatch.label] || 0) + amt;
      }
    });

    const rows = Object.values(proMap).map(p => {
      let total = 0;
      let activeMonths = 0;
      monthLabels.forEach(lbl => {
        const val = p.monthlyAmounts[lbl] || 0;
        total += val;
        if (val > 0) activeMonths++;
      });
      const avgDivisor = Math.max(1, monthLabels.length);
      const average = Math.round(total / avgDivisor);
      const averageActive = activeMonths > 0 ? Math.round(total / activeMonths) : 0;
      return {
        ...p,
        total,
        activeMonthsCount: activeMonths,
        average,
        averageActive
      };
    });

    rows.sort((a, b) => b.total - a.total);
    rows.forEach((r, idx) => {
      r.rank = idx + 1;
    });

    const monthTotals = monthLabels.reduce((acc, lbl) => {
      acc[lbl] = rows.reduce((sum, r) => sum + (r.monthlyAmounts[lbl] || 0), 0);
      return acc;
    }, {});

    const grandTotal = rows.reduce((sum, r) => sum + r.total, 0);
    const grandAverage = Math.round(grandTotal / Math.max(1, monthLabels.length));
    const totalPros = rows.length;
    const contributingPros = rows.filter(r => r.total > 0).length;

    res.json({
      success: true,
      data: {
        periodLabel: duration.periodLabel,
        months: monthLabels,
        rows,
        monthTotals,
        grandTotal,
        grandAverage,
        totalPros,
        contributingPros
      }
    });
  } catch (err) {
    console.error('Error in pro-monthly-report:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
