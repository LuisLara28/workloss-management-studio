import { afterEach, describe, expect, it } from 'vitest';
import { activeConversion, compact, configureFormatting, conversionNote, DEFAULT_NUMBER_FORMAT, hours, money, num, pct, pp, time, weekStartsOn, withFormatting, type NumberFormatConfig } from '@/utils/format';
import { weekStartISO } from '@/utils/dates';
import { NumberFormatSchema } from '@/validators/settings.schema';

const cfg = (over: Partial<NumberFormatConfig>): NumberFormatConfig => ({ ...DEFAULT_NUMBER_FORMAT, ...over });
afterEach(() => configureFormatting({ currency: 'USD', number: DEFAULT_NUMBER_FORMAT }));

describe('number format settings', () => {
  it('defaults reproduce the formatting used before the setting existed', () => {
    configureFormatting({ currency: 'USD', number: DEFAULT_NUMBER_FORMAT });
    expect(money(95388.24)).toBe('$95,388');
    expect(money(95388.24, { decimals: 2 })).toBe('$95,388.24');
    expect(money(-11945.4)).toBe('-$11,945');
    expect(money(4808274, { compact: true })).toBe('$4.8M');
    expect(pct(0.022987)).toBe('2.30%');
    expect(num(2184527)).toBe('2,184,527');
    expect(compact(95388)).toBe('95.4K');
    expect(pp(-0.0041)).toBe('−0.41 pp');
    expect(money(null)).toBe('—');
  });

  it('writes the specification examples', () => {
    expect(withFormatting(cfg({ decimals: { ...DEFAULT_NUMBER_FORMAT.decimals, currency: 2 } }), () => money(95388.24))).toBe('$95,388.24');
    expect(withFormatting(cfg({ currencyStyle: 'code-before' }), () => money(95388.24, { decimals: 2 }))).toBe('USD 95,388.24');
    expect(withFormatting(cfg({ currencyStyle: 'code-after' }), () => money(95388.24, { decimals: 2 }))).toBe('95,388.24 USD');
    expect(withFormatting(cfg({ compactCase: 'lower' }), () => compact(95388))).toBe('95.4k');
    expect(withFormatting(cfg({ negative: 'parentheses' }), () => money(-11945.4))).toBe('($11,945)');
    expect(withFormatting(cfg({ negative: 'parentheses', currencyStyle: 'code-after' }), () => money(-11945))).toBe('(11,945 USD)');
  });

  it('follows the region and custom marks without changing the value', () => {
    expect(withFormatting(cfg({ locale: 'de-DE' }), () => num(1234.5, 1))).toBe('1.234,5');
    expect(withFormatting(cfg({ locale: 'en-US', decimalSeparator: ',', groupSeparator: '.' }), () => num(1234.5, 1))).toBe('1.234,5');
    expect(withFormatting(cfg({ groupSeparator: 'none' }), () => num(2184527))).toBe('2184527');
    expect(withFormatting(cfg({ groupSeparator: ' ' }), () => pct(12.3456, 1))).toBe('1 234.6%');
    expect(withFormatting(cfg({ currencySymbol: 'MX$' }), () => money(1500))).toBe('MX$1,500');
  });

  it('forces decimals only when a number is chosen; durations and percentages separately', () => {
    const forced = cfg({ decimals: { currency: null, percent: 1, quantity: 2, duration: 0 } });
    expect(withFormatting(forced, () => [pct(0.022987), pct(0.022987, 2), num(3), hours(1167.33), money(10.4)])).toEqual(['2.3%', '2.3%', '3.00', '1,167', '$10']);
    expect(hours(1167.33)).toBe('1,167.3');
  });

  it('never converts without an explicit rate, date and source currency difference', () => {
    configureFormatting({ currency: 'USD', number: cfg({ display: { currency: 'MXN', rate: null, rateDate: null, rateSource: '' } }) });
    expect(money(100)).toBe('$100');
    expect(activeConversion()).toBeNull();
    expect(conversionNote()).toBeNull();
    configureFormatting({ currency: 'USD', number: cfg({ display: { currency: 'MXN', rate: 17.25, rateDate: '2026-12-10', rateSource: 'Banxico FIX' } }) });
    expect(money(100)).toBe('MX$1,725');
    expect(conversionNote()).toBe('Amounts in MXN at 17.25 MXN/USD (Banxico FIX, 2026-12-10); source data in USD');
    // Same currency as the source: nothing to convert even with a rate.
    configureFormatting({ currency: 'MXN', number: cfg({ display: { currency: 'MXN', rate: 17.25, rateDate: '2026-12-10', rateSource: 'x' } }) });
    expect(activeConversion()).toBeNull();
  });

  it('time format and week start', () => {
    expect(time('14:05:00')).toBe('14:05');
    expect(withFormatting(cfg({ timeFormat: '12h' }), () => [time('14:05'), time('00:30'), time('2026-12-09T09:15:00Z')])).toEqual(['2:05 PM', '12:30 AM', '9:15 AM']);
    expect(weekStartsOn()).toBe(1);
    expect(weekStartISO('2026-12-09')).toBe('2026-12-07');
    expect(withFormatting(cfg({ weekStart: 'sunday' }), () => weekStartISO('2026-12-09'))).toBe('2026-12-06');
  });

  it('the stored setting validates, fills missing fields and rejects contradictions', () => {
    expect(NumberFormatSchema.parse({})).toEqual(DEFAULT_NUMBER_FORMAT);
    expect(NumberFormatSchema.parse({ locale: 'es-MX' }).decimals).toEqual(DEFAULT_NUMBER_FORMAT.decimals);
    expect(NumberFormatSchema.safeParse({ decimalSeparator: ',', groupSeparator: ',' }).success).toBe(false);
    expect(NumberFormatSchema.safeParse({ decimals: { currency: 9 } }).success).toBe(false);
    expect(NumberFormatSchema.safeParse({ display: { currency: 'MXN', rate: -1 } }).success).toBe(false);
  });
});
