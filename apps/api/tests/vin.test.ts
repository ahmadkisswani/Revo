import { describe, expect, it, vi } from "vitest";
import { decodeVin } from "../src/modules/garage/vin";

const vpic = (result: Record<string, string>) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify({ Results: [result] }), { status: 200 }));

describe("decodeVin", () => {
  it("returns make, model and year in readable form", async () => {
    const fetcher = vpic({ Make: "MERCEDES-BENZ", Model: "C-Class", ModelYear: "2019" });

    const details = await decodeVin("wddwf4kb0kr000001", fetcher);

    expect(details).toEqual({
      vin: "WDDWF4KB0KR000001",
      make: "Mercedes-Benz",
      model: "C-Class",
      year: 2019,
    });
  });

  it("never blocks the form when the service fails", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("timeout"));

    const details = await decodeVin("1HGCM82633A004352", fetcher);

    expect(details).toEqual({ vin: "1HGCM82633A004352", make: null, model: null, year: null });
  });

  it("rejects VINs with letters that are never used", async () => {
    await expect(decodeVin("1HGCM82633A00435O", vi.fn())).rejects.toThrow();
  });
});
