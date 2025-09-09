import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Article from '@/lib/models/Article';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> } // 👈 params es Promise
) {
  try {
    const { id } = await context.params; // 👈 usamos await
    await dbConnect();

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, error: 'Invalid article ID' },
        { status: 400 }
      );
    }

    const article = await Article.findById(id).lean();

    if (!article) {
      return NextResponse.json(
        { success: false, error: 'Article not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      article,
    });

  } catch (error) {
    console.error('Article fetch error:', error);
    return NextResponse.json(
      { success: false, error: 'Error fetching article' },
      { status: 500 }
    );
  }
}
