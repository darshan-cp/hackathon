const fs = require('fs/promises');
const path = require('path');
const mongoose = require('mongoose');
const { Call } = require('../models/Call');
const { Analysis } = require('../models/Analysis');
const { getEnv } = require('../config/env');
const { AppError } = require('../utils/AppError');
const logger = require('../utils/logger');

const env = getEnv();

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/**
 * @param {string} raw
 */
function escapeRegex(raw) {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {string} q trimmed, non-empty
 * @returns {import('mongoose').PipelineStage}
 */
function matchCallsSearchStage(q) {
  const escaped = escapeRegex(q);
  /** @type {Record<string, unknown>[]} */
  const or = [
    { agentName: { $regex: escaped, $options: 'i' } },
    { customerName: { $regex: escaped, $options: 'i' } },
    { originalFilename: { $regex: escaped, $options: 'i' } },
    { status: { $regex: escaped, $options: 'i' } },
    { fileUrl: { $regex: escaped, $options: 'i' } },
    { 'analysis.sentiment': { $regex: escaped, $options: 'i' } },
    {
      $expr: {
        $regexMatch: {
          input: { $ifNull: [{ $toString: '$analysis.overall_score' }, ''] },
          regex: escaped,
          options: 'i',
        },
      },
    },
    {
      $expr: {
        $regexMatch: {
          input: { $ifNull: [{ $toString: '$analysis.sentiment_score' }, ''] },
          regex: escaped,
          options: 'i',
        },
      },
    },
  ];
  if (mongoose.Types.ObjectId.isValid(q) && String(q).length === 24) {
    or.push({ _id: new mongoose.Types.ObjectId(q) });
  }
  return { $match: { $or: or } };
}

const analysisLookupPipeline = [
  {
    $lookup: {
      from: Analysis.collection.name,
      localField: '_id',
      foreignField: 'callId',
      as: '_analysisDocs',
    },
  },
  {
    $addFields: {
      analysis: { $arrayElemAt: ['$_analysisDocs', 0] },
    },
  },
  { $project: { _analysisDocs: 0 } },
];

async function createCall(payload) {
  const doc = await Call.create({
    fileUrl: payload.fileUrl,
    originalFilename: payload.originalFilename ?? '',
    mimeType: payload.mimeType ?? '',
    duration: payload.duration ?? null,
    transcript: payload.transcript ?? '',
    agentName: payload.agentName ?? '',
    customerName: payload.customerName ?? '',
    status: payload.status || 'uploaded',
  });
  return doc;
}

/**
 * @param {string} id
 * @param {Record<string, unknown>} patch
 */
async function updateCallById(id, patch) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  return Call.findByIdAndUpdate(id, { $set: patch }, { new: true }).exec();
}

/**
 * Paginated list with analysis joined. Without a search string, only the current page is looked up (scalable).
 * @param {{ page?: number, limit?: number, search?: string }} opts
 * @returns {Promise<{ rows: unknown[], total: number, page: number, pageSize: number }>}
 */
async function listCallsPaginated(opts = {}) {
  const page = Math.max(1, Number(opts.page) || 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(opts.limit) || DEFAULT_PAGE_SIZE)
  );
  const skip = (page - 1) * pageSize;
  const q = typeof opts.search === 'string' ? opts.search.trim() : '';

  if (!q) {
    const total = await Call.countDocuments({});
    const idDocs = await Call.find({})
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .select('_id')
      .lean()
      .exec();
    const ids = idDocs.map((d) => d._id);
    if (ids.length === 0) {
      return { rows: [], total, page, pageSize };
    }
    const rows = await Call.aggregate([
      { $match: { _id: { $in: ids } } },
      ...analysisLookupPipeline,
      {
        $addFields: {
          __order: { $indexOfArray: [ids, '$_id'] },
        },
      },
      { $sort: { __order: 1 } },
      { $project: { __order: 0 } },
    ]).exec();
    return { rows, total, page, pageSize };
  }

  const [facet] = await Call.aggregate([
    ...analysisLookupPipeline,
    matchCallsSearchStage(q),
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        total: [{ $count: 'count' }],
        data: [{ $skip: skip }, { $limit: pageSize }],
      },
    },
  ]).exec();
  const total = facet.total[0]?.count ?? 0;
  const rows = facet.data;
  return { rows, total, page, pageSize };
}

async function getCallById(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, 'Invalid call id', 'INVALID_ID');
  }
  const doc = await Call.findById(id).lean().exec();
  if (!doc) {
    throw new AppError(404, 'Call not found', 'NOT_FOUND');
  }
  return doc;
}

/**
 * @param {string} id
 */
async function findCallLeanById(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  return Call.findById(id).lean().exec();
}

/**
 * @param {string} id
 */
async function deleteCallById(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, 'Invalid call id', 'INVALID_ID');
  }
  const doc = await Call.findById(id).lean().exec();
  if (!doc) {
    throw new AppError(404, 'Call not found', 'NOT_FOUND');
  }
  const filename = path.basename(String(doc.fileUrl || ''));
  if (filename && filename !== '.' && filename !== '..') {
    const abs = path.join(env.uploadRoot, filename);
    try {
      await fs.unlink(abs);
    } catch (e) {
      if (e && e.code !== 'ENOENT') {
        logger.warn('Could not remove upload file for deleted call', {
          callId: id,
          path: abs,
          err: e.message,
        });
      }
    }
  }
  await Analysis.deleteMany({ callId: doc._id }).exec();
  await Call.findByIdAndDelete(id).exec();
}

module.exports = {
  createCall,
  updateCallById,
  listCallsPaginated,
  getCallById,
  findCallLeanById,
  deleteCallById,
};
