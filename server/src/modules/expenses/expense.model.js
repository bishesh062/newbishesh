/**
 * Healthcare expenses a patient records, and the budgets they set.
 *
 * Amounts are integer paisa (NPR). `date` is a calendar date (the day the money was spent),
 * stored as midnight UTC of that date so monthly and yearly totals never depend on time zones.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const EXPENSE_CATEGORIES = Object.freeze({
  medicines: 'Medicines',
  consultation: 'Doctor consultations',
  hospital_visit: 'Hospital visits',
  laboratory: 'Laboratory tests',
  imaging: 'Diagnostic imaging',
  procedure: 'Medical procedures',
  admission: 'Hospital admission',
  emergency: 'Emergency care',
  other: 'Other healthcare expenses',
});
export const CATEGORY_KEYS = Object.freeze(Object.keys(EXPENSE_CATEGORIES));

/** The headline groups on the dashboard (spec 10.3: medicine, consultation and hospital expenses). */
export const CATEGORY_GROUPS = Object.freeze({
  medicines: ['medicines'],
  consultations: ['consultation'],
  hospital: ['hospital_visit', 'admission', 'emergency'],
});

/** Where the amount came from: typed in by the patient, or recorded by a pharmacy at hand-over. */
export const EXPENSE_SOURCES = Object.freeze(['manual', 'pharmacy_order']);
export const BUDGET_PERIODS = Object.freeze(['monthly', 'yearly']);
export const CURRENCY = 'NPR';

const expenseSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    category: { type: String, enum: CATEGORY_KEYS, required: true },
    amountMinor: { type: Number, required: true, min: 1 },
    currency: { type: String, enum: [CURRENCY], default: CURRENCY },
    date: { type: Date, required: true },
    description: { type: String, trim: true, maxlength: 500 },
    providerName: { type: String, trim: true, maxlength: 160 },
    appointment: { type: Schema.Types.ObjectId, ref: 'Appointment' },
    prescription: { type: Schema.Types.ObjectId, ref: 'Prescription' },
    pharmacyOrder: { type: Schema.Types.ObjectId, ref: 'PharmacyOrder' },
    medicine: { type: Schema.Types.ObjectId, ref: 'Medicine' },
    receipt: { type: Schema.Types.ObjectId, ref: 'FileObject' },
    source: { type: String, enum: EXPENSE_SOURCES, default: 'manual' },
    // For source 'pharmacy_order': the amount the pharmacy recorded, kept to show if the patient changed it.
    pharmacyRecordedAmountMinor: { type: Number, min: 0 },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

expenseSchema.index({ patient: 1, date: -1, createdAt: -1 });
expenseSchema.index({ patient: 1, category: 1, date: -1 });
// A dispensed order can be added to the patient's expenses once.
expenseSchema.index({ patient: 1, pharmacyOrder: 1 }, { unique: true, partialFilterExpression: { pharmacyOrder: { $type: 'objectId' } } });

export const Expense = mongoose.models.Expense ?? mongoose.model('Expense', expenseSchema);

const budgetSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // null: all healthcare spending.
    category: { type: String, enum: [...CATEGORY_KEYS, null], default: null },
    period: { type: String, enum: BUDGET_PERIODS, default: 'monthly' },
    limitMinor: { type: Number, required: true, min: 1 },
  },
  { timestamps: true },
);

budgetSchema.index({ patient: 1, category: 1, period: 1 }, { unique: true });

export const ExpenseBudget = mongoose.models.ExpenseBudget ?? mongoose.model('ExpenseBudget', budgetSchema);
