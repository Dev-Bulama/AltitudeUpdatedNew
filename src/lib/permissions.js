// Who may do what. Routes check this on the server; menus only follow it.
export const ROLES = { super_admin: 'Super Admin', admin: 'Admin', manager: 'Manager', support: 'Support', customer: 'Customer' };
export const PERMISSIONS = {
  'dashboard.view': 'See sales and activity', 'orders.view': 'View orders', 'orders.delivery': 'Update delivery and resend downloads', 'orders.manage': 'Notes, refunds and cancellations',
  'customers.view': 'View customers', 'customers.manage': 'Close or reopen accounts', 'books.manage': 'Books, authors, stock and files', 'journal.manage': 'Journal entries', 'pages.manage': 'Pages, menus, the Altitude Audit and free resources',
  'media.manage': 'Images and files', 'emails.manage': 'Email templates and sequences', 'marketing.manage': 'Coupons, sign-ups and quotes', 'reviews.manage': 'Reviews',
  'scripts.manage': 'Chatbot and scripts', 'users.manage': 'Staff and roles', 'users.super': 'Manage Super Admins', 'audit.view': 'Read the activity log', 'audit.export': 'Export the activity log',
  'settings.manage': 'Shop settings', 'settings.payments': 'Payment settings and keys',
};
const all = Object.keys(PERMISSIONS), except = (...no) => all.filter((p) => !no.includes(p));
export const ROLE_PERMISSIONS = {
  super_admin: all,
  admin: except('users.super', 'settings.payments'),
  manager: except('users.super', 'settings.payments', 'users.manage', 'scripts.manage', 'audit.export', 'audit.view', 'settings.manage', 'customers.manage'),
  support: ['orders.view', 'orders.delivery', 'customers.view'],
  customer: [],
};
export const can = (role, permission) => Object.hasOwn(ROLE_PERMISSIONS, role) && ROLE_PERMISSIONS[role].includes(permission);

export const ADMIN_MENU = [
  ['Dashboard', '/admin', 'dashboard.view'], ['Orders', '/admin/orders', 'orders.view'], ['Customers', '/admin/customers', 'customers.view'], ['Books', '/admin/books', 'books.manage'],
  ['Journal', '/admin/journal', 'journal.manage'], ['Pages', '/admin/pages', 'pages.manage'], ['Altitude Audit', '/admin/altitude-audit', 'pages.manage'], ['Free resources', '/admin/free-resources', 'pages.manage'], ['Sign-ups', '/admin/signups', 'marketing.manage'],
  ['Media', '/admin/media', 'media.manage'], ['Emails', '/admin/emails', 'emails.manage'], ['Marketing', '/admin/marketing', 'marketing.manage'],
  ['Reviews', '/admin/reviews', 'reviews.manage'], ['Chatbot and scripts', '/admin/scripts', 'scripts.manage'], ['Users and roles', '/admin/users', 'users.manage'], ['Activity log', '/admin/audit', 'audit.view'],
  ['Settings', '/admin/settings', 'settings.manage'], ['Launch checks', '/admin/checks', 'settings.manage'], ['Payments', '/admin/settings/payments', 'settings.payments'],
];
/** Doing something can need more than seeing the screen. */
export function permissionToPost(path, body = {}) {
  if (path.startsWith('/admin/orders')) return ['resend', 'delivery'].includes(body.action) && body.status !== 'cancelled' ? 'orders.delivery' : 'orders.manage';
  if (path.startsWith('/admin/customers')) return ['role', 'two-step'].includes(body.action) ? 'users.manage' : 'customers.manage';
  if (path.startsWith('/admin/users') && body.role === 'super_admin') return 'users.super';
  return permissionFor(path);
}
/** The permission an admin address needs: the longest matching entry wins. */
export const permissionFor = (path) => (path.startsWith('/admin/quotes/') ? 'marketing.manage' : ADMIN_MENU.filter(([, url]) => path === url || (url !== '/admin' && path.startsWith(`${url}/`))).sort((a, b) => b[1].length - a[1].length)[0]?.[2] || null);
