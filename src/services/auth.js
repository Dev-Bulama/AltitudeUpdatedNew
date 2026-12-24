// Accounts, sessions and one-time links.
import { db, iso, json, sqlDate } from '../db/connection.js';
import { can } from '../lib/permissions.js';
import { canEncrypt, checkPassword, checkTotp, decrypt, digest, encrypt, hashPassword, newRecoveryCodes, newToken } from '../lib/secrets.js';
import { config } from '../lib/config.js';
import { refresh, store } from '../lib/store.js';
import { audit, deviceName } from './audit.js';
import { allow, forget } from './limits.js';
import { sendNow } from './mail.js';

const DAY = 86400_000, STAFF_IDLE = 12 * 3600_000, READER_IDLE = 30 * DAY;
export const isStaff = (user) => Boolean(user && user.role !== 'customer');
const idle = (user) => (isStaff(user) ? STAFF_IDLE : READER_IDLE);
export const cleanEmail = (v) => String(v).trim().toLowerCase();
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, joined_at: iso(u.created_at), last_seen_at: iso(u.last_seen_at), is_verified: Boolean(u.verified_at), has_two_factor: Boolean(u.totp_secret) });
export const findUser = async (where) => { const u = await db('users').where(where).first(); return u ? publicUser(u) : null; };

/** Always a new session at sign-in, never one the browser brought along. */
export async function startSession(req, user) {
  const token = newToken(), now = Date.now();
  await db('sessions').insert({ id: digest(token), user_id: user.id, ip: req.ip?.slice(0, 45), device: deviceName(req.get('user-agent')), created_at: sqlDate(now), last_seen_at: sqlDate(now), expires_at: sqlDate(now + idle(user)) });
  await db('users').where({ id: user.id }).update({ last_seen_at: sqlDate(now) });
  // With no APP_URL, links in emails use the address a Super Admin last signed in at,
  // never the one in the request: a stranger can put any host name in that.
  const at = `${req.protocol}://${req.get('host')}`;
  if (!config.appUrl && user.role === 'super_admin' && store.groups?.address?.origin !== at) { const value = JSON.stringify({ origin: at }); await db('settings').insert({ name: 'address', value }).onConflict('name').merge({ value }); await refresh(); }
  // Tidied here because nothing runs in the background.
  await db('sessions').where('expires_at', '<', sqlDate(now)).limit(200).del(); await db('auth_tokens').where('expires_at', '<', sqlDate(now - 7 * DAY)).limit(200).del(); await db('rate_limits').where('resets_at', '<', sqlDate(now - DAY)).limit(200).del();
  return token;
}
export async function readSession(token) {
  if (!/^[\w-]{43}$/.test(token || '')) return null;
  const id = digest(token), row = await db('sessions as s').join('users as u', 'u.id', 's.user_id').where('s.id', id).where('u.status', 'active').where('s.expires_at', '>', sqlDate()).select('u.*', 's.last_seen_at as seen').first();
  if (!row) return null;
  const user = publicUser(row);
  if (Date.now() - new Date(iso(row.seen)).getTime() > 5 * 60_000) await db('sessions').where({ id }).update({ last_seen_at: sqlDate(), expires_at: sqlDate(Date.now() + idle(user)) });
  return { ...user, session: id };
}
export const listSessions = async (user) => (await db('sessions').where({ user_id: user.id }).where('expires_at', '>', sqlDate()).orderBy('last_seen_at', 'desc')).map((s) => ({ id: s.id, device: s.device, place: s.ip, last_seen_at: iso(s.last_seen_at), is_current: s.id === user.session }));
export const dropSession = async (token) => { if (token) await db('sessions').where({ id: digest(token) }).del(); };
export const endSession = async (user_id, id) => db('sessions').where({ user_id, id }).del();
export const endSessions = async (user_id, except = '') => db('sessions').where({ user_id }).whereNot({ id: except }).del();

/** A link that works once. A newer one of the same kind replaces it. */
export async function makeToken(user_id, purpose, hours) {
  const token = newToken();
  await db('auth_tokens').where({ user_id, purpose }).whereNull('used_at').del();
  await db('auth_tokens').insert({ id: digest(token), user_id, purpose, expires_at: sqlDate(Date.now() + hours * 3600_000) });
  return token;
}
const live = (token, purposes) => db('auth_tokens').where({ id: digest(token || '') }).whereIn('purpose', purposes).whereNull('used_at').where('expires_at', '>', sqlDate());
export const peekToken = async (token, purposes) => { const t = await live(token, purposes).first(); return t ? findUser({ id: t.user_id }) : null; };
/** Marks it used in the same statement that checks it, so two clicks give one success. */
export async function useToken(token, purposes) {
  if (!(await live(token, purposes).update({ used_at: sqlDate() }))) return null;
  return findUser({ id: (await db('auth_tokens').where({ id: digest(token) }).first()).user_id });
}

