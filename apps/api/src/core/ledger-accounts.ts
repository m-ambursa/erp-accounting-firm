/** Codes that automatic postings rely on. These accounts are seeded as system accounts. */
export const ACC = {
  RECEIVABLE: '1200', WHT_CREDIT: '1250', INPUT_VAT: '1260', PAYABLE: '2100', OUTPUT_VAT: '2200', PAYE: '2210', WHT_PAYABLE: '2220', PENSION: '2230',
  NET_PAY: '2300', RETAINED: '3200', FEES: '4100', SALARIES: '5100', PENSION_EXPENSE: '5110',
} as const;
