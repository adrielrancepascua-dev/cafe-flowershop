/** Fillers and some flowers are not counted one by one: staff pick a stock level instead. */
export type FlowerDailyStockLevel = 'out' | 'low' | 'well';

export interface FlowerDailyInventoryCountLine {
  id: string;
  product_id: string;
  product_name: string;
  product_kind: string;
  product_color: string;
  product_flower_type: string;
  system_on_hand: number;
  sold_pending_deduction: number;
  expected_on_hand: number;
  /** Null when the line was recorded as a stock level instead of a number. */
  actual_count: number | null;
  variance: number | null;
  stock_level: FlowerDailyStockLevel | null;
}

export interface FlowerDailyInventoryCount {
  id: string;
  branch_id: string;
  branch_name: string;
  count_date: string;
  status: 'submitted';
  submitted_by_id: string;
  submitted_by_name: string;
  submitted_at: string;
  created_at: string;
  /** Set when an admin / co-admin has checked and confirmed the count. */
  confirmed_by_name: string | null;
  confirmed_at: string | null;
  /** Set when an admin sent the count back so the branch can recount once. */
  sent_back_by_name: string | null;
  sent_back_at: string | null;
  lines: FlowerDailyInventoryCountLine[];
}

export interface FlowerDailyInventoryWorksheetLine {
  product_id: string;
  product_name: string;
  product_kind: string;
  product_color: string;
  product_flower_type: string;
  system_on_hand: number;
  sold_pending_deduction: number;
  expected_on_hand: number;
  actual_count: number | null;
  variance: number | null;
  /** True for items counted by stock level (out / low / well-stocked) instead of a number. */
  counted_by_level: boolean;
  stock_level: FlowerDailyStockLevel | null;
}

export interface FlowerDailyInventoryWorksheet {
  branch_id: string;
  branch_name: string;
  count_date: string;
  submitted: FlowerDailyInventoryCount | null;
  lines: FlowerDailyInventoryWorksheetLine[];
}

export interface FlowerDailyInventoryBranchSummary {
  branch_id: string;
  branch_name: string;
  count_date: string;
  submitted: boolean;
  submitted_at: string | null;
  submitted_by_name: string | null;
  confirmed_at: string | null;
  confirmed_by_name: string | null;
  sent_back: boolean;
  match_count: number;
  short_count: number;
  extra_count: number;
  short_units: number;
  extra_units: number;
  out_count: number;
  low_count: number;
}

export interface SubmitFlowerDailyInventoryInput {
  branchId: string;
  countDate: string;
  submittedById: string;
  submittedByName: string;
  actualCounts: Record<string, number>;
  stockLevels?: Record<string, FlowerDailyStockLevel>;
  /** Admins and co-admins may edit a submitted count; staff only after it was sent back. */
  actorIsAdmin?: boolean;
}

export interface ListFlowerDailyInventoryCountsOptions {
  countDate?: string;
  branchId?: string;
}
