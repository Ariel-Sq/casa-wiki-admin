'use server';

import { revalidatePath } from 'next/cache';
import {
  BACKEND_URL,
  REVALIDATE_SECRET,
  SITE_URL,
} from '@/utils/environments';
import { getAuthHeaders } from './server-auth';
import { frontendKeyHeaders } from '@/utils/frontend-key';

/**
 * Thin server-side client for /api/admin. Every call forwards the signed-in
 * user's backend JWT, and the backend re-checks the role from the database —
 * hiding the UI is never the security boundary.
 */

/**
 * Route segment / cache purge for *this* app plus the storefront.
 *
 * The panel and the shop are separate deployments, so `revalidatePath` only
 * clears the panel's own cache. The storefront exposes /api/revalidate for
 * exactly this: it drops the `catalog`/`hero` tags immediately instead of
 * waiting for the 60s ISR window.
 */
async function refreshStorefront(tag: 'catalog' | 'hero') {
  if (!REVALIDATE_SECRET) return;
  try {
    await fetch(
      `${SITE_URL}/api/revalidate?secret=${encodeURIComponent(REVALIDATE_SECRET)}&tag=${tag}`,
      { method: 'POST', cache: 'no-store' }
    );
  } catch (error) {
    // Never fail a save because the shop is unreachable; the 60s ISR window
    // still picks the change up.
    console.error('refreshStorefront failed', error);
  }
}

async function adminFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...frontendKeyHeaders(),
    ...(await getAuthHeaders()),
  };
  if (!(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${BACKEND_URL}/api/admin${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string>) },
    cache: 'no-store',
  });

  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    const message = Array.isArray(detail.message)
      ? detail.message.join(', ')
      : detail.message;
    throw new Error(message || `Error ${res.status}`);
  }
  return (await res.json()) as T;
}

export interface AdminMe {
  id: string;
  email: string;
  role: 'owner' | 'admin' | 'editor' | 'sales' | 'customer';
  isOwner: boolean;
}

export interface SalesStats {
  days: number;
  totals: { orders: number; revenue: number; average: number };
  byStatus: { status: string; count: number }[];
  daily: { day: string; orders: number; revenue: number }[];
  topProducts: { title: string; units: number; revenue: number }[];
}

export async function getStats(days = 30): Promise<SalesStats> {
  return adminFetch<SalesStats>(`/stats?days=${days}`);
}

export interface AdminProductRow {
  id: string;
  name: string;
  slug: string;
  is_active: boolean;
  is_featured: boolean;
  category: string | null;
  variations: number;
  minPrice: number;
  mainImage: string | null;
  /** Absolute (CDN) URL for the thumbnail, when there is one. */
  mainImageUrl: string | null;
}

export interface AdminImage {
  id: string;
  url: string;
  path: string;
  isMain: boolean;
  sortOrder: number;
  altText: string | null;
}

export interface AdminVariation {
  id: string;
  sku: string;
  name: string;
  price: string | number;
  is_active: boolean;
  sort_order: number;
  attributes: Record<string, string> | null;
  images: AdminImage[];
}

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
}

export interface AdminProduct {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  specifications: Record<string, string> | null;
  is_active: boolean;
  is_featured: boolean;
  categories: AdminCategory[];
  variations: AdminVariation[];
}

export interface AdminUserRow {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  createdAt: string;
}

export async function getAdminMe(): Promise<AdminMe> {
  return adminFetch<AdminMe>('/me');
}

