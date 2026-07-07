const express = require('express');
const router = express.Router();
const Razorpay = require('razorpay');
const crypto = require('crypto');
const fetchuser = require('../middleware/fetchuser');

// ── Razorpay instance ──────────────────────────────────────────
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// ─────────────────────────────────────────────────────────────────
// ROUTE 1: Create a Razorpay order
// POST /api/payment/create-order   (login required)
// Body: { amount: Number (INR), currency?: 'INR', notes?: {} }
// ─────────────────────────────────────────────────────────────────
router.post('/create-order', fetchuser, async (req, res) => {
  try {
    const { amount, notes } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Invalid amount' });
    }

    const options = {
      amount: Math.round(amount * 100), // Razorpay needs paise (1 INR = 100 paise)
      currency: 'INR',
      receipt: `rcpt_${Date.now()}`,
      notes: notes || {},
    };

    const order = await razorpay.orders.create(options);

    res.json({
      success: true,
      order,
      key: process.env.RAZORPAY_KEY_ID,
      merchantUpi: process.env.MERCHANT_UPI || '8712261832-1@ibl',
    });
  } catch (error) {
    console.error('Razorpay create-order error:', error);
    res.status(500).json({ error: error.message || 'Failed to create payment order' });
  }
});

// ─────────────────────────────────────────────────────────────────
// ROUTE 2: Verify payment signature (HMAC SHA256)
// POST /api/payment/verify   (login required)
// Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature }
// ─────────────────────────────────────────────────────────────────
router.post('/verify', fetchuser, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Missing payment verification fields' });
    }

    // Verify signature: HMAC-SHA256(order_id + '|' + payment_id, key_secret)
    const body = razorpay_order_id + '|' + razorpay_payment_id;
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      return res.status(400).json({ success: false, error: 'Payment signature verification failed' });
    }

    res.json({
      success: true,
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      message: 'Payment verified successfully',
    });
  } catch (error) {
    console.error('Payment verify error:', error);
    res.status(500).json({ error: error.message || 'Payment verification failed' });
  }
});

module.exports = router;
