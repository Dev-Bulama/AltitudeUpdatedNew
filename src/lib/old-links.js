// Addresses from the old WordPress site, so links in posts, search results and
// printed QR codes still arrive. Checked last, after every page of the shop.
const BOOKS = { '90-day-journal': '90-day-journal', '90-day-no-excuses-journal': '90-day-journal', 'the-identity-forge-protocol': 'identity-forge-protocol', 'no-excuses-field-work-book': 'no-excuses-field-workbook', 'no-excuses-workbook': 'no-excuses-field-workbook' };
const PAGES = {
  '/wp-sitemap.xml': '/sitemap.xml', '/sitemap_index.xml': '/sitemap.xml', '/page-sitemap.xml': '/sitemap.xml', '/post-sitemap.xml': '/sitemap.xml', '/product-sitemap.xml': '/sitemap.xml',
  '/books-2': '/shop', '/ebook': '/shop', '/ebooks': '/shop', '/store': '/shop', '/altitude-test': '/audit/test', '/audittest': '/audit/test', '/about-altitude': '/about', '/about-us': '/about', '/faq': '/contact', '/contact-us': '/contact',
  '/privacy-policy': '/policies/privacy', '/terms-and-condition': '/policies/terms', '/terms-and-conditions': '/policies/terms', '/refund-policy': '/policies/refunds', '/news': '/blog', '/blog-2': '/blog',
  '/noexcusenomiracles': '/books/no-excuses-no-miracles', '/wait-list': '/books/no-excuses-no-miracles', '/30-day-war-plan': '/books/30-day-war-plan', '/no-excuses-field-workbook': '/books/no-excuses-field-workbook', '/90-day-journal': '/books/90-day-journal', '/90-day-journal-2': '/books/90-day-journal',
  '/my-account': '/account', '/audit-results-drifter': '/audit/results/the-drifter', '/audit-results-comfort': '/audit/results/the-comfort-addict', '/audit-results-performer': '/audit/results/the-performer', '/audit-results-reactor': '/audit/results/the-reactor', '/audit-results-open-door': '/audit/results/the-open-door', '/audit-results-spiritual-delayer': '/audit/results/the-spiritual-delayer',
};
/** Where an old address lives now, or null. */
export function oldLink(path) {
  const clean = path.toLowerCase().replace(/\/+$/, '') || '/', p = clean.replace(/^\/en(?=\/|$)/, '') || '/';
  if (Object.hasOwn(PAGES, p)) return PAGES[p];
  const [, slug] = /^\/ebook\/([\w-]+)$/.exec(p) || []; if (slug) return `/books/${Object.hasOwn(BOOKS, slug) ? BOOKS[slug] : slug}`;
  return p === clean ? null : p;
}
