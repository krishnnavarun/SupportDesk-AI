/**
 * Document upload validation, BullMQ queueing, and idempotent ingestion pipeline.
 */

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { enqueueIngestJob } from "../config/queue.js";
import { AppError } from "../middleware/errorHandler.js";
import { Chunk } from "../models/Chunk.model.js";
import { DocumentModel, serializeDocument } from "../models/Document.model.js";
import { publishWsEvent } from "../ws/wsServer.js";
import { embedTextsInBatches } from "./rag/embeddings.js";
import { cleanPages, parseDocumentPages, splitPagesIntoChunks } from "./rag/splitter.js";

// Stored outside web root (`server/uploads`), never served statically.
const UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");
const ALLOWED_EXTENSIONS = new Set([".pdf", ".txt"]);
const ALLOWED_MIMES = new Set(["application/pdf", "text/plain", "application/octet-stream"]);

/**
 * Validate uploaded file extension, MIME type, size, and magic bytes.
 * @param {{ originalname: string, mimetype: string, size: number, buffer: Buffer }} file
 */
export function validateUploadedFile(file) {
  const ext = path.extname(file.originalname || "").toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new AppError(`Unsupported file type "${ext}". Only .pdf and .txt are allowed.`, 400);
  }

  if (!ALLOWED_MIMES.has(file.mimetype)) {
    throw new AppError(`Unsupported MIME type "${file.mimetype}".`, 400);
  }

  const maxBytes = env.MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size === 0) {
    throw new AppError(`File "${file.originalname}" is empty.`, 400);
  }
  if (file.size > maxBytes) {
    throw new AppError(
      `File "${file.originalname}" exceeds ${env.MAX_UPLOAD_MB} MB limit.`,
      413
    );
  }

  // Magic-byte verification: reject spoofed extensions (e.g., an .exe renamed to .pdf).
  if (ext === ".pdf") {
    const header = file.buffer.subarray(0, 5).toString("ascii");
    if (header !== "%PDF-") {
      throw new AppError(`File "${file.originalname}" is not a valid PDF document.`, 400);
    }
  } else if (ext === ".txt") {
    if (file.buffer.includes(0x00)) {
      throw new AppError(`File "${file.originalname}" appears to be binary, not text.`, 400);
    }
  }

  return ext;
}

async function emitDocumentStatus(workspaceId, doc) {
  await publishWsEvent({
    room: `staff:${workspaceId}`,
    event: "document_status",
    data: serializeDocument(doc),
  });
}

/**
 * Validate, deduplicate by SHA-256, save to disk, create Document record, and enqueue BullMQ job.
 */
export async function uploadDocuments({ workspaceId, userId, files, category, title }) {
  if (!files || files.length === 0) {
    throw new AppError("Please upload at least one .pdf or .txt file.", 400);
  }

  const workspaceDir = path.join(UPLOAD_ROOT, String(workspaceId));
  await fs.mkdir(workspaceDir, { recursive: true });

  const createdDocs = [];

  for (const file of files) {
    const ext = validateUploadedFile(file);
    const fileHash = crypto.createHash("sha256").update(file.buffer).digest("hex");

    const duplicate = await DocumentModel.findOne({
      workspace_id: workspaceId,
      file_hash: fileHash,
    });
    if (duplicate) {
      throw new AppError(
        `Duplicate document: "${file.originalname}" has already been uploaded in this workspace.`,
        409
      );
    }

    const safeDiskName = `${crypto.randomUUID()}${ext}`;
    const storagePath = path.join(workspaceDir, safeDiskName);
    await fs.writeFile(storagePath, file.buffer);

    const baseTitle = path.basename(file.originalname, ext).trim() || "Untitled Document";
    const docTitle = files.length === 1 && title?.trim() ? title.trim() : baseTitle;

    let doc;
    try {
      doc = await DocumentModel.create({
        workspace_id: workspaceId,
        filename: file.originalname,
        storage_path: storagePath,
        title: docTitle,
        category: category?.trim() || "general",
        status: "queued",
        uploaded_by: userId,
        file_hash: fileHash,
      });
    } catch (err) {
      await fs.unlink(storagePath).catch(() => {});
      if (err?.code === 11000) {
        throw new AppError(`Duplicate document "${file.originalname}".`, 409);
      }
      throw err;
    }

    await enqueueIngestJob({ documentId: doc._id, workspaceId });
    await emitDocumentStatus(workspaceId, doc);
    createdDocs.push(serializeDocument(doc));
  }

  return createdDocs;
}

