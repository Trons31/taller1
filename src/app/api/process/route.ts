// app/api/process/route.ts
import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { ArticleProcessor } from '@/lib/workers/workers';

// Estado global que sobrevive a Fast Refresh
const globalForProcessor = globalThis as unknown as {
  processor: ArticleProcessor | null;
  processingStartTime: number;
  isProcessing: boolean;
};

// Inicializar estado global si no existe
globalForProcessor.processor = globalForProcessor.processor ?? null;
globalForProcessor.processingStartTime = globalForProcessor.processingStartTime ?? 0;
globalForProcessor.isProcessing = globalForProcessor.isProcessing ?? false;

export async function POST(request: NextRequest) {
  try {
    const bodyText = await request.text();
    if (!bodyText) {
      return NextResponse.json(
        { success: false, error: "Request body vacío" },
        { status: 400 }
      );
    }

    let body: any;
    try {
      body = JSON.parse(bodyText);
    } catch (err) {
      return NextResponse.json(
        { success: false, error: "JSON inválido en el request" },
        { status: 400 }
      );
    }

    const { articles } = body;
    if (!articles || !Array.isArray(articles)) {
      return NextResponse.json(
        { success: false, error: "Formato incorrecto de artículos" },
        { status: 400 }
      );
    }

    // Verificar si ya hay un procesamiento en curso
    if (globalForProcessor.isProcessing && globalForProcessor.processor) {
      const status = globalForProcessor.processor.getStatus();
      return NextResponse.json({
        success: false,
        error: "Processing already in progress",
        currentStatus: status
      }, { status: 409 });
    }

    // Leer configuración de workers
    const configPath = path.join(process.cwd(), "config", "workers.json");
    let workerCount = 4;
    try {
      if (fs.existsSync(configPath)) {
        const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
        workerCount = Math.min(config.workerCount || 4, articles.length);
      }
    } catch (err) {
      console.warn("⚠️ No se pudo leer config/workers.json, usando 4 workers");
    }

    // Verificar que el archivo worker existe
    const workerPath = path.join(process.cwd(), 'public', 'workers', 'article-worker.js');
    if (!fs.existsSync(workerPath)) {
      return NextResponse.json(
        { success: false, error: "Worker script not found. Make sure article-worker.js exists in public/workers/" },
        { status: 500 }
      );
    }

    // Terminar processor anterior si existe
    if (globalForProcessor.processor) {
      console.log("🛑 Terminating existing processor...");
      try {
        globalForProcessor.processor.terminate();
      } catch (error) {
        console.warn("Warning terminating previous processor:", error);
      }
    }

    // Crear nuevo processor y marcarlo como activo
    globalForProcessor.processor = new ArticleProcessor(workerCount);
    globalForProcessor.isProcessing = true;
    globalForProcessor.processingStartTime = Date.now();
    
    // Iniciar procesamiento en background
    globalForProcessor.processor.processArticles(articles)
      .then(() => {
        console.log("✅ All articles processed successfully");
        globalForProcessor.isProcessing = false;
      })
      .catch(err => {
        console.error("❌ Background processing failed:", err);
        globalForProcessor.isProcessing = false;
      });

    return NextResponse.json({
      success: true,
      message: `Processing started with ${workerCount} real workers`,
      totalArticles: articles.length,
      workersUsed: workerCount,
      articlesPerWorker: Math.ceil(articles.length / workerCount),
      startTime: globalForProcessor.processingStartTime
    });
  } catch (error: any) {
    console.error("❌ Error en POST /api/process:", error);
    globalForProcessor.isProcessing = false;
    return NextResponse.json(
      { success: false, error: error.message || "Unknown error" },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    // Verificar si hay un procesamiento activo
    if (!globalForProcessor.processor || !globalForProcessor.isProcessing) {
      return NextResponse.json({
        success: true,
        status: { 
          processed: 0, 
          total: 0, 
          elapsed: 0, 
          remaining: 0,
          activeWorkers: 0,
          completedWorkers: 0,
          isComplete: true,
          successCount: 0,
          errorCount: 0
        },
        message: "No active processing",
        isIdle: true
      });
    }

    // Obtener status de forma segura
    let status, results;
    try {
      status = globalForProcessor.processor.getStatus();
      results = globalForProcessor.processor.getResults();
    } catch (statusError) {
      console.error("Error getting processor status:", statusError);
      // Si no podemos obtener el status, asumir que está completo
      globalForProcessor.isProcessing = false;
      return NextResponse.json({
        success: true,
        status: { 
          processed: 0, 
          total: 0, 
          elapsed: 0, 
          remaining: 0,
          activeWorkers: 0,
          completedWorkers: 0,
          isComplete: true,
          successCount: 0,
          errorCount: 0
        },
        message: "Processing completed or status unavailable",
        isIdle: true
      });
    }
    
    // Validar que status y results son objetos válidos
    if (!status || typeof status !== 'object') {
      console.warn("Invalid status object received");
      status = { 
        processed: 0, total: 0, elapsed: 0, remaining: 0,
        activeWorkers: 0, completedWorkers: 0, isComplete: true,
        successCount: 0, errorCount: 0
      };
    }

    if (!results || typeof results !== 'object') {
      console.warn("Invalid results object received");
      results = { successRate: 0, total: 0, successful: [], failed: [] };
    }
    
    // Si el procesamiento está completo, marcarlo como inactivo
    if (status.isComplete || status.remaining === 0) {
      globalForProcessor.isProcessing = false;
    }
    
    // Construir respuesta de forma segura
    const responseData = {
      success: true,
      status: {
        processed: Number(status.processed || 0),
        total: Number(status.total || 0),
        elapsed: Number(status.elapsed || 0),
        remaining: Number(status.remaining || 0),
        activeWorkers: Number(status.activeWorkers || 0),
        completedWorkers: Number(status.completedWorkers || 0),
        isComplete: Boolean(status.isComplete),
        successCount: Number(status.successCount || 0),
        errorCount: Number(status.errorCount || 0)
      },
      results: {
        successRate: Number(results.successRate || 0),
        totalProcessed: Number(results.total || 0),
        successfulCount: Array.isArray(results.successful) ? results.successful.length : 0,
        failedCount: Array.isArray(results.failed) ? results.failed.length : 0
      },
      isProcessing: Boolean(globalForProcessor.isProcessing),
      startTime: Number(globalForProcessor.processingStartTime || 0)
    };
    
    return NextResponse.json(responseData);
    
  } catch (error: any) {
    console.error("❌ GET /api/process error:", error);
    
    // Si hay error, resetear el estado completamente
    globalForProcessor.isProcessing = false;
    globalForProcessor.processor = null;
    globalForProcessor.processingStartTime = 0;
    
    // Respuesta de error segura
    return NextResponse.json({
      success: true,
      status: { 
        processed: 0, 
        total: 0, 
        elapsed: 0, 
        remaining: 0,
        activeWorkers: 0,
        completedWorkers: 0,
        isComplete: true,
        successCount: 0,
        errorCount: 0
      },
      results: {
        successRate: 0,
        totalProcessed: 0,
        successfulCount: 0,
        failedCount: 0
      },
      message: "Error occurred, processor reset",
      error: error.message || "Unknown error",
      isIdle: true
    });
  }
}

export async function DELETE() {
  try {
    if (globalForProcessor.processor) {
      console.log("🛑 Terminating processor...");
      globalForProcessor.processor.terminate();
    }
    
    // Resetear estado global
    globalForProcessor.processor = null;
    globalForProcessor.isProcessing = false;
    globalForProcessor.processingStartTime = 0;
    
    return NextResponse.json({
      success: true,
      message: "Processing terminated and state reset successfully"
    });
  } catch (error: any) {
    console.error("❌ DELETE /api/process error:", error);
    
    // Forzar reset en caso de error
    globalForProcessor.processor = null;
    globalForProcessor.isProcessing = false;
    globalForProcessor.processingStartTime = 0;
    
    return NextResponse.json(
      { success: true, message: "State reset after error", error: error.message }
    );
  }
}