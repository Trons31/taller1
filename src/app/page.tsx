'use client';

import ArticlesList from '@/components/ArticlesList';
import ProcessingStatus from '@/components/ProcessingStatus';
import { useState } from 'react';
import axios from 'axios';

export default function Home() {
  const [searchResults, setSearchResults] = useState<any>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [searchComplete, setSearchComplete] = useState(false);
  const [query, setQuery] = useState<string>('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      handleSearch(query.trim());
    }
  };

  const handleSearch = async (query: string) => {
    setIsSearching(true);
    setSearchResults(null);
    setSearchComplete(false);

    try {
      const { data } = await axios.post('/api/search', {
        searchQuery: query,
      });

      if (!data) {
        alert('Respuesta inválida del servidor en búsqueda');
        return;
      }

      if (data.success) {
        setSearchResults(data);
        setSearchComplete(true);
      } else {
        alert('Error en la búsqueda: ' + data.error);
      }
    } catch (error) {
      console.error('Search error:', error);
      alert('Error conectando con el servidor');
    }

    setIsSearching(false);
  };

  const handleProcessArticles = async () => {
    if (!searchResults || !searchResults.articles) return;

    setIsProcessing(true);

    try {
      const { data } = await axios.post('/api/process', {
        articles: searchResults.articles,
      });

      if (data.success) {
        console.log('Processing started successfully');
      } else {
        alert('Error iniciando el procesamiento: ' + data.error);
        setIsProcessing(false);
      }
    } catch (error) {
      console.error('Processing error:', error);
      alert('Error conectando con el servidor');
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="text-4xl font-bold text-gray-800 mb-2">CecarArticulo</h1>
            <p className="text-gray-600">
              Sistema de búsqueda y procesamiento de artículos científicos de arXiv
            </p>
          </div>

          {/* Search Form */}
          <div className="mb-8">
            <div className="bg-white p-6 rounded-lg shadow-md">
              <h2 className="text-2xl font-bold mb-4">Búsqueda de Artículos en arXiv</h2>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="search" className="block text-sm font-medium text-gray-700 mb-2">
                    Criterio de Búsqueda (ej: Machine Learning)
                  </label>
                  <input
                    type="text"
                    id="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="w-full p-3 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="Ingrese el término de búsqueda..."
                    disabled={isSearching}
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSearching || !query.trim()}
                  className="w-full bg-blue-600 text-white py-3 px-4 rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition duration-200"
                >
                  {isSearching ? 'Buscando...' : 'Buscar Artículos'}
                </button>
              </form>
            </div>
          </div>

          {/* Search Results */}
          {searchComplete && searchResults && (
            <div className="mb-8 bg-white p-6 rounded-lg shadow-md">
              <h2 className="text-xl font-bold mb-4">Resultados de Búsqueda</h2>
              <div className="space-y-3">
                <p>
                  <span className="font-medium">Total de resultados encontrados:</span>
                  <span className="ml-2 text-blue-600 text-xl font-bold">
                    {searchResults?.totalResults?.toLocaleString() ??
                      searchResults?.articles.length}
                  </span>
                </p>
                <p>
                  <span className="font-medium">Artículos obtenidos:</span>
                  <span className="ml-2 text-green-600 font-semibold">
                    {searchResults.articles.length}
                  </span>
                </p>
                <p className="text-sm text-gray-600">
                  <span className="font-medium">Archivo guardado:</span>{' '}
                  {searchResults.savedFile}
                </p>

                {!isProcessing && (
                  <button
                    onClick={handleProcessArticles}
                    className="mt-4 bg-green-600 text-white px-6 py-3 rounded-md hover:bg-green-700 transition duration-200"
                  >
                    Iniciar Procesamiento Concurrente
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Processing Status */}
          {isProcessing && searchResults?.articles?.length > 0 && (
            <ProcessingStatus />
          )}

          {/* Articles List */}
          <ArticlesList />
        </div>
      </div>
    </div>
  );
}
