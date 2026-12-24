/** Structured data for a trail of [label, url] pairs. */
export const breadcrumbLd = (origin, trail) => ({
  '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: origin + url })),
});
