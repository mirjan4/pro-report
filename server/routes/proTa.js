const express = require('express');
const router = express.Router();
const ProCollectionTA = require('../models/ProCollectionTA');
const ProCollectionTALock = require('../models/ProCollectionTALock');
const { protect, adminOnly } = require('../middleware/auth');
const {
  getPeriodsForCycle,
  getCycleSummaryLabel,
  parseNullableNumber,
  computeProRow,
  computeTotals
} = require('../utils/proTaCalculations');

const sanitizeEntries = (arr) => {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));
};

const sanitizePayload = (body = {}) => {
  const update = {};

  if (body.proName !== undefined) {
    update.proName = String(body.proName).trim();
  }
  if (body.basicSalary !== undefined) {
    const n = Number(body.basicSalary);
    update.basicSalary = Number.isFinite(n) ? n : 0;
  }
  if (body.vehicleAllowed !== undefined) {
    const val = String(body.vehicleAllowed).trim();
    update.vehicleAllowed = val === 'Yes' || val === 'No' ? val : '';
  }
  if (body.sortOrder !== undefined) {
    const n = Number(body.sortOrder);
    update.sortOrder = Number.isFinite(n) ? n : 0;
  }
  if (body.cycleNumber !== undefined) {
    const c = parseInt(body.cycleNumber, 10);
    update.cycleNumber = Number.isFinite(c) && c >= 1 ? c : 1;
  }
  if (body.taGiven !== undefined) {
    const given = Boolean(body.taGiven);
    update.taGiven = given;
    if (given) {
      update.taGivenAmount = parseNullableNumber(body.taGivenAmount);
      update.taGivenAt = body.taGivenAt ? new Date(body.taGivenAt) : new Date();
    } else {
      update.taGivenAmount = null;
      update.taGivenAt = null;
    }
  }
  if (body.collections && typeof body.collections === 'object') {
    update.collections = {
      p1: parseNullableNumber(body.collections.p1),
      p2: parseNullableNumber(body.collections.p2),
      p3: parseNullableNumber(body.collections.p3),
      p4: parseNullableNumber(body.collections.p4)
    };
  }
  if (body.basicOverrides && typeof body.basicOverrides === 'object') {
    update.basicOverrides = {
      p1: parseNullableNumber(body.basicOverrides.p1),
      p2: parseNullableNumber(body.basicOverrides.p2),
      p3: parseNullableNumber(body.basicOverrides.p3),
      p4: parseNullableNumber(body.basicOverrides.p4)
    };
  }
  if (body.taEntries && typeof body.taEntries === 'object') {
    update.taEntries = {
      p1: sanitizeEntries(body.taEntries.p1),
      p2: sanitizeEntries(body.taEntries.p2),
      p3: sanitizeEntries(body.taEntries.p3),
      p4: sanitizeEntries(body.taEntries.p4)
    };
  }

  return update;
};

