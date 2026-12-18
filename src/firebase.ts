import { handleFirestoreError, isFirestoreQuotaError, OperationType } from './utils/firestoreErrors';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  getRedirectResult,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { ordersDemo } from './ordersDemo';
import {
  canUseRedirectAuth,
  createSingleFlightAuthRunner,
  detectGoogleAuthEnvironment,
  shouldFallbackToRedirectOnError,
  shouldPreferRedirectAuth,
} from './utils/googleAuth';
import { registerGoogleAuthHandlers } from './utils/googleAuthBridge';
import {
  recordFirestoreDelete,
  recordFirestoreError,
  recordFirestoreRead,
  recordFirestoreWrite,
  registerActiveFirestoreListener,
} from './utils/firestoreMetrics';
import type {
  CatalogItem,
  PaymentMethod,
  PaymentStatus,
  SavedOrder,
  WalletCard,
  WalletCardStatus,
} from './types/receipt';

const app = initializeApp(ordersDemo ? { projectId: 'demo-orders-lot1', apiKey: 'demo-orders-key' } : firebaseConfig);

function createPersistentFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = ordersDemo ? getFirestore(app) : createPersistentFirestore();
export const auth = getAuth(app);
if (ordersDemo) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
export function signInOrdersDemo() {
  if (!ordersDemo) throw new Error('Session synthétique indisponible');
  return signInWithEmailAndPassword(auth, 'orders-operator@example.test', 'synthetic-orders-only');
}
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export { handleFirestoreError, isFirestoreQuotaError, OperationType };

const GOOGLE_REDIRECT_CTX_KEY = 'etopup_google_redirect_ctx_v1';

function setRedirectContextMarker(ctx: 'signin' | 'reauth') {
  try {
    sessionStorage.setItem(GOOGLE_REDIRECT_CTX_KEY, ctx);
  } catch {
    // Ignore storage unavailable
  }
}

function consumeRedirectContextMarker(): 'signin' | 'reauth' | null {
  try {
    const val = sessionStorage.getItem(GOOGLE_REDIRECT_CTX_KEY);
    if (val) sessionStorage.removeItem(GOOGLE_REDIRECT_CTX_KEY);
    return val === 'reauth' || val === 'signin' ? val : null;
  } catch {
    return null;
  }
}

const googleAuthRunner = createSingleFlightAuthRunner<User>({
  getEnvironment: () => detectGoogleAuthEnvironment(),
  signInWithPopup: async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  },
  signInWithRedirect: async () => {
    setRedirectContextMarker('signin');
    await signInWithRedirect(auth, googleProvider);
  },
  consumeRedirectResult: async () => {
    if (ordersDemo) return { user: null };
    const cred = await getRedirectResult(auth);
    return { user: cred?.user ?? null };
  },
});

let redirectOutcomeWithCtxPromise: Promise<{
  user: User | null;
  error: unknown | null;
  context: 'signin' | 'reauth' | null;
}> | null = null;

function consumeGoogleRedirectOutcomeInternal() {
  if (!redirectOutcomeWithCtxPromise) {
    redirectOutcomeWithCtxPromise = googleAuthRunner
      .consumeRedirectOutcome()
      .then((res) => ({
        ...res,
        context: consumeRedirectContextMarker(),
      }));
  }
  return redirectOutcomeWithCtxPromise;
}

let inFlightReauth: Promise<void> | null = null;

async function reauthenticateWithGoogleInternal(
  user: User,
  options?: { preferRedirect?: boolean }
): Promise<void> {
  if (inFlightReauth) {
    return inFlightReauth;
  }

  const env = detectGoogleAuthEnvironment();
  const allowRedirect = canUseRedirectAuth(env);
  const useRedirectNow =
    allowRedirect && (Boolean(options?.preferRedirect) || shouldPreferRedirectAuth(env));

  const run = (async () => {
    if (useRedirectNow) {
      setRedirectContextMarker('reauth');
      await reauthenticateWithRedirect(user, googleProvider);
      return;
    }

    try {
      await reauthenticateWithPopup(user, googleProvider);
    } catch (err) {
      if (shouldFallbackToRedirectOnError(err, allowRedirect)) {
        setRedirectContextMarker('reauth');
        await reauthenticateWithRedirect(user, googleProvider);
        return;
      }
      throw err;
    }
  })();

  const tracked = run.finally(() => {
    if (inFlightReauth === tracked) {
      inFlightReauth = null;
    }
  });
  inFlightReauth = tracked;
  return tracked;
}

