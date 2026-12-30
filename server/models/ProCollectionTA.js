const mongoose = require('mongoose');

/**
 * Completely standalone collection for the PRO Collection & TA module.
 * Deliberately isolated — no references to Pro, Collection, Module, FinancialYear,
 * Distribution, Sponsor, or any other existing model/table.
 */
const ProCollectionTASchema = new mongoose.Schema(
  {
    proName: {
      type: String,
      required: true,
      trim: true
    },
    basicSalary: {
      type: Number,
      default: 0
    },
    vehicleAllowed: {
      type: String,
      enum: ['Yes', 'No', ''],
      default: ''
    },
    sortOrder: {
      type: Number,
      default: 0
    },
    // Which 4-period cycle this record belongs to (1 = 01 Dec 2026 – 26 Mar 2027, 2 = 27 Mar 2027 – 26 Jul 2027, ...)
    cycleNumber: {
      type: Number,
      default: 1,
      min: 1
    },
    // Tick flag when Maximum TA Eligible has been given after the 4-period review
    taGiven: {
      type: Boolean,
      default: false
    },
    taGivenAmount: {
      type: Number,
      default: null
    },
    taGivenAt: {
      type: Date,
      default: null
    },
    // Numeric collection inputs per period (null = blank / not entered)
    collections: {
      p1: { type: Number, default: null },
      p2: { type: Number, default: null },
      p3: { type: Number, default: null },
      p4: { type: Number, default: null }
    },
    // Optional overrides for Basic_Pk (null = default to basicSalary)
    basicOverrides: {
      p1: { type: Number, default: null },
      p2: { type: Number, default: null },
      p3: { type: Number, default: null },
      p4: { type: Number, default: null }
    },
    // List of numeric fuel/TA entries per period (e.g. [13000, 11000] => 24000)
    taEntries: {
      p1: { type: [Number], default: [] },
      p2: { type: [Number], default: [] },
      p3: { type: [Number], default: [] },
      p4: { type: [Number], default: [] }
    }
  },
  {
    timestamps: true,
    collection: 'standalone_pro_collection_ta'
  }
);

module.exports = mongoose.model('ProCollectionTA', ProCollectionTASchema);
