const { listCallsPaginated, getCallById, deleteCallById } = require('../services/call.service');
const {
  getAnalysisForCall,
  serializeAnalysis,
  runAnalysisForCall,
} = require('../services/aiAnalysis.service');
const { serializeCall } = require('../utils/callSerializer');
const { AppError } = require('../utils/AppError');
const logger = require('../utils/logger');

async function list(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitRaw = parseInt(req.query.limit ?? req.query.pageSize, 10);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q : '';
    const { rows, total, page: safePage, pageSize } = await listCallsPaginated({
      page,
      limit,
      search,
    });
    const calls = rows.map((row) => serializeCall(row)).filter(Boolean);
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
    logger.debug('Listed calls', {
      page: safePage,
      pageSize,
      total,
      returned: calls.length,
    });
    res.json({
      success: true,
      data: {
        calls,
        count: total,
        total,
        page: safePage,
        pageSize,
        totalPages,
      },
    });
  } catch (e) {
    next(e);
  }
}

async function getById(req, res, next) {
  try {
    const doc = await getCallById(req.params.id);
    res.json({
      success: true,
      data: { call: serializeCall(doc) },
    });
  } catch (e) {
    next(e);
  }
}

async function reanalyze(req, res, next) {
  try {
    const callId = req.params.id;
    const doc = await getCallById(callId);
    const transcript = typeof doc.transcript === 'string' ? doc.transcript.trim() : '';
    if (!transcript) {
      throw new AppError(
        400,
        'No transcript on this call — upload or wait for transcription.',
        'NO_TRANSCRIPT'
      );
    }
    await runAnalysisForCall(callId, transcript);
    const analysisDoc = await getAnalysisForCall(callId);
    if (!analysisDoc) {
      throw new AppError(
        500,
        'Analysis did not persist',
        'ANALYSIS_FAILED'
      );
    }
    res.json({
      success: true,
      data: { analysis: serializeAnalysis(analysisDoc) },
    });
  } catch (e) {
    next(e);
  }
}

async function getAnalysis(req, res, next) {
  try {
    const callId = req.params.callId ?? req.params.id;
    await getCallById(callId);
    const analysisDoc = await getAnalysisForCall(callId);
    if (!analysisDoc) {
      throw new AppError(
        404,
        'Analysis not found yet (transcription may still be processing)',
        'ANALYSIS_NOT_FOUND'
      );
    }
    res.json({
      success: true,
      data: { analysis: serializeAnalysis(analysisDoc) },
    });
  } catch (e) {
    next(e);
  }
}

async function remove(req, res, next) {
  try {
    await deleteCallById(req.params.id);
    res.json({ success: true, data: { deleted: true } });
  } catch (e) {
    next(e);
  }
}

module.exports = {
  list,
  getById,
  getAnalysis,
  reanalyze,
  remove,
};
