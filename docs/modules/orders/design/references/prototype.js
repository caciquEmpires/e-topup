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
  put('detail-mode', row.date + ' · ' + row.traitement);
  put('detail-amount', row.amount + ' · ' + row.method);
  const hasReceipt = row.ref === 'DEMO-ALPHA';
  put('detail-receipt', hasReceipt ? 'Reçu disponible · version de démonstration' : 'Reçu indisponible pour cette commande fictive');
  byId('detail-documents').hidden = !hasReceipt;
  byId('simulate-cost').checked = false;
  byId('simulate-cost').onchange = (event) => {
    put('detail-cost', event.target.checked ? row.cost + ' de coût · ' + row.margin + ' de marge (fictifs)' : 'Masqués · permission financière requise');
  };
  put('detail-cost', 'Masqués · permission financière requise');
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
  if (active.id === 'liste') {
    byId('filtres').reset();
    if (ref === 'automatiques') byId('traitement').value = 'Automatique';
    if (ref === 'attente') byId('livraison').value = 'En attente';
    filterOrders();
  }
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


const filters = ['origine', 'marche', 'fournisseur', 'periode', 'paiement', 'livraison', 'traitement'];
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
route(false);
window.addEventListener('hashchange', () => route(true));

byId('entry').onchange = () => { byId('ocr-fields').hidden = byId('entry').selectedIndex === 0; };
byId('ocr').onclick = () => {
  byId('product').value = 'Recharge jeu';
  byId('market').value = 'Haïti';
  byId('region').value = 'Caraïbes';
  byId('order-price').value = '12,00';
  byId('currency').value = 'USD';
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
  const scenario = byId('scenario').selectedIndex;
  put('policy-result', scenario === 3 ? comparePolicy() : outcomes[scenario]);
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

filterRecords('activity-filter', '.activity', 'kind');

const switches = ['engine-switch', 'scope-switch'];
switches.forEach((id) => {
  byId(id).onchange = () => put('activation-summary', switches.every((key) => byId(key).checked)
    ? 'Activation simulée · limites à vérifier' : 'Revue manuelle');
});
function comparePolicy() {
  const parse = (id) => {
    const raw = value(id).trim().replace(',', '.');
    return /^\d{1,9}(?:\.\d{1,2})?$/.test(raw) ? Math.round(Number(raw) * 100) : null;
  };
  const ceiling = parse('test-limit-0');
  const amount = parse('scenario-amount');
  const parent = parse('scenario-parent');
  if (!switches.every((id) => byId(id).checked) || ceiling === null || amount === null || byId('policy-currency').selectedIndex === 0) {
    return 'Revue manuelle · activer le scénario et renseigner montant, plafond fictif et devise.';
  }
  if (value('scenario-parent').trim() && parent === null) return 'Revue manuelle · corriger le plafond hérité fictif.';
  if (amount > Math.min(ceiling, parent ?? ceiling)) return 'Bloquée dans la simulation · le plafond le plus restrictif serait dépassé.';
  return 'Montant sous le plafond de test · les autres contrôles restent requis.';
}

const permissionRows = all('.permission-line');
const scopeIds = ['allowed-market', 'allowed-supplier', 'allowed-module'];
const checkedScopeIds = ['check-market', 'check-supplier', 'check-module'];
const roleDrafts = new Map();
let selectedRole = value('role-choice');
function restoreDraft(draft) {
  const controls = [...scopeIds.map(byId), byId('role-name'), ...all('.permission-line select')];
  controls.forEach((control, index) => {
    if (draft) control.value = draft[index];
    else if (control.tagName === 'SELECT') control.selectedIndex = 0;
    else control.value = '';
  });
}
byId('role-choice').onchange = () => {
  roleDrafts.set(selectedRole, [...scopeIds.map(byId), byId('role-name'), ...all('.permission-line select')].map(control => control.value));
  selectedRole = value('role-choice');
  restoreDraft(roleDrafts.get(selectedRole));
  put('role-result', 'Sélectionnez une action et simulez ce rôle.');
};
byId('role').onreset = (event) => {
  event.preventDefault();
  roleDrafts.delete(selectedRole);
  restoreDraft();
  checkedScopeIds.concat('check-key').forEach((id) => { byId(id).selectedIndex = 0; });
  put('role-result', 'Matrice du rôle réinitialisée. Aucun droit accordé.');
};
byId('role').onsubmit = (event) => {
  event.preventDefault();
  const row = permissionRows.find((item) => item.dataset.key === value('check-key'));
  const choices = [...row.querySelectorAll('select')].map((control) => control.value);
  const inScope = scopeIds.every((id, index) => value(id) === 'Tous' || value(id) === value(checkedScopeIds[index]));
  let message = 'Refus par défaut · aucun accord pour cette action.';
  if (!inScope) message = 'Refus · marché, fournisseur ou module hors périmètre.';
  else if (choices.includes('Refuser')) message = 'Refus · la restriction explicite prévaut.';
  else if (choices.includes('Autoriser')) message = 'Accord simulé · les garde-fous serveur restent obligatoires.';
  put('role-result', (selectedRole === 'Personnalisé' && value('role-name') ? value('role-name') : selectedRole) + ' · ' + message);
};
