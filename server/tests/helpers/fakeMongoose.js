/**
 * Lightweight in-memory Mongoose Model mock for fast, DB-free integration tests.
 * Supports the exact Mongoose methods used in Phase 2 services & middleware:
 * `create`, `findOne`, `find`, `updateOne`, `findOneAndUpdate`, `deleteOne`.
 */

import mongoose from "mongoose";

function normalizeValue(val) {
  if (val instanceof mongoose.Types.ObjectId) return String(val);
  return val;
}

function matchesFilter(doc, filter = {}) {
  for (const [key, expected] of Object.entries(filter)) {
    if (expected && typeof expected === "object" && "$ne" in expected) {
      if (normalizeValue(doc[key]) === normalizeValue(expected.$ne)) {
        return false;
      }
      continue;
    }
    if (normalizeValue(doc[key]) !== normalizeValue(expected)) {
      return false;
    }
  }
  return true;
}

function clone(val) {
  if (val instanceof mongoose.Types.ObjectId) {
    return new mongoose.Types.ObjectId(val);
  }
  if (val instanceof Date) {
    return new Date(val.getTime());
  }
  if (Array.isArray(val)) {
    return val.map(clone);
  }
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = clone(v);
    }
    return out;
  }
  return val;
}

export function createFakeCollectionModel(uniqueFields = []) {
  const docs = [];

  return {
    _docs: docs,

    clear() {
      docs.length = 0;
    },

    async create(data) {
      for (const field of uniqueFields) {
        const val = data[field];
        if (val !== undefined && docs.some((d) => normalizeValue(d[field]) === normalizeValue(val))) {
          const err = new Error(`Duplicate key on '${field}'`);
          err.code = 11000;
          throw err;
        }
      }
      const now = new Date();
      const doc = {
        ...clone(data),
        _id: data._id || new mongoose.Types.ObjectId(),
        created_at: now,
        updated_at: now,
      };
      docs.push(doc);
      return clone(doc);
    },

    async findOne(filter = {}, projection = null) {
      const found = docs.find((d) => matchesFilter(d, filter));
      if (!found) return null;
      const copy = clone(found);
      if (projection) {
        const out = { _id: copy._id };
        for (const [k, v] of Object.entries(projection)) {
          if (v) out[k] = copy[k];
        }
        return out;
      }
      return copy;
    },

    find(filter = {}) {
      const matched = docs.filter((d) => matchesFilter(d, filter)).map(clone);
      return {
        sort(sortSpec = {}) {
          const entries = Object.entries(sortSpec);
          if (entries.length > 0) {
            const [field, dir] = entries[0];
            matched.sort((a, b) => {
              if (a[field] < b[field]) return -1 * dir;
              if (a[field] > b[field]) return 1 * dir;
              return 0;
            });
          }
          return Promise.resolve(matched);
        },
        then(resolve, reject) {
          return Promise.resolve(matched).then(resolve, reject);
        },
      };
    },

    async updateOne(filter, update) {
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(docs[idx], clone(update.$set || {}), { updated_at: new Date() });
      for (const [k, delta] of Object.entries(update.$inc || {})) {
        docs[idx][k] = Number(docs[idx][k] || 0) + Number(delta);
      }
      return { matchedCount: 1, modifiedCount: 1 };
    },

    async findOneAndUpdate(filter, update, options = {}) {
      let idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) {
        if (!options.upsert) return null;
        const created = await this.create({ ...filter });
        idx = docs.findIndex((d) => String(d._id) === String(created._id));
      }
      const before = clone(docs[idx]);
      Object.assign(docs[idx], clone(update.$set || {}), { updated_at: new Date() });
      for (const [k, delta] of Object.entries(update.$inc || {})) {
        docs[idx][k] = Number(docs[idx][k] || 0) + Number(delta);
      }
      return options.new ? clone(docs[idx]) : before;
    },

    async deleteOne(filter) {
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      docs.splice(idx, 1);
      return { deletedCount: 1 };
    },

    async findOneAndDelete(filter) {
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return null;
      const [removed] = docs.splice(idx, 1);
      return clone(removed);
    },

    async deleteMany(filter = {}) {
      let deletedCount = 0;
      for (let i = docs.length - 1; i >= 0; i -= 1) {
        if (matchesFilter(docs[i], filter)) {
          docs.splice(i, 1);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    },

    async insertMany(items) {
      const inserted = [];
      for (const item of items) {
        inserted.push(await this.create(item));
      }
      return inserted;
    },
  };
}
