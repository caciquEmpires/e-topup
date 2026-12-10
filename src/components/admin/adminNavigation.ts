export type LegacyAdminView = 'order' | 'catalog' | 'history' | 'ewallet' | 'storefront';

interface AdminDestination {
  view: LegacyAdminView;
  label: string;
  description: string;
}

export const adminGroups: { label: string; destinations: AdminDestination[] }[] = [
  {
    label: 'Commandes',
    destinations: [
      { view: 'order', label: 'Nouvelle commande', description: 'Saisir une commande, scanner un reçu ou préparer un justificatif.' },
      { view: 'history', label: 'Historique', description: 'Consulter et suivre les commandes manuelles.' },
    ],
  },
  {
    label: 'Boutique',
    destinations: [
      { view: 'catalog', label: 'Catalogue', description: 'Gérer le catalogue marchand.' },
      { view: 'storefront', label: 'Boutique et clients', description: 'Ouvrir les opérations de la boutique et les dossiers clients.' },
    ],
  },
  {
    label: 'Cartes cadeaux',
    destinations: [
      { view: 'ewallet', label: 'E-Wallet', description: 'Consulter et gérer le stock de cartes cadeaux.' },
    ],
  },
];

export function legacyAdminHref(view: LegacyAdminView): string {
  return `/?admin=1&admin_view=${view}`;
}

export function readLegacyAdminView(search: string): LegacyAdminView {
  const params = new URLSearchParams(search);
  if (params.get('admin') !== '1') return 'order';
  const view = params.get('admin_view');
  return adminGroups.flatMap(({ destinations }) => destinations)
    .find((destination) => destination.view === view)?.view ?? 'order';
}
