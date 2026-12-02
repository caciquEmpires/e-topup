import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  QrCode,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { WalletCard, WalletCardStatus } from '../types/receipt';
import type { WalletQrPayload } from '../utils/walletQr';
import { WalletQrScanModal } from './WalletQrScanModal';

interface EWalletViewProps {
  cards: WalletCard[];
  onClaimCard: (payload: WalletQrPayload) => Promise<void> | void;
  onToggleStatus: (cardId: string, nextStatus: WalletCardStatus) => Promise<void> | void;
  onDeleteCard: (cardId: string) => Promise<void> | void;
  walletFeedback: string | null;
}

export const EWalletView: React.FC<EWalletViewProps> = ({
  cards,
  onClaimCard,
  onToggleStatus,
  onDeleteCard,
  walletFeedback,
}) => {
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'TOUS' | WalletCardStatus>('TOUS');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  const filteredCards = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return cards.filter((c) => {
      if (statusFilter !== 'TOUS' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.brand.toLowerCase().includes(q) ||
        c.productName.toLowerCase().includes(q) ||
        c.receiptNumber.toLowerCase().includes(q) ||
        c.giftCardCode.toLowerCase().includes(q)
      );
    });
  }, [cards, searchTerm, statusFilter]);

  const activeCount = cards.filter((c) => c.status === 'ACTIF').length;
  const usedCount = cards.filter((c) => c.status === 'UTILISÉ').length;

  const handleCopyCode = async (card: WalletCard) => {
    if (!card.giftCardCode) return;
    try {
      await navigator.clipboard.writeText(card.giftCardCode);
      setCopiedId(card.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#111216] border border-zinc-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-white flex items-center gap-2.5">
            <Wallet className="w-5 h-5 text-amber-400" />
            E-Wallet cartes cadeaux
          </h1>
          <p className="text-xs text-zinc-400">
            Conservez, vérifiez et utilisez les cartes cadeaux et codes d'activation scannés depuis vos reçus E-TOPUP.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsQrModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <QrCode className="w-4 h-4" />
          Scanner un QR Code
        </button>
      </div>

      {walletFeedback && (
        <div
          role="status"
          className="text-xs font-medium px-4 py-2.5 rounded-lg bg-emerald-950/60 border border-emerald-500/30 text-emerald-300"
        >
          {walletFeedback}
        </div>
      )}

      {/* Metrics & Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
          <div className="bg-[#111216] border border-zinc-800 rounded-lg px-3.5 py-2">
            Total cartes : <strong className="font-mono text-white">{cards.length}</strong>
          </div>
          <div className="bg-[#111216] border border-zinc-800 rounded-lg px-3.5 py-2">
            Actives : <strong className="font-mono text-emerald-400">{activeCount}</strong>
          </div>
          <div className="bg-[#111216] border border-zinc-800 rounded-lg px-3.5 py-2">
            Utilisées : <strong className="font-mono text-zinc-400">{usedCount}</strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <div className="inline-flex items-center p-1 bg-[#111216] border border-zinc-800 rounded-lg">
            {(['TOUS', 'ACTIF', 'UTILISÉ'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  statusFilter === status
                    ? 'bg-amber-500 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {status === 'TOUS' ? 'Toutes' : status}
              </button>
            ))}
          </div>

          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Rechercher carte ou code..."
              aria-label="Rechercher dans E-Wallet"
              className="w-full bg-[#111216] border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>
      </div>

      {/* Wallet Cards Grid */}
      {filteredCards.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredCards.map((card) => {
            const isRevealed = Boolean(revealedIds[card.id]);
            const isUsed = card.status === 'UTILISÉ';
            const maskedCode = card.giftCardCode
              ? `${card.giftCardCode.slice(0, 4)}••••${card.giftCardCode.slice(-4)}`
              : 'Aucun code renseigné';

            return (
              <article
                key={card.id}
                data-testid={`wallet-card-${card.receiptNumber}`}
                className={`bg-[#111216] border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isUsed ? 'border-zinc-800 opacity-80' : 'border-amber-500/35'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold text-amber-400">
                        {card.brand}
                      </span>
                      <h2 className="font-display text-base font-bold text-white">
                        {card.productName}
                      </h2>
                      <p className="text-xs text-zinc-400">
                        {card.faceValue !== null ? `${card.faceValue} ${card.currency} · ` : ''}
                        {card.region}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-[11px] font-bold shrink-0 ${
                        isUsed
                          ? 'text-zinc-400 border-zinc-700 bg-zinc-900'
                          : 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
                      }`}
                    >
                      {card.status}
                    </span>
                  </div>

                  {/* Gift Card Activation Code */}
                  <div className="bg-[#09090B] border border-zinc-800 rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>Code / PIN d'activation</span>
                      <span className="font-mono">{card.receiptNumber}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-sm font-bold text-amber-300 tracking-wider truncate">
                        {card.giftCardCode
                          ? isRevealed
                            ? card.giftCardCode
                            : maskedCode
                          : 'Non renseigné'}
                      </code>
                      {card.giftCardCode && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((prev) => ({
                                ...prev,
                                [card.id]: !prev[card.id],
                              }))
                            }
                            aria-label={
                              isRevealed
                                ? `Masquer le code de ${card.productName}`
                                : `Afficher le code de ${card.productName}`
                            }
                            className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                          >
                            {isRevealed ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyCode(card)}
                            aria-label={`Copier le code de ${card.productName}`}
                            className="p-1.5 rounded text-zinc-400 hover:text-amber-300 hover:bg-zinc-800 cursor-pointer"
                          >
                            {copiedId === card.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      void onToggleStatus(card.id, isUsed ? 'ACTIF' : 'UTILISÉ')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-amber-500/50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                    {isUsed ? 'Marquer actif' : 'Marquer utilisé'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void onDeleteCard(card.id)}
                    aria-label={`Supprimer ${card.productName} du E-Wallet`}
                    className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-[#111216] border border-zinc-800 rounded-xl p-10 text-center space-y-3">
          <Wallet className="w-8 h-8 text-amber-400/70 mx-auto" />
          <p className="text-sm font-medium text-zinc-200">
            Votre E-Wallet est prêt.
          </p>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Cliquez sur « Ajouter au E-Wallet » depuis un reçu électronique ou scannez le QR Code d'un reçu pour stocker vos cartes cadeaux ici.
          </p>
        </div>
      )}

      <WalletQrScanModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        onClaimCard={onClaimCard}
      />
    </div>
  );
};
