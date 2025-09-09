import mongoose from 'mongoose';

const ArticleSchema = new mongoose.Schema({
  title: { type: String, required: true },
  authors: [String],
  publishedDate: Date,
  categories: [String],
  summary: String,
  fullText: String,
  images: [String], // Base64 encoded images
  keywords: [String],
  arxivId: { type: String, unique: true },
  pdfUrl: String,
  pdfDownloaded: { type: Boolean, default: false },
  processedAt: { type: Date, default: Date.now }
});

export default mongoose.models.Article || mongoose.model('Article', ArticleSchema);