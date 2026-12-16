/**
 * Returns deduplicated barcode lookup variants covering EAN-13 / UPC-A / GTIN-14
 * leading-zero equivalence (e.g. 12-digit UPC-A <-> 13-digit EAN-13 with leading '0').
 */
export function getBarcodeVariants(rawBarcode: string): string[] {
  const cleaned = rawBarcode.replace(/[\s-]/g, '')
  if (!cleaned) return []

  const variants = new Set<string>([cleaned])

  if (/^[0-9]{12}$/.test(cleaned)) {
    // UPC-A -> EAN-13
    variants.add(`0${cleaned}`)
  } else if (/^0[0-9]{12}$/.test(cleaned)) {
    // EAN-13 with leading zero -> UPC-A
    variants.add(cleaned.slice(1))
  } else if (/^0[0-9]{13}$/.test(cleaned)) {
    // GTIN-14 with leading zero -> EAN-13 (and UPC-A if another leading zero)
    const ean13 = cleaned.slice(1)
    variants.add(ean13)
    if (ean13.startsWith('0')) {
      variants.add(ean13.slice(1))
    }
  }

  return Array.from(variants)
}

/**
 * Pads a numeric barcode to 13 digits (GTIN-13) as expected by FatSecret's barcode endpoint.
 */
export function toGtin13(rawBarcode: string): string {
  const cleaned = rawBarcode.replace(/[\s-]/g, '')
  if (cleaned.length >= 13) return cleaned
  return cleaned.padStart(13, '0')
}
