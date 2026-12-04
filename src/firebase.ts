import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  CatalogItem,
  PaymentMethod,
  PaymentStatus,
  SavedOrder,
  WalletCard,
  WalletCardStatus,
} from './types/receipt';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export async function signInWithGooglePopup(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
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
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: clampStr(user.email || 'merchant@e-topup.local', 254),
        displayName: clampStr(user.displayName || user.email || 'Marchand E-TOPUP', 120),
        shopPhone: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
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
    where('ownerId', '==', userId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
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
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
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
    }
  } catch (error) {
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
  } catch (error) {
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
    where('ownerId', '==', userId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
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
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveOrderToFirestore(userId: string, order: SavedOrder): Promise<void> {
  const orderId = sanitizeDocId(order.id);
  const path = `users/${userId}/orders/${orderId}`;
  const ref = doc(db, 'users', userId, 'orders', orderId);

  try {
    await setDoc(ref, {
      ownerId: userId,
      receiptNumber: clampStr(order.receiptNumber, 64),
      customerName: clampStr(order.customerName, 120),
      customerWhatsapp: clampStr(order.customerWhatsapp, 40),
      customerEmail: clampStr(order.customerEmail, 254),
      customerOrderId: clampStr(order.customerOrderId, 80),
      brand: clampStr(order.brand, 80),
      productName: clampStr(order.productName, 140),
      faceValue: order.faceValue,
      currency: clampStr(order.currency, 12),
      region: clampStr(order.region, 80),
      quantity: Math.max(1, Math.min(1000, Math.round(order.quantity))),
      giftCardCode: clampStr(order.giftCardCode, 140),
      supplierPurchasePrice: order.supplierPurchasePrice,
      unitSellingPrice: Math.max(0, order.unitSellingPrice),
      extraFees: Math.max(0, order.extraFees),
      totalAmount: Math.max(0, order.totalAmount),
      saleCurrency: clampStr(order.saleCurrency, 12) || 'USD',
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
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrderFromFirestore(userId: string, orderId: string): Promise<void> {
  const safeId = sanitizeDocId(orderId);
  const path = `users/${userId}/orders/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'orders', safeId));
  } catch (error) {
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
    where('ownerId', '==', userId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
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
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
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
  } catch (error) {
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
  } catch (error) {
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
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
