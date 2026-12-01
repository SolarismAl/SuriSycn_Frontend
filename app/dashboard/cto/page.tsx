"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { format, parseISO, addDays, isAfter, startOfDay, isWeekend, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay, subMonths, addMonths } from "date-fns";
import { PlusCircle, Clock, CheckCircle2, XCircle, AlertCircle, Calendar, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuthStore } from "@/store/auth-store";
import { useCtoStore, type OfficeOrder, type CtoEntry } from "@/store/cto-store";
import { api } from "@/lib/axios";
import {
  calculateCtoPreview,
  calculateNetDailyHours,
  formatOtScheduleSummary,
  normalizeIsoDates,
} from "@/lib/cto-schedule";
import { toast } from "sonner";

function getErrorMessage(error: unknown, fallback: string): string {
  return (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
}

function isOrderValidOnDate(order: OfficeOrder, dateStr: string): boolean {
  if (!order.is_active || !dateStr) return false;
  try {
    const d = startOfDay(parseISO(dateStr));
    const from = startOfDay(parseISO(order.valid_from));
    const until = startOfDay(parseISO(order.valid_until));
    return d >= from && d <= until;
  } catch {
    return false;
  }
}

export default function CTOPage() {
  const { user } = useAuthStore();
  const isAdminOrManager = user?.role === "admin" || user?.role === "manager";

  const { cache, loading, error: storeError, fetchData } = useCtoStore();
  const [users, setUsers] = useState<{ id: string; first_name: string; last_name: string; role?: string }[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>("all");

  const currentData = cache[selectedUserId];
  const entries = currentData?.entries || [];
  const balance = currentData?.balance || null;

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<"earned" | "used">("earned");
  
  const [formData, setFormData] = useState({
    date: format(new Date(), "yyyy-MM-dd"),
    endDate: "",
    startTime: "",
    endTime: "",
    breakMinutes: "0",
    hours: "",
    usedHours: "8",
    reason: "",
    isHoliday: false,
    office_order_id: "none",
    selectedOtDates: [] as string[],
  });
  const [usedAllocationMode, setUsedAllocationMode] = useState<"auto" | "manual">("auto");
  const [manualOrderHours, setManualOrderHours] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Admin approval modal
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [isBulkReviewModalOpen, setIsBulkReviewModalOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<CtoEntry | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [reviewNotes, setReviewNotes] = useState("");
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState(false);
  const [currentCalendarMonth, setCurrentCalendarMonth] = useState(new Date());
  const [currentPage, setCurrentPage] = useState(1);

  const [officeOrders, setOfficeOrders] = useState<OfficeOrder[]>([]);

  const fetchOfficeOrders = async () => {
    try {
      const res = await api.get("/office-orders");
      setOfficeOrders(res.data.data);
    } catch (e) { console.error("Failed to fetch office orders", e); }
  };

  useEffect(() => {
    if (user) {
      fetchOfficeOrders();
    }
  }, [user]);

  const [activeTab, setActiveTab] = useState<"earned" | "used">("used");

  useEffect(() => {
    setCurrentPage(1);
    setSelectedIds([]);
  }, [selectedUserId, activeTab]);
  useEffect(() => {
    if (isAdminOrManager) {
      api.get("/users").then(res => setUsers(res.data.data)).catch(console.error);
    }
  }, [isAdminOrManager]);

  useEffect(() => {
    if (user && !isAdminOrManager && selectedUserId === "all") {
      setSelectedUserId(user.id.toString());
    }
  }, [user, isAdminOrManager, selectedUserId]);

  useEffect(() => {
    if (user) {
      if (selectedUserId === "all" && !isAdminOrManager) return;
      fetchData(selectedUserId);
    }
  }, [selectedUserId, fetchData, user, isAdminOrManager]);

  // Auto-calculate hours if start/end time is provided
  useEffect(() => {
    if (formData.startTime && formData.endTime) {
      const net = calculateNetDailyHours(
        formData.startTime,
        formData.endTime,
        Number(formData.breakMinutes || 0)
      );
      if (net > 0) {
        setFormData((prev) => ({ ...prev, hours: net.toFixed(2) }));
      }
    }
  }, [formData.startTime, formData.endTime, formData.breakMinutes]);

  const eligibleOrdersForUsed = officeOrders
    .filter((oo) => isOrderValidOnDate(oo, formData.date))
    .sort((a, b) => a.valid_until.localeCompare(b.valid_until));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modalType === 'earned' && (!formData.hours || isNaN(Number(formData.hours)) || Number(formData.hours) <= 0)) {
      toast.error("Please enter a valid number of hours");
      return;
    }
    const perDayUsedHours = Number(formData.usedHours);
    if (modalType === 'used' && (isNaN(perDayUsedHours) || perDayUsedHours < 0.5)) {
      toast.error("Please enter valid Time Off hours (minimum 0.5 hrs)");
      return;
    }
    if (!formData.reason) {
      toast.error("Please provide a reason");
      return;
    }
    if (modalType === 'earned' && formData.office_order_id === "none") {
      toast.error("Please select an Office Order to charge this overtime log to.");
      return;
    }

    const selectedEarnedOrder =
      modalType === "earned" && formData.office_order_id !== "none"
        ? officeOrders.find((oo) => oo.id === formData.office_order_id)
        : undefined;
    const orderHasExplicitDates = Boolean(
      selectedEarnedOrder?.ot_dates && selectedEarnedOrder.ot_dates.length > 0
    );

    if (modalType === "earned" && selectedEarnedOrder) {
      if (orderHasExplicitDates) {
        if (formData.selectedOtDates.length === 0) {
          toast.error("Please select at least one authorized OT date to log.");
          return;
        }
        const todayStart = startOfDay(new Date());
        const futureSelected = formData.selectedOtDates.find((d) => isAfter(parseISO(d), todayStart));
        if (futureSelected) {
          toast.error("Overtime earned dates cannot be in the future.");
          return;
        }
      } else {
        const selectedDate = startOfDay(parseISO(formData.date));
        const windowStart = startOfDay(parseISO(selectedEarnedOrder.ot_start_date || selectedEarnedOrder.valid_from));
        const windowEnd = startOfDay(parseISO(selectedEarnedOrder.ot_end_date || selectedEarnedOrder.valid_until));

        if (selectedDate < windowStart || selectedDate > windowEnd) {
          toast.error(`The selected start date must be between ${format(windowStart, 'MMM d, yyyy')} and ${format(windowEnd, 'MMM d, yyyy')} for the selected Office Order.`);
          return;
        }

        if (formData.endDate) {
          const selectedEndDate = startOfDay(parseISO(formData.endDate));
          if (selectedEndDate < windowStart || selectedEndDate > windowEnd) {
            toast.error(`The selected end date must be between ${format(windowStart, 'MMM d, yyyy')} and ${format(windowEnd, 'MMM d, yyyy')} for the selected Office Order.`);
            return;
          }
        }
      }
    }

    try {
      setIsSubmitting(true);

      const datesToSubmit: string[] = [];
      if (modalType === "earned" && orderHasExplicitDates) {
        datesToSubmit.push(...normalizeIsoDates(formData.selectedOtDates));
      } else {
        let curr = parseISO(formData.date);
        const end = formData.endDate ? parseISO(formData.endDate) : curr;

        if (isAfter(curr, end)) {
          toast.error("End date must be at or after start date");
          setIsSubmitting(false);
          return;
        }

        const todayStart = startOfDay(new Date());
        if (modalType === "earned" && (isAfter(curr, todayStart) || isAfter(end, todayStart))) {
          toast.error("Overtime earned dates cannot be in the future.");
          setIsSubmitting(false);
          return;
        }

        while (!isAfter(curr, end)) {
          datesToSubmit.push(format(curr, "yyyy-MM-dd"));
          curr = addDays(curr, 1);
        }
      }

      if (modalType === 'earned') {
        const holidaySet = new Set(selectedEarnedOrder?.ot_holiday_dates || []);
        for (const d of datesToSubmit) {
          let submittedHours = formData.hours;
          const dayIsWeekend = isWeekend(parseISO(d));
          if (dayIsWeekend || formData.isHoliday || holidaySet.has(d)) {
            submittedHours = String(Number((Number(formData.hours) * 1.5).toFixed(2)));
          }

          await api.post("/cto", {
            type: 'earned',
            date: d,
            hours: submittedHours,
            reason: formData.reason,
            office_order_id: formData.office_order_id,
          });
        }
      } else {
        // Build per-day allocations for Request Time Off ('used')
        const totalNeeded = Number((perDayUsedHours * datesToSubmit.length).toFixed(2));
        const runningRemaining: Record<string, number> = {};
        for (const oo of officeOrders) {
          runningRemaining[oo.id] = Number(oo.user_balance?.available_hours ?? 0);
        }

        // Pre-validate manual allocation total if user picked manual mode
        const manualPool: Record<string, number> = {};
        if (usedAllocationMode === "manual") {
          let manualSum = 0;
          for (const [oid, hrsStr] of Object.entries(manualOrderHours)) {
            const hrs = Number(hrsStr || 0);
            if (hrs > 0) {
              manualPool[oid] = Number(hrs.toFixed(2));
              manualSum += hrs;
            }
          }
          if (Math.abs(manualSum - totalNeeded) > 0.01) {
            toast.error(`Selected Office Order hours (${manualSum.toFixed(2)} hrs) must equal total requested Time Off (${totalNeeded.toFixed(2)} hrs).`);
            setIsSubmitting(false);
            return;
          }
        }

        for (const d of datesToSubmit) {
          const dayAllocations: { office_order_id: string; hours: number }[] = [];
          let dayRemaining = perDayUsedHours;

          if (usedAllocationMode === "manual") {
            for (const oo of eligibleOrdersForUsed) {
              if (dayRemaining <= 0.001) break;
              const poolLeft = manualPool[oo.id] ?? 0;
              const balLeft = runningRemaining[oo.id] ?? 0;
              const usable = Math.min(poolLeft, balLeft, dayRemaining);
              if (usable > 0) {
                const rounded = Number(usable.toFixed(2));
                dayAllocations.push({ office_order_id: oo.id, hours: rounded });
                manualPool[oo.id] = Number((poolLeft - rounded).toFixed(2));
                runningRemaining[oo.id] = Number((balLeft - rounded).toFixed(2));
                dayRemaining = Number((dayRemaining - rounded).toFixed(2));
              }
            }
          } else {
            // Auto FEFO across orders valid on date d
            const dayOrders = officeOrders
              .filter((oo) => isOrderValidOnDate(oo, d) && (runningRemaining[oo.id] ?? 0) > 0)
              .sort((a, b) => a.valid_until.localeCompare(b.valid_until));

            for (const oo of dayOrders) {
              if (dayRemaining <= 0.001) break;
              const balLeft = runningRemaining[oo.id] ?? 0;
              const take = Math.min(balLeft, dayRemaining);
              if (take > 0) {
                const rounded = Number(take.toFixed(2));
                dayAllocations.push({ office_order_id: oo.id, hours: rounded });
                runningRemaining[oo.id] = Number((balLeft - rounded).toFixed(2));
                dayRemaining = Number((dayRemaining - rounded).toFixed(2));
              }
            }
          }

          if (dayRemaining > 0.01) {
            toast.error(`Insufficient approved CTO balance for ${format(parseISO(d), "MMM d, yyyy")} (short by ${dayRemaining.toFixed(2)} hrs).`);
            setIsSubmitting(false);
            return;
          }

          await api.post("/cto", {
            type: 'used',
            date: d,
            hours: perDayUsedHours,
            reason: formData.reason,
            allocations: dayAllocations,
          });
        }
      }

      toast.success(datesToSubmit.length > 1 ? `Successfully submitted ${datesToSubmit.length} requests` : "Request submitted successfully");
      setIsModalOpen(false);
      setFormData({
        date: format(new Date(), "yyyy-MM-dd"),
        endDate: "",
        startTime: "",
        endTime: "",
        breakMinutes: "0",
        hours: "",
        usedHours: "8",
        reason: "",
        isHoliday: false,
        office_order_id: "none",
        selectedOtDates: [],
      });
      setManualOrderHours({});
      fetchData(selectedUserId, true);
      fetchOfficeOrders();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to submit request"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReview = async (status: "approved" | "rejected") => {
    if (!selectedEntry) return;

    try {
      setIsSubmitting(true);
      await api.patch(`/cto/${selectedEntry.id}/status`, {
        status,
        notes: reviewNotes,
      });
      toast.success(`Request ${status} successfully`);
      setIsReviewModalOpen(false);
      fetchData(selectedUserId, true);
      fetchOfficeOrders();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to update request"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBulkReview = async (status: "approved" | "rejected") => {
    if (selectedIds.length === 0) return;

    try {
      setIsSubmitting(true);
      await api.patch(`/cto/bulk-status`, {
        ids: selectedIds,
        status,
        notes: reviewNotes,
      });
      toast.success(`${selectedIds.length} requests ${status} successfully`);
      setIsBulkReviewModalOpen(false);
      setSelectedIds([]);
      fetchData(selectedUserId, true);
      fetchOfficeOrders();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to bulk update requests"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "approved":
        return <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-none">Approved</Badge>;
      case "rejected":
        return <Badge className="bg-red-100 text-red-800 hover:bg-red-100 border-none">Rejected</Badge>;
      default:
        return <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100 border-none">Pending</Badge>;
    }
  };

  const getTypeBadge = (type: string) => {
    return type === "earned" 
      ? <Badge variant="outline" className="text-blue-600 border-blue-200 bg-blue-50">Log Overtime</Badge>
      : <Badge variant="outline" className="text-purple-600 border-purple-200 bg-purple-50">Time Off</Badge>;
  };

  if (loading && !currentData) {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row justify-between gap-4">
          <div>
            <div className="h-9 w-48 bg-muted animate-pulse rounded-md mb-2"></div>
            <div className="h-5 w-64 bg-muted animate-pulse rounded-md"></div>
          </div>
          <div className="flex gap-2">
            <div className="h-10 w-32 bg-muted animate-pulse rounded-md"></div>
            <div className="h-10 w-36 bg-muted animate-pulse rounded-md"></div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <Card key={i}>
              <CardHeader className="pb-2"><div className="h-4 w-24 bg-muted animate-pulse rounded"></div></CardHeader>
              <CardContent><div className="h-8 w-16 bg-muted animate-pulse rounded"></div></CardContent>
            </Card>
          ))}
        </div>
        <Card>
          <CardHeader><div className="h-6 w-40 bg-muted animate-pulse rounded"></div></CardHeader>
          <CardContent><div className="h-64 w-full bg-muted animate-pulse rounded"></div></CardContent>
        </Card>
      </div>
    );
  }

  const filteredEntries = entries.filter((entry: CtoEntry) => entry.type === activeTab);

  const ITEMS_PER_PAGE = 10;
  const totalPages = Math.ceil(filteredEntries.length / ITEMS_PER_PAGE);
  const paginatedEntries = filteredEntries.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {storeError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{storeError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => fetchData(selectedUserId, true)}>
            Retry
          </Button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Time Off (CTO)</h1>
          <p className="text-muted-foreground mt-1">Manage your compensatory time off and overtime logs.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button 
            variant="outline"
            className="bg-white"
            onClick={() => setIsCalendarModalOpen(true)}
          >
            <Calendar className="w-4 h-4 mr-2 text-slate-600" />
            View Calendar
          </Button>
          {isAdminOrManager && (
            <Link href="/dashboard/office-orders">
              <Button
                variant="outline"
                className="bg-white border-blue-200 text-blue-700 hover:bg-blue-50"
              >
                <CheckCircle2 className="w-4 h-4 mr-2" />
                Manage Office Orders
              </Button>
            </Link>
          )}
          <Button 
            onClick={() => { setModalType("earned"); setIsModalOpen(true); }}
            className="bg-blue-600 hover:bg-blue-700"
          >
            <PlusCircle className="w-4 h-4 mr-2" />
            Log Overtime
          </Button>
          <Button 
            variant="outline"
            onClick={() => {
              setModalType("used");
              setUsedAllocationMode("auto");
              setManualOrderHours({});
              setFormData((prev) => ({
                ...prev,
                date: format(new Date(), "yyyy-MM-dd"),
                endDate: "",
                usedHours: "8",
                reason: "",
              }));
              setIsModalOpen(true);
            }}
          >
            <Clock className="w-4 h-4 mr-2" />
            Request Time Off
          </Button>
        </div>
      </div>

      {isAdminOrManager && (
        <div className="flex items-center gap-3 bg-muted/30 p-3 rounded-lg border">
          <Label className="whitespace-nowrap font-medium">Dashboard View:</Label>
          <select 
            className="flex h-9 w-full max-w-[300px] items-center justify-between rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
          >
            <option value="all">Company Overview (All Users)</option>
            {users.map(u => (
              <option key={u.id} value={u.id}>{u.first_name} {u.last_name} ({u.role})</option>
            ))}
          </select>
        </div>
      )}

      {/* Balance Cards / Company Overview */}
      {selectedUserId === "all" && Array.isArray(balance) ? (
        <Card>
          <CardHeader>
            <CardTitle>Company CTO Balances</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {balance.map(b => (
                <div key={b.id} className="flex justify-between items-center p-4 bg-muted/30 rounded-lg border">
                  <span className="font-medium truncate">{b.name}</span>
                  <div className="flex flex-col items-end gap-1">
                    <Badge variant="secondary" className="bg-blue-50 text-blue-700 whitespace-nowrap">{b.available_balance} hrs</Badge>
                    <span className="text-[10px] text-muted-foreground">{(Number(b.available_balance) / 8).toFixed(2)} days</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Available Balance</CardTitle>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{!Array.isArray(balance) ? balance?.available_balance || "0" : "0"} <span className="text-sm font-normal text-muted-foreground">hrs</span></div>
              <p className="text-xs text-muted-foreground mt-1">{!Array.isArray(balance) && balance?.available_balance ? (Number(balance.available_balance) / 8).toFixed(2) : "0"} days</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Earned</CardTitle>
              <PlusCircle className="h-4 w-4 text-blue-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{!Array.isArray(balance) ? balance?.total_earned || "0" : "0"} <span className="text-sm font-normal text-muted-foreground">hrs</span></div>
              <p className="text-xs text-muted-foreground mt-1">
                {!Array.isArray(balance) && balance?.total_earned ? (Number(balance.total_earned) / 8).toFixed(2) : "0"} days
                {!Array.isArray(balance) && Number(balance?.pending_earned) > 0 && ` (+${balance?.pending_earned} hrs pending)`}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Used</CardTitle>
              <Clock className="h-4 w-4 text-purple-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{!Array.isArray(balance) ? balance?.total_used || "0" : "0"} <span className="text-sm font-normal text-muted-foreground">hrs</span></div>
              <p className="text-xs text-muted-foreground mt-1">
                {!Array.isArray(balance) && balance?.total_used ? (Number(balance.total_used) / 8).toFixed(2) : "0"} days
                {!Array.isArray(balance) && Number(balance?.pending_used) > 0 && ` (+${balance?.pending_used} hrs pending)`}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Pending Requests</CardTitle>
              <AlertCircle className="h-4 w-4 text-yellow-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{entries.filter(e => e.status === 'pending').length}</div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* History Table */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <CardTitle>History & Requests</CardTitle>
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <div className="flex bg-muted p-1 rounded-md">

              <button
                className={`px-3 py-1.5 text-sm font-medium rounded-sm transition-all ${activeTab === 'used' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setActiveTab('used')}
              >
                Time Off
              </button>
              <button
                className={`px-3 py-1.5 text-sm font-medium rounded-sm transition-all ${activeTab === 'earned' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setActiveTab('earned')}
              >
                Log Overtime
              </button>
            </div>
            {isAdminOrManager && selectedIds.length > 0 && (
              <Button size="sm" variant="outline" className="text-emerald-600 border-emerald-200 hover:bg-emerald-50" onClick={() => { setReviewNotes(""); setIsBulkReviewModalOpen(true); }}>
                Bulk Approve ({selectedIds.length})
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {filteredEntries.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No CTO logs or requests found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-muted/50">
                  <tr>
                    {isAdminOrManager && (
                      <th className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label="Select all pending entries on this page"
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                          checked={
                            paginatedEntries.filter((e: CtoEntry) => e.status === 'pending').length > 0 &&
                            paginatedEntries
                              .filter((e: CtoEntry) => e.status === 'pending')
                              .every((e: CtoEntry) => selectedIds.includes(e.id))
                          }
                          onChange={(e) => {
                            const pagePendingIds = paginatedEntries
                              .filter((item: CtoEntry) => item.status === 'pending')
                              .map((item: CtoEntry) => item.id);
                            if (e.target.checked) {
                              setSelectedIds(Array.from(new Set([...selectedIds, ...pagePendingIds])));
                            } else {
                              setSelectedIds(selectedIds.filter((id) => !pagePendingIds.includes(id)));
                            }
                          }}
                        />
                      </th>
                    )}
                    <th className="px-4 py-3 font-medium">Date</th>
                    {isAdminOrManager && <th className="px-4 py-3 font-medium">Employee</th>}
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Hours</th>
                    <th className="px-4 py-3 font-medium">Reason / Office Order</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    {isAdminOrManager && <th className="px-4 py-3 font-medium text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {paginatedEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-muted/30">
                      {isAdminOrManager && (
                        <td className="px-4 py-3 align-top">
                          {entry.status === 'pending' && (
                            <input 
                              type="checkbox" 
                              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                              checked={selectedIds.includes(entry.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedIds([...selectedIds, entry.id]);
                                } else {
                                  setSelectedIds(selectedIds.filter(id => id !== entry.id));
                                }
                              }}
                            />
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 whitespace-nowrap align-top">{format(parseISO(entry.date), "MMM d, yyyy")}</td>
                      {isAdminOrManager && (
                        <td className="px-4 py-3 font-medium align-top">{entry.user?.first_name} {entry.user?.last_name}</td>
                      )}
                      <td className="px-4 py-3 align-top">{getTypeBadge(entry.type)}</td>
                      <td className="px-4 py-3 font-medium align-top">{entry.hours}</td>
                      <td className="px-4 py-3 max-w-[300px] whitespace-normal break-words leading-relaxed align-top" title={entry.reason}>
                        {entry.type === 'used' ? (
                          <div className="flex flex-col gap-1.5">
                            {entry.allocations && entry.allocations.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {entry.allocations.map((alloc) => (
                                  <Badge
                                    key={alloc.id}
                                    variant="outline"
                                    className="bg-muted/50 font-mono text-[10px]"
                                    title={alloc.office_order?.subject}
                                  >
                                    {alloc.office_order?.memo_number || alloc.office_order?.subject || 'MEMO'} ({Number(alloc.hours)}h)
                                  </Badge>
                                ))}
                              </div>
                            ) : entry.office_order ? (
                              <div className="leading-tight">
                                <Badge variant="outline" className="mr-1.5 mb-1 bg-muted/50 font-mono text-[10px]" title={entry.office_order.subject}>
                                  {entry.office_order.memo_number || 'MEMO'}
                                </Badge>
                                <span className="text-xs font-medium text-slate-700">{entry.office_order.subject}</span>
                              </div>
                            ) : null}
                            <div className="text-sm p-2 border rounded-md bg-muted/20">{entry.reason}</div>
                          </div>
                        ) : (
                          <>
                            {entry.office_order && (
                              <Badge variant="outline" className="mr-2 bg-muted/50 font-mono text-[10px]" title={entry.office_order.subject}>
                                {entry.office_order.memo_number || 'MEMO'}
                              </Badge>
                            )}
                            {entry.reason}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">{getStatusBadge(entry.status)}</td>
                      {isAdminOrManager && (
                        <td className="px-4 py-3 text-right align-top">
                          {entry.status === 'pending' ? (
                            <Button 
                              variant="outline" 
                              size="sm"
                              onClick={() => {
                                setSelectedEntry(entry);
                                setReviewNotes("");
                                setIsReviewModalOpen(true);
                              }}
                            >
                              Review
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">Reviewed</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          
          {totalPages > 1 && filteredEntries.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between border-t border-muted/50 px-2 py-3 sm:px-6 mt-2 rounded-md bg-muted/10 gap-4">
              <div>
                <p className="text-sm text-muted-foreground text-center sm:text-left">
                  Showing <span className="font-medium text-foreground">{(currentPage - 1) * ITEMS_PER_PAGE + 1}</span> to <span className="font-medium text-foreground">{Math.min(currentPage * ITEMS_PER_PAGE, filteredEntries.length)}</span> of <span className="font-medium text-foreground">{filteredEntries.length}</span> results
                </p>
              </div>
              <div>
                <nav className="isolate inline-flex -space-x-px rounded-md shadow-sm" aria-label="Pagination">
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-r-none h-8 text-xs"
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                  >
                    Previous
                  </Button>
                  <div className="flex items-center px-4 border-y border-input bg-background text-xs font-medium text-muted-foreground">
                    Page {currentPage} of {totalPages}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-l-none h-8 text-xs"
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                  >
                    Next
                  </Button>
                </nav>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Modal */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-2xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{modalType === 'earned' ? 'Log Overtime (Earn CTO)' : 'Request Time Off (Use CTO)'}</DialogTitle>
            <DialogDescription>
              {modalType === 'earned' 
                ? 'Submit your rendered overtime hours to be converted into CTO credits.'
                : 'Request to use your available CTO balance for time off.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4 pt-4">
              {modalType === 'earned' && (
              <div className="grid gap-2">
                <Label>Charge to Office Order / Memorandum <span className="text-red-500">*</span></Label>
                <Select
                  value={formData.office_order_id === "none" ? null : formData.office_order_id}
                  onValueChange={(val) => {
                    const selectedOrder = officeOrders.find(oo => oo.id === val);
                    if (selectedOrder) {
                      const nextStartTime = selectedOrder.ot_start_time?.slice(0, 5) || "";
                      const nextEndTime = selectedOrder.ot_end_time?.slice(0, 5) || "";
                      const nextBreak = String(selectedOrder.break_minutes ?? 0);
                      const nextDailyHours =
                        nextStartTime && nextEndTime
                          ? calculateNetDailyHours(nextStartTime, nextEndTime, Number(nextBreak))
                          : 0;
                      const todayStr = format(new Date(), "yyyy-MM-dd");
                      const explicitDates = selectedOrder.ot_dates ? normalizeIsoDates(selectedOrder.ot_dates) : [];
                      const eligiblePastDates = explicitDates.filter((d) => d <= todayStr);

                      setFormData((prev) => ({
                        ...prev,
                        office_order_id: val ?? "none",
                        reason: selectedOrder.subject || prev.reason,
                        date: explicitDates.length > 0 ? explicitDates[0] : (selectedOrder.ot_start_date ? selectedOrder.ot_start_date.split("T")[0] : prev.date),
                        endDate: explicitDates.length > 0 ? "" : (selectedOrder.ot_end_date ? selectedOrder.ot_end_date.split("T")[0] : ""),
                        startTime: nextStartTime,
                        endTime: nextEndTime,
                        breakMinutes: nextBreak,
                        isHoliday: Boolean(selectedOrder.is_holiday),
                        hours: nextDailyHours > 0 ? nextDailyHours.toFixed(2) : prev.hours,
                        selectedOtDates: eligiblePastDates,
                      }));
                    } else {
                      setFormData((prev) => ({ ...prev, office_order_id: val ?? "none", selectedOtDates: [] }));
                    }
                  }}
                  required
                >
                  <SelectTrigger className="w-full h-auto min-h-10 text-left whitespace-normal">
                    <SelectValue placeholder="-- Select Office Order --">
                      {formData.office_order_id && formData.office_order_id !== "none" ? (() => {
                        const oo = officeOrders.find(o => o.id === formData.office_order_id);
                        if (!oo) return undefined;
                        const validFrom = format(parseISO(oo.valid_from), 'MMM d, yyyy');
                        const validUntil = format(parseISO(oo.valid_until), 'MMM d, yyyy');
                        return (
                          <span className="line-clamp-2 break-words">
                            {oo.memo_number ? oo.memo_number + ' - ' : ''}{oo.subject} ({validFrom} - {validUntil})
                          </span>
                        );
                      })() : undefined}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false} className="max-h-[300px]">
                    {officeOrders.filter((oo) => oo.is_active).map((oo) => {
                      const validFrom = format(parseISO(oo.valid_from), 'MMM d, yyyy');
                      const validUntil = format(parseISO(oo.valid_until), 'MMM d, yyyy');
                      const otLabel = formatOtScheduleSummary(oo);
                      return (
                        <SelectItem key={oo.id} value={oo.id} className="whitespace-normal break-words py-3 leading-tight border-b last:border-0 border-muted">
                          <span className="font-medium text-blue-700 block mb-0.5">{oo.memo_number ? `${oo.memo_number}` : 'MEMO'}</span>
                          <span className="block">{oo.subject}</span>
                          <span className="text-xs text-muted-foreground block mt-1">
                            {otLabel
                              ? `OT: ${otLabel}${oo.estimated_cto_hours ? ` • Max ${oo.estimated_cto_hours} CTO hrs` : ''}`
                              : `Valid: ${validFrom} - ${validUntil}`}
                          </span>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                {officeOrders.length === 0 && (
                  <p className="text-xs text-red-500">You do not have any active Office Orders assigned to you.</p>
                )}
                {formData.office_order_id !== "none" && (() => {
                  const selectedOO = officeOrders.find(oo => oo.id === formData.office_order_id);
                  if (!selectedOO) return null;
                  const logged = (selectedOO.user_balance?.earned_hours ?? 0) + (selectedOO.user_balance?.pending_earned_hours ?? 0);
                  const cap = selectedOO.estimated_cto_hours !== null && selectedOO.estimated_cto_hours !== undefined ? Number(selectedOO.estimated_cto_hours) : null;
                  const otLabel = formatOtScheduleSummary(selectedOO);
                  return (
                    <div className="p-2.5 rounded-md bg-blue-50/70 border border-blue-100 text-xs text-blue-900 flex flex-wrap justify-between gap-2">
                      <span>
                        {otLabel
                          ? `Authorized OT: ${otLabel}`
                          : `Order Window: ${format(parseISO(selectedOO.valid_from), 'MMM d, yyyy')} – ${format(parseISO(selectedOO.valid_until), 'MMM d, yyyy')}`}
                      </span>
                      {cap !== null && (
                        <span className="font-semibold">
                          Logged: {logged.toFixed(2)} / {cap.toFixed(2)} CTO hrs
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
              )}
            {(() => {
              const selectedOO = modalType === "earned" && formData.office_order_id !== "none"
                ? officeOrders.find((oo) => oo.id === formData.office_order_id)
                : undefined;
              const explicitOtDates = selectedOO?.ot_dates ? normalizeIsoDates(selectedOO.ot_dates) : [];
              if (modalType === "earned" && explicitOtDates.length > 0) {
                const todayStr = format(new Date(), "yyyy-MM-dd");
                const holidaySet = new Set(selectedOO?.ot_holiday_dates || []);
                const eligibleDates = explicitOtDates.filter((d) => d <= todayStr);
                return (
                  <div className="grid gap-2 p-3 border rounded-md bg-muted/15">
                    <div className="flex items-center justify-between gap-2">
                      <Label>Authorized OT Dates to Log ({formData.selectedOtDates.length} selected)</Label>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[11px] px-2"
                          onClick={() => setFormData({ ...formData, selectedOtDates: eligibleDates })}
                          disabled={eligibleDates.length === 0}
                        >
                          Select All Eligible
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 text-[11px] px-2"
                          onClick={() => setFormData({ ...formData, selectedOtDates: [] })}
                        >
                          Clear
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {explicitOtDates.map((d) => {
                        const isFuture = d > todayStr;
                        const checked = formData.selectedOtDates.includes(d);
                        const isSpec = isWeekend(parseISO(d)) || formData.isHoliday || holidaySet.has(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            disabled={isFuture}
                            onClick={() => {
                              const next = checked
                                ? formData.selectedOtDates.filter((item) => item !== d)
                                : normalizeIsoDates([...formData.selectedOtDates, d]);
                              setFormData({ ...formData, selectedOtDates: next });
                            }}
                            className={`px-2.5 py-1 rounded-md border text-xs transition-colors flex items-center gap-1.5 ${
                              isFuture
                                ? "bg-muted/40 text-muted-foreground opacity-50 cursor-not-allowed"
                                : checked
                                ? "bg-blue-600 text-white border-blue-600"
                                : "bg-background hover:bg-muted/50 border-input"
                            }`}
                          >
                            <span>{format(parseISO(d), "EEE, MMM d")}</span>
                            <span className={`text-[10px] px-1 rounded ${checked ? "bg-blue-500 text-white" : "bg-muted text-muted-foreground"}`}>
                              {isFuture ? "upcoming" : isSpec ? "1.5x" : "1.0x"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {eligibleDates.length === 0 && (
                      <p className="text-xs text-amber-700">All scheduled OT dates under this Office Order are still in the future.</p>
                    )}
                  </div>
                );
              }
              return (
                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label>Start Date</Label>
                    <Input 
                      type="date" 
                      required 
                      max={modalType === 'earned' ? format(new Date(), "yyyy-MM-dd") : undefined}
                      value={formData.date}
                      onChange={(e) => setFormData({...formData, date: e.target.value})}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>End Date (Optional mass add)</Label>
                    <Input 
                      type="date" 
                      max={modalType === 'earned' ? format(new Date(), "yyyy-MM-dd") : undefined}
                      value={formData.endDate}
                      onChange={(e) => setFormData({...formData, endDate: e.target.value})}
                    />
                  </div>
                </div>
              );
            })()}

            {modalType === 'earned' && (
              <label className="flex items-start gap-3 cursor-pointer group p-3 border rounded-md bg-muted/20 hover:bg-muted/30 transition-colors mt-2">
                <input 
                  type="checkbox" 
                  className="mt-1 rounded border-gray-300 text-blue-600 focus:ring-blue-500 transition-all"
                  checked={formData.isHoliday}
                  onChange={(e) => setFormData({...formData, isHoliday: e.target.checked})}
                />
                <div className="text-sm">
                  <span className="font-medium block group-hover:text-blue-700 transition-colors">Weekday Holiday</span>
                  <span className="text-xs text-muted-foreground leading-relaxed">Check this if the overtime falls on a weekday holiday. Weekends are automatically detected. Multiplier: 1.5x</span>
                </div>
              </label>
            )}

            {modalType === 'earned' && (() => {
              const selectedOO = formData.office_order_id !== "none"
                ? officeOrders.find((oo) => oo.id === formData.office_order_id)
                : undefined;
              const explicitSelected = selectedOO?.ot_dates?.length ? formData.selectedOtDates : undefined;
              const isWeekendDay = formData.date ? isWeekend(parseISO(formData.date)) : false;
              const isSpecialDay = isWeekendDay || formData.isHoliday;
              const preview = calculateCtoPreview(
                formData.date,
                formData.endDate,
                Number(formData.hours || 0),
                formData.isHoliday,
                explicitSelected,
                selectedOO?.ot_holiday_dates || undefined
              );

              return (
                <div className="space-y-4">
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="grid gap-2">
                        <Label>Start Time</Label>
                        <Input 
                          type="time" 
                          value={formData.startTime}
                          onChange={(e) => setFormData({...formData, startTime: e.target.value})}
                        />
                      </div>
                      <div className="grid gap-2">
                        <Label>End Time</Label>
                        <Input 
                          type="time" 
                          value={formData.endTime}
                          onChange={(e) => setFormData({...formData, endTime: e.target.value})}
                        />
                      </div>
                      <div className="grid gap-2">
                        <Label>Break (mins)</Label>
                        <Input 
                          type="number" 
                          min="0"
                          max="240"
                          value={formData.breakMinutes}
                          onChange={(e) => setFormData({...formData, breakMinutes: e.target.value})}
                        />
                      </div>
                    </div>
                    {!isSpecialDay && (
                      <div className="flex flex-wrap gap-2 justify-end">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs bg-muted/30 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 transition-colors"
                          onClick={() => setFormData({...formData, startTime: "18:00", endTime: "20:00", breakMinutes: "0"})}
                        >
                          6 PM - 8 PM
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs bg-muted/30 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 transition-colors"
                          onClick={() => setFormData({...formData, startTime: "18:00", endTime: "21:00", breakMinutes: "0"})}
                        >
                          6 PM - 9 PM
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs bg-muted/30 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 transition-colors"
                          onClick={() => setFormData({...formData, startTime: "18:00", endTime: "22:00", breakMinutes: "0"})}
                        >
                          <Clock className="w-3 h-3 mr-1.5 text-blue-500" />
                          6 PM - 10 PM
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="grid gap-3 border p-4 rounded-md bg-muted/10">
                    <div className="grid gap-2">
                      <div className="flex items-center justify-between">
                        <Label>Net Work Hours (Per day)</Label>
                        {isSpecialDay && (
                          <div className="flex gap-2">
                            <Button 
                              type="button" 
                              variant="outline" 
                              size="sm" 
                              className={`h-7 text-xs transition-colors ${formData.hours === "4" ? "bg-blue-100 text-blue-700 border-blue-300 hover:bg-blue-200" : ""}`}
                              onClick={() => setFormData({...formData, hours: "4", startTime: "08:00", endTime: "12:00", breakMinutes: "0"})}
                            >
                              Half Day (4h)
                            </Button>
                            <Button 
                              type="button" 
                              variant="outline" 
                              size="sm" 
                              className={`h-7 text-xs transition-colors ${formData.hours === "8" ? "bg-blue-100 text-blue-700 border-blue-300 hover:bg-blue-200" : ""}`}
                              onClick={() => setFormData({...formData, hours: "8", startTime: "08:00", endTime: "17:00", breakMinutes: "60"})}
                            >
                              Whole Day (8h)
                            </Button>
                          </div>
                        )}
                      </div>
                      <Input 
                        type="number" 
                        step="0.5"
                        min="0.5"
                        required 
                        value={formData.hours}
                        onChange={(e) => setFormData({...formData, hours: e.target.value})}
                        placeholder="Auto-calculated from Start/End time or enter manually"
                      />
                    </div>

                    {preview.days > 0 && preview.workHours > 0 ? (
                      <div className="mt-2 p-3 bg-blue-50 border border-blue-100 rounded-md text-blue-900 text-sm space-y-1.5 shadow-sm">
                        <div className="flex justify-between items-center">
                          <span className="text-blue-700">Total Days:</span>
                          <span className="font-medium">{preview.days} day{preview.days > 1 ? 's' : ''}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-blue-700">Total Net Work Hours:</span>
                          <span className="font-medium">{preview.workHours} hrs</span>
                        </div>
                        <div className="flex justify-between items-center pt-2 border-t border-blue-200/50 mt-1">
                          <span className="font-bold text-base text-blue-950">Total CTO Credits to Earn:</span>
                          <span className="font-bold text-base text-blue-950">{preview.ctoHours} hrs</span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })()}

            {modalType === 'used' && (() => {
              const daysRequested = (() => {
                try {
                  const s = parseISO(formData.date);
                  const e = formData.endDate ? parseISO(formData.endDate) : s;
                  if (isAfter(s, e)) return 1;
                  let count = 0;
                  let c = s;
                  while (c <= e && count < 31) { count++; c = addDays(c, 1); }
                  return Math.max(1, count);
                } catch {
                  return 1;
                }
              })();
              const perDay = Math.max(0, Number(formData.usedHours || 0));
              const totalNeeded = Number((perDay * daysRequested).toFixed(2));
              const totalEligibleAvailable = eligibleOrdersForUsed.reduce(
                (sum, oo) => sum + Number(oo.user_balance?.available_hours ?? 0),
                0
              );
              const totalPendingEarned = eligibleOrdersForUsed.reduce(
                (sum, oo) => sum + Number(oo.user_balance?.pending_earned_hours ?? 0),
                0
              );

              // Auto FEFO preview
              let rem = totalNeeded;
              const fefoPreview: { order: OfficeOrder; take: number }[] = [];
              for (const oo of eligibleOrdersForUsed) {
                if (rem <= 0) break;
                const avail = Number(oo.user_balance?.available_hours ?? 0);
                if (avail <= 0) continue;
                const take = Number(Math.min(avail, rem).toFixed(2));
                fefoPreview.push({ order: oo, take });
                rem = Number((rem - take).toFixed(2));
              }

              const manualTotal = Object.values(manualOrderHours).reduce(
                (sum, v) => sum + Number(v || 0),
                0
              );

              return (
                <div className="space-y-4 mt-2 border rounded-lg p-4 bg-muted/10">
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between">
                      <Label>Hours per Day</Label>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={`h-7 text-xs ${formData.usedHours === "4" ? "bg-blue-100 text-blue-700 border-blue-300" : ""}`}
                          onClick={() => setFormData({ ...formData, usedHours: "4" })}
                        >
                          Half Day (4h)
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={`h-7 text-xs ${formData.usedHours === "8" ? "bg-blue-100 text-blue-700 border-blue-300" : ""}`}
                          onClick={() => setFormData({ ...formData, usedHours: "8" })}
                        >
                          Full Day (8h)
                        </Button>
                      </div>
                    </div>
                    <Input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="24"
                      required
                      value={formData.usedHours}
                      onChange={(e) => setFormData({ ...formData, usedHours: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">
                      Total requested: <span className="font-semibold text-foreground">{totalNeeded} hrs</span> ({daysRequested} day{daysRequested > 1 ? "s" : ""} × {perDay} hrs/day) • Available across valid orders: <span className="font-semibold text-foreground">{totalEligibleAvailable.toFixed(2)} hrs</span>
                    </p>
                  </div>

                  <div className="space-y-2 pt-2 border-t">
                    <div className="flex items-center justify-between">
                      <Label>Office Order Coverage</Label>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={usedAllocationMode === "auto" ? "default" : "outline"}
                          className="h-7 text-xs"
                          onClick={() => setUsedAllocationMode("auto")}
                        >
                          Auto (Expiring First)
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={usedAllocationMode === "manual" ? "default" : "outline"}
                          className="h-7 text-xs"
                          onClick={() => setUsedAllocationMode("manual")}
                        >
                          Choose Order(s)
                        </Button>
                      </div>
                    </div>

                    {eligibleOrdersForUsed.length === 0 ? (
                      <p className="text-xs text-red-500">
                        You do not have any active Office Orders valid on {formData.date}.
                      </p>
                    ) : usedAllocationMode === "auto" ? (
                      <div className="space-y-2">
                        {fefoPreview.length > 0 && (
                          <div className="p-3 rounded-md bg-blue-50/70 border border-blue-100 space-y-1.5 text-xs">
                            <p className="font-semibold text-blue-950">Automatic Allocation Preview:</p>
                            {fefoPreview.map(({ order, take }) => (
                              <div key={order.id} className="flex justify-between text-blue-900">
                                <span className="truncate pr-2">
                                  {order.memo_number ? `${order.memo_number}: ` : ""}{order.subject} (exp. {format(parseISO(order.valid_until), "MMM d, yyyy")})
                                </span>
                                <span className="font-semibold shrink-0">{take} hrs</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {rem > 0 && (
                          <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
                            Insufficient approved balance across your Office Orders (short by {rem.toFixed(2)} hrs).
                            {totalPendingEarned > 0 && (
                              <span className="block mt-1 text-amber-700">
                                Note: You have {totalPendingEarned.toFixed(2)} hrs of pending overtime awaiting approval.
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {eligibleOrdersForUsed.map((oo) => {
                          const avail = Number(oo.user_balance?.available_hours ?? 0);
                          const currentVal = manualOrderHours[oo.id] ?? "";
                          const isChecked = Number(currentVal || 0) > 0;
                          return (
                            <div
                              key={oo.id}
                              className={`flex items-center justify-between gap-3 p-2.5 rounded-md border text-xs ${
                                avail <= 0 ? "opacity-50 bg-muted/30" : "bg-background"
                              }`}
                            >
                              <label className="flex items-start gap-2 flex-1 cursor-pointer min-w-0">
                                <input
                                  type="checkbox"
                                  disabled={avail <= 0}
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      const remainingNeeded = Math.max(0, totalNeeded - manualTotal);
                                      const suggested = Math.min(avail, remainingNeeded > 0 ? remainingNeeded : Math.min(avail, totalNeeded));
                                      setManualOrderHours((prev) => ({
                                        ...prev,
                                        [oo.id]: suggested > 0 ? String(Number(suggested.toFixed(2))) : "",
                                      }));
                                    } else {
                                      setManualOrderHours((prev) => {
                                        const next = { ...prev };
                                        delete next[oo.id];
                                        return next;
                                      });
                                    }
                                  }}
                                  className="mt-0.5 rounded border-gray-300 text-blue-600"
                                />
                                <div className="min-w-0">
                                  <p className="font-medium truncate">
                                    {oo.memo_number ? `${oo.memo_number}: ` : ""}{oo.subject}
                                  </p>
                                  <p className="text-muted-foreground">
                                    Available: <span className="font-semibold text-foreground">{avail.toFixed(2)} hrs</span> • Exp. {format(parseISO(oo.valid_until), "MMM d, yyyy")}
                                  </p>
                                </div>
                              </label>
                              <Input
                                type="number"
                                step="0.5"
                                min="0"
                                max={avail}
                                disabled={avail <= 0}
                                placeholder="0"
                                className="w-20 h-8 text-xs text-right"
                                value={currentVal}
                                onChange={(e) =>
                                  setManualOrderHours((prev) => ({
                                    ...prev,
                                    [oo.id]: e.target.value,
                                  }))
                                }
                              />
                            </div>
                          );
                        })}
                        <div className="flex justify-between text-xs pt-1 font-medium">
                          <span>Allocated Total:</span>
                          <span className={Math.abs(manualTotal - totalNeeded) <= 0.01 ? "text-emerald-600" : "text-amber-600"}>
                            {manualTotal.toFixed(2)} / {totalNeeded.toFixed(2)} hrs
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
            <div className="grid gap-2">
              <Label>Reason</Label>
              <Input 
                required 
                placeholder={modalType === 'earned' ? "e.g. Weekend server maintenance" : "e.g. Personal errands"}
                value={formData.reason}
                onChange={(e) => setFormData({...formData, reason: e.target.value})}
              />
            </div>
            <DialogFooter className="mt-6">
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Submitting Request...</>
                ) : (
                  "Submit Request"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Review Modal (Admin Only) */}
      {isAdminOrManager && (
        <>
          <Dialog open={isReviewModalOpen} onOpenChange={setIsReviewModalOpen}>
            <DialogContent className="sm:max-w-xl w-[95vw] max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Review Request</DialogTitle>
              </DialogHeader>
              {selectedEntry && (
                <div className="space-y-4 py-4">
                  <div className="grid grid-cols-2 gap-4 text-sm bg-muted/30 p-4 rounded-lg">
                    <div>
                      <span className="text-muted-foreground block text-xs">Employee</span>
                      <span className="font-medium">{selectedEntry.user?.first_name} {selectedEntry.user?.last_name}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-xs">Type</span>
                      <span>{getTypeBadge(selectedEntry.type)}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-xs">Date</span>
                      <span className="font-medium">{format(parseISO(selectedEntry.date), "MMM d, yyyy")}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-xs">Hours</span>
                      <span className="font-medium">{selectedEntry.hours} hrs</span>
                    </div>
                    {selectedEntry.type === 'used' && ((selectedEntry.allocations && selectedEntry.allocations.length > 0) || selectedEntry.office_order) && (
                      <div className="col-span-2">
                        <span className="text-muted-foreground block text-xs">Office Order Allocation(s)</span>
                        {selectedEntry.allocations && selectedEntry.allocations.length > 0 ? (
                          <div className="mt-1 space-y-1">
                            {selectedEntry.allocations.map((alloc) => (
                              <div key={alloc.id} className="flex justify-between text-xs font-medium text-blue-700 bg-blue-50/70 px-2.5 py-1.5 rounded">
                                <span>
                                  {alloc.office_order?.memo_number ? `${alloc.office_order.memo_number} - ` : ""}
                                  {alloc.office_order?.subject ?? "Office Order"}
                                </span>
                                <span>{Number(alloc.hours)} hrs</span>
                              </div>
                            ))}
                          </div>
                        ) : selectedEntry.office_order ? (
                          <p className="mt-1 font-medium text-blue-700">
                            {selectedEntry.office_order.memo_number ? `${selectedEntry.office_order.memo_number} - ` : ''}{selectedEntry.office_order.subject}
                          </p>
                        ) : null}
                      </div>
                    )}
                    <div className="col-span-2">
                      <span className="text-muted-foreground block text-xs">Reason</span>
                      <p className="mt-1 p-3 border rounded-md bg-muted/20">{selectedEntry.reason}</p>
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <Label>Review Notes (Optional)</Label>
                    <Input 
                      placeholder="Add a comment or explanation..."
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                    />
                  </div>

                  <div className="flex gap-3 pt-4">
                    <Button 
                      variant="outline" 
                      className="flex-1 border-red-200 text-red-600 hover:bg-red-50"
                      disabled={isSubmitting}
                      onClick={() => handleReview("rejected")}
                    >
                      {isSubmitting ? (
                        <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Rejecting...</>
                      ) : (
                        <><XCircle className="w-4 h-4 mr-2" /> Reject</>
                      )}
                    </Button>
                    <Button 
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700"
                      disabled={isSubmitting}
                      onClick={() => handleReview("approved")}
                    >
                      {isSubmitting ? (
                        <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Approving...</>
                      ) : (
                        <><CheckCircle2 className="w-4 h-4 mr-2" /> Approve</>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>

          <Dialog open={isBulkReviewModalOpen} onOpenChange={setIsBulkReviewModalOpen}>
            <DialogContent className="sm:max-w-xl w-[95vw] max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Bulk Review ({selectedIds.length} requests)</DialogTitle>
                <DialogDescription>
                  You are about to approve or reject {selectedIds.length} pending requests at once.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="grid gap-2">
                  <Label>Review Notes (Optional)</Label>
                  <Input 
                    placeholder="Add a common comment for all these requests..."
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                  />
                </div>

                <div className="flex gap-3 pt-4">
                  <Button 
                    variant="outline" 
                    className="flex-1 border-red-200 text-red-600 hover:bg-red-50"
                    disabled={isSubmitting}
                    onClick={() => handleBulkReview("rejected")}
                  >
                    {isSubmitting ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Rejecting...</>
                    ) : (
                      <><XCircle className="w-4 h-4 mr-2" /> Reject All</>
                    )}
                  </Button>
                  <Button 
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700"
                    disabled={isSubmitting}
                    onClick={() => handleBulkReview("approved")}
                  >
                    {isSubmitting ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Approving...</>
                    ) : (
                      <><CheckCircle2 className="w-4 h-4 mr-2" /> Approve All</>
                    )}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}

      {/* Calendar Modal */}
      <Dialog open={isCalendarModalOpen} onOpenChange={setIsCalendarModalOpen}>
        <DialogContent className="sm:max-w-4xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Overtime & Time Off Calendar</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold text-slate-800">{format(currentCalendarMonth, "MMMM yyyy")}</h2>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setCurrentCalendarMonth(subMonths(currentCalendarMonth, 1))}>Prev</Button>
                <Button variant="outline" size="sm" onClick={() => setCurrentCalendarMonth(new Date())}>Today</Button>
                <Button variant="outline" size="sm" onClick={() => setCurrentCalendarMonth(addMonths(currentCalendarMonth, 1))}>Next</Button>
              </div>
            </div>
            
            <div className="grid grid-cols-7 gap-2">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                <div key={day} className="text-center font-semibold text-sm text-muted-foreground pb-2 border-b">
                  {day}
                </div>
              ))}
              
              {(() => {
                const start = startOfWeek(startOfMonth(currentCalendarMonth));
                const end = endOfWeek(endOfMonth(currentCalendarMonth));
                const days = eachDayOfInterval({ start, end });
                
                return days.map((day, i) => {
                  const dayEntries = currentData?.entries.filter(e => e.status !== "rejected" && isSameDay(parseISO(e.date), day)) || [];
                  const isCurrentMonth = isSameMonth(day, currentCalendarMonth);
                  const isToday = isSameDay(day, new Date());
                  
                  return (
                    <div 
                      key={i} 
                      className={`min-h-[120px] p-2 border rounded-md flex flex-col transition-all ${
                        !isCurrentMonth ? 'bg-muted/30 text-muted-foreground/50 border-dashed' : 
                        isToday ? 'bg-blue-50/50 border-blue-200 shadow-sm' : 
                        'bg-card hover:bg-muted/20 hover:shadow-sm'
                      }`}
                    >
                      <div className="flex justify-end mb-1.5">
                        <span className={`text-sm font-medium w-7 h-7 flex items-center justify-center rounded-full ${
                          isToday ? 'bg-blue-600 text-white' : ''
                        }`}>
                          {format(day, "d")}
                        </span>
                      </div>
                      <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[85px] no-scrollbar">
                        {dayEntries.map(e => (
                          <div 
                            key={e.id} 
                            className={`text-xs px-2 py-1.5 rounded-md font-medium truncate border shadow-sm ${
                              e.type === 'earned' 
                                ? 'bg-blue-100/50 text-blue-800 border-blue-200' 
                                : 'bg-purple-100/50 text-purple-800 border-purple-200'
                            }`} 
                            title={`${Number(e.hours)}h - ${e.reason} (${e.status})`}
                          >
                            <span className="font-bold">{Number(e.hours)}h</span> {e.type === 'earned' ? 'OT' : 'Off'}
                            {e.status === 'pending' && <span className="ml-1 opacity-70">(Pending)</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}
