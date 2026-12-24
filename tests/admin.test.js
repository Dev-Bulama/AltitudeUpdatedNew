import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { pack } from '../src/lib/cookies.js';
import { checkTemplate, renderEmail } from '../src/lib/email-template.js';
import { ADMIN_MENU, can, permissionFor, ROLE_PERMISSIONS } from '../src/lib/permissions.js';
import { blankProps, SECTION_TYPES, Sections } from '../src/lib/sections.js';
import { listAdminBooks, listPages } from '../src/services/admin.js';

const as = (role) => ({ get: (u) => request(app).get(u).set('Cookie', `admin_role=${pack({ role })}`), post: (u) => request(app).post(u).set('Cookie', `admin_role=${pack({ role })}`) });
const DETAIL = ['/orders/AW-10241', '/orders/AW-10241/invoice', '/orders/AW-10241/packing-slip', '/customers/1', '/customers/2', '/books/13', '/books/new', '/journal/1', '/journal/new', '/pages/1', '/pages/new', '/emails/3', '/audit/export.csv'].map((u) => `/admin${u}`);

describe('admin roles', () => {
  it('opens or refuses every screen exactly as the permission map says', async () => {
    for (const role of ['super_admin', 'admin', 'manager', 'support']) for (const url of [...ADMIN_MENU.map(([, u]) => u), ...DETAIL]) {
      const r = await as(role).get(url), open = can(role, url.endsWith('export.csv') ? 'audit.export' : permissionFor(url));
      expect(r.status, `${role} ${url}`).toBe(open ? 200 : url === '/admin' ? 303 : 403);
      if (open && !url.endsWith('.csv')) expect(r.text.match(/<h1/g), url).toHaveLength(1);
    }
  });
  it('keeps the brief’s limits', () => {
    expect(can('admin', 'settings.payments')).toBe(false); expect(can('admin', 'users.super')).toBe(false);
    for (const p of ['users.manage', 'settings.payments', 'scripts.manage', 'audit.export']) expect(can('manager', p)).toBe(false);
    expect(ROLE_PERMISSIONS.support).toEqual(['orders.view', 'orders.delivery', 'customers.view']);
    for (const bad of ['constructor', '__proto__', '', undefined]) expect(can(bad, 'orders.view')).toBe(false);
  });
  it('refuses posting where the role may not go, whatever the letter case or slash', async () => {
    for (const u of ['/admin/scripts', '/admin/scripts/', '/admin/Scripts', '/ADMIN/settings/payments', '/admin/settings/payments', '/admin/pages/preview', '/admin//scripts', '/admin/%73cripts']) expect((await as('support').post(u).send({})).status, u).not.toBeLessThan(400);
    expect((await as('support').post('/admin/orders/AW-10241').type('form').send({ action: 'refund' })).status).toBe(403);
    expect((await as('support').post('/admin/orders/AW-10241').type('form').send({ action: 'resend' })).status).toBe(303);
    expect((await as('super_admin').post('/admin/books/1').set('Sec-Fetch-Site', 'cross-site').type('form').send({})).status).toBe(403);
  });
  it('filters and exports the audit log', async () => {
    const r = await as('admin').get('/admin/audit?user=buyer&action=Sign-in%20failed'); expect(r.text).toContain('3 records');
    const c = await as('admin').get('/admin/audit/export.csv?user=manager'); expect(c.headers['content-disposition']).toContain('audit.csv'); expect(c.text.trim().split('\r\n')).toHaveLength(3);
  });
});

describe('page builder', () => {
  it('accepts every page the site already has', async () => { for (const p of await listPages()) { const r = Sections.safeParse(p.sections); expect(r.success, `${p.slug} ${JSON.stringify(r.error?.issues)}`).toBe(true); } });
  it('previews every kind of section, new and empty', async () => {
    for (const type of Object.keys(SECTION_TYPES)) { const r = await as('manager').post('/admin/pages/preview').send({ sections: [{ id: 's1', type, is_hidden: false, props: blankProps(type) }] }); expect(r.status, `${type} ${r.text.slice(0, 200)}`).toBe(200); }
  });
  it('refuses unknown sections, unsafe links and hidden extras', async () => {
    const send = (s) => as('manager').post('/admin/pages/preview').send({ sections: [s] });
    expect((await send({ id: 's1', type: 'evil', is_hidden: false, props: {} })).status).toBe(422);
    const cta = (url) => ({ id: 's1', type: 'call_to_action', is_hidden: false, props: { heading: 'H', body: '', label: 'Go', url } });
    for (const bad of ['javascript:alert(1)', '//evil.example', '/\\evil.example', 'http://plain.example']) expect((await send(cta(bad))).status, bad).toBe(422);
    expect((await send(cta('/shop'))).status).toBe(200);
    const rich = await send({ id: 's1', type: 'rich_text', is_hidden: false, props: { html: '<p>Fine</p><script>alert(1)</script><img src=x onerror=alert(1)>' } });
    expect(rich.text).toContain('Fine'); expect(rich.text).not.toContain('alert(1)');
  });
});

describe('emails', () => {
  it('fills tags, falls back, escapes, and reports mistakes', () => {
    const m = renderEmail({ subject: 'Hi {{first_name|there}}', body: '# {{book_title|Your book}}\n\n<b>{{first_name|friend}}</b>\n\n[Go](javascript:alert(1))\n\n[Shop](/shop)' }, { book_title: '<i>X</i>' }, { origin: 'https://x.example' });
    expect(m.subject).toBe('Hi there'); expect(m.html).toContain('&lt;b&gt;friend&lt;/b&gt;'); expect(m.html).toContain('&lt;i&gt;X&lt;/i&gt;'); expect(m.html).not.toContain('href="javascript'); expect(renderEmail({ subject: '', body: '{{first_name|it’s & me}}' }, {}).html).toContain('it’s &amp; me'); expect(m.html).toContain('https://x.example/shop');
    expect(checkTemplate('{{nope}} {{first_name}')).toHaveLength(2); expect(checkTemplate('{{first_name|a}}')).toEqual([]);
  });
  it('never lets a name break the subject line', () => expect(renderEmail({ subject: 'Hi {{first_name}}', body: 'x' }, { first_name: 'A\r\nBcc: evil@example.com' }).subject).not.toMatch(/[\r\n]/));
});

it('book list covers the whole catalogue', async () => expect((await listAdminBooks()).length).toBeGreaterThan(12));
