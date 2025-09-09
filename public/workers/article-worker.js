// public/workers/article-worker.js (versión con extracción de imágenes)
const { parentPort, workerData } = require('worker_threads');
const axios = require('axios');
const pdf = require('pdf-parse');
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { Poppler } = require('node-poppler');

// Variables globales para limpieza
let isShuttingDown = false;
let connections = [];

// Esquema del artículo (actualizado)
const ArticleSchema = new mongoose.Schema({
  title: { type: String, required: true },
  authors: [String],
  publishedDate: Date,
  categories: [String],
  summary: String,
  fullText: String,
  images: [String], // URLs de las imágenes extraídas
  keywords: [String],
  arxivId: { type: String, unique: true },
  pdfUrl: String,
  pdfDownloaded: { type: Boolean, default: false },
  processedAt: { type: Date, default: Date.now }
});

let Article;

// NUEVA FUNCIÓN: Sanitizar nombres de archivo
function sanitizeFileName(fileName) {
  return fileName
    .replace(/[^a-z0-9]/gi, '_')
    .toLowerCase()
    .substring(0, 50); // Limitar longitud
}

// NUEVA FUNCIÓN: Extraer imágenes del PDF
async function extractImages(pdfBuffer, articleId) {
  const images = [];
  const imagesDir = path.join(process.cwd(), "public", "images");
  
  // Crear directorio si no existe
  if (!fs.existsSync(imagesDir)) {
    fs.mkdirSync(imagesDir, { recursive: true });
  }

  const safeArticleId = sanitizeFileName(articleId);
  const tempPdfPath = path.join(imagesDir, `${safeArticleId}.pdf`);
  
  try {
    // Escribir PDF temporal
    fs.writeFileSync(tempPdfPath, pdfBuffer);
    
    const poppler = new Poppler();
    const outputPrefix = path.join(imagesDir, `${safeArticleId}_img`);

    console.log(`Worker ${workerData.workerId}: Extracting images for ${articleId}...`);

    // Extraer imágenes usando poppler
    await poppler.pdfImages(tempPdfPath, outputPrefix, { 
      pngFile: true,
    });

    // Buscar archivos de imagen generados
    const files = fs.readdirSync(imagesDir).filter(f =>
      f.startsWith(`${safeArticleId}_img`) && /\.(png|jpg|jpeg)$/i.test(f)
    );

    console.log(`Worker ${workerData.workerId}: Found ${files.length} potential images`);

    for (const file of files) {
      const filePath = path.join(imagesDir, file);
      
      try {
        const stats = fs.statSync(filePath);

        // Filtro 1: Tamaño mínimo de archivo (5 KB)
        if (stats.size < 5 * 1024) {
          fs.unlinkSync(filePath);
          console.log(`Removed small image: ${file}`);
          continue;
        }

        // Filtro 2: Verificar dimensiones y contenido con sharp
        const img = sharp(filePath);
        const metadata = await img.metadata();
        
        // Filtrar imágenes muy pequeñas (menos de 100x100)
        if (metadata.width < 100 || metadata.height < 100) {
          fs.unlinkSync(filePath);
          console.log(`Removed tiny image: ${file} (${metadata.width}x${metadata.height})`);
          continue;
        }

        // Filtro 3: Detectar imágenes casi en blanco
        const { channels } = await img.stats();
        const avgBrightness = channels.reduce((sum, channel) => sum + channel.mean, 0) / channels.length;
        
        // Si es demasiado brillante (casi blanco), descartar
        if (avgBrightness > 240) {
          fs.unlinkSync(filePath);
          console.log(`Removed white image: ${file} (brightness: ${avgBrightness.toFixed(2)})`);
          continue;
        }

        // Imagen válida: guardar URL
        images.push(`/images/${file}`);
        console.log(`Valid image: ${file} (${metadata.width}x${metadata.height}, ${Math.round(stats.size/1024)}KB)`);

      } catch (sharpError) {
        console.error(`Error processing image ${file}:`, sharpError.message);
        // Intentar eliminar archivo problemático
        try {
          fs.unlinkSync(filePath);
        } catch (e) {}
      }
    }

  } catch (err) {
    console.error(`❌ Error extracting images from ${articleId}:`, err.message);
  } finally {
    // Limpiar PDF temporal
    try {
      if (fs.existsSync(tempPdfPath)) {
        fs.unlinkSync(tempPdfPath);
      }
    } catch (e) {
      console.error(`Error removing temp PDF: ${e.message}`);
    }
  }

  return images;
}

