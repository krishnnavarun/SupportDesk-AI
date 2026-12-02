/**
 * Document parser, cleaner, and page-aware recursive text splitter.
 *
 * Pipeline:
 *   1. Extract text page-by-page (`.pdf` via pdfjs-dist, `.txt` as UTF-8).
 *   2. Remove repeating page headers/footers and collapse extra whitespace.
 *   3. Split each page with LangChain's `RecursiveCharacterTextSplitter` while
 *      preserving `page` numbers for clickable RAG citations in Phase 5.
 */

import fs from "node:fs/promises";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { env } from "../../config/env.js";

/**
 * Parse a `.pdf` or `.txt` file into an array of `{ page, text }`.
 * @param {string} filePath
 * @param {string} extension - ".pdf" or ".txt"
 * @returns {Promise<Array<{ page: number, text: string }>>}
 */
export async function parseDocumentPages(filePath, extension) {
  if (extension === ".txt") {
    const rawText = await fs.readFile(filePath, "utf8");
    return [{ page: 1, text: rawText }];
  }

  if (extension === ".pdf") {
    const buffer = await fs.readFile(filePath);
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      verbosity: 0,
    });
    const pdf = await loadingTask.promise;

    const pages = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const pageText = content.items.map((item) => item.str || "").join(" ");
      pages.push({ page: pageNum, text: pageText });
    }
    return pages;
  }

  throw new Error(`Unsupported file extension: ${extension}`);
}

/**
 * Remove repeated headers/footers (when 3+ pages exist) and normalize whitespace.
 * @param {Array<{ page: number, text: string }>} pages
 * @returns {Array<{ page: number, text: string }>}
 */
export function cleanPages(pages) {
  const nonEmptyPages = pages
    .map((p) => ({
      page: p.page,
      lines: p.text
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((line) => line.replace(/[ \t]+/g, " ").trim())
        .filter(Boolean),
    }))
    .filter((p) => p.lines.length > 0);

  if (nonEmptyPages.length >= 3) {
    const firstLineCounts = new Map();
    const lastLineCounts = new Map();

    for (const p of nonEmptyPages) {
      const first = p.lines[0];
      const last = p.lines[p.lines.length - 1];
      firstLineCounts.set(first, (firstLineCounts.get(first) || 0) + 1);
      lastLineCounts.set(last, (lastLineCounts.get(last) || 0) + 1);
    }

    const threshold = Math.ceil(nonEmptyPages.length * 0.5);
    for (const p of nonEmptyPages) {
      if (p.lines.length > 1 && (firstLineCounts.get(p.lines[0]) || 0) >= threshold) {
        p.lines.shift();
      }
      if (
        p.lines.length > 1 &&
        (lastLineCounts.get(p.lines[p.lines.length - 1]) || 0) >= threshold
      ) {
        p.lines.pop();
      }
    }
  }

  return nonEmptyPages
    .map((p) => ({
      page: p.page,
      text: p.lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    }))
    .filter((p) => p.text.length > 0);
}

/**
 * Split cleaned pages into overlapping chunks while keeping `page` and `chunkIndex`.
 * @param {Array<{ page: number, text: string }>} pages
 * @param {{ chunkSize?: number, chunkOverlap?: number }} [opts]
 * @returns {Promise<Array<{ text: string, page: number, chunkIndex: number }>>}
 */
export async function splitPagesIntoChunks(
  pages,
  { chunkSize = env.CHUNK_SIZE, chunkOverlap = env.CHUNK_OVERLAP } = {}
) {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize,
    chunkOverlap,
  });

  const chunks = [];
  let chunkIndex = 0;

  for (const pageObj of pages) {
    const pieces = await splitter.splitText(pageObj.text);
    for (const piece of pieces) {
      const cleaned = piece.trim();
      if (!cleaned) continue;
      chunks.push({
        text: cleaned,
        page: pageObj.page,
        chunkIndex,
      });
      chunkIndex += 1;
    }
  }

  return chunks;
}
