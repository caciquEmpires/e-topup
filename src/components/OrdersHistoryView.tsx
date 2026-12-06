import React, { useMemo, useState } from 'react';
import { FileText, Search, Trash2 } from 'lucide-react';
import type { PaymentStatus, SavedOrder } from '../types/receipt';
import { formatMoney, getStatusVisual } from '../utils/orderMath';
import { resolveReceiptCategoryLabel } from '../utils/receiptCategory';

interface OrdersHistoryViewProps {
  orders: SavedOrder[];
  catalogRef?: Array<{
    id?: string;
    brand?: string;
    productName?: string;
    category?: string;
    hexzSection?: string;
  }>;
  onLoadOrder: (order: SavedOrder) => void;
  onUpdateStatus: (orderId: string, status: PaymentStatus) => Promise<void> | void;
  onDeleteOrder: (orderId: string) => Promise<void> | void;
  onCreateNew: () => void;
}

const FILTER_TABS: Array<'Tous' | PaymentStatus> = [
  'Tous',
  'PAYÉ',
  'EN ATTENTE',
  'ANNULÉ',
  'REMBOURSÉ',
];

export const OrdersHistoryView: React.FC<OrdersHistoryViewProps> = ({
  orders,
  catalogRef,
  onLoadOrder,
  onUpdateStatus,
  onDeleteOrder,
  onCreateNew,
}) => {
  const [statusFilter, setStatusFilter] = useState<'Tous' | PaymentStatus>('Tous');
  const [searchTerm, setSearchTerm] = useState('');

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'Tous' && order.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      const categoryLabel = resolveReceiptCategoryLabel({
        category: order.category,
        brand: order.brand,
        productName: order.productName,
        catalog: catalogRef,
      });
      return (
        order.customerName.toLowerCase().includes(q) ||
        order.receiptNumber.toLowerCase().includes(q) ||
        order.productName.toLowerCase().includes(q) ||
        order.brand.toLowerCase().includes(q) ||
        order.paymentReference.toLowerCase().includes(q) ||
        categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, searchTerm, catalogRef]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#111216] border border-zinc-800 rounded-xl p-5">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-white">
            Historique des commandes et reçus
          </h1>
          <p className="text-xs text-zinc-400">
            Consultez vos reçus émis, rechargez une commande ou mettez à jour son statut de paiement.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer whitespace-nowrap shrink-0"
        >
          Nouvelle commande
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111216] border border-zinc-800 rounded-lg">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Client, N° reçu, référence..."
            aria-label="Rechercher dans les commandes"
            className="w-full bg-[#111216] border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="bg-[#111216] border border-zinc-800 rounded-xl py-14 px-6 text-center space-y-3">
          <FileText className="w-9 h-9 text-zinc-600 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-zinc-200">
              Aucune commande enregistrée
            </p>
            <p className="text-xs text-zinc-400">
              Créez une commande manuelle ou scannez une capture fournisseur, puis cliquez sur « Enregistrer la commande ».
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateNew}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
          >
            Créer un premier reçu
          </button>
        </div>
      ) : (
        <div className="bg-[#111216] border border-zinc-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-950/60">
                  <th className="py-3 px-4 font-medium">N° Reçu</th>
                  <th className="py-3 px-4 font-medium">Client</th>
                  <th className="py-3 px-4 font-medium">Produit & Catégorie</th>
                  <th className="py-3 px-4 font-medium text-right">Total</th>
                  <th className="py-3 px-4 font-medium">Paiement</th>
                  <th className="py-3 px-4 font-medium">Statut</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {filteredOrders.map((order) => {
                  const statusVis = getStatusVisual(order.paymentStatus);
                  const categoryLabel = resolveReceiptCategoryLabel({
                    category: order.category,
                    brand: order.brand,
                    productName: order.productName,
                    catalog: catalogRef,
                  });
                  const isTerminal =
                    order.paymentStatus === 'ANNULÉ' ||
                    order.paymentStatus === 'REMBOURSÉ';
                  return (
                    <tr key={order.id} className="hover:bg-zinc-900/50 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-zinc-200 whitespace-nowrap">
                        {order.receiptNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{order.customerName}</div>
                        {order.customerWhatsapp && (
                          <div className="text-xs font-mono text-zinc-400">
                            {order.customerWhatsapp}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-amber-400 text-xs font-semibold">
                            {order.brand}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                            {categoryLabel}
                          </span>
                        </div>
                        <div className="text-zinc-200 text-xs mt-0.5">
                          {order.productName} × {order.quantity}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-white tabular-nums whitespace-nowrap">
                        {formatMoney(order.totalAmount, order.saleCurrency)}
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-300">
                        <div>{order.paymentMethod}</div>
                        {order.paymentReference && (
                          <div className="font-mono text-zinc-500">
                            {order.paymentReference}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isTerminal ? (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-mono font-semibold ${statusVis.badgeClasses}`}
                          >
                            {order.paymentStatus}
                          </span>
                        ) : (
                          <select
                            aria-label={`Statut de la commande ${order.receiptNumber}`}
                            value={order.paymentStatus}
                            onChange={(e) =>
                              void onUpdateStatus(
                                order.id,
                                e.target.value as PaymentStatus
                              )
                            }
                            className="bg-[#09090B] border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                          >
                            <option value="PAYÉ">PAYÉ</option>
                            <option value="EN ATTENTE">EN ATTENTE</option>
                            <option value="ANNULÉ">ANNULÉ</option>
                            <option value="REMBOURSÉ">REMBOURSÉ</option>
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onLoadOrder(order)}
                            className="px-2.5 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-amber-400 border border-zinc-700 hover:border-amber-500/60 cursor-pointer"
                          >
                            Ouvrir le reçu
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteOrder(order.id)}
                            aria-label={`Supprimer le reçu ${order.receiptNumber}`}
                            className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
