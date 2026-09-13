const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['purchase', 'deduction'], required: true },
    amount: { type: Number, required: true }, // credits, positive for purchase, negative for deduction
    amountPaidInPaise: { type: Number, default: 0 }, // real money paid, in paise (INR smallest unit) - 0 for credit deductions
    stripePaymentId: { type: String, default: null },
    plan: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Transaction', transactionSchema);
