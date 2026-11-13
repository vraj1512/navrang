import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { get } from "../utils/api";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import { Image as ImageIcon, FolderOpen, ArrowLeft } from "lucide-react";

/**
 * Supplier Gallery — the permanent home of jewellery images saved by the
 * supplier hard purge (R2 folder: supplier-galleries/{supplier_id}/).
 * Admin-only. Images load through /api/images/supplier-galleries/... proxy.
 */
const SupplierGallery = () => {
  const navigate = useNavigate();
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const response = await get("/supplier-gallery");
        setFiles(response.data?.files || []);
      } catch (error) {
        toast.error(error.response?.data?.detail || "Failed to load gallery");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const bySupplier = files.reduce((acc, f) => {
    (acc[f.supplier_id] = acc[f.supplier_id] || []).push(f);
    return acc;
  }, {});

  return (
    <div className="min-h-screen bg-muted">
      <div className="bg-primary text-white shadow-card-lg">
        <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <button
            onClick={() => navigate("/")}
            className="mb-4 px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors text-sm font-medium backdrop-blur-sm"
          >
            ← Back to Dashboard
          </button>
          <div className="flex items-center gap-4">
            <div className="p-3 bg-white/10 rounded-xl backdrop-blur-sm">
              <FolderOpen className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Supplier Gallery</h1>
              <p className="text-stone-300 mt-1 text-sm sm:text-base">
                Permanent home of jewellery images saved by supplier purges
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {loading ? (
          <div className="text-center py-16">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-stone-600 mx-auto" />
          </div>
        ) : files.length === 0 ? (
          <Card className="p-12 text-center">
            <ImageIcon className="w-16 h-16 text-stone-300 mx-auto mb-4" />
            <p className="text-lg font-semibold text-stone-700 dark:text-stone-300">Gallery is empty</p>
            <p className="text-stone-500 dark:text-stone-400 mt-1">
              Images appear here automatically when you hard-purge a supplier.
            </p>
          </Card>
        ) : (
          <div className="space-y-8">
            {Object.entries(bySupplier).map(([supplierId, supplierFiles]) => (
              <Card key={supplierId} className="bg-card shadow-card-lg">
                <div className="p-4 sm:p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                      <FolderOpen className="w-5 h-5 text-stone-600 dark:text-stone-300" />
                      {supplierId}
                    </h2>
                    <span className="text-sm text-stone-500 dark:text-stone-400">
                      {supplierFiles.length} image(s)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {supplierFiles.map((f) => (
                      <a
                        key={f.key}
                        href={`/api/images/${f.key}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block"
                      >
                        <div className="aspect-square rounded-lg overflow-hidden border-2 border-stone-200 group-hover:border-stone-500 transition-colors bg-stone-50">
                          <img
                            src={`/api/images/${f.key}`}
                            alt={f.filename}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 truncate" title={f.filename}>
                          {f.filename}
                        </p>
                      </a>
                    ))}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default SupplierGallery;
