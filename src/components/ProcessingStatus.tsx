// src/components/ProcessingStatus.tsx
import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';

interface ProcessingStatus {
  processed: number;
  total: number;
  elapsed: number;
  remaining: number;
  activeWorkers: number;
  completedWorkers: number;
  isComplete: boolean;
  successCount: number;
  errorCount: number;
}

interface StatusResponse {
  success: boolean;
  status: ProcessingStatus;
  results?: {
    successRate: number;
    totalProcessed: number;
    successfulCount: number;
    failedCount: number;
  };
  message?: string;
  error?: string;
  isProcessing?: boolean;
  isIdle?: boolean;
}

const ProcessingStatus: React.FC = () => {
  const [status, setStatus] = useState<ProcessingStatus>({
    processed: 0,
    total: 0,
    elapsed: 0,
    remaining: 0,
    activeWorkers: 0,
    completedWorkers: 0,
    isComplete: true,
    successCount: 0,
    errorCount: 0
  });
  
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<string>('');
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const retryCountRef = useRef(0);
  const maxRetries = 3;

  const fetchStatus = async (isRetry = false) => {
    try {
      const response = await axios.get<StatusResponse>('/api/process', {
        timeout: 10000, // Reducir timeout a 10 segundos
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });

      const data = response.data;
      
      // Resetear contador de reintentos en éxito
      retryCountRef.current = 0;
      setError(null);

      if (data.success) {
        setStatus(data.status);
        setIsProcessing(data.isProcessing || false);
        setLastUpdate(new Date().toLocaleTimeString());

        // Si está inactivo o completo, reducir frecuencia de consultas
        if (data.isIdle || data.status.isComplete) {
          setIsProcessing(false);
          // Cambiar a consultas menos frecuentes cuando está inactivo
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = setInterval(() => fetchStatus(), 10000); // Cada 10 segundos
          }
        } else {
          // Procesamiento activo, consultar más frecuentemente
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = setInterval(() => fetchStatus(), 3000); // Cada 3 segundos
          }
        }
      } else {
        if (!isRetry) {
          console.warn('Respuesta con success=false:', data.message || data.error);
        }
        setError(data.error || data.message || 'Error desconocido');
        setIsProcessing(false);
      }
    } catch (error) {
      retryCountRef.current++;
      
      if (axios.isAxiosError(error)) {
        if (error.code === 'ECONNABORTED') {
          console.warn(`Timeout en consulta de status (intento ${retryCountRef.current}/${maxRetries})`);
          setError(`Timeout en servidor (intento ${retryCountRef.current}/${maxRetries})`);
        } else if (error.response?.status === 500) {
          console.warn('Error 500 en servidor');
          setError('Error interno del servidor');
        } else {
          console.error('Error de red:', error.message);
          setError(`Error de red: ${error.message}`);
        }
      } else {
        console.error('Error inesperado:', error);
        setError('Error inesperado');
      }

      // Reintentar si no hemos superado el máximo
      if (retryCountRef.current < maxRetries && !isRetry) {
        console.log(`Reintentando en 2 segundos... (${retryCountRef.current}/${maxRetries})`);
        setTimeout(() => fetchStatus(true), 2000);
      } else {
        // Demasiados fallos, asumir que no hay procesamiento
        setIsProcessing(false);
        setStatus(prev => ({
          ...prev,
          isComplete: true,
          activeWorkers: 0
        }));
      }
    }
  };

  useEffect(() => {
    // Consulta inicial
    fetchStatus();

    // Configurar intervalo inicial (frecuente)
    intervalRef.current = setInterval(() => fetchStatus(), 3000);

    // Cleanup al desmontar
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const getProgressPercentage = (): number => {
    return status.total > 0 ? Math.round((status.processed / status.total) * 100) : 0;
  };

  const terminateProcessing = async () => {
    try {
      const response = await axios.delete('/api/process', {
        timeout: 5000
      });
      
      if (response.data.success) {
        setIsProcessing(false);
        setStatus(prev => ({
          ...prev,
          isComplete: true,
          activeWorkers: 0,
          completedWorkers: 0
        }));
        setError(null);
        console.log('Procesamiento terminado exitosamente');
      }
    } catch (error) {
      console.error('Error al terminar procesamiento:', error);
      setError('Error al terminar el procesamiento');
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-md p-6 max-w-2xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-semibold text-gray-800">
          Estado del Procesamiento
        </h2>
        <div className="text-sm text-gray-500">
          Actualizado: {lastUpdate}
        </div>
      </div>

      {error && (
        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 mb-4">
          <div className="flex items-center">
            <div className="text-yellow-800 text-sm">
              <strong>Advertencia:</strong> {error}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {/* Barra de progreso */}
        <div>
          <div className="flex justify-between text-sm text-gray-600 mb-1">
            <span>Progreso</span>
            <span>{status.processed}/{status.total} ({getProgressPercentage()}%)</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all duration-300 ${
                isProcessing ? 'bg-blue-500' : status.isComplete ? 'bg-green-500' : 'bg-gray-400'
              }`}
              style={{ width: `${getProgressPercentage()}%` }}
            ></div>
          </div>
        </div>

        {/* Estadísticas */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
          <div className="bg-blue-50 p-3 rounded-lg">
            <div className="text-lg font-semibold text-blue-600">{status.processed}</div>
            <div className="text-xs text-blue-500">Procesados</div>
          </div>
          <div className="bg-green-50 p-3 rounded-lg">
            <div className="text-lg font-semibold text-green-600">{status.successCount}</div>
            <div className="text-xs text-green-500">Exitosos</div>
          </div>
          <div className="bg-red-50 p-3 rounded-lg">
            <div className="text-lg font-semibold text-red-600">{status.errorCount}</div>
            <div className="text-xs text-red-500">Errores</div>
          </div>
          <div className="bg-purple-50 p-3 rounded-lg">
            <div className="text-lg font-semibold text-purple-600">{status.activeWorkers}</div>
            <div className="text-xs text-purple-500">Workers Activos</div>
          </div>
        </div>

        {/* Tiempo */}
        <div className="flex justify-between text-sm text-gray-600">
          <span>Tiempo transcurrido: {formatTime(status.elapsed)}</span>
          {status.remaining > 0 && isProcessing && (
            <span>Restantes: {status.remaining}</span>
          )}
        </div>

        {/* Estado */}
        <div className="text-center">
          <div className={`inline-flex items-center px-3 py-1 rounded-full text-sm ${
            isProcessing 
              ? 'bg-blue-100 text-blue-800'
              : status.isComplete 
                ? 'bg-green-100 text-green-800'
                : 'bg-gray-100 text-gray-800'
          }`}>
            <div className={`w-2 h-2 rounded-full mr-2 ${
              isProcessing 
                ? 'bg-blue-500 animate-pulse'
                : status.isComplete 
                  ? 'bg-green-500'
                  : 'bg-gray-500'
            }`}></div>
            {isProcessing 
              ? 'Procesando...' 
              : status.isComplete 
                ? 'Completado'
                : 'Inactivo'
            }
          </div>
        </div>

        {/* Botón de terminación */}
        {isProcessing && (
          <div className="text-center">
            <button
              onClick={terminateProcessing}
              className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded text-sm transition-colors"
            >
              Terminar Procesamiento
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ProcessingStatus;