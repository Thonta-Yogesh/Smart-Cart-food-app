import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { useDispatchCart } from '../components/ContextReducer';
import './Payment.css';

const API_BASE = 'https://yumcafe.onrender.com/api';

// ── Load Razorpay script dynamically ─────────────────────────────
function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (document.getElementById('razorpay-script')) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.id = 'razorpay-script';
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function Payment() {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatchCart();

  // ── Route state ──────────────────────────────────────────────
  const state = location.state || {};
  const isReservation = state.isReservation || false;
  const reservationData = state.reservationData || null;
  const orderData = state.orderData || null;

  // ── Payment form state ───────────────────────────────────────
  const [activeTab, setActiveTab] = useState('upi');
  const [upiId, setUpiId] = useState('');
  const [selectedUpi, setSelectedUpi] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardHolder, setCardHolder] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [isFlipped, setIsFlipped] = useState(false);
  const [selectedBank, setSelectedBank] = useState('');
  const [selectedWallet, setSelectedWallet] = useState('');

  // ── UI state ─────────────────────────────────────────────────
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [razorpayReady, setRazorpayReady] = useState(false);

  const amount = isReservation ? 299 : (orderData?.totalAmount || 0);

  useEffect(() => {
    loadRazorpayScript().then(setRazorpayReady);
  }, []);

  // ── Card formatting ──────────────────────────────────────────
  const formatCardNumber = (val) => {
    const digits = val.replace(/\D/g, '').slice(0, 16);
    return digits.replace(/(.{4})/g, '$1 ').trim();
  };
  const handleCardNumberChange = (e) => setCardNumber(formatCardNumber(e.target.value));

  const formatExpiry = (val) => {
    const digits = val.replace(/\D/g, '').slice(0, 4);
    if (digits.length >= 3) return digits.slice(0, 2) + '/' + digits.slice(2);
    return digits;
  };
  const handleExpiryChange = (e) => setCardExpiry(formatExpiry(e.target.value));

  const displayCardNumber = cardNumber || '•••• •••• •••• ••••';
  const displayHolder = cardHolder || 'YOUR NAME';
  const displayExpiry = cardExpiry || 'MM/YY';
  const displayCvv = cardCvv ? cardCvv.replace(/./g, '•') : '•••';

  // ── Place food order or reservation on backend ────────────────
  const placeOrder = async () => {
    const token = localStorage.getItem('smartCartAuthToken');
    if (isReservation) {
      const response = await fetch(`${API_BASE}/reservation/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { 'auth-token': token }),
        },
        body: JSON.stringify(reservationData),
      });
      const json = await response.json();
      if (!json.success) throw new Error(json.error || 'Reservation failed');
      return { type: 'reservation' };
    } else {
      const response = await axios.post(
        `${API_BASE}/order/place`,
        {
          items: orderData.items,
          subTotal: orderData.subTotal,
          discount: orderData.discount,
          tax: orderData.tax,
          deliveryFee: orderData.deliveryFee,
          totalAmount: orderData.totalAmount,
          orderType: orderData.orderType,
          address: orderData.address,
          tableNo: orderData.tableNo,
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'auth-token': token,
          },
        }
      );
      if (!response.data.success) throw new Error('Order placement failed');
      return { type: 'order', orderType: orderData.orderType, tableNo: orderData.tableNo };
    }
  };

  const handleSuccess = (result) => {
    setIsProcessing(false);
    setIsSuccess(true);
    setTimeout(() => {
      if (result.type === 'reservation') {
        navigate('/reservations');
      } else {
        dispatch({ type: 'DROP' });
        navigate('/tracking', {
          state: { orderType: result.orderType, tableNo: result.tableNo },
        });
      }
    }, 2200);
  };

  // ── REAL Razorpay Payment ─────────────────────────────────────
  const handleRazorpayPayment = async (prefillMethod = {}) => {
    if (!razorpayReady) {
      alert('Payment gateway is loading, please try again in a moment.');
      return;
    }

    const token = localStorage.getItem('smartCartAuthToken');
    if (!token) {
      alert('Please login to make a payment.');
      navigate('/login');
      return;
    }

    setIsProcessing(true);

    try {
      // Step 1: Create Razorpay order on backend
      const { data } = await axios.post(
        `${API_BASE}/payment/create-order`,
        { amount, notes: { type: isReservation ? 'reservation' : 'food_order' } },
        { headers: { 'auth-token': token } }
      );

      if (!data.success) throw new Error(data.error || 'Failed to create payment order');

      setIsProcessing(false); // Let Razorpay popup take over

      // Step 2: Open Razorpay Checkout popup
      const rzpOptions = {
        key: data.key,
        amount: data.order.amount,          // in paise
        currency: 'INR',
        name: 'Yum Café',
        description: isReservation ? 'Table Reservation Fee' : 'Food Order',
        image: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f37d.png',
        order_id: data.order.id,
        prefill: {
          name: isReservation ? (reservationData?.name || '') : '',
          contact: isReservation ? (reservationData?.phone || '') : '',
          // Pre-fill UPI ID if user entered one in our form
          ...(prefillMethod.vpa ? { vpa: prefillMethod.vpa } : {}),
          // Pre-fill customer email if logged in
          email: '',
        },
        // Correct Razorpay block config — 'upi' is the correct block instrument
        config: {
          display: {
            blocks: {
              upi_block: {
                name: 'Pay via UPI',
                instruments: [
                  { method: 'upi', flows: ['collect', 'intent', 'qr'] },
                ],
              },
              other_block: {
                name: 'Other Methods',
                instruments: [
                  { method: 'card' },
                  { method: 'netbanking' },
                  { method: 'wallet' },
                ],
              },
            },
            sequence: ['block.upi_block', 'block.other_block'],
            preferences: {
              show_default_blocks: true, // Keep default UPI apps visible (GPay, PhonePe, etc.)
            },
          },
        },
        theme: {
          color: '#fda4af',
        },
        modal: {
          ondismiss: () => {
            setIsProcessing(false);
          },
          // Auto-expand UPI section
          confirm_close: false,
        },
        handler: async (response) => {
          // Step 3: Verify payment signature on backend
          setIsProcessing(true);
          try {
            const verifyRes = await axios.post(
              `${API_BASE}/payment/verify`,
              {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              },
              { headers: { 'auth-token': token } }
            );

            if (!verifyRes.data.success) {
              throw new Error('Payment signature verification failed');
            }

            // Step 4: Place food order / reservation
            const result = await placeOrder();
            handleSuccess(result);
          } catch (err) {
            setIsProcessing(false);
            alert('Payment verification failed: ' + err.message);
          }
        },
      };

      const rzp = new window.Razorpay(rzpOptions);

      rzp.on('payment.failed', (response) => {
        setIsProcessing(false);
        alert(
          `Payment failed!\nError: ${response.error.description}\nReason: ${response.error.reason}`
        );
      });

      rzp.open();
    } catch (err) {
      setIsProcessing(false);
      alert('Could not initiate payment: ' + err.message);
    }
  };

  // ── Pay Now — dispatches with method-specific prefill ─────────
  const handlePayNow = () => {
    let prefill = {};
    if (activeTab === 'upi' && upiId) {
      prefill = { method: 'upi', vpa: upiId };
    } else if (activeTab === 'card') {
      prefill = { method: 'card' };
    } else if (activeTab === 'netbanking') {
      prefill = { method: 'netbanking', bank: selectedBank.toUpperCase() };
    } else if (activeTab === 'wallets') {
      prefill = { method: 'wallet', wallet: selectedWallet };
    }
    handleRazorpayPayment(prefill);
  };

  // ── Skip Demo — bypasses real payment ────────────────────────
  const handleSkipDemo = async () => {
    const token = localStorage.getItem('smartCartAuthToken');
    if (!token) {
      alert('Please login first.');
      navigate('/login');
      return;
    }
    setIsProcessing(true);
    try {
      const result = await placeOrder();
      handleSuccess(result);
    } catch (err) {
      setIsProcessing(false);
      alert('Error: ' + err.message);
    }
  };

  // ── Static data ───────────────────────────────────────────────
  const upiApps = [
    { id: 'gpay', icon: '🔵', label: 'Google Pay' },
    { id: 'phonepe', icon: '🟣', label: 'PhonePe' },
    { id: 'paytm', icon: '🔷', label: 'Paytm' },
    { id: 'bhim', icon: '🇮🇳', label: 'BHIM' },
  ];
  const banks = [
    { id: 'sbi', label: 'SBI' }, { id: 'hdfc', label: 'HDFC' },
    { id: 'icici', label: 'ICICI' }, { id: 'axis', label: 'Axis' },
    { id: 'kotak', label: 'Kotak' }, { id: 'pnb', label: 'PNB' },
  ];
  const wallets = [
    { id: 'phonepe', icon: '🟣', label: 'PhonePe Wallet' },
    { id: 'paytm', icon: '🔷', label: 'Paytm Wallet' },
    { id: 'amazonpay', icon: '🟠', label: 'Amazon Pay' },
    { id: 'freecharge', icon: '🔴', label: 'Freecharge' },
  ];

  return (
    <>
      {/* ── Processing Overlay ── */}
      {isProcessing && (
        <div className="processing-overlay">
          <div className="processing-spinner" />
          <div className="processing-text">Processing Payment…</div>
          <div className="processing-sub">Please do not close this window</div>
        </div>
      )}

      {/* ── Success Overlay ── */}
      {isSuccess && (
        <div className="success-overlay">
          <div className="success-icon">✓</div>
          <div className="success-title">
            {isReservation ? 'Table Reserved! 🎉' : 'Order Placed! 🎉'}
          </div>
          <div className="success-sub">
            {isReservation
              ? 'Your table has been booked. Redirecting…'
              : 'Redirecting to your order tracking…'}
          </div>
        </div>
      )}

      <div className="payment-page">
        <div className="container">

          {/* ── Header ── */}
          <div className="text-center mb-5">
            <h1 className="payment-title">
              {isReservation ? 'Reserve Your ' : 'Complete Your '}
              <span>{isReservation ? 'Table' : 'Payment'}</span>
            </h1>
            <p className="payment-subtitle">
              {isReservation
                ? 'Pay ₹299 reservation fee to confirm your table booking'
                : 'Choose your preferred payment method below'}
            </p>
            <div className="mt-3">
              <span className="secure-badge">🔒 Secured by Razorpay · 256-bit SSL</span>
            </div>
          </div>

          {/* ── Merchant UPI Notice ── */}
          <div className="merchant-upi-banner">
            <span className="merchant-upi-icon">💸</span>
            <div>
              <div className="merchant-upi-title">Payments go directly to Yum Café</div>
              <div className="merchant-upi-id">UPI: <strong>8712261832-1@ibl</strong></div>
            </div>
            <div className="merchant-upi-badge">✅ Verified Merchant</div>
          </div>

          {/* ── Demo Skip Banner ── */}
          <div className="demo-banner">
            <div className="demo-banner-text">
              <div className="demo-banner-icon">🧪</div>
              <div>
                <p className="demo-banner-title">Demo Mode Available</p>
                <p className="demo-banner-sub">
                  Skip real payment &amp; directly see the{' '}
                  {isReservation ? 'confirmation' : 'order tracking'} page
                </p>
              </div>
            </div>
            <button
              id="skip-demo-btn"
              className="btn-skip-demo"
              onClick={handleSkipDemo}
              disabled={isProcessing || isSuccess}
            >
              ⚡ Skip (Demo)
            </button>
          </div>

          <div className="row g-5">

            {/* ── Left: Payment Methods ── */}
            <div className="col-lg-7">
              <div className="payment-card">

                {/* Razorpay not ready warning */}
                {!razorpayReady && (
                  <div className="razorpay-loading-notice">
                    ⏳ Loading payment gateway…
                  </div>
                )}

                {/* Method Tabs */}
                <div className="method-tabs">
                  {[
                    { id: 'upi',         label: '📲 UPI' },
                    { id: 'card',        label: '💳 Card' },
                    { id: 'netbanking',  label: '🏦 Net Banking' },
                    { id: 'wallets',     label: '👛 Wallets' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      id={`tab-${tab.id}`}
                      className={`method-tab ${activeTab === tab.id ? 'active' : ''}`}
                      onClick={() => setActiveTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* ── UPI ── */}
                {activeTab === 'upi' && (
                  <div>
                    <div className="upi-logos mb-4">
                      {upiApps.map((app) => (
                        <button
                          key={app.id}
                          className={`upi-logo-btn ${selectedUpi === app.id ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedUpi(app.id);
                            // Pre-fill UPI ID format based on selected app
                            if (app.id === 'gpay') setUpiId('phonenumber@okicici');
                            else if (app.id === 'phonepe') setUpiId('phonenumber@ybl');
                            else if (app.id === 'paytm') setUpiId('phonenumber@paytm');
                            else if (app.id === 'bhim') setUpiId('phonenumber@upi');
                          }}
                        >
                          <span className="upi-icon">{app.icon}</span>
                          <span>{app.label}</span>
                        </button>
                      ))}
                    </div>
                    <label className="payment-label">Enter Your UPI ID</label>
                    <input
                      id="upi-id-input"
                      type="text"
                      className="payment-input"
                      placeholder="yourname@upi or 9876543210@paytm"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                    />
                    <div className="upi-hint mt-2">
                      <span>💡 Payment will be collected by Yum Café UPI:</span>
                      <strong> 8712261832-1@ibl</strong>
                    </div>
                    <button
                      id="pay-now-upi"
                      className="btn-pay-now"
                      onClick={handlePayNow}
                      disabled={isProcessing || isSuccess || !razorpayReady}
                    >
                      {isProcessing ? (
                        <><div className="pay-spinner" /> Processing…</>
                      ) : (
                        `Pay ₹${amount.toLocaleString('en-IN')} via UPI`
                      )}
                    </button>
                  </div>
                )}

                {/* ── Card ── */}
                {activeTab === 'card' && (
                  <div>
                    <div className="card-preview-wrapper">
                      <div className={`card-preview ${isFlipped ? 'flipped' : ''}`}>
                        <div className="card-face card-front">
                          <div className="d-flex justify-content-between align-items-center">
                            <div className="card-chip" />
                            <div className="card-network">
                              <span style={{ color: '#60a5fa', fontStyle: 'italic', fontWeight: 800 }}>VISA</span>
                            </div>
                          </div>
                          <div className="card-number-display">{displayCardNumber}</div>
                          <div className="card-footer">
                            <div>
                              <div className="card-label-sm">Card Holder</div>
                              <div className="card-value-sm">{displayHolder}</div>
                            </div>
                            <div>
                              <div className="card-label-sm">Expires</div>
                              <div className="card-value-sm">{displayExpiry}</div>
                            </div>
                          </div>
                        </div>
                        <div className="card-face card-back">
                          <div className="card-back-stripe" />
                          <div className="card-cvv-row">
                            <span className="card-cvv-label">CVV</span>
                            <div className="card-cvv-box">{displayCvv}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="card-form-grid">
                      <div className="full-width">
                        <label className="payment-label">Card Number</label>
                        <input id="card-number-input" type="text" className="payment-input"
                          placeholder="1234 5678 9012 3456" value={cardNumber}
                          onChange={handleCardNumberChange} maxLength={19} />
                      </div>
                      <div className="full-width">
                        <label className="payment-label">Cardholder Name</label>
                        <input id="card-holder-input" type="text" className="payment-input"
                          placeholder="Name on card" value={cardHolder}
                          onChange={(e) => setCardHolder(e.target.value.toUpperCase())} />
                      </div>
                      <div>
                        <label className="payment-label">Expiry</label>
                        <input id="card-expiry-input" type="text" className="payment-input"
                          placeholder="MM/YY" value={cardExpiry}
                          onChange={handleExpiryChange} maxLength={5} />
                      </div>
                      <div>
                        <label className="payment-label">CVV</label>
                        <input id="card-cvv-input" type="password" className="payment-input"
                          placeholder="•••" value={cardCvv}
                          onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          onFocus={() => setIsFlipped(true)}
                          onBlur={() => setIsFlipped(false)} maxLength={4} />
                      </div>
                    </div>
                    <div className="razorpay-note mt-2">
                      🔒 Card details are securely handled by Razorpay — we never store your card info.
                    </div>
                    <button id="pay-now-card" className="btn-pay-now" onClick={handlePayNow}
                      disabled={isProcessing || isSuccess || !razorpayReady}>
                      {isProcessing ? (
                        <><div className="pay-spinner" /> Processing…</>
                      ) : (
                        `Pay ₹${amount.toLocaleString('en-IN')} Securely`
                      )}
                    </button>
                  </div>
                )}

                {/* ── Net Banking ── */}
                {activeTab === 'netbanking' && (
                  <div>
                    <p className="payment-label mb-3">Select Your Bank</p>
                    <div className="bank-grid">
                      {banks.map((bank) => (
                        <button key={bank.id}
                          className={`bank-btn ${selectedBank === bank.id ? 'selected' : ''}`}
                          onClick={() => setSelectedBank(bank.id)}>
                          🏦 {bank.label}
                        </button>
                      ))}
                    </div>
                    <label className="payment-label">Other Bank</label>
                    <select className="payment-input" defaultValue=""
                      onChange={(e) => setSelectedBank(e.target.value)}>
                      <option value="" disabled>Select from list…</option>
                      <option value="bob">Bank of Baroda</option>
                      <option value="canara">Canara Bank</option>
                      <option value="union">Union Bank</option>
                      <option value="yes">Yes Bank</option>
                      <option value="idfc">IDFC First Bank</option>
                    </select>
                    <button id="pay-now-netbanking" className="btn-pay-now" onClick={handlePayNow}
                      disabled={isProcessing || isSuccess || !razorpayReady}>
                      {isProcessing ? (
                        <><div className="pay-spinner" /> Processing…</>
                      ) : (
                        `Pay ₹${amount.toLocaleString('en-IN')} via Net Banking`
                      )}
                    </button>
                  </div>
                )}

                {/* ── Wallets ── */}
                {activeTab === 'wallets' && (
                  <div>
                    <p className="payment-label mb-3">Select Wallet</p>
                    <div className="wallet-grid">
                      {wallets.map((w) => (
                        <button key={w.id}
                          className={`wallet-btn ${selectedWallet === w.id ? 'selected' : ''}`}
                          onClick={() => setSelectedWallet(w.id)}>
                          <span className="wallet-icon">{w.icon}</span>
                          {w.label}
                        </button>
                      ))}
                    </div>
                    <button id="pay-now-wallet" className="btn-pay-now" onClick={handlePayNow}
                      disabled={isProcessing || isSuccess || !razorpayReady}>
                      {isProcessing ? (
                        <><div className="pay-spinner" /> Processing…</>
                      ) : (
                        `Pay ₹${amount.toLocaleString('en-IN')} via Wallet`
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Razorpay branding */}
              <div className="text-center mt-3" style={{ color: 'rgba(255,255,255,0.3)', fontSize: '0.78rem' }}>
                <img
                  src="https://razorpay.com/assets/razorpay-glyph.svg"
                  alt="Razorpay"
                  style={{ width: 16, verticalAlign: 'middle', marginRight: 5, opacity: 0.5 }}
                />
                Powered by <strong style={{ color: 'rgba(255,255,255,0.5)' }}>Razorpay</strong>
                &nbsp;·&nbsp; 100% Secure &amp; PCI DSS Compliant
              </div>
            </div>

            {/* ── Right: Order Summary ── */}
            <div className="col-lg-5">
              <div className="order-summary-card">
                <div className="summary-title">
                  {isReservation ? '🍽️ Reservation Summary' : '🛒 Order Summary'}
                </div>

                {!isReservation && orderData && (
                  <div className={`type-badge ${orderData.orderType === 'Table' ? 'table' : 'delivery'}`}>
                    {orderData.orderType === 'Table' ? '🍽️ Dine-In Order' : '🛵 Delivery Order'}
                  </div>
                )}
                {isReservation && (
                  <div className="type-badge reservation">🪑 Table Reservation</div>
                )}

                {/* Reservation details */}
                {isReservation && reservationData && (
                  <div className="summary-items">
                    {[
                      { label: 'Name', value: reservationData.name },
                      { label: 'Phone', value: reservationData.phone },
                      { label: 'Date', value: reservationData.date },
                      { label: 'Time', value: reservationData.time },
                      { label: 'Guests', value: reservationData.guests },
                    ].map((row) => (
                      <div key={row.label} className="summary-item">
                        <span className="summary-item-name">{row.label}</span>
                        <span className="summary-item-price">{row.value}</span>
                      </div>
                    ))}
                    <div className="res-fee-notice mt-3">
                      This <strong>₹299 reservation fee</strong> secures your table and will be
                      adjusted against your final bill at the restaurant.
                    </div>
                  </div>
                )}

                {/* Order items */}
                {!isReservation && orderData && (
                  <>
                    <div className="summary-items">
                      {orderData.items.map((item, i) => (
                        <div key={i} className="summary-item">
                          <span className="summary-item-name">
                            <span className="summary-item-qty">{item.qty || item.quantity}x</span>{' '}
                            {item.name}
                          </span>
                          <span className="summary-item-price">
                            ₹{((item.qty || item.quantity) * item.price).toLocaleString('en-IN')}
                          </span>
                        </div>
                      ))}
                    </div>
                    <hr className="summary-divider" />
                    <div className="summary-row">
                      <span>Item Total</span>
                      <span>₹{(orderData.subTotal || 0).toLocaleString('en-IN')}</span>
                    </div>
                    {orderData.discount > 0 && (
                      <div className="summary-row discount">
                        <span>Discount</span>
                        <span>-₹{orderData.discount.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    <div className="summary-row">
                      <span>GST (5%)</span>
                      <span>₹{(orderData.tax || 0).toLocaleString('en-IN')}</span>
                    </div>
                    {orderData.orderType === 'Delivery' && (
                      <div className="summary-row">
                        <span>Delivery Fee</span>
                        <span>
                          {orderData.deliveryFee === 0
                            ? <span style={{ color: '#4ade80' }}>Free</span>
                            : `₹${orderData.deliveryFee}`}
                        </span>
                      </div>
                    )}
                  </>
                )}

                <div className="summary-row total">
                  <span>Total</span>
                  <span>₹{amount.toLocaleString('en-IN')}</span>
                </div>

                <div className="text-center mt-4" style={{ color: 'rgba(255,255,255,0.35)', fontSize: '0.8rem' }}>
                  🔒 Secured by Razorpay · PCI DSS Level 1
                  <br />
                  <span style={{ marginTop: '6px', display: 'block' }}>
                    💳 UPI · Cards · Net Banking · Wallets
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