// GET /api/pro-ta?cycle=1 — List standalone PRO Collection & TA records for a 4-period cycle
router.get('/', protect, async (req, res) => {
  try {
    const allDocs = await ProCollectionTA.find({})
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean();

    // Collect all cycle numbers present (defaulting legacy docs without cycleNumber to 1)
    const cycleSet = new Set([1]);
    allDocs.forEach((d) => {
      const c = Number(d.cycleNumber) >= 1 ? Number(d.cycleNumber) : 1;
      cycleSet.add(c);
    });
    const cycleNums = [...cycleSet].sort((a, b) => a - b);
    const maxCycle = cycleNums[cycleNums.length - 1];

    const requestedCycle = req.query.cycle ? parseInt(req.query.cycle, 10) : 1;
    const activeCycle = Number.isFinite(requestedCycle) && requestedCycle >= 1 ? requestedCycle : 1;
    if (!cycleSet.has(activeCycle) && activeCycle > maxCycle) {
      cycleNums.push(activeCycle);
      cycleNums.sort((a, b) => a - b);
    }

    const cycleDocs = allDocs.filter((d) => {
      const c = Number(d.cycleNumber) >= 1 ? Number(d.cycleNumber) : 1;
      return c === activeCycle;
    });

    const rows = cycleDocs.map(computeProRow);
    const totals = computeTotals(rows);
    const periods = getPeriodsForCycle(activeCycle);
    const cycles = cycleNums.map((num) => {
      const docsInCycle = allDocs.filter((d) => (Number(d.cycleNumber) >= 1 ? Number(d.cycleNumber) : 1) === num);
      const isEmpty = docsInCycle.every((d) => {
        const hasCol = ['p1', 'p2', 'p3', 'p4'].some((k) => typeof d.collections?.[k] === 'number' && Number.isFinite(d.collections[k]));
        const hasOverride = ['p1', 'p2', 'p3', 'p4'].some((k) => typeof d.basicOverrides?.[k] === 'number' && Number.isFinite(d.basicOverrides[k]));
        const hasTa = ['p1', 'p2', 'p3', 'p4'].some((k) => Array.isArray(d.taEntries?.[k]) && d.taEntries[k].length > 0);
        return !hasCol && !hasOverride && !hasTa && !d.taGiven;
      });
      return {
        cycleNumber: num,
        label: `Cycle ${num}`,
        dateLabel: getCycleSummaryLabel(num),
        periods: getPeriodsForCycle(num),
        proCount: docsInCycle.length,
        isEmpty
      };
    });

    const lockDoc = await ProCollectionTALock.findOne({ cycleNumber: activeCycle }).lean();
    const lockedPeriods = {
      p1: Boolean(lockDoc?.lockedPeriods?.p1),
      p2: Boolean(lockDoc?.lockedPeriods?.p2),
      p3: Boolean(lockDoc?.lockedPeriods?.p3),
      p4: Boolean(lockDoc?.lockedPeriods?.p4)
    };

    res.json({
      success: true,
      data: {
        activeCycle,
        cycles,
        periods,
        lockedPeriods,
        rows,
        totals
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/pro-ta/next-cycle — Start the next consecutive 4-period cycle, carrying over Master PRO inputs
router.post('/next-cycle', protect, adminOnly, async (req, res) => {
  try {
    const allDocs = await ProCollectionTA.find({})
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean();

    let maxCycle = 1;
    allDocs.forEach((d) => {
      const c = Number(d.cycleNumber) >= 1 ? Number(d.cycleNumber) : 1;
      if (c > maxCycle) maxCycle = c;
    });

    const sourceCycle = req.body?.fromCycle
      ? Math.max(1, parseInt(req.body.fromCycle, 10) || maxCycle)
      : maxCycle;
    const nextCycle = maxCycle + 1;

    const sourceDocs = allDocs.filter(
      (d) => (Number(d.cycleNumber) >= 1 ? Number(d.cycleNumber) : 1) === sourceCycle
    );

    let createdDocs = [];
    const customPros = Array.isArray(req.body?.pros) ? req.body.pros : null;

    if (customPros !== null) {
      const sanitized = customPros
        .map((p, idx) => ({
          proName: String(p?.proName || '').trim(),
          basicSalary: Number.isFinite(Number(p?.basicSalary)) ? Number(p.basicSalary) : 0,
          vehicleAllowed: p?.vehicleAllowed === 'Yes' || p?.vehicleAllowed === 'No' ? p.vehicleAllowed : '',
          sortOrder: idx,
          cycleNumber: nextCycle,
          collections: { p1: null, p2: null, p3: null, p4: null },
          basicOverrides: { p1: null, p2: null, p3: null, p4: null },
          taEntries: { p1: [], p2: [], p3: [], p4: [] },
          taGiven: false,
          taGivenAmount: null,
          taGivenAt: null
        }))
        .filter((p) => p.proName.length > 0);

      if (sanitized.length > 0) {
        createdDocs = await ProCollectionTA.insertMany(sanitized);
      }
    } else if (sourceDocs.length > 0) {
      const clones = sourceDocs.map((d, idx) => ({
        proName: d.proName,
        basicSalary: d.basicSalary || 0,
        vehicleAllowed: d.vehicleAllowed || '',
        sortOrder: d.sortOrder || idx,
        cycleNumber: nextCycle,
        collections: { p1: null, p2: null, p3: null, p4: null },
        basicOverrides: { p1: null, p2: null, p3: null, p4: null },
        taEntries: { p1: [], p2: [], p3: [], p4: [] },
        taGiven: false,
        taGivenAmount: null,
        taGivenAt: null
      }));
      createdDocs = await ProCollectionTA.insertMany(clones);
    }

    res.status(201).json({
      success: true,
      data: {
        cycleNumber: nextCycle,
        dateLabel: getCycleSummaryLabel(nextCycle),
        periods: getPeriodsForCycle(nextCycle),
        createdCount: createdDocs.length
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/pro-ta/cycle/:cycleNumber — Delete a cycle ONLY when it has no entered data
router.delete('/cycle/:cycleNumber', protect, adminOnly, async (req, res) => {
  try {
    const targetCycle = parseInt(req.params.cycleNumber, 10);
    if (!Number.isFinite(targetCycle) || targetCycle < 1) {
      return res.status(400).json({ success: false, message: 'Invalid cycle number' });
    }

    const filter = targetCycle === 1
      ? { $or: [{ cycleNumber: 1 }, { cycleNumber: { $exists: false } }] }
      : { cycleNumber: targetCycle };

    const docs = await ProCollectionTA.find(filter).lean();
    const hasData = docs.some((d) => {
      const hasCol = ['p1', 'p2', 'p3', 'p4'].some((k) => typeof d.collections?.[k] === 'number' && Number.isFinite(d.collections[k]));
      const hasOverride = ['p1', 'p2', 'p3', 'p4'].some((k) => typeof d.basicOverrides?.[k] === 'number' && Number.isFinite(d.basicOverrides[k]));
      const hasTa = ['p1', 'p2', 'p3', 'p4'].some((k) => Array.isArray(d.taEntries?.[k]) && d.taEntries[k].length > 0);
      return hasCol || hasOverride || hasTa || Boolean(d.taGiven);
    });

    if (hasData) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete this cycle because it contains entered collections, overrides, Fuel/TA entries, or TA Given status.'
      });
    }

    const result = await ProCollectionTA.deleteMany(filter);
    await ProCollectionTALock.deleteOne({ cycleNumber: targetCycle });
    res.json({
      success: true,
      message: `Deleted Cycle ${targetCycle}`,
      deletedCount: result.deletedCount || 0
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/pro-ta/cycle/:cycleNumber/lock — Lock or unlock a specific period (p1..p4) in a cycle
router.put('/cycle/:cycleNumber/lock', protect, adminOnly, async (req, res) => {
  try {
    const cycleNumber = parseInt(req.params.cycleNumber, 10);
    const { periodKey, locked } = req.body || {};
    if (!Number.isFinite(cycleNumber) || cycleNumber < 1) {
      return res.status(400).json({ success: false, message: 'Invalid cycle number' });
    }
    if (!['p1', 'p2', 'p3', 'p4'].includes(periodKey)) {
      return res.status(400).json({ success: false, message: 'Invalid period key (expected p1..p4)' });
    }

    const updated = await ProCollectionTALock.findOneAndUpdate(
      { cycleNumber },
      { $set: { [`lockedPeriods.${periodKey}`]: Boolean(locked) } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();

    res.json({
      success: true,
      data: {
        cycleNumber,
        lockedPeriods: {
          p1: Boolean(updated?.lockedPeriods?.p1),
          p2: Boolean(updated?.lockedPeriods?.p2),
          p3: Boolean(updated?.lockedPeriods?.p3),
          p4: Boolean(updated?.lockedPeriods?.p4)
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/pro-ta — Add a new standalone PRO record
router.post('/', protect, adminOnly, async (req, res) => {
  try {
    const payload = sanitizePayload(req.body);
    if (!payload.proName) {
      return res.status(400).json({ success: false, message: 'PRO Name is required' });
    }
    const created = await ProCollectionTA.create(payload);
    res.status(201).json({
      success: true,
      data: computeProRow(created.toObject())
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// PUT /api/pro-ta/:id — Update a standalone PRO record (enforces per-period lock)
router.put('/:id', protect, adminOnly, async (req, res) => {
  try {
    const existing = await ProCollectionTA.findById(req.params.id).lean();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Record not found' });
    }

    const payload = sanitizePayload(req.body);
    if (payload.proName !== undefined && !payload.proName) {
      return res.status(400).json({ success: false, message: 'PRO Name cannot be empty' });
    }

    // Enforce locked periods on backend
    const recCycle = Number(existing.cycleNumber) >= 1 ? Number(existing.cycleNumber) : 1;
    const lockDoc = await ProCollectionTALock.findOne({ cycleNumber: recCycle }).lean();
    const lp = lockDoc?.lockedPeriods || {};
    const arraysEqual = (a, b) => {
      const aa = Array.isArray(a) ? a : [];
      const bb = Array.isArray(b) ? b : [];
      return aa.length === bb.length && aa.every((v, i) => Number(v) === Number(bb[i]));
    };
    const valsEqual = (a, b) => {
      const na = parseNullableNumber(a);
      const nb = parseNullableNumber(b);
      return na === nb;
    };

    const anyPeriodLocked = Boolean(lp.p1 || lp.p2 || lp.p3 || lp.p4);
    if (anyPeriodLocked) {
      if (payload.proName !== undefined && payload.proName !== String(existing.proName || '').trim()) {
        return res.status(400).json({ success: false, message: 'PRO Name is locked because a period in this cycle is locked.' });
      }
      if (payload.basicSalary !== undefined && Number(payload.basicSalary) !== Number(existing.basicSalary || 0)) {
        return res.status(400).json({ success: false, message: 'Basic Salary is locked because a period in this cycle is locked.' });
      }
      if (payload.vehicleAllowed !== undefined && payload.vehicleAllowed !== String(existing.vehicleAllowed || '')) {
        return res.status(400).json({ success: false, message: 'Vehicle Allowed is locked because a period in this cycle is locked.' });
      }
    }

    for (const key of ['p1', 'p2', 'p3', 'p4']) {
      if (!lp[key]) continue;
      if (payload.collections && !valsEqual(payload.collections[key], existing.collections?.[key])) {
        return res.status(400).json({ success: false, message: `Period ${key.slice(1)} is locked and cannot be changed.` });
      }
      if (payload.basicOverrides && !valsEqual(payload.basicOverrides[key], existing.basicOverrides?.[key])) {
        return res.status(400).json({ success: false, message: `Period ${key.slice(1)} is locked and cannot be changed.` });
      }
      if (payload.taEntries && !arraysEqual(payload.taEntries[key], existing.taEntries?.[key])) {
        return res.status(400).json({ success: false, message: `Period ${key.slice(1)} is locked and cannot be changed.` });
      }
    }

    const updated = await ProCollectionTA.findByIdAndUpdate(
      req.params.id,
      { $set: payload },
      { new: true, runValidators: true }
    ).lean();

    res.json({
      success: true,
      data: computeProRow(updated)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// DELETE /api/pro-ta/:id — Delete a standalone PRO record (blocked when any period in its cycle is locked)
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    const existing = await ProCollectionTA.findById(req.params.id).lean();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Record not found' });
    }
    const recCycle = Number(existing.cycleNumber) >= 1 ? Number(existing.cycleNumber) : 1;
    const lockDoc = await ProCollectionTALock.findOne({ cycleNumber: recCycle }).lean();
    const lp = lockDoc?.lockedPeriods || {};
    if (lp.p1 || lp.p2 || lp.p3 || lp.p4) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete this PRO while a period in this cycle is locked. Unlock all periods first.'
      });
    }
    await ProCollectionTA.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Record deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
