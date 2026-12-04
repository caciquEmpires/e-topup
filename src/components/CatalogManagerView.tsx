import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  FileSpreadsheet,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { BRAND_REGIONS } from '../data/initialCatalog';
import type { CatalogItem } from '../types/receipt';
import type { HexzStatusPayload } from '../utils/hexzApi';
import {
  computeCatalogMargin,
  computePvuBreakdown,
  formatMoney,
  formatSupplierPrice,
  parseOptionalNumber,
} from '../utils/orderMath';
import {
  mergeImportedRowsIntoCatalog,
  parsePriceTableText,
} from '../utils/catalogParser';

interface CatalogManagerViewProps {
  catalog: CatalogItem[];
  onUpdateItem: (item: CatalogItem) => Promise<void> | void;
  onAddItem: (item: CatalogItem) => Promise<void> | void;
  onDeleteItem: (itemId: string) => Promise<void> | void;
  onBulkMerge: (nextCatalog: CatalogItem[]) => Promise<void> | void;
  onUseProductInOrder: (item: CatalogItem) => void;
  onSyncHexz?: (options: {
    addMissingProducts: boolean;
    section: string;
  }) => Promise<{ updatedCount: number; addedCount: number; totalFetched: number }>;
  hexzStatus?: HexzStatusPayload | null;
}