/**
 * Background ingestion job executed by the BullMQ worker.
 * Idempotent: clears any old chunks for this document before inserting new ones.
 */
export async function ingestDocumentJob(documentId, workspaceId) {
  const doc = await DocumentModel.findOne({
    _id: documentId,
    workspace_id: workspaceId,
  });
  if (!doc) {
    logger.warn("Ingestion skipped: document no longer exists", { documentId, workspaceId });
    return;
  }

  const processingDoc = await DocumentModel.findOneAndUpdate(
    { _id: documentId, workspace_id: workspaceId },
    { $set: { status: "processing", error: null } },
    { new: true }
  );
  await emitDocumentStatus(workspaceId, processingDoc);

  try {
    const ext = path.extname(doc.filename).toLowerCase();
    const rawPages = await parseDocumentPages(doc.storage_path, ext);
    const cleanedPages = cleanPages(rawPages);

    if (cleanedPages.length === 0) {
      throw new Error("No extractable text found in document.");
    }

    const chunks = await splitPagesIntoChunks(cleanedPages);
    if (chunks.length === 0) {
      throw new Error("Document produced 0 text chunks.");
    }

    const vectors = await embedTextsInBatches(chunks.map((c) => c.text));

    // Idempotency: wipe any partial chunks from a previous retry before inserting.
    await Chunk.deleteMany({ workspace_id: workspaceId, document_id: doc._id });

    const chunkDocs = chunks.map((chunk, idx) => ({
      workspace_id: doc.workspace_id,
      document_id: doc._id,
      text: chunk.text,
      embedding: vectors[idx],
      page: chunk.page,
      chunk_index: chunk.chunkIndex,
      source_title: doc.title,
    }));

    await Chunk.insertMany(chunkDocs);

    const readyDoc = await DocumentModel.findOneAndUpdate(
      { _id: doc._id, workspace_id: workspaceId },
      {
        $set: {
          status: "ready",
          error: null,
          page_count: rawPages.length,
          chunk_count: chunkDocs.length,
        },
      },
      { new: true }
    );
    await emitDocumentStatus(workspaceId, readyDoc);
    logger.info("Document ingested successfully", {
      documentId: String(doc._id),
      chunks: chunkDocs.length,
    });
  } catch (err) {
    const failedDoc = await DocumentModel.findOneAndUpdate(
      { _id: doc._id, workspace_id: workspaceId },
      { $set: { status: "failed", error: err.message } },
      { new: true }
    );
    if (failedDoc) {
      await emitDocumentStatus(workspaceId, failedDoc);
    }
    throw err;
  }
}

export async function listDocuments(workspaceId) {
  const docs = await DocumentModel.find({ workspace_id: workspaceId }).sort({ created_at: -1 });
  return docs.map(serializeDocument);
}

export async function getDocumentById(workspaceId, documentId) {
  if (!mongoose.Types.ObjectId.isValid(documentId)) {
    throw new AppError("Document not found.", 404);
  }
  const doc = await DocumentModel.findOne({ _id: documentId, workspace_id: workspaceId });
  if (!doc) {
    throw new AppError("Document not found.", 404);
  }
  return serializeDocument(doc);
}

export async function deleteDocument(workspaceId, documentId) {
  if (!mongoose.Types.ObjectId.isValid(documentId)) {
    throw new AppError("Document not found.", 404);
  }
  const doc = await DocumentModel.findOneAndDelete({
    _id: documentId,
    workspace_id: workspaceId,
  });
  if (!doc) {
    throw new AppError("Document not found.", 404);
  }

  await Chunk.deleteMany({ workspace_id: workspaceId, document_id: doc._id });
  await fs.unlink(doc.storage_path).catch(() => {});
}

export async function reindexDocument(workspaceId, documentId) {
  if (!mongoose.Types.ObjectId.isValid(documentId)) {
    throw new AppError("Document not found.", 404);
  }
  const doc = await DocumentModel.findOneAndUpdate(
    { _id: documentId, workspace_id: workspaceId },
    { $set: { status: "queued", error: null } },
    { new: true }
  );
  if (!doc) {
    throw new AppError("Document not found.", 404);
  }

  await enqueueIngestJob({ documentId: doc._id, workspaceId });
  await emitDocumentStatus(workspaceId, doc);
  return serializeDocument(doc);
}
