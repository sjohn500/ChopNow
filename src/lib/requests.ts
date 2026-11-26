import type { CustomFoodRequest } from '../types/delivery';
import { apiRequest, getAuthToken } from './api';

export async function fetchCustomRequests(): Promise<CustomFoodRequest[]> {
  if (!getAuthToken()) return [];
  const res = await apiRequest<{ requests: CustomFoodRequest[] }>('/api/requests');
  return res.requests ?? [];
}

export async function createCustomRequest(input: {
  sellerId: string;
  dishTitle?: string;
  description?: string;
  photo?: string;
  budgetNaira?: number | null;
  deliveryAddress?: string;
}): Promise<CustomFoodRequest> {
  const res = await apiRequest<{ request: CustomFoodRequest }>('/api/requests', {
    method: 'POST',
    body: JSON.stringify({
      seller_id: input.sellerId,
      ...(input.dishTitle?.trim()
        ? { dish_title: input.dishTitle.trim() }
        : {}),
      ...(input.description?.trim()
        ? { description: input.description.trim() }
        : {}),
      ...(input.photo ? { photo: input.photo } : {}),
      ...(input.budgetNaira !== undefined && input.budgetNaira !== null
        ? { budget_naira: input.budgetNaira }
        : {}),
      ...(input.deliveryAddress !== undefined
        ? { delivery_address: input.deliveryAddress.trim() }
        : {}),
    }),
  });
  return res.request;
}

export async function updateCustomRequest(
  requestId: string,
  input: { status?: 'accepted' | 'declined'; sellerNote?: string }
): Promise<CustomFoodRequest> {
  const res = await apiRequest<{ request: CustomFoodRequest }>(
    `/api/requests/${encodeURIComponent(requestId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...(input.status ? { status: input.status } : {}),
        seller_note: input.sellerNote?.trim() ?? '',
      }),
    }
  );
  return res.request;
}

export async function replaceCustomRequestPhoto(
  requestId: string,
  photo: string
): Promise<CustomFoodRequest> {
  const res = await apiRequest<{ request: CustomFoodRequest }>(
    `/api/requests/${encodeURIComponent(requestId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ photo }),
    }
  );
  return res.request;
}

export async function deleteCustomRequest(requestId: string): Promise<void> {
  await apiRequest(`/api/requests/${encodeURIComponent(requestId)}`, {
    method: 'DELETE',
  });
}