export const CatalogManagerView: React.FC<CatalogManagerViewProps> = ({
  catalog,
  onUpdateItem,
  onAddItem,
  onDeleteItem,
  onBulkMerge,
  onUseProductInOrder,
  onSyncHexz,
  hexzStatus,
}) => {
  const [selectedBrand, setSelectedBrand] = useState<string>('Toutes');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [showHexzSyncPanel, setShowHexzSyncPanel] = useState(false);
  const [hexzSyncSection, setHexzSyncSection] = useState<string>('gift_card');
  const [hexzAddMissing, setHexzAddMissing] = useState(false);
  const [isSyncingHexz, setIsSyncingHexz] = useState(false);
  const [hexzSyncFeedback, setHexzSyncFeedback] = useState<string | null>(null);
  const [hexzSyncError, setHexzSyncError] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  // Inline new product form state
  const [newBrand, setNewBrand] = useState('');
  const [newProductName, setNewProductName] = useState('');
  const [newFaceValue, setNewFaceValue] = useState('');
  const [newCurrency, setNewCurrency] = useState('USD');
  const [newRegion, setNewRegion] = useState('US (Estados Unidos)');
  const [newSupplierPrice, setNewSupplierPrice] = useState('');
  const [newSellingPrice, setNewSellingPrice] = useState('');

  const brands = useMemo(
    () => ['Toutes', ...Array.from(new Set(catalog.map((c) => c.brand)))],
    [catalog]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return catalog.filter((item) => {
      if (selectedBrand !== 'Toutes' && item.brand !== selectedBrand) return false;
      if (!q) return true;
      return (
        item.brand.toLowerCase().includes(q) ||
        item.productName.toLowerCase().includes(q) ||
        item.region.toLowerCase().includes(q)
      );
    });
  }, [catalog, selectedBrand, searchTerm]);

  const activeBrandRegions =
    selectedBrand !== 'Toutes' ? BRAND_REGIONS[selectedBrand] ?? [] : [];

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBrand.trim() || !newProductName.trim()) return;

    const slug = `${newBrand}-${newProductName}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const item: CatalogItem = {
      id: `custom-${slug}-${Date.now()}`,
      brand: newBrand.trim(),
      productName: newProductName.trim(),
      faceValue: parseOptionalNumber(newFaceValue),
      currency: newCurrency.trim().toUpperCase() || 'USD',
      region: newRegion.trim() || 'US (Estados Unidos)',
      supplierPurchasePrice: parseOptionalNumber(newSupplierPrice),
      sellingPrice: parseOptionalNumber(newSellingPrice),
      isCustom: true,
    };

    await onAddItem(item);
    setNewBrand('');
    setNewProductName('');
    setNewFaceValue('');
    setNewSupplierPrice('');
    setNewSellingPrice('');
    setShowAddForm(false);
  };

  const handleImportTable = async () => {
    const { rows, skippedLines } = parsePriceTableText(importText);
    if (rows.length === 0) {
      setImportFeedback(
        'Aucune ligne valide détectée. Format attendu : Marque, Produit, Valeur, Devise, Région, Prix achat, Prix vente'
      );
      return;
    }
    const merged = mergeImportedRowsIntoCatalog(catalog, rows);
    await onBulkMerge(merged);
    setImportFeedback(
      `${rows.length} produit(s) importé(s) ou mis à jour${
        skippedLines > 0 ? ` (${skippedLines} ligne(s) ignorée(s))` : ''
      }.`
    );
    setImportText('');
  };

  const handleRunHexzSync = async () => {
    if (!onSyncHexz) return;
    setIsSyncingHexz(true);
    setHexzSyncFeedback(null);
    setHexzSyncError(null);
    try {
      const summary = await onSyncHexz({
        addMissingProducts: hexzAddMissing,
        section: hexzSyncSection,
      });
      setHexzSyncFeedback(
        `Synchronisation HEXZ terminée : ${summary.updatedCount} prix mis à jour, ${summary.addedCount} produit(s) ajouté(s) (sur ${summary.totalFetched} références HEXZ).`
      );
    } catch (err) {
      setHexzSyncError(
        err instanceof Error
          ? err.message
          : 'Impossible de synchroniser avec l’API HEXZ.'
      );
    } finally {
      setIsSyncingHexz(false);
    }
  };

  const inputClass =
    'w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500';

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#111216] border border-zinc-800 rounded-xl p-5">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-white">
            Catalogue fournisseur & grille de vente
          </h1>
          <p className="text-xs text-zinc-400">
            Prix d'achat issus de HEXZ Distribution (captures ou synchronisation API). Les prix de vente absents restent à définir sans modification ni estimation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onSyncHexz && (
            <button
              type="button"
              onClick={() => {
                setShowHexzSyncPanel((v) => !v);
                setShowImportPanel(false);
                setShowAddForm(false);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-zinc-900 text-amber-300 border border-amber-500/40 hover:border-amber-400 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-4 h-4 text-amber-400" />
              Synchroniser HEXZ
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowImportPanel((v) => !v);
              setShowAddForm(false);
              setShowHexzSyncPanel(false);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-amber-500/50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-amber-400" />
            Importer tableau de prix
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setShowImportPanel(false);
              setShowHexzSyncPanel(false);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Ajouter un produit
          </button>
        </div>
      </div>

      {/* HEXZ API Sync Panel */}
      {showHexzSyncPanel && onSyncHexz && (
        <div className="bg-[#111216] border border-amber-500/35 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-amber-400">
                Synchronisation directe des prix HEXZ Distribution
              </h2>
              {hexzStatus?.connected && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
                  {hexzStatus.sandbox ? 'Mode Test (Sandbox)' : 'Mode Réel'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowHexzSyncPanel(false)}
              className="text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Fermer
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label
                htmlFor="hexzSyncSectionSelect"
                className="block text-xs text-zinc-400 mb-1"
              >
                Section du catalogue HEXZ
              </label>
              <select
                id="hexzSyncSectionSelect"
                value={hexzSyncSection}
                onChange={(e) => setHexzSyncSection(e.target.value)}
                className={inputClass}
              >
                <option value="gift_card">Cartes cadeaux (gift_card)</option>
                <option value="pin">PIN (pin)</option>
                <option value="pass">Pass & abonnements (pass)</option>
                <option value="all">Tout le catalogue HEXZ</option>
              </select>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none py-2">
              <input
                type="checkbox"
                checked={hexzAddMissing}
                onChange={(e) => setHexzAddMissing(e.target.checked)}
                className="w-4 h-4 accent-amber-500 rounded"
              />
              Ajouter aussi les nouveaux produits HEXZ absents de ma grille
            </label>
          </div>

          {hexzSyncFeedback && (
            <p className="text-xs text-emerald-400 font-medium">{hexzSyncFeedback}</p>
          )}
          {hexzSyncError && (
            <p role="alert" className="text-xs text-rose-300 font-medium">
              {hexzSyncError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSyncingHexz}
              onClick={() => void handleRunHexzSync()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              {isSyncingHexz ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              Lancer la synchronisation HEXZ
            </button>
          </div>
        </div>
      )}

      {/* Bulk CSV/TSV Import Panel */}
      {showImportPanel && (
        <div className="bg-[#111216] border border-amber-500/30 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-amber-400">
              Importer votre tableau de prix (CSV, point-virgule ou copier-coller Excel)
            </h2>
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              className="text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Fermer
            </button>
          </div>
          <p className="text-xs text-zinc-400">
            Colonnes attendues :{' '}
            <span className="font-mono text-zinc-200">
              Marque, Nom du produit, Valeur faciale, Devise, Région, Prix achat (optionnel), Prix de vente
            </span>
          </p>
          <textarea
            rows={5}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="Disney+,Disney 5 USD,5,USD,US (Estados Unidos),4.8640,6.50&#10;Amazon,5 USD Amazon,5,USD,US (Estados Unidos),5.1134,7.00"
            className={`${inputClass} font-mono text-xs`}
          />
          {importFeedback && (
            <p className="text-xs text-emerald-400 font-medium">{importFeedback}</p>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleImportTable()}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
            >
              Appliquer le tableau au catalogue
            </button>
          </div>
        </div>
      )}

      {/* Manual Add Product Form */}
      {showAddForm && (
        <form
          onSubmit={(e) => void handleAddProduct(e)}
          className="bg-[#111216] border border-amber-500/30 rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-sm font-bold text-amber-400">
            Nouveau produit du catalogue
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Marque *</label>
              <input
                type="text"
                required
                value={newBrand}
                onChange={(e) => setNewBrand(e.target.value)}
                placeholder="Ex. Netflix"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-zinc-400 mb-1">Nom du produit *</label>
              <input
                type="text"
                required
                value={newProductName}
                onChange={(e) => setNewProductName(e.target.value)}
                placeholder="Ex. Netflix 25 USD"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Valeur faciale</label>
              <input
                type="text"
                value={newFaceValue}
                onChange={(e) => setNewFaceValue(e.target.value)}
                placeholder="25"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Devise</label>
              <input
                type="text"
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value)}
                placeholder="USD"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Région</label>
              <input
                type="text"
                value={newRegion}
                onChange={(e) => setNewRegion(e.target.value)}
                placeholder="US"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Prix achat</label>
              <input
                type="text"
                value={newSupplierPrice}
                onChange={(e) => setNewSupplierPrice(e.target.value)}
                placeholder="Optionnel"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Prix de vente</label>
              <input
                type="text"
                value={newSellingPrice}
                onChange={(e) => setNewSellingPrice(e.target.value)}
                placeholder="À définir"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-300 border border-zinc-700 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
            >
              Enregistrer dans le catalogue
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111216] border border-zinc-800 rounded-lg">
          {brands.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setSelectedBrand(b)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedBrand === b
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {b}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Rechercher produit ou région..."
            aria-label="Rechercher dans le catalogue"
            className="w-full bg-[#111216] border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      {/* Regional availability note when brand selected */}
      {activeBrandRegions.length > 0 && (
        <div className="bg-[#111216] border border-zinc-800 rounded-xl px-4 py-3 text-xs text-zinc-300 flex items-start gap-2.5">
          <Globe className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-white">
              Disponibilité par région ({selectedBrand}) :{' '}
            </span>
            <span className="text-zinc-400">{activeBrandRegions.join(' · ')}</span>
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="bg-[#111216] border border-zinc-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-950/60">
                <th className="py-3 px-4 font-medium">Marque</th>
                <th className="py-3 px-4 font-medium">Produit</th>
                <th className="py-3 px-4 font-medium">Région</th>
                <th className="py-3 px-4 font-medium text-right">Achat fournisseur</th>
                <th className="py-3 px-4 font-medium text-right">PVU (USD)</th>
                <th className="py-3 px-4 font-medium text-right">PVU (DOP / HTG)</th>
                <th className="py-3 px-4 font-medium text-right">Marge</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {filteredItems.map((item) => {
                const { margin, marginPercent } = computeCatalogMargin(
                  item.supplierPurchasePrice,
                  item.sellingPrice
                );
                const pvu =
                  item.supplierPurchasePrice !== null
                    ? computePvuBreakdown(item.supplierPurchasePrice)
                    : null;
                return (
                  <tr key={item.id} className="hover:bg-zinc-900/50 transition-colors">
                    <td className="py-3 px-4 font-medium text-amber-400 whitespace-nowrap">
                      {item.brand}
                    </td>
                    <td className="py-3 px-4 text-zinc-100">
                      <div className="font-medium">{item.productName}</div>
                      {item.priceSourceNote && (
                        <div className="text-[11px] text-zinc-500">{item.priceSourceNote}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-400 whitespace-nowrap">
                      {item.region}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-zinc-300 tabular-nums whitespace-nowrap">
                      {formatSupplierPrice(item.supplierPurchasePrice, item.currency)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Prix de vente pour ${item.productName}`}
                        defaultValue={
                          item.sellingPrice !== null ? item.sellingPrice.toFixed(2) : ''
                        }
                        onBlur={(e) => {
                          const parsed = parseOptionalNumber(e.target.value);
                          if (parsed !== item.sellingPrice) {
                            void onUpdateItem({ ...item, sellingPrice: parsed });
                          }
                        }}
                        placeholder="À définir"
                        className="w-24 text-right bg-[#09090B] border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-500 tabular-nums"
                      />
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-zinc-300 tabular-nums whitespace-nowrap">
                      {pvu ? (
                        <div>
                          <span className="text-zinc-100">{pvu.dop} DOP</span>
                          <span className="text-zinc-500 mx-1">·</span>
                          <span className="text-amber-300">{pvu.htg} HTG</span>
                        </div>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {margin !== null ? (
                        <span className={margin >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {margin >= 0 ? '+' : ''}
                          {formatMoney(margin, item.currency, 2)}
                          {marginPercent !== null ? ` (${marginPercent}%)` : ''}
                        </span>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onUseProductInOrder(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-amber-400 border border-zinc-700 hover:border-amber-500/60 cursor-pointer"
                        >
                          Utiliser
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        {item.isCustom && (
                          <button
                            type="button"
                            onClick={() => void onDeleteItem(item.id)}
                            aria-label={`Supprimer ${item.productName}`}
                            className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredItems.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-zinc-500">
                    Aucun produit ne correspond à votre recherche.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
