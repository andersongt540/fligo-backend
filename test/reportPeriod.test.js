const test = require('node:test');
const assert = require('node:assert/strict');
const { getBusinessDate, resolveReportPeriod } = require('../src/utils/reportPeriod');

test('resolves week, month, and year ranges as calendar periods', () => {
  assert.deepEqual(resolveReportPeriod('week', '2026-03-11'), {
    period: 'week',
    selectedDate: '2026-03-11',
    startDate: '2026-03-09',
    endDate: '2026-03-16'
  });
  assert.deepEqual(resolveReportPeriod('month', '2024-02-29'), {
    period: 'month',
    selectedDate: '2024-02-29',
    startDate: '2024-02-01',
    endDate: '2024-03-01'
  });
  assert.deepEqual(resolveReportPeriod('year', '2026-12-27'), {
    period: 'year',
    selectedDate: '2026-12-27',
    startDate: '2026-01-01',
    endDate: '2027-01-01'
  });
});

test('rejects invalid period dates and uses Caracas business date', () => {
  assert.equal(resolveReportPeriod('quarter', '2026-03-11'), null);
  assert.equal(resolveReportPeriod('day', '2026-02-30'), null);
  assert.equal(getBusinessDate(new Date('2026-01-01T03:30:00.000Z')), '2025-12-31');
});
