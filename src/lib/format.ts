// One way to write dates, numbers and money on the student pages, so "17/9/2026" and "19 July 2026" never sit side by side.

/** 17 Sep 2026. Always the same shape, whatever the browser's language. */
export function formatDate(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** 6,847,500 with thousands separators. */
export function formatNumber(n: number | null | undefined): string {
  return (Number(n) || 0).toLocaleString('en-IN');
}

/** Credit is stored in paise: ₹68,475.00. */
export function formatRupees(paise: number | null | undefined): string {
  return `₹${((Number(paise) || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
