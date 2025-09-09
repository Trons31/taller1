import Article from '@/lib/models/Article';
import dbConnect from '@/lib/mongodb';
import { NextRequest, NextResponse } from 'next/server';


export async function GET(request: NextRequest) {
  try {
    await dbConnect();

    const searchParams = request.nextUrl.searchParams;
    const page = parseInt(searchParams.get('page') || '1');
    const limit = 20;
    const skip = (page - 1) * limit;

    const [articles, total] = await Promise.all([
      Article.find({})
        .select('title summary publishedDate authors images')
        .sort({ publishedDate: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Article.countDocuments({})
    ]);

    const totalPages = Math.ceil(total / limit);

    return NextResponse.json({
      success: true,
      articles,
      pagination: {
        currentPage: page,
        totalPages,
        totalArticles: total,
        hasNext: page < totalPages,
        hasPrev: page > 1
      }
    });

  } catch (error) {
    console.error('Articles fetch error:', error);
    return NextResponse.json(
      { success: false, error: 'Error fetching articles' },
      { status: 500 }
    );
  }
}