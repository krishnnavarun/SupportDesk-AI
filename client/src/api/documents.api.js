import { apiFetch } from "./client.js";

export function listDocumentsApi() {
  return apiFetch("/documents");
}

export function uploadDocumentsApi({ files, category }) {
  const formData = new FormData();
  if (category) {
    formData.append("category", category);
  }
  for (const file of files) {
    formData.append("files", file);
  }
  return apiFetch("/documents", {
    method: "POST",
    body: formData,
  });
}

export function reindexDocumentApi(documentId) {
  return apiFetch(`/documents/${documentId}/reindex`, {
    method: "POST",
  });
}

export function deleteDocumentApi(documentId) {
  return apiFetch(`/documents/${documentId}`, {
    method: "DELETE",
  });
}
