const mongoose = require('mongoose');

const analysisSchema = new mongoose.Schema(
  {
    callId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Call',
      required: true,
      unique: true,
      index: true,
    },
    summary: { type: String, default: '' },
    sentiment: { type: String, default: '' },
    sentiment_score: { type: Number, default: 0 },
    agent_talk_time: { type: String, default: '' },
    customer_talk_time: { type: String, default: '' },
    keywords: { type: [String], default: [] },
    top_keywords: { type: [String], default: [] },
    communication_quality: { type: String, default: '' },
    technical_knowledge: { type: String, default: '' },
    problem_handling: { type: String, default: '' },
    business_questions_asked: { type: Boolean, default: false },
    follow_up_questions: { type: Boolean, default: false },
    sales_question_coverage: {
      type: [
        {
          id: { type: String, default: '' },
          covered: { type: Boolean, default: false },
          evidence: { type: String, default: '' },
        },
      ],
      default: [],
    },
    positive_observations: { type: [String], default: [] },
    negative_observations: { type: [String], default: [] },
    action_items: { type: [String], default: [] },
    transcript_segments: {
      type: [
        {
          time_mmss: { type: String, default: '' },
          speaker: {
            type: String,
            enum: ['agent', 'customer', 'unknown'],
            default: 'unknown',
          },
          text: { type: String, default: '' },
        },
      ],
      default: [],
    },
    overall_score: {
      type: Number,
      min: 0,
      max: 10,
      default: 0,
    },
  },
  { timestamps: true }
);

analysisSchema.index({ createdAt: -1 });
analysisSchema.index({ overall_score: 1, createdAt: -1 });

const Analysis = mongoose.models.Analysis || mongoose.model('Analysis', analysisSchema);

module.exports = { Analysis };