// Función de limpieza mejorada
async function cleanup() {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`Worker ${workerData.workerId}: Starting cleanup...`);

  try {
    // Cerrar conexiones axios activas
    for (const connection of connections) {
      try {
        connection.abort();
      } catch (e) {}
    }
    connections = [];

    // Cerrar mongoose con timeout
    if (mongoose.connection.readyState !== 0) {
      await Promise.race([
        mongoose.connection.close(false),
        new Promise(resolve => setTimeout(resolve, 5000))
      ]);
      console.log(`Worker ${workerData.workerId}: MongoDB connection closed`);
    }

    // Forzar garbage collection si está disponible
    if (global.gc) {
      global.gc();
    }

  } catch (error) {
    console.error(`Worker ${workerData.workerId}: Cleanup error:`, error);
  } finally {
    console.log(`Worker ${workerData.workerId}: Cleanup completed`);
    process.exit(0);
  }
}

// Manejadores de señales
process.on('SIGTERM', cleanup);
process.on('SIGINT', cleanup);
process.on('uncaughtException', (error) => {
  console.error(`Worker ${workerData.workerId}: Uncaught exception:`, error);
  cleanup();
});
process.on('unhandledRejection', (reason) => {
  console.error(`Worker ${workerData.workerId}: Unhandled rejection:`, reason);
  cleanup();
});

// Función para conectar a MongoDB
async function connectDB() {
  try {
    if (mongoose.connection.readyState === 0) {
      await Promise.race([
        mongoose.connect(workerData.mongoUri, {
          serverSelectionTimeoutMS: 10000,
          socketTimeoutMS: 10000,
          maxPoolSize: 5,
          minPoolSize: 1
        }),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('MongoDB connection timeout')), 15000)
        )
      ]);
      console.log(`Worker ${workerData.workerId}: Connected to MongoDB`);
    }
    
    if (!Article) {
      Article = mongoose.models.Article || mongoose.model('Article', ArticleSchema);
    }
  } catch (error) {
    console.error(`Worker ${workerData.workerId}: MongoDB connection error:`, error);
    throw error;
  }
}

// Función mejorada para descargar PDF
async function downloadPDF(url, maxRetries = 2) {
  const controller = new AbortController();
  connections.push(controller);

  try {
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 30000, // Aumentar timeout para PDFs grandes
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; CecarArticulo/1.0)',
        'Accept': 'application/pdf,*/*'
      },
      maxRedirects: 3
    });

    const buffer = Buffer.from(response.data);
    if (buffer.length > 0 && buffer.toString('ascii', 0, 4) === '%PDF') {
      return buffer;
    }
    return null;

  } catch (error) {
    if (error.code !== 'ECONNABORTED' && maxRetries > 0) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      return downloadPDF(url, maxRetries - 1);
    }
    return null;
  } finally {
    const index = connections.indexOf(controller);
    if (index > -1) {
      connections.splice(index, 1);
    }
  }
}

