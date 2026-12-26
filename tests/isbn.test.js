import { describe, expect, it } from 'vitest';
import { barcodeSvg, readIsbn, stripes } from '../src/lib/isbn.js';

describe('ISBN and barcode', () => {
  it('reads what people type', () => {
    for (const [typed, isbn] of [['9780306406157', '9780306406157'], [' ISBN-13: 978-0-306-40615-7 ', '978-0-306-40615-7'], ['978 0 306 40615 7', '978-0-306-40615-7'], ['978–0–306–40615–7', '978-0-306-40615-7'], ['0306406152', '9780306406157'], ['0-8044-2957-X', '978-0-8044-2957-3'], ['ISBN 9780306406157', '9780306406157']]) expect(readIsbn(typed), typed).toEqual({ isbn });
    for (const bad of ['', null, '978030640615', '9780306406158', '0306406153', '5901234123457', '97803064061577', 'abc', '<b>9780306406157']) expect(readIsbn(bad).problem, String(bad)).toBeTruthy();
  });
  it('draws the standard stripes', () => {
    // 4 sets the pattern LGLLGG; then 0 0 3 9 9 4, and 1 5 5 4 8 6 on the right.
    expect(stripes('4003994155486')).toBe(['101', '0001101', '0100111', '0111101', '0001011', '0010111', '0011101', '01010', '1100110', '1001110', '1001110', '1011100', '1001000', '1010000', '101'].join(''));
    expect(stripes('9780306406157')).toHaveLength(95);
    const svg = barcodeSvg('978-0-306-40615-7', { scale: 12 }); expect(svg).toContain('width="1356" height="1092"'); expect(svg).not.toMatch(/NaN|undefined|<text/); expect(barcodeSvg('9780306406157')).toContain('width="37.29mm"');
  });
});
