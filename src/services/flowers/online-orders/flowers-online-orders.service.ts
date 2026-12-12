import type {
  OnlineOrder,
  OnlineOrderActionInput,
  OnlineOrderActionResult,
  OnlineOrderEvent,
  OnlineOrderStatus,
  OnlineShopSettings,
} from '../../../modules/flowers/shared/types/flower-online-order';
import { getFlowerStorageMode, shouldUseFlowerSupabase } from '../storage-mode';
import * as local from './flowers-online-orders.local';
import * as remote from './flowers-online-orders.supabase';

const isRemote = () => shouldUseFlowerSupabase(getFlowerStorageMode());

export function listOnlineOrders(options: { branchId?: string; statuses?: OnlineOrderStatus[] }): Promise<OnlineOrder[]> {
  return isRemote() ? remote.listOnlineOrdersSupabase(options) : local.listOnlineOrdersLocal(options);
}

export function countOnlineOrdersByStatus(branchId?: string): Promise<Record<OnlineOrderStatus, number>> {
  return isRemote() ? remote.countOnlineOrdersByStatusSupabase(branchId) : local.countOnlineOrdersByStatusLocal(branchId);
}

export function listOnlineOrderEvents(orderId: string): Promise<OnlineOrderEvent[]> {
  return isRemote() ? remote.listOnlineOrderEventsSupabase(orderId) : local.listOnlineOrderEventsLocal(orderId);
}

export function getPaymentProofUrl(path: string): Promise<string> {
  return isRemote() ? remote.getPaymentProofUrlSupabase(path) : local.getPaymentProofUrlLocal(path);
}

export function runOnlineOrderAction(input: OnlineOrderActionInput, actorName: string): Promise<OnlineOrderActionResult> {
  return isRemote() ? remote.runOnlineOrderActionSupabase(input) : local.runOnlineOrderActionLocal(input, actorName);
}

export function getOnlineShopSettings(): Promise<Partial<OnlineShopSettings>> {
  return isRemote() ? remote.getOnlineShopSettingsSupabase() : local.getOnlineShopSettingsLocal();
}

export function saveOnlineShopSettings(patch: Partial<OnlineShopSettings>, updatedByName: string): Promise<Partial<OnlineShopSettings>> {
  return isRemote() ? remote.saveOnlineShopSettingsSupabase(patch, updatedByName) : local.saveOnlineShopSettingsLocal(patch);
}
