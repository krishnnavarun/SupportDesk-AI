import { describe, expect, it } from "vitest";
import { validateUploadedFile } from "../../src/services/ingestion.service.js";
import { cleanPages, splitPagesIntoChunks } from "../../src/services/rag/splitter.js";

describe("Phase 4 Unit: File Validation, Page Cleaning & Recursive Chunking", () => {
  it("validates PDF magic bytes and rejects fake PDFs", () => {
    expect(() =>
      validateUploadedFile({
        originalname: "evil.pdf",
        mimetype: "application/pdf",
        size: 16,
        buffer: Buffer.from("NOT_A_REAL_PDF!!"),
      })
    ).toThrow(/not a valid PDF/);

    expect(
      validateUploadedFile({
        originalname: "handbook.pdf",
        mimetype: "application/pdf",
        size: 20,
        buffer: Buffer.from("%PDF-1.7 sample body"),
      })
    ).toBe(".pdf");
  });

  it("rejects binary files disguised as .txt", () => {
    expect(() =>
      validateUploadedFile({
        originalname: "fake.txt",
        mimetype: "text/plain",
        size: 10,
        buffer: Buffer.from([0x41, 0x00, 0x42]),
      })
    ).toThrow(/binary/);
  });

  it("removes repeated headers/footers across pages and preserves page numbers in chunks", async () => {
    const rawPages = [
      { page: 1, text: "College Official Header\n\nHostel rules apply to all residents.\nPage Footer" },
      { page: 2, text: "College Official Header\n\nFee payment deadline is August 15.\nPage Footer" },
      { page: 3, text: "College Official Header\n\nLibrary hours are 8am to 8pm.\nPage Footer" },
    ];

    const cleaned = cleanPages(rawPages);
    expect(cleaned[0].text).not.toContain("College Official Header");
    expect(cleaned[0].text).not.toContain("Page Footer");
    expect(cleaned[1].text).toContain("Fee payment deadline");

    const chunks = await splitPagesIntoChunks(cleaned, { chunkSize: 100, chunkOverlap: 20 });
    expect(chunks.length).toBe(3);
    expect(chunks.map((c) => c.page)).toEqual([1, 2, 3]);
  });
});
