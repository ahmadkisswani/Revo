import type { VinDetails } from "@revo/contracts";
import { ApiError } from "../../lib/errors";

// 17 characters, no I, O or Q (they look like 1 and 0).
const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

interface VpicResponse {
  Results?: Array<{ Make?: string; Model?: string; ModelYear?: string; ErrorCode?: string }>;
}

const clean = (value: string | undefined) => (value && value.trim() ? value.trim() : null);

/** "TOYOTA" -> "Toyota", "MERCEDES-BENZ" -> "Mercedes-Benz", "BMW" stays. */
function titleCase(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 3) return value.toUpperCase();
  return value.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (match) => match.toUpperCase());
}

/**
 * Decodes a VIN with the US government's free vPIC service. Optional help for the form:
 * any failure returns empty details instead of blocking the person.
 */
export async function decodeVin(vin: string, fetcher: typeof fetch = fetch): Promise<VinDetails> {
  const normalised = vin.trim().toUpperCase();
  if (!VIN_PATTERN.test(normalised)) throw ApiError.validation({ vin: "vin.invalid" });

  const empty: VinDetails = { vin: normalised, make: null, model: null, year: null };
  try {
    const response = await fetcher(
      `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${normalised}?format=json`,
      { signal: AbortSignal.timeout(4000), cf: { cacheTtl: 86_400, cacheEverything: true } } as RequestInit,
    );
    if (!response.ok) return empty;
    const result = ((await response.json()) as VpicResponse).Results?.[0];
    if (!result) return empty;
    const year = Number(result.ModelYear);
    return {
      vin: normalised,
      make: titleCase(clean(result.Make)),
      model: clean(result.Model),
      year: Number.isInteger(year) && year > 1900 ? year : null,
    };
  } catch {
    return empty;
  }
}
