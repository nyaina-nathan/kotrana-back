import {
  listUtcDays,
  resolveActivityRange,
} from '../../../src/activity/activity.dates.js';

describe('activity date helpers', () => {
  it('fills an inclusive range of UTC days', () => {
    expect(listUtcDays('2026-03-01', '2026-03-04')).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
    ]);
  });

  it('crosses month and year boundaries', () => {
    expect(listUtcDays('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('resolves default and one-sided ranges around today', () => {
    expect(resolveActivityRange({}, '2026-12-21')).toEqual({
      from: '2026-11-22',
      to: '2026-12-21',
    });
    expect(resolveActivityRange({ from: '2026-12-01' }, '2026-12-21')).toEqual({
      from: '2026-12-01',
      to: '2026-12-21',
    });
    expect(resolveActivityRange({ to: '2026-12-10' }, '2026-12-21')).toEqual({
      from: '2026-11-11',
      to: '2026-12-10',
    });
    expect(
      resolveActivityRange(
        { from: '2026-12-01', to: '2026-12-10' },
        '2026-12-21',
      ),
    ).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });
});
