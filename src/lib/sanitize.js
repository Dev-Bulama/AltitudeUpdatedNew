// Rich text from staff is still untrusted: only plain formatting survives.
import sanitizeHtml from 'sanitize-html';

export const cleanHtml = (html) => sanitizeHtml(html, {
  allowedTags: ['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'strong', 'b', 'em', 'i', 'a', 'br', 'hr', 'figure', 'figcaption', 'img', 'sup', 'sub'],
  allowedAttributes: { a: ['href', 'title'], img: ['src', 'alt', 'width', 'height', 'loading'], h2: ['id'], h3: ['id'] },
  allowedSchemes: ['https', 'mailto', 'tel'], allowProtocolRelative: false,
  exclusiveFilter: (f) => f.tag === 'img' && !/^\/(img|media)\//.test(f.attribs.src || ''),
});