// FUNCIÓN PRINCIPAL ACTUALIZADA: Procesar artículo con extracción de imágenes
async function processArticle(article) {
  if (isShuttingDown) return { success: false, title: article.title, error: 'Worker shutting down' };

  try {
    let fullText = '';
    let pdfDownloaded = false;
    let extractedImages = [];
    let imagesExtracted = false;

    if (article.pdfUrl) {
      console.log(`Worker ${workerData.workerId}: Processing PDF for "${article.title}"`);
      
      const pdfData = await Promise.race([
        downloadPDF(article.pdfUrl),
        new Promise(resolve => setTimeout(() => resolve(null), 45000)) // timeout aumentado
      ]);

      if (pdfData && Buffer.isBuffer(pdfData)) {
        try {
          // Extraer texto del PDF
          const parsed = await Promise.race([
            pdf(pdfData),
            new Promise((_, reject) => 
              setTimeout(() => reject(new Error('PDF parsing timeout')), 20000)
            )
          ]);
          fullText = parsed.text || '';
          pdfDownloaded = true;
          
          console.log(`Worker ${workerData.workerId}: Extracted ${fullText.length} characters`);

          // NUEVA FUNCIONALIDAD: Extraer imágenes
          try {
            extractedImages = await extractImages(pdfData, article.id.split('/').pop());
            imagesExtracted = true;
            console.log(`Worker ${workerData.workerId}: Extracted ${extractedImages.length} images`);
          } catch (imageError) {
            console.error(`Worker ${workerData.workerId}: Image extraction error:`, imageError.message);
            // No fallar todo el proceso por errores de imagen
          }

        } catch (pdfError) {
          console.error(`Worker ${workerData.workerId}: PDF parsing error:`, pdfError.message);
        }
      }
    }

    if (isShuttingDown) return { success: false, title: article.title, error: 'Worker shutting down' };

    // Crear documento actualizado con imágenes
    const articleDoc = new Article({
      title: article.title,
      authors: article.authors,
      publishedDate: new Date(article.published),
      categories: article.categories,
      summary: article.summary,
      fullText,
      images: extractedImages, // NUEVO: URLs de imágenes
      keywords: ["daniel", "jose"],
      arxivId: article.id.split('/').pop(),
      pdfUrl: article.pdfUrl,
      pdfDownloaded,
    });

    await Promise.race([
      articleDoc.save(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Database save timeout')), 15000)
      )
    ]);
    
    console.log(`Worker ${workerData.workerId}: Saved "${article.title}" with ${extractedImages.length} images`);
    
    return { 
      success: true, 
      title: article.title, 
      pdfDownloaded,
      textLength: fullText.length,
      imagesExtracted,
      imageCount: extractedImages.length // NUEVO: info en resultado
    };
    
  } catch (error) {
    console.error(`Worker ${workerData.workerId}: Error processing "${article.title}":`, error.message);
    return { 
      success: false, 
      title: article.title, 
      error: error.message,
      pdfDownloaded: false,
      textLength: 0,
      imagesExtracted: false,
      imageCount: 0
    };
  }
}

// Función principal
async function main() {
  const globalTimeout = setTimeout(() => {
    console.error(`Worker ${workerData.workerId}: Global timeout reached, forcing cleanup`);
    cleanup();
  }, 900000); // Aumentar timeout a 15 minutos por las imágenes

  try {
    await connectDB();
    
    console.log(`Worker ${workerData.workerId}: Started processing ${workerData.articles.length} articles with image extraction`);
    
    const results = [];
    let successCount = 0;
    let pdfSuccessCount = 0;
    let imageSuccessCount = 0;
    let totalImages = 0;
    
    for (const article of workerData.articles) {
      if (isShuttingDown) break;
      
      const result = await processArticle(article);
      results.push(result);
      
      if (result.success) {
        successCount++;
        if (result.pdfDownloaded) pdfSuccessCount++;
        if (result.imagesExtracted) imageSuccessCount++;
        totalImages += result.imageCount || 0;
      }
      
      // Notificar progreso con nuevas estadísticas
      parentPort.postMessage({
        type: 'progress',
        workerId: workerData.workerId,
        processed: results.length,
        total: workerData.articles.length,
        result,
        stats: { 
          successCount, 
          pdfSuccessCount, 
          imageSuccessCount,
          totalImages,
          failureCount: results.length - successCount 
        }
      });
    }
    
    clearTimeout(globalTimeout);
    
    console.log(`Worker ${workerData.workerId}: Finished! Success: ${successCount}/${results.length}, Images: ${totalImages}`);
    
    // Enviar resultado final
    parentPort.postMessage({
      type: 'complete',
      workerId: workerData.workerId,
      results,
      finalStats: {
        total: results.length,
        successCount,
        pdfSuccessCount,
        imageSuccessCount,
        totalImages,
        failureCount: results.length - successCount
      }
    });
    
  } catch (error) {
    clearTimeout(globalTimeout);
    console.error(`Worker ${workerData.workerId}: Fatal error:`, error);
    parentPort.postMessage({
      type: 'error',
      workerId: workerData.workerId,
      error: error.message
    });
  } finally {
    await cleanup();
  }
}

// Ejecutar worker
main().catch((error) => {
  console.error(`Worker ${workerData.workerId}: Main function error:`, error);
  cleanup();
});

