const REPORT_PERIODS = new Set(['day', 'week', 'month', 'year']);
const BUSINESS_TIME_ZONE = 'America/Caracas';

function getBusinessDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function resolveReportPeriod(period, selectedDate = getBusinessDate()) {
  if (!REPORT_PERIODS.has(period)) return null;
  const selected = parseDate(selectedDate);
  if (!selected) return null;

  const start = new Date(selected);
  let end;
  if (period === 'day') {
    end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);
  } else if (period === 'week') {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);
  } else if (period === 'month') {
    start.setUTCDate(1);
    end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  } else {
    start.setUTCMonth(0, 1);
    end = new Date(Date.UTC(start.getUTCFullYear() + 1, 0, 1));
  }

  return {
    period,
    selectedDate,
    startDate: formatDate(start),
    endDate: formatDate(end)
  };
}

module.exports = { BUSINESS_TIME_ZONE, getBusinessDate, resolveReportPeriod };
