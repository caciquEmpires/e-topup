export const payments = {
  paid: 'Payé · déclaré', pending: 'En attente', cancelled: 'Annulé',
  refunded: 'Remboursé', unknown: 'Inconnu',
};

export const deliveries = {
  pending: 'En attente', 'in-progress': 'En cours', delivered: 'Livrée', failed: 'Échec', unknown: 'Inconnue',
};

const formatDate = new Intl.DateTimeFormat('fr', { dateStyle: 'medium', timeZone: 'UTC' });
export const dateLabel = (date: string | null) =>
  date === null ? 'Date inconnue' : formatDate.format(new Date(date));
