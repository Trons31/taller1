'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';

interface Article {
    _id: string;
    title: string;
    summary: string;
    publishedDate: string;
    authors: string[];
    images: string[];
}

interface Pagination {
    currentPage: number;
    totalPages: number;
    totalArticles: number;
    hasNext: boolean;
    hasPrev: boolean;
}

export default function ArticlesList() {
    const [articles, setArticles] = useState<Article[]>([]);
    const [pagination, setPagination] = useState<Pagination | null>(null);
    const [loading, setLoading] = useState(true);
    const [currentPage, setCurrentPage] = useState(1);
    const [selectedArticle, setSelectedArticle] = useState<any | null>(null);
    const [showModal, setShowModal] = useState(false);

    useEffect(() => {
        fetchArticles(currentPage);
    }, [currentPage]);

    const fetchArticles = async (page: number) => {
        setLoading(true);
        try {
            const response = await fetch(`/api/articles?page=${page}`);
            const data = await response.json();

            if (data.success) {
                setArticles(data.articles);
                setPagination(data.pagination);
            }
        } catch (error) {
            console.error('Error fetching articles:', error);
        }
        setLoading(false);
    };

    const fetchFullArticle = async (articleId: string) => {
        try {
            const response = await fetch(`/api/articles/${articleId}`);
            const data = await response.json();

            if (data.success) {
                setSelectedArticle(data.article);
                setShowModal(true);
            }
        } catch (error) {
            console.error('Error fetching full article:', error);
        }
    };

    const formatDate = (dateString: string) => {
        return new Date(dateString).toLocaleDateString('es-ES', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    };

    if (loading && articles.length === 0) {
        return <div className="text-center py-8">Cargando artículos...</div>;
    }

    if (articles.length === 0) {
        return (
            <div className="text-center py-8">
                <p className="text-gray-600">No hay artículos disponibles.</p>
                <p className="text-sm text-gray-500 mt-2">
                    Realiza una búsqueda y procesa los resultados para ver los artículos aquí.
                </p>
            </div>
        );
    }

    return (
        <div>
            <div className="mb-6">
                <h2 className="text-2xl font-bold text-gray-800">
                    Artículos Procesados
                </h2>
                {pagination && (
                    <p className="text-gray-600 mt-1">
                        Mostrando {articles.length} de {pagination.totalArticles} artículos
                    </p>
                )}
            </div>

            <div className="space-y-6">
                {articles.map((article) => (
                    <div key={article._id} className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
                        <div className="flex flex-col lg:flex-row gap-4">
                            {/* Images */}
                            {article.images.length > 0 && (
                                <div className="lg:w-48 flex-shrink-0">
                                    <Image
                                        src={`${article.images[0]}`}
                                        width={400}
                                        height={400}
                                        alt="Article image"
                                        className="w-full h-32 object-cover rounded"
                                    />
                                </div>
                            )}

                            {/* Content */}
                            <div className="flex-1">
                                <h3 className="text-xl font-semibold text-gray-800 mb-2">
                                    {article.title}
                                </h3>

                                <p className="text-gray-600 mb-3 line-clamp-3">
                                    {article.summary}
                                </p>

                                <div className="flex flex-wrap gap-4 text-sm text-gray-500 mb-3">
                                    <span>
                                        <strong>Fecha:</strong> {formatDate(article.publishedDate)}
                                    </span>
                                    <span>
                                        <strong>Autores:</strong> {article.authors.slice(0, 3).join(', ')}
                                        {article.authors.length > 3 && ` y ${article.authors.length - 3} más`}
                                    </span>
                                </div>

                                <button
                                    onClick={() => fetchFullArticle(article._id)}
                                    className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 transition duration-200"
                                >
                                    Ver Artículo Completo
                                </button>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Pagination */}
            {pagination && pagination.totalPages > 1 && (
                <div className="flex justify-center items-center space-x-4 mt-8">
                    <button
                        onClick={() => setCurrentPage(currentPage - 1)}
                        disabled={!pagination.hasPrev}
                        className="px-4 py-2 bg-gray-200 text-gray-600 rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300"
                    >
                        Anterior
                    </button>

                    <span className="text-gray-600">
                        Página {pagination.currentPage} de {pagination.totalPages}
                    </span>

                    <button
                        onClick={() => setCurrentPage(currentPage + 1)}
                        disabled={!pagination.hasNext}
                        className="px-4 py-2 bg-gray-200 text-gray-600 rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300"
                    >
                        Siguiente
                    </button>
                </div>
            )}

            {/* Modal for full article */}
            {showModal && selectedArticle && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
                    <div className="bg-white rounded-lg max-w-4xl max-h-[80vh] w-full overflow-y-auto">
                        <div className="p-6">
                            <div className="flex justify-between items-start mb-4">
                                <h2 className="text-2xl font-bold text-gray-800 pr-4">
                                    {selectedArticle.title}
                                </h2>
                                <button
                                    onClick={() => setShowModal(false)}
                                    className="text-gray-500 hover:text-gray-700 text-2xl"
                                >
                                    ×
                                </button>
                            </div>

                            <div className="mb-4">
                                <p><strong>Autores:</strong> {selectedArticle.authors.join(', ')}</p>
                                <p><strong>Fecha:</strong> {formatDate(selectedArticle.publishedDate)}</p>
                                <p><strong>Categorías:</strong> {selectedArticle.categories?.join(', ') || 'N/A'}</p>
                                <p><strong>Keywords:</strong> {selectedArticle.keywords?.join(', ') || 'N/A'}</p>
                            </div>

                            <div className="mb-4">
                                <h3 className="text-lg font-semibold mb-2">Resumen</h3>
                                <p className="text-gray-700">{selectedArticle.summary}</p>
                            </div>

                            {selectedArticle.fullText && (
                                <div className="mb-4">
                                    <h3 className="text-lg font-semibold mb-2">Texto Completo</h3>
                                    <div className="bg-gray-50 p-4 rounded max-h-64 overflow-y-auto">
                                        <pre className="whitespace-pre-wrap text-sm">
                                            {selectedArticle.fullText}
                                        </pre>
                                    </div>
                                </div>
                            )}

                            {selectedArticle.images && selectedArticle.images.length > 0 && (
                                <div>
                                    <h3 className="text-lg font-semibold mb-2">Imágenes</h3>
                                    <div className="grid grid-cols-2 gap-4">
                                        {selectedArticle.images.map((image: string, index: number) => (
                                            <Image
                                                key={index}
                                                src={`${image}`}
                                                width={400}
                                                height={400}
                                                alt={`Article image ${index + 1}`}
                                                className="w-full h-48 object-cover rounded"
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}