registerGoogleAuthHandlers({
  signInWithGoogle: (options) => googleAuthRunner.signIn(options),
  signInWithGoogleRedirect: () =>
    googleAuthRunner.signIn({ preferRedirect: true }).then(() => undefined),
  consumeGoogleRedirectOutcome: () => consumeGoogleRedirectOutcomeInternal(),
  reauthenticateWithGoogle: (targetUser, options) =>
    reauthenticateWithGoogleInternal(targetUser as User, options),
  canUseGoogleRedirect: () => canUseRedirectAuth(detectGoogleAuthEnvironment()),
});

if (!ordersDemo && typeof window !== 'undefined') {
  void consumeGoogleRedirectOutcomeInternal();
}

// Startup testConnection() removed in Étape 1 to avoid forced server read on every page load.

export async function signInWithGooglePopup(): Promise<User | null> {
  return googleAuthRunner.signIn();
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `doc-${Date.now()}`;
}

function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const sessionKey = `etopup_user_ensured_${user.uid}`;
  try {
    if (sessionStorage.getItem(sessionKey) === '1') {
      return;
    }
  } catch {
    // Ignore sessionStorage unavailable
  }

  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    recordFirestoreRead('users', 1, 'ensureUserProfile');
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: clampStr(user.email || 'merchant@e-topup.local', 254),
        displayName: clampStr(user.displayName || user.email || 'Marchand E-TOPUP', 120),
        shopPhone: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite('users', 1, 'ensureUserProfile');
    }
    try {
      sessionStorage.setItem(sessionKey, '1');
    } catch {
      // Ignore storage errors
    }
  } catch (error) {
    recordFirestoreError('users', isFirestoreQuotaError(error), 'ensureUserProfile');
    if (isFirestoreQuotaError(error)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCatalogItems(
  userId: string,
  onData: (items: CatalogItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/catalogItems`;
  const q = query(
    collection(db, 'users', userId, 'catalogItems'),
    where('ownerId', '==', userId),
    limit(300)
  );
  const release = registerActiveFirestoreListener('subscribeCatalogItems');
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      if (!snapshot.metadata.fromCache) {
        recordFirestoreRead('catalogItems', snapshot.docChanges().length || snapshot.size, 'subscribeCatalogItems');
      }
      const items: CatalogItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          brand: String(data.brand ?? ''),
          productName: String(data.productName ?? ''),
          faceValue: typeof data.faceValue === 'number' ? data.faceValue : null,
          currency: String(data.currency ?? 'USD'),
          region: String(data.region ?? 'US (Estados Unidos)'),
          supplierPurchasePrice:
            typeof data.supplierPurchasePrice === 'number' ? data.supplierPurchasePrice : null,
          sellingPrice: typeof data.sellingPrice === 'number' ? data.sellingPrice : null,
          isCustom: Boolean(data.isCustom),
        };
      });
      onData(items);
    },
    (error) => {
      recordFirestoreError('catalogItems', isFirestoreQuotaError(error), 'subscribeCatalogItems');
      if (isFirestoreQuotaError(error)) {
        onError(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
  return () => {
    unsub();
    release();
  };
}

export async function upsertCatalogItemInFirestore(
  userId: string,
  item: CatalogItem
): Promise<void> {
  const itemId = sanitizeDocId(item.id);
  const path = `users/${userId}/catalogItems/${itemId}`;
  const ref = doc(db, 'users', userId, 'catalogItems', itemId);

  try {
    const existingSnap = await getDoc(ref);
    recordFirestoreRead('catalogItems', 1, 'upsertCatalogItem');
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        brand: clampStr(item.brand, 80) || 'Autre',
        productName: clampStr(item.productName, 140) || 'Produit',
        faceValue: item.faceValue,
        currency: clampStr(item.currency, 12) || 'USD',
        region: clampStr(item.region, 80) || 'US',
        supplierPurchasePrice: item.supplierPurchasePrice,
        sellingPrice: item.sellingPrice,
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite('catalogItems', 1, 'upsertCatalogItem');
    } else {
      await setDoc(ref, {
        ownerId: userId,
        brand: clampStr(item.brand, 80) || 'Autre',
        productName: clampStr(item.productName, 140) || 'Produit',
        faceValue: item.faceValue,
        currency: clampStr(item.currency, 12) || 'USD',
        region: clampStr(item.region, 80) || 'US',
        supplierPurchasePrice: item.supplierPurchasePrice,
        sellingPrice: item.sellingPrice,
        isCustom: item.isCustom,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite('catalogItems', 1, 'upsertCatalogItem');
    }
  } catch (error) {
    recordFirestoreError('catalogItems', isFirestoreQuotaError(error), 'upsertCatalogItem');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCatalogItemInFirestore(
  userId: string,
  itemId: string
): Promise<void> {
  const safeId = sanitizeDocId(itemId);
  const path = `users/${userId}/catalogItems/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'catalogItems', safeId));
    recordFirestoreDelete('catalogItems', 1, 'deleteCatalogItem');
  } catch (error) {
    recordFirestoreError('catalogItems', isFirestoreQuotaError(error), 'deleteCatalogItem');
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export function subscribeOrders(
  userId: string,
  onData: (orders: SavedOrder[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/orders`;
  const q = query(
    collection(db, 'users', userId, 'orders'),
    where('ownerId', '==', userId),
    limit(200)
  );
  const release = registerActiveFirestoreListener('subscribeOrders');
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      if (!snapshot.metadata.fromCache) {
        recordFirestoreRead('orders', snapshot.docChanges().length || snapshot.size, 'subscribeOrders');
      }
      const orders: SavedOrder[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          receiptNumber: String(data.receiptNumber ?? ''),
          customerName: String(data.customerName ?? ''),
          customerWhatsapp: String(data.customerWhatsapp ?? ''),
          customerEmail: String(data.customerEmail ?? ''),
          customerOrderId: String(data.customerOrderId ?? ''),
          brand: String(data.brand ?? ''),
          productName: String(data.productName ?? ''),
          faceValue: typeof data.faceValue === 'number' ? data.faceValue : null,
          currency: String(data.currency ?? 'USD'),
          region: String(data.region ?? ''),
          quantity: typeof data.quantity === 'number' ? data.quantity : 1,
          giftCardCode: String(data.giftCardCode ?? ''),
          supplierPurchasePrice:
            typeof data.supplierPurchasePrice === 'number' ? data.supplierPurchasePrice : null,
          unitSellingPrice: Number(data.unitSellingPrice ?? 0),
          extraFees: Number(data.extraFees ?? 0),
          totalAmount: Number(data.totalAmount ?? 0),
          saleCurrency: String(data.saleCurrency ?? 'USD'),
          paymentMethod: (data.paymentMethod as PaymentMethod) || 'MonCash',
          paymentStatus: (data.paymentStatus as PaymentStatus) || 'EN ATTENTE',
          paymentReference: String(data.paymentReference ?? ''),
          note: String(data.note ?? ''),
          supplierOrderRef: String(data.supplierOrderRef ?? ''),
          supplierOrderDate: String(data.supplierOrderDate ?? ''),
          showSupplierRef: Boolean(data.showSupplierRef),
          showRegionNotice: data.showRegionNotice !== false,
          showWhatsappContact: data.showWhatsappContact !== false,
          showUnitBreakdown: data.showUnitBreakdown !== false,
          showGiftCardCode: data.showGiftCardCode !== false,
          customFooterNote: String(data.customFooterNote ?? ''),
          createdAtIso: timestampToIso(data.createdAt),
          updatedAtIso: timestampToIso(data.updatedAt),
        };
      });
      orders.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(orders);
    },
    (error) => {
      recordFirestoreError('orders', isFirestoreQuotaError(error), 'subscribeOrders');
      if (isFirestoreQuotaError(error)) {
        onError(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
  return () => {
    unsub();
    release();
  };
}

export async function saveOrderToFirestore(
  userId: string,
  order: SavedOrder,
  existingOrder?: SavedOrder | null
): Promise<void> {
  const orderId = sanitizeDocId(order.id);
  const path = `users/${userId}/orders/${orderId}`;
  const ref = doc(db, 'users', userId, 'orders', orderId);

  const safeReceiptNumber = clampStr(order.receiptNumber, 64) || `ETP-${Date.now().toString().slice(-6)}`;
  const safeCustomerName = clampStr(order.customerName, 120) || 'Client E-TOPUP';
  const safeBrand = clampStr(order.brand, 80) || 'E-TOPUP';
  const safeProductName = clampStr(order.productName, 140) || 'Produit numérique';
  const safeCurrency = clampStr(order.currency, 12) || 'USD';
  const safeRegion = clampStr(order.region, 80) || 'Global';
  const safeSaleCurrency = clampStr(order.saleCurrency, 12) || 'USD';

  try {
    if (existingOrder) {
      if (
        existingOrder.paymentStatus === 'ANNULÉ' ||
        existingOrder.paymentStatus === 'REMBOURSÉ'
      ) {
        await updateDoc(ref, {
          note: clampStr(order.note, 500),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          paymentStatus: order.paymentStatus,
          paymentMethod: order.paymentMethod,
          paymentReference: clampStr(order.paymentReference, 120),
          note: clampStr(order.note, 500),
          customerName: safeCustomerName,
          customerWhatsapp: clampStr(order.customerWhatsapp, 40),
          customerEmail: clampStr(order.customerEmail, 254),
          customerOrderId: clampStr(order.customerOrderId, 80),
          giftCardCode: clampStr(order.giftCardCode, 140),
          showSupplierRef: Boolean(order.showSupplierRef),
          showRegionNotice: Boolean(order.showRegionNotice),
          showWhatsappContact: Boolean(order.showWhatsappContact),
          showUnitBreakdown: Boolean(order.showUnitBreakdown),
          showGiftCardCode: Boolean(order.showGiftCardCode),
          customFooterNote: clampStr(order.customFooterNote, 240),
          updatedAt: serverTimestamp(),
        });
      }
      recordFirestoreWrite('orders', 1, 'saveOrderToFirestore');
      return;
    }

    await setDoc(ref, {
      ownerId: userId,
      receiptNumber: safeReceiptNumber,
      customerName: safeCustomerName,
      customerWhatsapp: clampStr(order.customerWhatsapp, 40),
      customerEmail: clampStr(order.customerEmail, 254),
      customerOrderId: clampStr(order.customerOrderId, 80),
      brand: safeBrand,
      productName: safeProductName,
      faceValue:
        typeof order.faceValue === 'number' && Number.isFinite(order.faceValue) && order.faceValue >= 0
          ? order.faceValue
          : null,
      currency: safeCurrency,
      region: safeRegion,
      quantity: Math.max(1, Math.min(1000, Math.round(order.quantity || 1))),
      giftCardCode: clampStr(order.giftCardCode, 140),
      supplierPurchasePrice:
        typeof order.supplierPurchasePrice === 'number' &&
        Number.isFinite(order.supplierPurchasePrice) &&
        order.supplierPurchasePrice >= 0
          ? order.supplierPurchasePrice
          : null,
      unitSellingPrice: Math.max(0, Number.isFinite(order.unitSellingPrice) ? order.unitSellingPrice : 0),
      extraFees: Math.max(0, Number.isFinite(order.extraFees) ? order.extraFees : 0),
      totalAmount: Math.max(0, Number.isFinite(order.totalAmount) ? order.totalAmount : 0),
      saleCurrency: safeSaleCurrency,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      paymentReference: clampStr(order.paymentReference, 120),
      note: clampStr(order.note, 500),
      supplierOrderRef: clampStr(order.supplierOrderRef, 120),
      supplierOrderDate: clampStr(order.supplierOrderDate, 64),
      showSupplierRef: Boolean(order.showSupplierRef),
      showRegionNotice: Boolean(order.showRegionNotice),
      showWhatsappContact: Boolean(order.showWhatsappContact),
      showUnitBreakdown: Boolean(order.showUnitBreakdown),
      showGiftCardCode: Boolean(order.showGiftCardCode),
      customFooterNote: clampStr(order.customFooterNote, 240),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite('orders', 1, 'saveOrderToFirestore');
  } catch (error) {
    recordFirestoreError('orders', isFirestoreQuotaError(error), 'saveOrderToFirestore');
    handleFirestoreError(error, existingOrder ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateOrderStatusInFirestore(
  userId: string,
  orderId: string,
  paymentStatus: PaymentStatus
): Promise<void> {
  const safeId = sanitizeDocId(orderId);
  const path = `users/${userId}/orders/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'orders', safeId), {
      paymentStatus,
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite('orders', 1, 'updateOrderStatus');
  } catch (error) {
    recordFirestoreError('orders', isFirestoreQuotaError(error), 'updateOrderStatus');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrderFromFirestore(userId: string, orderId: string): Promise<void> {
  const safeId = sanitizeDocId(orderId);
  const path = `users/${userId}/orders/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'orders', safeId));
    recordFirestoreDelete('orders', 1, 'deleteOrder');
  } catch (error) {
    recordFirestoreError('orders', isFirestoreQuotaError(error), 'deleteOrder');
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeWalletCards(
  userId: string,
  onData: (cards: WalletCard[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/walletCards`;
  const q = query(
    collection(db, 'users', userId, 'walletCards'),
    where('ownerId', '==', userId),
    limit(150)
  );
  const release = registerActiveFirestoreListener('subscribeWalletCards');
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      if (!snapshot.metadata.fromCache) {
        recordFirestoreRead('walletCards', snapshot.docChanges().length || snapshot.size, 'subscribeWalletCards');
      }
      const cards: WalletCard[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          receiptNumber: String(data.receiptNumber ?? ''),
          brand: String(data.brand ?? ''),
          productName: String(data.productName ?? ''),
          faceValue: typeof data.faceValue === 'number' ? data.faceValue : null,
          currency: String(data.currency ?? 'USD'),
          region: String(data.region ?? ''),
          giftCardCode: String(data.giftCardCode ?? ''),
          status: (data.status as WalletCardStatus) === 'UTILISÉ' ? 'UTILISÉ' : 'ACTIF',
          notes: String(data.notes ?? ''),
          createdAtIso: timestampToIso(data.createdAt),
          updatedAtIso: timestampToIso(data.updatedAt),
        };
      });
      cards.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(cards);
    },
    (error) => {
      recordFirestoreError('walletCards', isFirestoreQuotaError(error), 'subscribeWalletCards');
      if (isFirestoreQuotaError(error)) {
        onError(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
  return () => {
    unsub();
    release();
  };
}

export async function addWalletCardInFirestore(
  userId: string,
  card: WalletCard
): Promise<void> {
  const cardId = sanitizeDocId(card.id);
  const path = `users/${userId}/walletCards/${cardId}`;
  const ref = doc(db, 'users', userId, 'walletCards', cardId);

  try {
    await setDoc(ref, {
      ownerId: userId,
      receiptNumber: clampStr(card.receiptNumber, 64) || 'ETP-WALLET',
      brand: clampStr(card.brand, 80) || 'Carte cadeau',
      productName: clampStr(card.productName, 140) || 'Produit',
      faceValue: card.faceValue,
      currency: clampStr(card.currency, 12) || 'USD',
      region: clampStr(card.region, 80) || 'US',
      giftCardCode: clampStr(card.giftCardCode, 140),
      status: card.status,
      notes: clampStr(card.notes, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite('walletCards', 1, 'addWalletCard');
  } catch (error) {
    recordFirestoreError('walletCards', isFirestoreQuotaError(error), 'addWalletCard');
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWalletCardStatusInFirestore(
  userId: string,
  cardId: string,
  status: WalletCardStatus
): Promise<void> {
  const safeId = sanitizeDocId(cardId);
  const path = `users/${userId}/walletCards/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'walletCards', safeId), {
      status,
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite('walletCards', 1, 'updateWalletCardStatus');
  } catch (error) {
    recordFirestoreError('walletCards', isFirestoreQuotaError(error), 'updateWalletCardStatus');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWalletCardFromFirestore(
  userId: string,
  cardId: string
): Promise<void> {
  const safeId = sanitizeDocId(cardId);
  const path = `users/${userId}/walletCards/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'walletCards', safeId));
    recordFirestoreDelete('walletCards', 1, 'deleteWalletCard');
  } catch (error) {
    recordFirestoreError('walletCards', isFirestoreQuotaError(error), 'deleteWalletCard');
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
