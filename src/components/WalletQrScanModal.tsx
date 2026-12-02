import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Link2,
  QrCode,
  X,
} from 'lucide-react';
import { decodeWalletQrString, type WalletQrPayload } from '../utils/walletQr';

interface WalletQrScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onClaimCard: (payload: WalletQrPayload) => Promise<void> | void;
}

export const WalletQrScanModal: React.FC<WalletQrScanModalProps> = ({
  isOpen,
  onClose,
  onClaimCard,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<WalletQrPayload | null>(null);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setErrorMsg(null);
      setDecoded(null);
      setLinkInput('');
    }
    return () => stopCamera();
  }, [isOpen]);

  if (!isOpen) return null;

  const tryDecodeText = (text: string) => {
    const parsed = decodeWalletQrString(text);
    if (!parsed) {
      setErrorMsg(
        "QR Code reconnu, mais il ne correspond pas à un format de carte cadeau E-TOPUP valide."
      );
      return;
    }
    setErrorMsg(null);
    setDecoded(parsed);
    stopCamera();
  };

  const handleImageUpload = (file: File) => {
    setErrorMsg(null);
    setDecoded(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setErrorMsg("Impossible de lire l'image du QR Code.");
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imageData.data, imageData.width, imageData.height);
        if (!qr?.data) {
          setErrorMsg(
            "Aucun QR Code détecté dans cette image. Essayez une capture plus nette du reçu."
          );
          return;
        }
        tryDecodeText(qr.data);
      };
      img.onerror = () => setErrorMsg("Fichier image invalide.");
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const startCamera = async () => {
    setErrorMsg(null);
    setDecoded(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(
        "La caméra n'est pas accessible dans ce navigateur. Importez une image du QR Code ou collez le lien ci-dessous."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);

      requestAnimationFrame(() => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        void videoRef.current.play();

        const offscreen = document.createElement('canvas');
        const scanTick = () => {
          const video = videoRef.current;
          if (!video || !streamRef.current) return;
          if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            offscreen.width = video.videoWidth;
            offscreen.height = video.videoHeight;
            const ctx = offscreen.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, offscreen.width, offscreen.height);
              const imgData = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
              const hit = jsQR(imgData.data, imgData.width, imgData.height);
              if (hit?.data) {
                tryDecodeText(hit.data);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanTick);
        };
        rafRef.current = requestAnimationFrame(scanTick);
      });
    } catch {
      stopCamera();
      setErrorMsg(
        "Accès caméra refusé ou indisponible. Vous pouvez importer une image PNG/JPG du QR Code."
      );
    }
  };

  const handleConfirmClaim = async () => {
    if (!decoded) return;
    await onClaimCard(decoded);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-qr-modal-title"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-[#111216] border border-amber-500/35 rounded-2xl max-w-xl w-full overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <h2 id="wallet-qr-modal-title" className="font-display text-base font-bold text-white">
                Scanner un QR Code E-Wallet
              </h2>
              <p className="text-xs text-zinc-400">
                Importez l'image d'un reçu QR, utilisez la caméra ou collez un lien E-Wallet
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le lecteur QR"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {!decoded && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/jpg"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImageUpload(f);
                  }}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                  Importer image QR (PNG/JPG)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (cameraActive) stopCamera();
                    else void startCamera();
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-amber-500/50 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-amber-400" />
                  {cameraActive ? 'Arrêter la caméra' : 'Scanner via caméra'}
                </button>
              </div>

              {cameraActive && (
                <div className="bg-[#09090B] border border-amber-500/40 rounded-xl overflow-hidden">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full max-h-64 object-cover"
                  />
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <label
                  htmlFor="wallet-claim-paste-input"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Ou coller un lien / code QR E-TOPUP
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="wallet-claim-paste-input"
                      type="text"
                      value={linkInput}
                      onChange={(e) => setLinkInput(e.target.value)}
                      placeholder="https://.../?wallet_claim=..."
                      className="w-full bg-[#09090B] border border-zinc-700 rounded-lg pl-9 pr-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => tryDecodeText(linkInput)}
                    disabled={!linkInput.trim()}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-zinc-800 text-amber-300 hover:bg-zinc-700 disabled:opacity-40 cursor-pointer"
                  >
                    Décoder
                  </button>
                </div>
              </div>
            </>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 bg-rose-950/60 border border-rose-500/40 rounded-lg px-4 py-3 text-xs text-rose-200"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {decoded && (
            <div className="bg-[#09090B] border border-amber-500/40 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                Carte cadeau détectée et prête à être ajoutée
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-zinc-500 block">Marque</span>
                  <span className="font-semibold text-amber-400">{decoded.brand}</span>
                </div>
                <div>
                  <span className="text-zinc-500 block">Produit</span>
                  <span className="font-semibold text-white">{decoded.productName}</span>
                </div>
                <div>
                  <span className="text-zinc-500 block">Région</span>
                  <span className="text-zinc-200">{decoded.region}</span>
                </div>
                <div>
                  <span className="text-zinc-500 block">Reçu source</span>
                  <span className="font-mono text-zinc-200">{decoded.receiptNumber}</span>
                </div>
              </div>
              {decoded.giftCardCode && (
                <div className="pt-2 border-t border-zinc-800">
                  <span className="text-[11px] text-zinc-400 block mb-1">
                    Code / PIN détecté
                  </span>
                  <div className="font-mono text-sm font-bold text-amber-300 bg-zinc-900 border border-zinc-800 rounded px-3 py-2">
                    {decoded.giftCardCode}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDecoded(null)}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-300 border border-zinc-700 cursor-pointer"
                >
                  Scanner un autre
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmClaim()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
                >
                  Ajouter au E-Wallet
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
