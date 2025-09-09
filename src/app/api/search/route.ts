import { NextRequest, NextResponse } from 'next/server';
import axios from 'axios';
import xml2js from 'xml2js';
import fs from 'fs';
import path from 'path';

export async function POST(request: NextRequest) {
  try {
    const { searchQuery } = await request.json();

    // Construir URL de arXiv
    const arxivUrl = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(searchQuery)}&start=0&max_results=300`;

    console.log(`Searching arXiv with query: ${searchQuery}`);

    // Realizar búsqueda
    const response = await axios.get(arxivUrl);

    // Guardar archivo XML (requisito del proyecto)
    const downloadsDir = path.join(process.cwd(), 'downloads', 'xml');
    if (!fs.existsSync(downloadsDir)) {
      fs.mkdirSync(downloadsDir, { recursive: true });
    }

    const fileName = `arxiv_search_${searchQuery.replace(/\s+/g, '_')}_${Date.now()}.xml`;
    const filePath = path.join(downloadsDir, fileName);
    fs.writeFileSync(filePath, response.data);

    // Parsear XML
    const parser = new xml2js.Parser();
    const result = await parser.parseStringPromise(response.data);

    const entries = result.feed.entry || [];
    const totalResults =
      result.feed["opensearch:totalResults"] && result.feed["opensearch:totalResults"][0]
        ? parseInt(result.feed["opensearch:totalResults"][0], 10)
        : entries.length;

    // Procesar entradas para extraer información
    const articles = entries.map((entry: any) => ({
      id: entry.id[0],
      title: entry.title[0].trim(),
      summary: entry.summary[0].trim(),
      authors: entry.author ? entry.author.map((author: any) => author.name[0]) : [],
      published: entry.published[0],
      categories: entry.category ? entry.category.map((cat: any) => cat.$.term) : [],
      pdfUrl: entry.link ? entry.link.find((link: any) => link.$.type === 'application/pdf')?.$.href : null
    }));

    return NextResponse.json({
      success: true,
      totalResults,
      articles,
      savedFile: fileName
    });

  } catch (error) {
    console.error('Search error:', error);
    return NextResponse.json(
      { success: false, error: 'Error searching arXiv' },
      { status: 500 }
    );
  }
}