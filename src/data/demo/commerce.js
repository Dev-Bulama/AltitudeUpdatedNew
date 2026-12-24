// DEMO DATA. Delivery prices, coupons, discount tiers, exchange rate, orders
// and codes are all examples. Shapes match the final tables.
const naira = (n) => n * 100;

export const deliveryZones = [
  { id: 1, name: 'Lagos', country: 'NG', states: ['Lagos'] },
  { id: 2, name: 'South West', country: 'NG', states: ['Ekiti', 'Ogun', 'Ondo', 'Osun', 'Oyo'] },
  { id: 3, name: 'South South and South East', country: 'NG', states: ['Abia', 'Akwa Ibom', 'Anambra', 'Bayelsa', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Enugu', 'Imo', 'Rivers'] },
  { id: 4, name: 'Abuja and the North', country: 'NG', states: ['Adamawa', 'Bauchi', 'Benue', 'Borno', 'Federal Capital Territory', 'Gombe', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Plateau', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'] },
  { id: 5, name: 'International', country: '*', states: [] },
];
const rate = (id, zone_id, name, base, per_kg, days, more = {}) => ({ id, zone_id, name, base_kobo: naira(base), per_kg_kobo: naira(per_kg), min_days: days[0], max_days: days[1], is_free_eligible: false, is_pickup: false, ...more });
export const deliveryRates = [
  rate('lagos-standard', 1, 'Standard delivery', 2500, 500, [1, 3], { is_free_eligible: true }),
  rate('lagos-express', 1, 'Next working day', 4500, 800, [1, 1]),
  rate('lagos-pickup', 1, 'Collect from a pickup point', 1000, 0, [2, 3], { is_pickup: true }),
  rate('sw-standard', 2, 'Standard delivery', 3500, 700, [2, 4], { is_free_eligible: true }),
  rate('sw-express', 2, 'Express delivery', 6000, 1200, [1, 2]),
  rate('south-standard', 3, 'Standard delivery', 4200, 900, [3, 5], { is_free_eligible: true }),
  rate('south-express', 3, 'Express delivery', 7500, 1500, [2, 3]),
  rate('north-standard', 4, 'Standard delivery', 4500, 1000, [3, 6], { is_free_eligible: true }),
  rate('north-express', 4, 'Express delivery', 8000, 1600, [2, 3]),
  rate('world-tracked', 5, 'Tracked airmail', 28000, 14000, [7, 14]),
  rate('world-courier', 5, 'International courier', 52000, 18000, [3, 6]),
];
export const deliverySettings = { free_from_kobo: naira(50000), default_weight_g: 500 };

export const coupons = [
  { code: 'WELCOME10', kind: 'percent', value: 10, min_kobo: 0, ends_at: null, is_active: true },
  { code: 'SHELF2000', kind: 'fixed', value: naira(2000), min_kobo: naira(20000), ends_at: null, is_active: true },
  { code: 'HARMATTAN', kind: 'percent', value: 15, min_kobo: 0, ends_at: '2026-02-28', is_active: true },
];
export const bulkTiers = [{ from: 10, percent: 10 }, { from: 50, percent: 15 }, { from: 100, percent: 20 }];

// Secrets are never part of this row. rate_kobo: naira charged per 1 unit of
// the foreign currency, as integer kobo.
export const paymentMethods = [
  { id: 'paystack', name: 'Paystack', label: 'Card, bank transfer or USSD', note: 'Pay in naira through Paystack.', is_enabled: true, currency: 'NGN', rate_kobo: null },
  { id: 'paypal', name: 'PayPal', label: 'PayPal', note: 'Pay from your PayPal account.', is_enabled: true, currency: 'USD', rate_kobo: naira(1500) },
];

const event = (status, at, note) => ({ status, at, note });
export const demoOrders = [
  { number: 'AW-10241', email: 'reader@example.com', placed_at: '2026-12-15', status: 'shipped', provider: 'paystack', items: [[13, 'physical', 1], [2, 'ebook', 1]], delivery: { name: 'Standard delivery', state: 'Rivers', eta: ['2026-12-21', '2026-12-23'] }, courier: 'Demo Courier', tracking_number: 'DEMO-558-204',
    events: [event('paid', '2026-12-15T09:12:00Z', 'Payment confirmed. The ebook was released straight away.'), event('packed', '2026-12-16T13:40:00Z', 'Packed and labelled.'), event('shipped', '2026-12-17T08:05:00Z', 'Collected by the courier.')] },
  { number: 'AW-10236', email: 'reader@example.com', placed_at: '2026-12-04', status: 'delivered', provider: 'paypal', items: [[7, 'complete', 1]], delivery: { name: 'Next working day', state: 'Lagos', eta: ['2026-12-07', '2026-12-07'] }, courier: 'Demo Courier', tracking_number: 'DEMO-551-870',
    events: [event('paid', '2026-12-04T15:20:00Z', 'Payment confirmed. The ebook and audiobook were released.'), event('packed', '2026-12-04T17:02:00Z', 'Packed and labelled.'), event('shipped', '2026-12-05T08:10:00Z', 'Collected by the courier.'), event('delivered', '2026-12-07T11:34:00Z', 'Signed for at the door.')] },
  { number: 'AW-10244', email: 'reader@example.com', placed_at: '2026-12-18', status: 'complete', provider: 'paystack', items: [[5, 'audiobook', 1]], delivery: null, courier: null, tracking_number: null,
    events: [event('paid', '2026-12-18T19:45:00Z', 'Payment confirmed. The audiobook is in your library.')] },
];

// Each code may be used once. GIFT-DEMO-2026 is the one to try on /redeem.
export const codeBatches = [{
  id: 1, organisation: 'Demo Reading Circle', book_id: 5, type: 'ebook',
  codes: [['GIFT-DEMO-2026', null], ['K7QM-4T2X-9RWA', '2026-12-09'], ['P3NV-8HJC-6YDE', '2026-12-09'], ['X9BF-2GKR-7MTU', '2026-12-10'], ['D4WS-5ZQL-3PHN', null], ['R8CY-6VJE-2KXB', '2026-12-12'], ['M2TG-9FAU-4QWR', null], ['H6LK-3DNP-8SVC', null], ['T5YX-7RBM-2JEG', null], ['W3QH-4CUF-9NZD', null]].map(([code, used_at]) => ({ code, used_at })),
}];
