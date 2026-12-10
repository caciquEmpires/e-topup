'use strict';

const byId = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const value = (id) => byId(id).value;
const put = (id, text) => { byId(id).textContent = text; };
const orders = all('.order');
const screens = all('.screen');
const desktop = matchMedia('(min-width: 901px)');
const preferred = matchMedia('(prefers-color-scheme: dark)');
const themeParam = new URLSearchParams(location.search).get('theme');

function theme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  byId('theme').setAttribute('aria-pressed', String(dark));
}
theme(themeParam ? themeParam === 'dark' : preferred.matches);
byId('theme').onclick = () => theme(document.documentElement.dataset.theme !== 'dark');

function menu(open) {
  byId('sidebar').dataset.open = String(open);
  byId('layout').dataset.collapsed = String(!open);
  byId('menu').setAttribute('aria-expanded', String(open));
}
menu(desktop.matches);
desktop.onchange = (event) => menu(event.matches);
byId('menu').onclick = () => menu(byId('menu').getAttribute('aria-expanded') !== 'true');
byId('sidebar').addEventListener('click', (event) => {
  if (!desktop.matches && event.target.closest('a')) menu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !byId('dialog').open && !desktop.matches && byId('sidebar').dataset.open === 'true') {
    menu(false);
    byId('menu').focus();
  }
});

function detail(ref) {
  const {dataset: row} = orders.find((order) => order.dataset.ref === 'DEMO-' + ref) ?? orders[1];
  put('detail-ref', row.ref);
  put('detail-payment', row.paiement);
  put('detail-delivery', row.livraison);
  byId('detail-payment').className = 'badge ' + (row.paiement === 'Confirmé' ? 'ok' : 'warn');
  byId('detail-delivery').className = 'badge ' + ({Livrée: 'ok', Incertaine: 'danger'}[row.livraison] ?? 'warn');
  put('detail-product', row.product);
  put('detail-origin', row.origine + ' · ' + row.marche);
  put('detail-supplier', row.fournisseur);
  put('detail-proof', row.paiement === 'Confirmé' ? 'Confirmée dans ce scénario' : 'Non confirmée');
  const steps = ['Commande créée', 'Paiement · ' + row.paiement, 'Livraison · ' + row.livraison];
  byId('detail-history').replaceChildren(...steps.map((step) => {
    const item = document.createElement('li');
    item.textContent = step;
    return item;
  }));
}

function route(focus) {
  if (location.hash === '#main') return;
  const [requested, ref] = location.hash.slice(1).split('/');
  const active = screens.find((screen) => screen.id === requested) ?? screens[0];
  if (active.id === 'fiche') detail(ref);
  screens.forEach((screen) => { screen.hidden = screen !== active; });
  all('.subnav a').forEach((link) => {
    if (link.hash === '#' + (active.id === 'fiche' ? 'liste' : active.id)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const heading = active.querySelector('h1');
  document.title = heading.textContent + ' · E-TOPUP';
  if (focus) {
    window.scrollTo(0, 0);
    heading.focus({preventScroll: true});
  }
}
route(false);
window.addEventListener('hashchange', () => route(true));

const filters = ['origine', 'marche', 'fournisseur', 'periode', 'paiement', 'livraison'];
function filterOrders() {
  const query = value('search').trim().toUpperCase();
  orders.forEach((order) => {
    order.hidden = !order.dataset.ref.includes(query) ||
      !filters.every((filter) => byId(filter).selectedIndex === 0 || order.dataset[filter] === value(filter));
  });
  const count = orders.filter((order) => !order.hidden).length;
  put('count', count + (count > 1 ? ' exemples' : ' exemple'));
  byId('empty').hidden = count > 0;
}
byId('filtres').addEventListener('input', filterOrders);
byId('filtres').addEventListener('reset', () => setTimeout(filterOrders));
filterOrders();

byId('entry').onchange = () => { byId('ocr-fields').hidden = byId('entry').selectedIndex === 0; };
byId('ocr').onclick = () => {
  byId('product').value = 'Recharge jeu';
  byId('market').value = 'Haïti';
  byId('recipient').value = 'JOUEUR-DEMO';
  byId('recipient').focus();
};
byId('policy').onchange = () => {
  const lineage = ['Paramètres globaux à confirmer', 'Global → Marché', 'Global → Marché → Fournisseur', 'Global → Marché → Fournisseur → Produit'];
  put('inherit', lineage[byId('policy').selectedIndex]);
};
byId('simulate-policy').onsubmit = (event) => {
  event.preventDefault();
  const outcomes = ['En attente · confirmation serveur requise.', 'Revue manuelle · politique obligatoire absente.', 'Rapprochement · aucun nouvel envoi.'];
  put('policy-result', outcomes[byId('scenario').selectedIndex]);
};
function filterRecords(id, selector, field) {
  byId(id).onchange = () => all(selector).forEach((item) => {
    item.hidden = byId(id).selectedIndex !== 0 && item.dataset[field] !== value(id);
  });
}
filterRecords('severity', '.incident', 'level');
filterRecords('doc-type', '.document', 'type');

function preview(title, message) {
  put('dialog-title', title);
  put('dialog-content', message);
  byId('dialog').showModal();
}
all('[data-dialog]').forEach((button) => {
  button.onclick = () => preview(button.dataset.dialog, button.dataset.message);
});
all('[data-preview]').forEach((form) => {
  form.onsubmit = (event) => {
    event.preventDefault();
    preview('Aperçu de démonstration', form.dataset.preview);
  };
});
byId('notify').onsubmit = (event) => {
  event.preventDefault();
  preview('Aperçu · aucun envoi', [value('event'), value('channel'), value('language')].join(' · ') +
    '. Le texte du modèle reste à confirmer pour cette configuration.');
};
function monitorScope() {
  const market = byId('monitor-market').selectedIndex ? value('monitor-market') : 'Tous les marchés';
  put('monitor-scope', value('monitor-period') + ' · ' + market);
}
byId('monitor-period').onchange = monitorScope;
byId('monitor-market').onchange = monitorScope;
byId('role').onsubmit = (event) => {
  event.preventDefault();
  if (byId('role-scope').selectedIndex) {
    put('role-result', 'Refus · l’utilisateur est hors du périmètre.');
    return;
  }
  const read = byId('grant-read').checked ? 'Lecture simulée' : 'Lecture refusée';
  const refund = byId('grant-refund').checked ? 'approbation conditionnée aux contrôles renforcés' : 'approbation refusée';
  put('role-result', value('role-choice') + ' · ' + read + ' · ' + refund + '.');
};
