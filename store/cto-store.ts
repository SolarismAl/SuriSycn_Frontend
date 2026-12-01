import { create } from "zustand";
import { api } from "@/lib/axios";

export type OfficeOrderUser = {
  id: string;
  first_name: string;
  last_name: string;
  role: string;
};

export type OfficeOrderBalance = {
  earned_hours: number;
  used_hours: number;
  pending_used_hours: number;
  pending_earned_hours: number;
  approved_balance: number;
  available_hours: number;
};

export type OfficeOrder = {
  id: string;
  memo_number: string | null;
  subject: string;
  description: string | null;
  date_issued: string;
  valid_from: string;
  valid_until: string;
  ot_start_date?: string | null;
  ot_end_date?: string | null;
  ot_schedule_mode?: "consecutive" | "custom_dates" | "weekly_pattern" | null;
  ot_dates?: string[] | null;
  ot_start_time?: string | null;
  ot_end_time?: string | null;
  break_minutes?: number;
  is_holiday?: boolean;
  ot_holiday_dates?: string[] | null;
  estimated_cto_hours?: string | number | null;
  is_active: boolean;
  users?: OfficeOrderUser[];
  user_balance?: OfficeOrderBalance;
};

export type CtoEntryAllocation = {
  id: string;
  cto_entry_id: string;
  office_order_id: string;
  hours: string | number;
  office_order?: OfficeOrder;
};

export type CtoEntry = {
  id: string;
  user_id: string;
  office_order_id: string | null;
  type: "earned" | "used";
  date: string;
  hours: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  notes?: string;
  created_at: string;
  user?: {
    first_name: string;
    last_name: string;
  };
  office_order?: OfficeOrder;
  allocations?: CtoEntryAllocation[];
};

export type CtoOrderBreakdown = OfficeOrderBalance & {
  office_order_id: string;
  memo_number: string | null;
  subject: string;
  valid_from: string | null;
  valid_until: string | null;
  estimated_cto_hours: number | null;
};

export type CtoBalance = {
  total_earned: string | number;
  total_used: string | number;
  available_balance: string | number;
  pending_earned: string | number;
  pending_used: string | number;
  by_order?: CtoOrderBreakdown[];
};

export type CtoOverviewItem = {
  id: string;
  name: string;
  available_balance: number;
};

type CtoState = {
  cache: Record<string, { entries: CtoEntry[]; balance: CtoBalance | CtoOverviewItem[] }>;
  loadingByUser: Record<string, boolean>;
  loading: boolean;
  error: string | null;
  fetchData: (userId: string, force?: boolean) => Promise<void>;
  clearCache: () => void;
};

export const useCtoStore = create<CtoState>((set, get) => ({
  cache: {},
  loadingByUser: {},
  loading: false,
  error: null,
  fetchData: async (userId: string, force = false) => {
    if (!force && get().cache[userId]) {
      return;
    }

    set((state) => {
      const nextLoading = { ...state.loadingByUser, [userId]: true };
      return {
        loadingByUser: nextLoading,
        loading: true,
        error: null,
      };
    });

    try {
      const balanceEndpoint =
        userId === "all" ? "/cto/overview" : `/cto/balance?user_id=${encodeURIComponent(userId)}`;
      const [entriesRes, balanceRes] = await Promise.all([
        api.get(`/cto?user_id=${encodeURIComponent(userId)}`),
        api.get(balanceEndpoint),
      ]);

      set((state) => ({
        cache: {
          ...state.cache,
          [userId]: {
            entries: entriesRes.data.data,
            balance: balanceRes.data.data,
          },
        },
        error: null,
      }));
    } catch (error) {
      console.error("Failed to load CTO data", error);
      set({ error: "Failed to load CTO data. Please try again." });
    } finally {
      set((state) => {
        const nextLoading = { ...state.loadingByUser, [userId]: false };
        const anyLoading = Object.values(nextLoading).some(Boolean);
        return {
          loadingByUser: nextLoading,
          loading: anyLoading,
        };
      });
    }
  },
  clearCache: () => set({ cache: {}, loadingByUser: {}, loading: false, error: null }),
}));
