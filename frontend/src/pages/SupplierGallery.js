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
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-stone-50 to-neutral-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <div className="bg-gradient-to-r from-slate-700 via-slate-800 to-slate-900 text-white shadow-2xl">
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
              <p className="text-slate-300 mt-1 text-sm sm:text-base">
                Permanent home of jewellery images saved by supplier purges
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {loading ? (
          <div className="text-center py-16">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-slate-600 mx-auto" />
          </div>
        ) : files.length === 0 ? (
          <Card className="p-12 text-center">
            <ImageIcon className="w-16 h-16 text-gray-300 mx-auto mb-4" />
            <p className="text-lg font-semibold text-gray-700">Gallery is empty</p>
            <p className="text-gray-500 mt-1">
              Images appear here automatically when you hard-purge a supplier.
            </p>
          </Card>
        ) : (
          <div className="space-y-8">
            {Object.entries(bySupplier).map(([supplierId, supplierFiles]) => (
              <Card key={supplierId} className="bg-white shadow-xl">
                <div className="p-4 sm:p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                      <FolderOpen className="w-5 h-5 text-slate-600" />
                      {supplierId}
                    </h2>
                    <span className="text-sm text-gray-500">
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
                        <div className="aspect-square rounded-lg overflow-hidden border-2 border-gray-200 group-hover:border-slate-500 transition-colors bg-gray-50">
                          <img
                            src={`/api/images/${f.key}`}
                            alt={f.filename}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="text-xs text-gray-500 mt-1 truncate" title={f.filename}>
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