const LINKS = {
  verify: ['/verify-email', 24, { subject: 'Confirm your email', preview: 'One tap and your account is ready.', body: '# Confirm your email\n\nHello {{first_name}}. Tap the button to finish setting up your account. The link works once, for 24 hours.\n\n[Confirm my email]({{link}})\n\nIf this was not you, ignore this email and nothing will happen.' }],
  reset: ['/reset-password', 1, { subject: 'Choose a new password', preview: 'The link works once, for one hour.', body: '# Choose a new password\n\nHello {{first_name}}. Tap the button to choose a new password. The link works once, for one hour.\n\n[Choose a new password]({{link}})\n\nIf you did not ask for this, ignore it. Your password has not changed.' }],
  invite: ['/reset-password', 72, { subject: 'You are invited to help run {{store_name}}', preview: 'Set a password to get started.', body: '# Welcome to the team\n\nHello {{first_name}}. You have been given access to run part of the shop. Choose a password to get started. The link works once, for 3 days.\n\n[Set my password]({{link}})' }],
};
/** Emails a one-time link. Returns it too, for the few places that may show it. */
export async function sendLink(kind, user, origin) {
  const [path, hours, email] = LINKS[kind], link = `${origin}${path}?token=${await makeToken(user.id, kind, hours)}`;
  return { link, sent: await sendNow(user.email, email, { first_name: user.name.split(' ')[0], link }, { origin }) };
}

export async function register(req, { name, email, password, offers }, origin) {
  const address = cleanEmail(email), hash = await hashPassword(password);
  let id; try { [id] = await db('users').insert({ email: address, name, password_hash: hash }); } catch (err) { if (err.code !== 'ER_DUP_ENTRY') throw err; }
  if (!id) {
    // Tell the owner of the address, not the person at the keyboard.
    await sendNow(address, { subject: 'You already have an account', preview: '', body: '# You already have an account\n\nSomeone tried to create an account with this address, and one exists. If that was you, sign in, or choose a new password.\n\n[Sign in](/sign-in)' }, {}, { origin }); return false;
  }
  const user = await findUser({ id });
  if (offers) await saveConsent(req, user, 'recommendations', true, 'Account form');
  await audit(req, 'Created account', 'Account', { who: user });
  return (await sendLink('verify', user, origin)).sent;
}

/** { user } when signed in, { pending } when a code is needed, or { message }. */
export async function signIn(req, email, password) {
  const address = cleanEmail(email), key = `sign-in:${address}:${req.ip}`;
  // Per person and place, per address from anywhere, and per place: slow guessing is caught too.
  const allowed = (await Promise.all([allow(key, 6, 15), allow(`sign-in:${address}`, 40, 60), allow(`sign-in-ip:${req.ip}`, 60, 15)])).every(Boolean);
  if (!allowed) return { message: 'Too many tries. Wait 15 minutes, or choose a new password.' };
  const row = await db('users').where({ email: address }).first(), ok = await checkPassword(password, row?.password_hash);
  if (!ok || row.status !== 'active') { await audit(req, 'Sign-in failed', 'Account', { who: row ? publicUser(row) : { email: 'unknown address' } }); return { message: 'That email and password do not match. Check both and try again.' }; }
  await forget(key);
  if (row.totp_secret) return { pending: await makeToken(row.id, 'two_factor', 1 / 6) };
  const user = publicUser(row); await audit(req, 'Signed in', 'Account', { who: user });
  return { user };
}
export async function finishTwoFactor(req, pending, code) {
  const user = await peekToken(pending, ['two_factor']);
  if (!user) return { expired: true };
  if (!(await allow(`code:${user.id}`, 6, 15))) return { message: 'Too many tries. Wait 15 minutes.' };
  if (!(await checkCode(user.id, code))) { await audit(req, 'Sign-in code refused', 'Account', { who: user }); return { message: 'That code did not work. Wait for the next one and try again.' }; }
  if (!(await useToken(pending, ['two_factor']))) return { expired: true };
  await forget(`code:${user.id}`); await audit(req, 'Signed in', 'Account, with a code', { who: user });
  return { user };
}
async function checkCode(id, code) {
  const row = await db('users').where({ id }).first(), step = checkTotp(decrypt(row.totp_secret), code, row.totp_last_step);
  // The condition makes a code work once even if it is sent twice together.
  if (step) return Boolean(await db('users').where({ id }).where((q) => q.whereNull('totp_last_step').orWhere('totp_last_step', '<', step)).update({ totp_last_step: step }));
  const codes = json(row.recovery_codes, []), used = digest(String(code).trim().toLowerCase());
  if (!codes.includes(used)) return false;
  return Boolean(await db('users').where({ id, updated_at: row.updated_at }).update({ recovery_codes: JSON.stringify(codes.filter((c) => c !== used)), updated_at: sqlDate(Date.now() + 1000) }));
}
export const twoFactorAvailable = canEncrypt;
/** Turns it on only once the app has proved it shows the right code. */
export async function enableTwoFactor(req, user, secret, code) {
  const step = checkTotp(secret, code); if (!step) return null;
  const codes = newRecoveryCodes();
  await db('users').where({ id: user.id }).update({ totp_secret: encrypt(secret), totp_last_step: step, recovery_codes: JSON.stringify(codes.map(digest)) });
  await endSessions(user.id, user.session); await audit(req, 'Turned on two-step sign-in', 'Account'); return codes;
}
export async function disableTwoFactor(req, user, target = user) {
  await db('users').where({ id: target.id }).update({ totp_secret: null, totp_last_step: null, recovery_codes: null }); await audit(req, 'Turned off two-step sign-in', target.email);
}
export const confirmPassword = async (req, user, password) => (await allow(`confirm:${user.id}`, 8, 15)) && checkPassword(String(password || ''), (await db('users').where({ id: user.id }).first())?.password_hash);

