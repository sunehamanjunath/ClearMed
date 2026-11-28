export function normalizeCurrencyCode(raw?: string | null): string {
  const val = (raw || '').trim().toUpperCase();
  if (!val || val === 'NOT SPECIFIED') return 'INR';
  if (val === '₹' || val === 'RS' || val === 'RS.' || val === 'INR' || val.includes('RUPEE')) {
    return 'INR';
  }
  if (val === '$' || val === 'US$' || val === 'USD' || val.includes('DOLLAR')) {
    return 'USD';
  }
  if (val === '€' || val === 'EUR' || val.includes('EURO')) {
    return 'EUR';
  }
  if (val === '£' || val === 'GBP' || val.includes('POUND')) {
    return 'GBP';
  }
  if (val === 'AED' || val === 'DHS' || val.includes('DIRHAM')) {
    return 'AED';
  }
  if (/^[A-Z]{3}$/.test(val)) {
    return val;
  }
  return 'INR';
}

export function formatCurrency(amount: number | null | undefined, currency = 'INR'): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  const code = normalizeCurrencyCode(currency);
  try {
    return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    const symbol = code === 'INR' ? '₹' : `${code} `;
    return `${symbol}${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }
}

export function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Not specified';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export async function fileToBase64Part(
  file: File
): Promise<{ name: string; mimeType: string; base64: string; previewUrl?: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      const mimeType =
        file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
      resolve({
        name: file.name,
        mimeType,
        base64,
        previewUrl: mimeType.startsWith('image/') ? result : undefined,
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read file ${file.name}`));
    reader.readAsDataURL(file);
  });
}
