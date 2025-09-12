// lib/workers/index.ts
import { Worker } from 'worker_threads';
import path from 'path';
import dbConnect from '../mongodb';

interface WorkerResult {
  success: boolean;
  title: string;
  error?: string;
}

interface WorkerMessage {
  type: 'progress' | 'complete' | 'error';
  workerId: number;
  processed?: number;
  total?: number;
  result?: WorkerResult;
  results?: WorkerResult[];
  error?: string;
}

export class ArticleProcessor {
  private workers: Worker[] = [];
  private processed = 0;
  private total = 0;
  private startTime: number = 0;
  private completedWorkers = 0;
  private processingComplete = false;
  private results: WorkerResult[] = [];
  private isTerminated = false;

  constructor(private workerCount: number) {}

  async processArticles(articles: any[]): Promise<void> {
    try {
      // Conectar a la base de datos para obtener la URI
      await dbConnect();
      const mongoUri = process.env.MONGODB_URI;
      
      if (!mongoUri) {
        throw new Error('MONGODB_URI environment variable is required');
      }

      this.total = articles.length;
      this.processed = 0;
      this.startTime = Date.now();
      this.completedWorkers = 0;
      this.processingComplete = false;
      this.results = [];
      this.isTerminated = false;

      console.log(`Empezando procesamiento de ${this.total} articulos con ${this.workerCount} hilos o tareas`);

      // Dividir los artículos entre los workers
      const articlesPerWorker = Math.ceil(articles.length / this.workerCount);
      const workerPromises: Promise<void>[] = [];

      for (let i = 0; i < this.workerCount; i++) {
        const startIndex = i * articlesPerWorker;
        const endIndex = Math.min(startIndex + articlesPerWorker, articles.length);
        const workerArticles = articles.slice(startIndex, endIndex);

        if (workerArticles.length > 0) {
          workerPromises.push(this.createWorker(i, workerArticles, mongoUri));
        }
      }

      await Promise.all(workerPromises);
      this.processingComplete = true;
      
      console.log(`Processing complete. Processed ${this.processed}/${this.total} articles`);
      console.log(`Success: ${this.results.filter(r => r.success).length}, Errors: ${this.results.filter(r => !r.success).length}`);
    } catch (error) {
      this.processingComplete = true;
      console.error('Error in processArticles:', error);
      throw error;
    }
  }

  private async createWorker(workerId: number, articles: any[], mongoUri: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.isTerminated) {
        resolve();
        return;
      }

      const workerPath = path.join(process.cwd(), 'public', 'workers', 'article-worker.js');
      
      let worker: Worker;
      try {
        worker = new Worker(workerPath, {
          workerData: {
            workerId,
            articles,
            mongoUri
          }
        });
      } catch (error) {
        console.error(`Failed to create worker ${workerId}:`, error);
        reject(error);
        return;
      }

      this.workers.push(worker);

      worker.on('message', (message: WorkerMessage) => {
        if (this.isTerminated) return;

        try {
          switch (message.type) {
            case 'progress':
              if (message.result) {
                this.results.push(message.result);
                this.processed++;
                
                const elapsed = (Date.now() - this.startTime) / 1000;
                console.log(`Hilo o tarea ${workerId}: precesando ${this.processed}/${this.total} articulos (${elapsed.toFixed(1)}s) - ${message.result.title}`);
                
                if (!message.result.success) {
                  console.error(`Hilo o tarea ${workerId}: fallo el proceso ${message.result.title}: ${message.result.error}`);
                }
              }
              break;

            case 'complete':
              console.log(`Hilo o tarea ${workerId}: procesamiento completado ${message.results?.length || 0} articulos`);
              this.completedWorkers++;
              this.terminateWorker(worker);
              resolve();
              break;

            case 'error':
              console.error(`Hilo o tarea ${workerId}: Error fatal: ${message.error}`);
              this.terminateWorker(worker);
              reject(new Error(`Worker ${workerId} failed: ${message.error}`));
              break;
          }
        } catch (error) {
          console.error(`Error processing worker message from ${workerId}:`, error);
        }
      });

      worker.on('error', (error) => {
        console.error(`Worker ${workerId}: Worker error:`, error);
        this.terminateWorker(worker);
        reject(error);
      });

      worker.on('exit', (code) => {
        if (code !== 0 && !this.processingComplete && !this.isTerminated) {
          console.error(`Worker ${workerId}: Stopped with exit code ${code}`);
        }
      });
    });
  }

  private terminateWorker(worker: Worker) {
    try {
      worker.terminate();
    } catch (error) {
      console.error('Error terminating worker:', error);
    }
  }

  getStatus() {
    try {
      if (this.isTerminated) {
        return {
          processed: this.processed || 0,
          total: this.total || 0,
          elapsed: 0,
          remaining: 0,
          activeWorkers: 0,
          completedWorkers: this.completedWorkers || 0,
          isComplete: true,
          successCount: 0,
          errorCount: 0
        };
      }

      const elapsed = this.startTime > 0 ? (Date.now() - this.startTime) / 1000 : 0;
      const processed = Math.max(0, this.processed || 0);
      const total = Math.max(0, this.total || 0);
      const remaining = Math.max(0, total - processed);
      const successCount = this.results ? this.results.filter(r => r.success).length : 0;
      const errorCount = this.results ? this.results.filter(r => !r.success).length : 0;
      
      return {
        processed,
        total,
        elapsed: Math.floor(elapsed),
        remaining,
        activeWorkers: Math.max(0, this.workers.length - this.completedWorkers),
        completedWorkers: Math.max(0, this.completedWorkers),
        isComplete: this.processingComplete || remaining === 0,
        successCount,
        errorCount
      };
    } catch (err) {
      console.error('Error getting status:', err);
      return {
        processed: 0,
        total: 0,
        elapsed: 0,
        remaining: 0,
        activeWorkers: 0,
        completedWorkers: 0,
        isComplete: true,
        successCount: 0,
        errorCount: 0
      };
    }
  }

  terminate() {
    console.log('Terminating all workers...');
    this.isTerminated = true;
    this.processingComplete = true;
    
    this.workers.forEach((worker, index) => {
      try {
        this.terminateWorker(worker);
        console.log(`Worker ${index} terminated`);
      } catch (error) {
        console.error(`Error terminating worker ${index}:`, error);
      }
    });
    
    this.workers = [];
  }

  getResults() {
    try {
      if (!this.results || !Array.isArray(this.results)) {
        return {
          total: 0,
          successful: [],
          failed: [],
          successRate: 0
        };
      }

      const successful = this.results.filter(r => r && r.success);
      const failed = this.results.filter(r => r && !r.success);
      const total = this.results.length;
      
      return {
        total,
        successful,
        failed,
        successRate: total > 0 ? Math.round((successful.length / total) * 100) : 0
      };
    } catch (error) {
      console.error('Error getting results:', error);
      return {
        total: 0,
        successful: [],
        failed: [],
        successRate: 0
      };
    }
  }
}