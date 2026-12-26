import { deliveryZones as knownZones } from '../data/demo/commerce.js';
import { REGIONS } from '../data/countries.js';
import { store } from '../lib/store.js';

export const NIGERIAN_STATES = knownZones.filter((z) => z.country === 'NG').flatMap((z) => z.states).sort();
/** Every country we know, by code, in order of name. For addresses already saved. */
export const COUNTRIES = Object.fromEntries(Object.values(REGIONS).flatMap(Object.entries).sort((a, b) => a[1].localeCompare(b[1], 'en')));
/** The ones the shop delivers to: all, until staff choose. Nigeria has its own prices and always stays. */
const serves = (code) => code === 'NG' || (Object.hasOwn(COUNTRIES, code) && (store.deliverySettings.countries?.includes(code) ?? true));
export const deliveryCountries = () => Object.fromEntries(Object.entries(COUNTRIES).filter(([code]) => serves(code)));
export const deliveryRegions = () => Object.entries(REGIONS).map(([name, list]) => ({ name, countries: Object.entries(list).filter(([code]) => serves(code)).map(([, label]) => label) })).filter((r) => r.countries.length);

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
  const zone = country === 'NG' ? store.deliveryZones.find((z) => z.states.includes(state)) : serves(country) && store.deliveryZones.find((z) => z.country === '*');
  if (!zone) return [];
  const extraKg = Math.max(0, Math.ceil(weight_g / 1000) - 1);
  return store.deliveryRates.filter((r) => r.zone_id === zone.id).map((r) => {
    const is_free = r.is_free_eligible && goods_kobo >= store.deliverySettings.free_from_kobo;
    return { ...r, zone: zone.name, is_free, price_kobo: is_free ? 0 : r.base_kobo + extraKg * r.per_kg_kobo, eta: [workingDays(now, r.min_days), workingDays(now, r.max_days)] };
  }).sort((a, b) => a.price_kobo - b.price_kobo);
}
export const freeDeliveryFrom = () => store.deliverySettings.free_from_kobo;
export const defaultWeight = () => store.deliverySettings.default_weight_g;
