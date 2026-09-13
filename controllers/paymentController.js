const crypto = require('crypto');
const razorpay = require('../config/razorpay');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const { asyncHandler } = require('../middleware/errorHandler');

const PLAN_CONFIG = {
  pro: { name: 'Fall Semester Pass (Pro)', amount: 2900, credits: 25 },
  unlimited: { name: 'University Unlimited', amount: 4900, credits: 1000000 },
};

// POST /api/payments/create-order
const createOrder = asyncHandler(async (req, res) => {
  const { planId } = req.body;
  const plan = PLAN_CONFIG[planId];

  if (!plan) {
    return res.status(400).json({ success: false, message: 'Invalid plan selected' });
  }

  const order = await razorpay.orders.create({
    amount: plan.amount,
    currency: 'INR',
    receipt: `receipt_${req.user._id}_${Date.now()}`,
    notes: {
      userId: req.user._id.toString(),
      planId,
      credits: String(plan.credits),
    },
  });

  res.json({
    success: true,
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    keyId: process.env.RAZORPAY_KEY_ID,
    planName: plan.name,
  });
});

// POST /api/payments/verify
const verifyPayment = asyncHandler(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ success: false, message: 'Missing payment verification fields' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (expectedSignature !== razorpay_signature) {
    return res.status(400).json({ success: false, message: 'Payment verification failed - signature mismatch' });
  }

  const order = await razorpay.orders.fetch(razorpay_order_id);
  const { userId, planId, credits } = order.notes || {};

  if (userId !== req.user._id.toString()) {
    return res.status(403).json({ success: false, message: 'This order does not belong to you' });
  }

  const user = await User.findById(req.user._id);
  user.credits += Number(credits || 0);
  user.subscriptionPlan = planId || user.subscriptionPlan;
  await user.save();

    await Transaction.create({
    userId: user._id,
    type: 'purchase',
    amount: Number(credits || 0),
    amountPaidInPaise: order.amount,
    stripePaymentId: razorpay_payment_id, // reused field name, holds the Razorpay payment id here
    plan: planId,
  });

  res.json({ success: true, creditsRemaining: user.credits, subscriptionPlan: user.subscriptionPlan });
});

// GET /api/payments/history
const PLAN_NAMES = { pro: 'Fall Semester Pass (Pro)', unlimited: 'University Unlimited' };

const getBillingHistory = asyncHandler(async (req, res) => {
  const transactions = await Transaction.find({ userId: req.user._id, type: 'purchase' }).sort({ createdAt: -1 });

  const history = transactions.map((t) => ({
    id: t.stripePaymentId || t._id.toString(),
    date: t.createdAt.toISOString().split('T')[0],
    plan: PLAN_NAMES[t.plan] || t.plan || 'Credit Purchase',
    amount: `₹${(t.amountPaidInPaise / 100).toFixed(2)}`,
    status: 'Paid',
    creditsGranted: t.amount,
  }));

  res.json({ success: true, history });
});

module.exports = { createOrder, verifyPayment, getBillingHistory };