export async function setPassword(req, user, password, { keep = '', action = 'Changed password', verified = false } = {}) {
  await db('users').where({ id: user.id }).update({ password_hash: await hashPassword(password), ...(verified ? { verified_at: db.raw('COALESCE(verified_at, UTC_TIMESTAMP())') } : {}) });
  await endSessions(user.id, keep); await db('auth_tokens').where({ user_id: user.id }).whereNull('used_at').del(); await forget(`sign-in:${user.email}`); await audit(req, action, 'Account', { who: user });
}
export const markVerified = async (req, user) => { await db('users').where({ id: user.id }).whereNull('verified_at').update({ verified_at: sqlDate() }); await audit(req, 'Confirmed email', 'Account', { who: user }); };

export async function saveConsent(req, user, topic, is_granted, source) { await db('consents').insert({ user_id: user.id, email: user.email, topic, is_granted, source, ip: req.ip?.slice(0, 45) }); }
export async function latestConsents(email, on = db) {
  const rows = await on('consents').whereIn('id', on('consents').where({ email }).groupBy('topic').max('id'));
  return Object.fromEntries(rows.map((r) => [r.topic, Boolean(r.is_granted)]));
}

// Staff ----------------------------------------------------------------------
export const superAdminExists = async () => Boolean(await db('users').where({ role: 'super_admin' }).whereNotNull('password_hash').first('id'));
/** Creates a person with a role, or gives an existing customer one. */
export async function grantRole(req, { email, name, role }, origin) {
  const address = cleanEmail(email), old = await findUser({ email: address });
  if (old) await db('users').where({ id: old.id }).update({ role }); else await db('users').insert({ email: address, name: name || address.split('@')[0], role });
  const user = await findUser({ email: address });
  await endSessions(user.id); await audit(req, old ? 'Changed role' : 'Invited staff', address, { before: { role: old?.role || null }, after: { role }, who: req ? undefined : { email: 'command line', role: 'super_admin' } });
  return { user, ...(await sendLink('invite', user, origin)) };
}
/** Rules that hold whoever asks: null when fine, or why not. */
export async function refuseChange(actor, target, role) {
  if (target.id === actor.id) return 'You cannot change your own access. Ask another Super Admin.';
  if ((target.role === 'super_admin' || role === 'super_admin') && !can(actor.role, 'users.super')) return 'Only a Super Admin can change a Super Admin.';
  if (isStaff(target) && !can(actor.role, 'users.manage')) return 'You cannot change staff accounts.';
  if (target.role === 'super_admin' && role !== 'super_admin' && (await db('users').where({ role: 'super_admin', status: 'active' }).count('* as n'))[0].n < 2) return 'This is the only Super Admin. Make another one first.';
  return null;
}
export async function changeRole(req, target, role) { await db('users').where({ id: target.id }).update({ role }); await endSessions(target.id); await audit(req, 'Changed role', target.email, { before: { role: target.role }, after: { role } }); }
export async function setStatus(req, target, status) { await db('users').where({ id: target.id }).update({ status }); await endSessions(target.id); await audit(req, status === 'closed' ? 'Closed account' : 'Reopened account', target.email, { before: { status: target.status }, after: { status } }); }
