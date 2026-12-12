import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  ImagePlus,
  Loader2,
  ScanLine,
  X,
} from 'lucide-react';
import type { ScanExtractionResult } from '../types/receipt';
import { normalizeScanResult } from '../utils/catalogParser';
import { parseScanApiResponse } from '../utils/scanResponse';
import { auth } from '../firebase';

interface SupplierScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyToForm: (data: ScanExtractionResult, focusManual: boolean) => void;
}

function optimizeScreenshotForOcr(
  dataUrl: string,
  originalMime: string
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const needsResize = w > maxDim || h > maxDim;
      const isHeavy = dataUrl.length > 280_000;

      if (!needsResize && !isHeavy) {
        resolve({ dataUrl, mimeType: originalMime || 'image/png' });
        return;
      }

      const scale = needsResize ? Math.min(maxDim / w, maxDim / h) : 1;
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, mimeType: originalMime || 'image/png' });
        return;
      }

      ctx.drawImage(img, 0, 0, targetW, targetH);
      const jpegUrl = canvas.toDataURL('image/jpeg', 0.84);
      resolve({ dataUrl: jpegUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ dataUrl, mimeType: originalMime || 'image/png' });
    img.src = dataUrl;
  });
}

export const SupplierScanModal: React.FC<SupplierScanModalProps> = ({
  isOpen,
  onClose,
  onApplyToForm,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/png');
  const [fileName, setFileName] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanExtractionResult | null>(null);
  const [isEditingManual, setIsEditingManual] = useState(false);

  const generation = useRef(0);
  const active = useRef<AbortController | null>(null);
  React.useEffect(() => () => {
    generation.current++;
    active.current?.abort();
    active.current = null;
  }, [isOpen]);

  if (!isOpen) return null;

  const resetModalState = () => {
    generation.current++;
    active.current?.abort();
    active.current = null;
    setPreviewUrl(null);
    setFileName('');
    setScanResult(null);
    setErrorMessage(null);
    setIsAnalyzing(false);
    setIsEditingManual(false);
  };

  const handleClose = () => {
    resetModalState();
    onClose();
  };

  const handleFile = (file: File) => {
    resetModalState();
    const current = generation.current;
    const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setErrorMessage('Format non pris en charge. Importez une image PNG, JPG ou JPEG.');
      return;
    }

    setErrorMessage(null);
    setScanResult(null);
    setIsEditingManual(false);
    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const optimized = await optimizeScreenshotForOcr(
          reader.result,
          file.type || 'image/png'
        );
        if (generation.current !== current) return;
        setPreviewUrl(optimized.dataUrl);
        setMimeType(optimized.mimeType);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyze = async () => {
    if (!previewUrl || active.current) return;
    setIsAnalyzing(true);
    setErrorMessage(null);

    const controller = new AbortController();
    active.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 28000);

    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Connectez-vous avec Google pour utiliser le scan de capture.');
      }
      const idToken = await currentUser.getIdToken();
      if (active.current !== controller) return;
      const response = await fetch('/api/scan-supplier-screenshot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: previewUrl,
          mimeType,
        }),
        signal: controller.signal,
      });

      const rawText = await response.text();
      const parsed = parseScanApiResponse(
        response.ok,
        response.status,
        rawText,
        response.headers.get('content-type')
      );

      if (!parsed.ok) {
        throw new Error(parsed.error);
      }

      if (active.current === controller) setScanResult(parsed.data);
    } catch (error) {
      if (active.current !== controller) return;
      if (error instanceof DOMException && error.name === 'AbortError') {
        setErrorMessage(
          "L'analyse a pris trop de temps. Vérifiez votre connexion ou réessayez dans un instant."
        );
      } else {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Impossible d'analyser l'image. Réessayez."
        );
      }
    } finally {
      clearTimeout(timeoutId);
      if (active.current === controller) {
        active.current = null;
        setIsAnalyzing(false);
      }
    }
  };

  const updateScanField = (
    key: keyof Omit<ScanExtractionResult, 'uncertainFields' | 'missingFields' | 'confidenceNotes'>,
    rawVal: string
  ) => {
    if (!scanResult) return;
    if (key === 'faceValue' || key === 'supplierPurchasePrice' || key === 'quantity') {
      const cleaned = rawVal.trim().replace(',', '.');
      const num = cleaned === '' ? null : Number(cleaned);
      setScanResult(
        normalizeScanResult({
          ...scanResult,
          [key]: num !== null && Number.isFinite(num) && num >= 0 ? num : null,
        })
      );
      return;
    }

    setScanResult(
      normalizeScanResult({
        ...scanResult,
        [key]: rawVal.trim() === '' ? null : rawVal,
      })
    );
  };

  const handleConfirm = () => {
    if (!scanResult) return;
    onApplyToForm(scanResult, false);
    handleClose();
  };

  const handleManualFallback = () => {
    if (scanResult) {
      onApplyToForm(scanResult, true);
    }
    handleClose();
  };

  const inputClass =
    'w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-modal-title"
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-[#111216] border border-amber-500/35 rounded-2xl max-w-4xl w-full overflow-hidden my-auto">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ScanLine className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <h2 id="scan-modal-title" className="font-display text-base font-bold text-white">
                Scanner une capture fournisseur
              </h2>
              <p className="text-xs text-zinc-400">
                Extraction OCR vérifiée — aucune commande n'est enregistrée sans votre validation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer le scanner"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {!previewUrl && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleFile(file);
              }}
              className="border-2 border-dashed border-zinc-700 hover:border-amber-500/60 rounded-xl p-10 text-center space-y-4 transition-colors bg-[#09090B]"
            >
              <ImagePlus className="w-10 h-10 text-amber-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-white">
                  Importez une capture d'écran de votre fournisseur
                </p>
                <p className="text-xs text-zinc-400">
                  Formats acceptés : PNG, JPG, JPEG (depuis téléphone ou ordinateur)
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                }}
                className="sr-only"
                id="supplier-screenshot-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
              >
                Choisir une image
              </button>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 bg-rose-950/60 border border-rose-500/40 rounded-lg px-4 py-3 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">Analyse impossible</p>
                  <p>{errorMessage}</p>
                </div>
              </div>
              {previewUrl && !isAnalyzing && (
                <button
                  type="button"
                  onClick={() => void handleAnalyze()}
                  className="px-3 py-1.5 rounded-md font-semibold bg-rose-500/20 border border-rose-400/50 text-rose-100 hover:bg-rose-500/30 cursor-pointer shrink-0"
                >
                  Réessayer
                </button>
              )}
            </div>
          )}

          {/* Step 2: Preview before analysis */}
          {previewUrl && !scanResult && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                <span>
                  Aperçu de l'image source : <strong className="text-zinc-200">{fileName}</strong>
                </span>
                <button
                  type="button"
                  onClick={resetModalState}
                  className="text-amber-400 hover:text-amber-300 underline cursor-pointer"
                >
                  Changer d'image
                </button>
              </div>

              <div className="bg-[#09090B] border border-zinc-800 rounded-xl p-3 flex justify-center">
                <img
                  src={previewUrl}
                  alt="Aperçu de la capture fournisseur"
                  className="max-h-72 rounded-lg object-contain"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-zinc-900 text-zinc-300 border border-zinc-700 hover:text-white cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => void handleAnalyze()}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Extraction en cours...
                    </>
                  ) : (
                    <>
                      <ScanLine className="w-4 h-4" />
                      Lancer l'extraction automatique
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Mandatory Verification Step */}
          {previewUrl && scanResult && (
            <div className="space-y-5">
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="text-xs">
                    <p className="font-semibold text-amber-300">
                      Vérification obligatoire avant remplissage
                    </p>
                    <p className="text-zinc-300">
                      {scanResult.confidenceNotes ||
                        'Contrôlez les données détectées par rapport à la capture source.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingManual((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-amber-500/50 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {isEditingManual ? 'Terminer édition' : 'Éditer ici'}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Left: Source image */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-zinc-400">Image source</h3>
                  <div className="bg-[#09090B] border border-zinc-800 rounded-xl p-2">
                    <img
                      src={previewUrl}
                      alt="Capture fournisseur source"
                      className="w-full max-h-[380px] object-contain rounded-lg"
                    />
                  </div>
                </div>

                {/* Right: Detected + Missing/Uncertain */}
                <div className="space-y-4">
                  <h3 className="text-xs font-semibold text-zinc-400">
                    Données détectées
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-zinc-400 mb-1">Marque</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.brand ?? ''}
                        onChange={(e) => updateScanField('brand', e.target.value)}
                        placeholder="Non détecté"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Nom du produit</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.productName ?? ''}
                        onChange={(e) => updateScanField('productName', e.target.value)}
                        placeholder="Non détecté"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Valeur faciale</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.faceValue !== null ? String(scanResult.faceValue) : ''}
                        onChange={(e) => updateScanField('faceValue', e.target.value)}
                        placeholder="Non détecté"
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Devise</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.currency ?? ''}
                        onChange={(e) => updateScanField('currency', e.target.value)}
                        placeholder="Non détecté"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Région</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.region ?? ''}
                        onChange={(e) => updateScanField('region', e.target.value)}
                        placeholder="Non détecté"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Quantité</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.quantity !== null ? String(scanResult.quantity) : ''}
                        onChange={(e) => updateScanField('quantity', e.target.value)}
                        placeholder="Non détecté"
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-zinc-400 mb-1">
                        Code / PIN carte cadeau
                      </label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.giftCardCode ?? ''}
                        onChange={(e) => updateScanField('giftCardCode', e.target.value)}
                        placeholder="Non détecté"
                        className={`${inputClass} font-mono text-amber-300`}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">
                        Prix d'achat fournisseur
                      </label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={
                          scanResult.supplierPurchasePrice !== null
                            ? String(scanResult.supplierPurchasePrice)
                            : ''
                        }
                        onChange={(e) =>
                          updateScanField('supplierPurchasePrice', e.target.value)
                        }
                        placeholder="Non détecté"
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">
                        Réf. commande fournisseur
                      </label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.supplierOrderRef ?? ''}
                        onChange={(e) => updateScanField('supplierOrderRef', e.target.value)}
                        placeholder="Non détecté"
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Date commande</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.supplierOrderDate ?? ''}
                        onChange={(e) => updateScanField('supplierOrderDate', e.target.value)}
                        placeholder="Non détecté"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Statut fournisseur</label>
                      <input
                        type="text"
                        readOnly={!isEditingManual}
                        value={scanResult.supplierOrderStatus ?? ''}
                        onChange={(e) =>
                          updateScanField('supplierOrderStatus', e.target.value)
                        }
                        placeholder="Non détecté"
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-zinc-400 mb-1">
                        Notice / Avertissement (ajouté à la note du reçu)
                      </label>
                      <textarea
                        rows={2}
                        readOnly={!isEditingManual}
                        value={scanResult.supplierNotice ?? ''}
                        onChange={(e) =>
                          updateScanField('supplierNotice', e.target.value)
                        }
                        placeholder="Aucune notice détectée"
                        className={`${inputClass} resize-y text-amber-200`}
                      />
                    </div>
                  </div>

                  {/* Uncertain or missing fields */}
                  {(scanResult.uncertainFields.length > 0 ||
                    scanResult.missingFields.length > 0) && (
                    <div className="bg-[#09090B] border border-zinc-800 rounded-xl p-3.5 space-y-2 text-xs">
                      <div className="font-semibold text-zinc-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        Champs incertains ou manquants (laissés vides)
                      </div>
                      {scanResult.uncertainFields.length > 0 && (
                        <p className="text-amber-300">
                          Incertains : {scanResult.uncertainFields.join(' · ')}
                        </p>
                      )}
                      {scanResult.missingFields.length > 0 && (
                        <p className="text-zinc-400">
                          Absents sur la capture : {scanResult.missingFields.join(' · ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={resetModalState}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
                >
                  Scanner une autre image
                </button>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleManualFallback}
                    className="px-4 py-2 rounded-lg text-sm font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-zinc-500 cursor-pointer"
                  >
                    Corriger manuellement
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirm}
                    className="px-5 py-2 rounded-lg text-sm font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
                  >
                    Confirmer les données
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
