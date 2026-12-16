import type { CreateFlowerOrderItemInput, FlowerOrder } from '../types/flower-order';
import { toManilaDateKeyFromDate } from './flower-format';
import { FLOWER_SPOILAGE_PAYMENT_MODE } from './flower-payment';

/**
 * Daily spoilage (wilted flowers) is saved as a ₱0 "Spoilage" order so it reuses the
 * normal stock deduction and its flower cost lands in COGS — without touching sales.
 * Only admins and co-admins can log it.
 */
export interface CreateFlowerSpoilageInput {
  branch_id: string;
  /** Manila date key (YYYY-MM-DD) the flowers were thrown out. */
  date: string;
  notes: string;
  created_by_id: string;
  created_by_name: string;
  items: CreateFlowerOrderItemInput[];
}

export const FLOWER_SPOILAGE_LABEL = 'Spoilage';

export function assertValidSpoilageInput(input: CreateFlowerSpoilageInput, now: Date = new Date()): void {
  if (!input.branch_id) {
    throw new Error('Choose a branch.');
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    throw new Error('Choose the date.');
  }

  if (input.date > toManilaDateKeyFromDate(now)) {
    throw new Error('Spoilage can only be logged for today or earlier.');
  }

  const items = input.items.filter((item) => item.quantity > 0);
  if (items.length === 0) {
    throw new Error('Add at least one flower.');
  }

  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error(`Enter a whole number of stems for ${item.item_name}.`);
    }
  }
}

/** Order fields shared by the local and Supabase stores (everything except id/branch name/items). */
export function buildSpoilageOrderFields(input: CreateFlowerSpoilageInput, nowIso: string) {
  return {
    branch_id: input.branch_id,
    receiver: FLOWER_SPOILAGE_LABEL,
    customer_social: FLOWER_SPOILAGE_LABEL,
    // Evening of that day, so it sorts after the day's real orders.
    scheduled_for: new Date(`${input.date}T18:00:00+08:00`).toISOString(),
    status: 'completed' as const,
    claim_mode: 'walk_in' as const,
    wrapper_color: '',
    greeting_card: '',
    special_instructions: '',
    downpayment: 0,
    payment_mode: FLOWER_SPOILAGE_PAYMENT_MODE,
    payment_reference: FLOWER_SPOILAGE_LABEL,
    total_amount: 0,
    balance: 0,
    balance_paid: true,
    balance_payment_mode: '' as const,
    balance_payment_reference: '',
    notes: input.notes.trim(),
    photo_inspo_data_url: '',
    proof_dp_data_url: '',
    proof_balance_data_url: '',
    order_form_ss_data_url: '',
    ready_photo_data_url: '',
    created_by_id: input.created_by_id,
    created_by_name: input.created_by_name,
    inventory_deducted: false,
    created_at: nowIso,
  } satisfies Omit<FlowerOrder, 'id' | 'branch_name' | 'items' | 'content_edited_at'>;
}

export function spoilageItems(input: CreateFlowerSpoilageInput): CreateFlowerOrderItemInput[] {
  return input.items
    .filter((item) => item.quantity > 0)
    .map((item) => ({ product_id: item.product_id, item_name: item.item_name, quantity: item.quantity }));
}