export interface AdminProductPage {
  items: AdminProductRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listAdminProducts(
  q?: string,
  page = 1,
  pageSize?: number
): Promise<AdminProductPage> {
  const params = new URLSearchParams();
  if (q?.trim()) params.set('q', q.trim());
  if (page > 1) params.set('page', String(page));
  if (pageSize) params.set('pageSize', String(pageSize));
  const qs = params.toString();
  return adminFetch<AdminProductPage>(`/products${qs ? `?${qs}` : ''}`);
}

/**
 * Every product with its variations, used by the manual-order form picker.
 * The panel pages 100 at a time; the catalogue is far smaller, but looping
 * keeps the form correct if it ever grows.
 */
export async function listAllAdminProducts(): Promise<AdminProduct[]> {
  const first = await listAdminProducts(undefined, 1, 100);
  const products: AdminProduct[] = [];
  for (let page = 1; page <= first.totalPages; page += 1) {
    const chunk = page === 1 ? first : await listAdminProducts(undefined, page, 100);
    for (const row of chunk.items) {
      products.push(await getAdminProduct(row.id));
    }
  }
  return products;
}

export async function getAdminProduct(id: string): Promise<AdminProduct> {
  return adminFetch<AdminProduct>(`/products/${id}`);
}

export async function listAdminCategories(): Promise<AdminCategory[]> {
  return adminFetch<AdminCategory[]>('/categories');
}

export async function deleteCategory(
  id: string
): Promise<{ products: number }> {
  const result = await adminFetch<{ products: number }>(`/categories/${id}`, {
    method: 'DELETE',
  });
  revalidatePath('/');
  revalidatePath('/products/new');
  await refreshStorefront('catalog');
  return result;
}

export async function createCategory(
  name: string
): Promise<{ id: string; name: string; slug: string }> {
  const created = await adminFetch<{
    id: string;
    name: string;
    slug: string;
  }>('/categories', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  revalidatePath('/products/new');
  return created;
}

export async function createProduct(data: {
  name: string;
  description?: string;
  categoryIds: string[];
  is_active?: boolean;
  is_featured?: boolean;
}): Promise<{ id: string; slug: string }> {
  const created = await adminFetch<{ id: string; slug: string }>(
    '/products',
    { method: 'POST', body: JSON.stringify(data) }
  );
  revalidatePath('/');
  await refreshStorefront('catalog');
  return created;
}

export async function updateProduct(
  id: string,
  data: {
    name?: string;
    description?: string;
    specifications?: Record<string, string>;
    is_active?: boolean;
    is_featured?: boolean;
    categoryIds?: string[];
  }
): Promise<void> {
  await adminFetch(`/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  revalidatePath('/');
  revalidatePath(`/products/${id}`);
  await refreshStorefront('catalog');
}

export async function updateVariation(
  id: string,
  data: { name?: string; price?: number; is_active?: boolean }
): Promise<void> {
  await adminFetch(`/variations/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  revalidatePath('/');
  await refreshStorefront('catalog');
}

export async function createVariation(
  productId: string,
  data: { medida: string; price: number }
): Promise<AdminVariation> {
  const created = await adminFetch<AdminVariation>(
    `/products/${productId}/variations`,
    { method: 'POST', body: JSON.stringify(data) }
  );
  revalidatePath(`/products/${productId}`);
  await refreshStorefront('catalog');
  return created;
}

/**
 * Upload one photo for the whole product: the backend stores it once and
 * links it to every variant, so the shop shows the same gallery regardless of
 * the selected measurement.
 */
export async function uploadProductImage(
  productId: string,
  formData: FormData
): Promise<void> {
  await adminFetch(`/products/${productId}/images`, {
    method: 'POST',
    body: formData,
  });
  revalidatePath(`/products/${productId}`);
  await refreshStorefront('catalog');
}

export async function deleteVariation(variationId: string): Promise<void> {
  await adminFetch(`/variations/${variationId}`, { method: 'DELETE' });
  await refreshStorefront('catalog');
}

export async function uploadVariationImage(
  variationId: string,
  formData: FormData
): Promise<void> {
  await adminFetch(`/variations/${variationId}/images`, {
    method: 'POST',
    body: formData,
  });
  revalidatePath('/');
  await refreshStorefront('catalog');
}

export async function setMainImage(imageId: string, productId: string) {
  await adminFetch(`/images/${imageId}`, {
    method: 'PATCH',
    body: JSON.stringify({ isMain: true }),
  });
  revalidatePath(`/products/${productId}`);
  await refreshStorefront('catalog');
}

export async function deleteImage(imageId: string, productId: string) {
  await adminFetch(`/images/${imageId}`, { method: 'DELETE' });
  revalidatePath(`/products/${productId}`);
  await refreshStorefront('catalog');
}

export interface AdminOrderRow {
  id: string;
  status: string;
  totalAmount: string | number;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  customerDni: string | null;
  deliveryMethod: string | null;
  deliveryAddress: string | null;
  deliveryNumber: string | null;
  deliveryFloor: string | null;
  deliveryApartment: string | null;
  deliveryCity: string | null;
  deliveryState: string | null;
  deliveryPostalCode: string | null;
  deliveryNotes: string | null;
  depositAmount: string | number | null;
  balanceAmount: string | number | null;
  depositPaidAt: string | null;
  createdAt: string;
  items: number;
  titles: string | null;
  /** Signed public link to the printable receipt (no login needed). */
  receiptUrl: string;
  /** `store` for storefront checkouts, `manual` for panel-entered sales. */
  source: string;
}

export async function deleteProduct(id: string): Promise<void> {
  await adminFetch(`/products/${id}`, { method: 'DELETE' });
  revalidatePath('/');
  await refreshStorefront('catalog');
}

export async function listAdminOrders(status?: string): Promise<AdminOrderRow[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return adminFetch<AdminOrderRow[]>(`/orders${qs}`);
}

export async function updateOrderStatus(id: string, status: string) {
  await adminFetch(`/orders/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  revalidatePath('/orders');
}

export async function markDepositPaid(id: string) {
  await adminFetch(`/orders/${id}/deposit`, { method: 'PATCH' });
  revalidatePath('/orders');
}

export async function inviteAdminUser(
  email: string,
  role: string
): Promise<{ emailSent: boolean }> {
  const result = await adminFetch<{ emailSent: boolean }>('/users/invite', {
    method: 'POST',
    body: JSON.stringify({ email, role }),
  });
  revalidatePath('/users');
  return result;
}

export interface AdminHero {
  imageUrl: string | null;
  imagePath: string | null;
  showText: boolean;
  overlayOpacity: number;
  imagePosition: number;
  headline: string;
  subheadline: string;
  ctaLabel: string;
  ctaHref: string;
  updatedAt: string;
}

export async function getAdminHero(): Promise<AdminHero> {
  return adminFetch<AdminHero>('/hero');
}

export async function saveAdminHero(input: {
  headline: string;
  subheadline: string;
  ctaLabel: string;
  ctaHref: string;
  showText: boolean;
  overlayOpacity: number;
  imagePosition: number;
}): Promise<AdminHero> {
  const hero = await adminFetch<AdminHero>('/hero', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  await refreshHeroCaches();
  return hero;
}

export async function uploadHeroImage(formData: FormData): Promise<AdminHero> {
  const hero = await adminFetch<AdminHero>('/hero/image', {
    method: 'POST',
    body: formData,
  });
  await refreshHeroCaches();
  return hero;
}

export async function removeHeroImage(): Promise<AdminHero> {
  const hero = await adminFetch<AdminHero>('/hero/image', {
    method: 'DELETE',
  });
  await refreshHeroCaches();
  return hero;
}

/** Home page is ISR-cached with the `hero` tag: drop it after every save. */
async function refreshHeroCaches() {
  revalidatePath('/portada');
  await refreshStorefront('hero');
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'hidden';

export interface AdminReviewRow {
  id: string;
  rating: number;
  title: string;
  content: string;
  authorName: string | null;
  status: ReviewStatus;
  isVerifiedPurchase: boolean;
  createdAt: string;
  product: string;
  userEmail: string | null;
}

export async function listAdminReviews(
  status?: string
): Promise<AdminReviewRow[]> {
  const qs = status && status !== 'all' ? `?status=${status}` : '';
  return adminFetch<AdminReviewRow[]>(`/reviews${qs}`);
}

export async function setReviewStatus(
  id: string,
  status: ReviewStatus
): Promise<void> {
  await adminFetch(`/reviews/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  revalidatePath('/reviews');
  await refreshStorefront('catalog');
}

export async function deleteReview(id: string): Promise<void> {
  await adminFetch(`/reviews/${id}`, { method: 'DELETE' });
  revalidatePath('/reviews');
  await refreshStorefront('catalog');
}

/** One line of a manual order: catalogue variation or a free custom line. */
export interface ManualOrderItemInput {
  variationId?: string;
  title?: string;
  quantity: number;
  unitPrice?: number;
}

export interface CreateManualOrderInput {
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  customerDni?: string;
  items: ManualOrderItemInput[];
  deliveryMethod: 'delivery' | 'pickup';
  deliveryAddress?: string;
  deliveryNumber?: string;
  deliveryFloor?: string;
  deliveryApartment?: string;
  deliveryCity?: string;
  deliveryState?: string;
  deliveryPostalCode?: string;
  deliveryNotes?: string;
  depositAmount?: number;
  depositPaid: boolean;
  sendEmail?: boolean;
  internalNotes?: string;
}

export interface CreatedManualOrder {
  id: string;
  receiptUrl: string;
  totalAmount: number;
  depositAmount: number;
  balanceAmount: number;
  status: string;
}

export type CreateManualOrderResult =
  | { ok: true; order: CreatedManualOrder }
  | { ok: false; error: string };

/**
 * Panel-entered sale (WhatsApp/phone). Totals and deposit are server-side.
 * Validation errors are returned instead of thrown: production builds mask
 * thrown server-action errors behind a generic message, and the panel needs
 * to show what is actually wrong (e.g. an invalid email).
 */
export async function createManualOrder(
  input: CreateManualOrderInput
): Promise<CreateManualOrderResult> {
  try {
    const order = await adminFetch<CreatedManualOrder>('/orders', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    revalidatePath('/orders');
    return { ok: true, order };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : 'No se pudo crear el pedido',
    };
  }
}

export async function listAdminUsers(): Promise<AdminUserRow[]> {
  return adminFetch<AdminUserRow[]>('/users');
}

export async function updateUserRole(id: string, role: string): Promise<void> {
  await adminFetch(`/users/${id}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
  revalidatePath('/users');
}

export interface AuditRow {
  actorEmail: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

export async function listAudit(): Promise<AuditRow[]> {
  return adminFetch<AuditRow[]>('/audit?limit=100');
}
