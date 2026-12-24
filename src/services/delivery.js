import { deliveryZones as knownZones } from '../data/demo/commerce.js';
import { store } from '../lib/store.js';

export const NIGERIAN_STATES = knownZones.filter((z) => z.country === 'NG').flatMap((z) => z.states).sort();
export const COUNTRIES = { NG: 'Nigeria', GH: 'Ghana', KE: 'Kenya', ZA: 'South Africa', CM: 'Cameroon', GB: 'United Kingdom', IE: 'Ireland', US: 'United States', CA: 'Canada', DE: 'Germany', FR: 'France', NL: 'Netherlands', AE: 'United Arab Emirates', AU: 'Australia' };

const DAY = 86_400_000;
const HOLIDAYS = ['01-01', '05-01', '06-12', '10-01', '12-25', '12-26']; // fixed dates only; admin adds moving ones later
const isWorking = (t) => ![0, 6].includes(new Date(t).getUTCDay()) && !HOLIDAYS.includes(new Date(t).toISOString().slice(5, 10));
/** Adds working days, counting from today in Lagos (UTC+1, no clock changes). */
export function workingDays(from, days) {
  let t = from.getTime() + DAY / 24, left = days;
  while (left > 0) { t += DAY; if (isWorking(t)) left -= 1; }
  return new Date(t).toISOString().slice(0, 10);
}

/** Methods with prices for one address, cheapest first. Empty until a state is known. */
export async function getDeliveryOptions({ country, state, weight_g, goods_kobo, now = new Date() }) {
  const zone = country === 'NG' ? store.deliveryZones.find((z) => z.states.includes(state)) : Object.hasOwn(COUNTRIES, country) && store.deliveryZones.find((z) => z.country === '*');
  if (!zone) return [];
  const extraKg = Math.max(0, Math.ceil(weight_g / 1000) - 1);
  return store.deliveryRates.filter((r) => r.zone_id === zone.id).map((r) => {
    const is_free = r.is_free_eligible && goods_kobo >= store.deliverySettings.free_from_kobo;
    return { ...r, zone: zone.name, is_free, price_kobo: is_free ? 0 : r.base_kobo + extraKg * r.per_kg_kobo, eta: [workingDays(now, r.min_days), workingDays(now, r.max_days)] };
  }).sort((a, b) => a.price_kobo - b.price_kobo);
}
export const freeDeliveryFrom = () => store.deliverySettings.free_from_kobo;
export const defaultWeight = () => store.deliverySettings.default_weight_g;
