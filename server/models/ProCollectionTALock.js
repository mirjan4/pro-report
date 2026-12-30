const mongoose = require('mongoose');

/**
 * Isolated per-cycle period lock state for the standalone PRO Collection & TA module.
 * Zero references to any existing software model/table.
 */
const ProCollectionTALockSchema = new mongoose.Schema(
  {
    cycleNumber: {
      type: Number,
      required: true,
      unique: true,
      min: 1
    },
    lockedPeriods: {
      p1: { type: Boolean, default: false },
      p2: { type: Boolean, default: false },
      p3: { type: Boolean, default: false },
      p4: { type: Boolean, default: false }
    }
  },
  {
    timestamps: true,
    collection: 'standalone_pro_ta_locks'
  }
);

module.exports = mongoose.model('ProCollectionTALock', ProCollectionTALockSchema);
