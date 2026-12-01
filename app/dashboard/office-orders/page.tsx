"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isAfter,
  isWeekend,
  isSameMonth,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/axios";
import {
  calculateCtoPreview,
  calculateNetDailyHours,
  createInitialOfficeOrderForm,
  formatOtScheduleSummary,
  generateAlternatingDates,
  generateDatesByWeekdays,
  normalizeIsoDates,
  SCHEDULE_MODE_LABELS,
  WEEKDAY_OPTIONS,
  type OfficeOrderFormState,
  type OtScheduleMode,
} from "@/lib/cto-schedule";
import { useAuthStore } from "@/store/auth-store";
import type { OfficeOrder } from "@/store/cto-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type UserItem = {
  id: string;
  first_name: string;
  last_name: string;
  role?: string;
};

function getErrorMessage(error: unknown, fallback: string): string {
  return (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
}

export default function OfficeOrdersPage() {
  const { user, isAuthenticated } = useAuthStore();
  const router = useRouter();
  const isAdminOrManager = user?.role === "admin" || user?.role === "manager";

  const [officeOrders, setOfficeOrders] = useState<OfficeOrder[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [currentPage, setCurrentPage] = useState(1);

  // Form Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OfficeOrder | null>(null);
  const [form, setForm] = useState<OfficeOrderFormState>(createInitialOfficeOrderForm);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [otCalendarMonth, setOtCalendarMonth] = useState(new Date());
  const [altHelperFrom, setAltHelperFrom] = useState(format(new Date(), "yyyy-MM-dd"));
  const [altHelperTo, setAltHelperTo] = useState(format(addDays(new Date(), 6), "yyyy-MM-dd"));

  // Delete Confirmation Modal
  const [deletingOrder, setDeletingOrder] = useState<OfficeOrder | null>(null);

  useEffect(() => {
    if (isAuthenticated && user && !isAdminOrManager) {
      router.replace("/dashboard/cto");
    }
  }, [isAuthenticated, user, isAdminOrManager, router]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [ordersRes, usersRes] = await Promise.all([
        api.get("/office-orders"),
        api.get("/users"),
      ]);
      setOfficeOrders(Array.isArray(ordersRes.data?.data) ? ordersRes.data.data : []);
      setUsers(Array.isArray(usersRes.data?.data) ? usersRes.data.data : []);
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to load office orders"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user && isAdminOrManager) {
      loadData();
    }
  }, [user, isAdminOrManager]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return officeOrders.filter((oo) => {
      if (statusFilter === "active" && !oo.is_active) return false;
      if (statusFilter === "inactive" && oo.is_active) return false;
      if (!q) return true;
      const inMemo = (oo.memo_number || "").toLowerCase().includes(q);
      const inSubject = oo.subject.toLowerCase().includes(q);
      const inDesc = (oo.description || "").toLowerCase().includes(q);
      const inUsers = (oo.users || []).some((u) =>
        `${u.first_name} ${u.last_name}`.toLowerCase().includes(q)
      );
      return inMemo || inSubject || inDesc || inUsers;
    });
  }, [officeOrders, searchQuery, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter]);

  const ITEMS_PER_PAGE = 10;
  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ITEMS_PER_PAGE));
  const paginatedOrders = filteredOrders.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const filteredUsers = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => `${u.first_name} ${u.last_name}`.toLowerCase().includes(q));
  }, [users, employeeSearch]);

  const stats = useMemo(() => {
    const total = officeOrders.length;
    const active = officeOrders.filter((o) => o.is_active).length;
    const withSchedule = officeOrders.filter(
      (o) => (o.ot_dates && o.ot_dates.length > 0) || Boolean(o.ot_start_date)
    ).length;
    const inactive = total - active;
    return { total, active, withSchedule, inactive };
  }, [officeOrders]);

  const openCreateModal = () => {
    setEditingOrder(null);
    setForm(createInitialOfficeOrderForm());
    setEmployeeSearch("");
    setOtCalendarMonth(new Date());
    setAltHelperFrom(format(new Date(), "yyyy-MM-dd"));
    setAltHelperTo(format(addDays(new Date(), 6), "yyyy-MM-dd"));
    setIsFormOpen(true);
  };

  const populateFormFromOrder = (oo: OfficeOrder, asDuplicate = false) => {
    const existingDates = oo.ot_dates ? normalizeIsoDates(oo.ot_dates) : [];
    const existingMode = (oo.ot_schedule_mode ||
      (existingDates.length > 0 ? "custom_dates" : "consecutive")) as OtScheduleMode;
    const inferredWeekdays =
      existingDates.length > 0
        ? Array.from(new Set(existingDates.map((d) => parseISO(d).getDay()))).sort((a, b) => a - b)
        : [1, 3, 5];

    if (existingDates.length > 0) {
      setOtCalendarMonth(parseISO(existingDates[0]));
      setAltHelperFrom(existingDates[0]);
      setAltHelperTo(existingDates[existingDates.length - 1]);
    } else if (oo.ot_start_date) {
      const startStr = oo.ot_start_date.split("T")[0];
      setOtCalendarMonth(parseISO(startStr));
      setAltHelperFrom(startStr);
      setAltHelperTo((oo.ot_end_date || oo.ot_start_date).split("T")[0]);
    } else {
      setOtCalendarMonth(new Date());
    }

    setEditingOrder(asDuplicate ? null : oo);
    setEmployeeSearch("");
    setForm({
      memo_number: asDuplicate ? "" : oo.memo_number || "",
      subject: asDuplicate ? `${oo.subject} (Copy)` : oo.subject,
      description: oo.description || "",
      date_issued: asDuplicate ? format(new Date(), "yyyy-MM-dd") : oo.date_issued.split("T")[0],
      valid_from: oo.valid_from.split("T")[0],
      valid_until: oo.valid_until.split("T")[0],
      ot_start_date: oo.ot_start_date ? oo.ot_start_date.split("T")[0] : "",
      ot_end_date: oo.ot_end_date ? oo.ot_end_date.split("T")[0] : "",
      ot_schedule_mode: existingMode,
      ot_dates: existingDates,
      ot_holiday_dates: oo.ot_holiday_dates ? normalizeIsoDates(oo.ot_holiday_dates) : [],
      ot_weekdays: inferredWeekdays,
      ot_start_time: oo.ot_start_time ? oo.ot_start_time.slice(0, 5) : "",
      ot_end_time: oo.ot_end_time ? oo.ot_end_time.slice(0, 5) : "",
      break_minutes: String(oo.break_minutes ?? 0),
      is_holiday: Boolean(oo.is_holiday),
      is_active: asDuplicate ? true : oo.is_active,
      user_ids: oo.users?.map((u) => u.id) || [],
    });
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subject.trim()) return toast.error("Subject is required");
    if (form.user_ids.length === 0) return toast.error("Please assign at least one employee");
    if (isAfter(parseISO(form.valid_from), parseISO(form.valid_until))) {
      return toast.error("Valid From must be before or equal to Valid Until");
    }

    const mode = form.ot_schedule_mode;
    const normalizedOtDates = mode === "consecutive" ? [] : normalizeIsoDates(form.ot_dates);

    if (mode !== "consecutive" && normalizedOtDates.length === 0) {
      return toast.error("Please select at least one overtime date for the chosen schedule type.");
    }

    if (mode === "consecutive" && form.ot_start_date && form.ot_end_date) {
      if (isAfter(parseISO(form.ot_start_date), parseISO(form.ot_end_date))) {
        return toast.error("OT End Date must be at or after OT Start Date");
      }
    }

    if (form.ot_start_time && form.ot_end_time) {
      if (calculateNetDailyHours(form.ot_start_time, form.ot_end_time, 0) <= 0) {
        return toast.error("OT End Time must be after OT Start Time");
      }
    }

    const effectiveStartDate =
      mode !== "consecutive" && normalizedOtDates.length > 0
        ? normalizedOtDates[0]
        : form.ot_start_date || null;
    const effectiveEndDate =
      mode !== "consecutive" && normalizedOtDates.length > 0
        ? normalizedOtDates[normalizedOtDates.length - 1]
        : form.ot_end_date || form.ot_start_date || null;

    const payload = {
      memo_number: form.memo_number.trim() || null,
      subject: form.subject.trim(),
      description: form.description.trim() || null,
      date_issued: form.date_issued,
      valid_from: form.valid_from,
      valid_until: form.valid_until,
      ot_schedule_mode: mode,
      ot_dates: mode !== "consecutive" ? normalizedOtDates : null,
      ot_start_date: effectiveStartDate,
      ot_end_date: effectiveEndDate,
      ot_start_time: form.ot_start_time || null,
      ot_end_time: form.ot_end_time || null,
      break_minutes: Number(form.break_minutes || 0),
      is_holiday: form.is_holiday,
      ot_holiday_dates:
        form.ot_holiday_dates.length > 0 ? normalizeIsoDates(form.ot_holiday_dates) : null,
      is_active: form.is_active,
      user_ids: form.user_ids,
    };

    try {
      setIsSubmitting(true);
      if (editingOrder) {
        await api.put(`/office-orders/${editingOrder.id}`, payload);
        toast.success("Office order updated successfully");
      } else {
        await api.post("/office-orders", payload);
        toast.success("Office order created successfully");
      }
      setIsFormOpen(false);
      setEditingOrder(null);
      setForm(createInitialOfficeOrderForm());
      loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to save office order"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (order: OfficeOrder) => {
    try {
      await api.put(`/office-orders/${order.id}`, { is_active: !order.is_active });
      toast.success(order.is_active ? "Office order deactivated" : "Office order activated");
      loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to update status"));
    }
  };

  const confirmDelete = async () => {
    if (!deletingOrder) return;
    try {
      await api.delete(`/office-orders/${deletingOrder.id}`);
      toast.success("Office order deleted successfully");
      setDeletingOrder(null);
      loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete office order"));
    }
  };

  if (!isAdminOrManager && isAuthenticated && user) {
    return null;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Office Orders &amp; Memorandums</h1>
          <p className="text-muted-foreground">
            Create and manage overtime memorandums, alternating OT schedules, credit caps, and authorized staff.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/cto">
            <Button variant="outline">
              <Clock className="w-4 h-4 mr-2" />
              Go to CTO / Time Off
            </Button>
          </Link>
          <Button onClick={openCreateModal} className="bg-blue-600 hover:bg-blue-700">
            <Plus className="w-4 h-4 mr-2" />
            New Office Order
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Orders</CardTitle>
            <FileText className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
            <p className="text-xs text-muted-foreground mt-1">All recorded memorandums</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Orders</CardTitle>
            <Power className="w-4 h-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">{stats.active}</div>
            <p className="text-xs text-muted-foreground mt-1">Visible for employee OT logs</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">With OT Schedule</CardTitle>
            <Calendar className="w-4 h-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">{stats.withSchedule}</div>
            <p className="text-xs text-muted-foreground mt-1">Pre-calculated credit windows</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Inactive</CardTitle>
            <Users className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-600">{stats.inactive}</div>
            <p className="text-xs text-muted-foreground mt-1">Archived / hidden from new logs</p>
          </CardContent>
        </Card>
      </div>

      {/* Main List Card */}
      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4">
          <div className="flex items-center gap-2 bg-muted p-1 rounded-md w-fit">
            {(["all", "active", "inactive"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 text-sm font-medium rounded-sm capitalize transition-all ${
                  statusFilter === tab
                    ? "bg-background shadow-sm text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search memo #, subject, or employee..."
              className="pl-9"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </CardHeader>

        <CardContent className="pt-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center text-muted-foreground gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading office orders...
            </div>
          ) : paginatedOrders.length === 0 ? (
            <div className="text-center py-12 space-y-3">
              <p className="text-muted-foreground">
                {searchQuery || statusFilter !== "all"
                  ? "No office orders match your current filter."
                  : "No office orders created yet."}
              </p>
              {!searchQuery && statusFilter === "all" && (
                <Button onClick={openCreateModal} variant="outline">
                  <Plus className="w-4 h-4 mr-2" />
                  Create First Office Order
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-muted/50">
                  <tr>
                    <th className="px-4 py-3 font-medium">Memo / Subject</th>
                    <th className="px-4 py-3 font-medium">Overtime Schedule</th>
                    <th className="px-4 py-3 font-medium">Validity</th>
                    <th className="px-4 py-3 font-medium">Authorized Staff</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {paginatedOrders.map((oo) => {
                    const otLabel = formatOtScheduleSummary(oo);
                    const isExpired = isAfter(
                      startOfDay(new Date()),
                      startOfDay(parseISO(oo.valid_until))
                    );
                    return (
                      <tr key={oo.id} className="hover:bg-muted/30 transition-colors align-top">
                        <td className="px-4 py-3 max-w-xs">
                          <div className="font-semibold text-foreground">
                            {oo.memo_number ? (
                              <span className="text-blue-700 mr-1.5">{oo.memo_number}</span>
                            ) : null}
                            {oo.subject}
                          </div>
                          {oo.description && (
                            <p className="text-xs text-muted-foreground line-clamp-2 mt-1">
                              {oo.description}
                            </p>
                          )}
                          <p className="text-[11px] text-muted-foreground mt-1">
                            Issued: {format(parseISO(oo.date_issued), "MMM d, yyyy")}
                          </p>
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">
                          {otLabel ? (
                            <div className="space-y-1">
                              <div className="text-xs font-medium text-blue-700">{otLabel}</div>
                              {oo.ot_start_time && oo.ot_end_time && (
                                <div className="text-xs text-muted-foreground">
                                  {oo.ot_start_time.slice(0, 5)} – {oo.ot_end_time.slice(0, 5)}
                                  {oo.break_minutes ? ` (${oo.break_minutes}m break)` : ""}
                                </div>
                              )}
                              {oo.estimated_cto_hours && (
                                <Badge variant="secondary" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                                  Max {oo.estimated_cto_hours} CTO hrs
                                </Badge>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">General validity window</span>
                          )}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap text-xs">
                          <div>{format(parseISO(oo.valid_from), "MMM d, yyyy")}</div>
                          <div className="text-muted-foreground">
                            to {format(parseISO(oo.valid_until), "MMM d, yyyy")}
                          </div>
                          {isExpired && (
                            <Badge variant="outline" className="mt-1 text-[10px] text-amber-700 border-amber-300 bg-amber-50">
                              Expired
                            </Badge>
                          )}
                        </td>

                        <td className="px-4 py-3 max-w-[220px]">
                          <div className="flex flex-wrap gap-1">
                            {(oo.users || []).slice(0, 4).map((u) => (
                              <Badge
                                key={u.id}
                                variant="secondary"
                                className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 font-normal"
                              >
                                {u.first_name} {u.last_name[0]}.
                              </Badge>
                            ))}
                            {(oo.users?.length || 0) > 4 && (
                              <Badge variant="secondary" className="text-[10px] bg-muted font-normal">
                                +{(oo.users?.length || 0) - 4} more
                              </Badge>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge
                            variant="outline"
                            className={`text-xs border-none ${
                              oo.is_active
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {oo.is_active ? "Active" : "Inactive"}
                          </Badge>
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Duplicate office order"
                              onClick={() => populateFormFromOrder(oo, true)}
                            >
                              <Copy className="w-4 h-4 text-muted-foreground" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={oo.is_active ? "Deactivate" : "Activate"}
                              onClick={() => handleToggleActive(oo)}
                            >
                              <Power
                                className={`w-4 h-4 ${
                                  oo.is_active ? "text-emerald-600" : "text-slate-400"
                                }`}
                              />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Edit office order"
                              onClick={() => populateFormFromOrder(oo, false)}
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Delete office order"
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              onClick={() => setDeletingOrder(oo)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-4 border-t mt-4 text-xs text-muted-foreground">
                  <span>
                    Page {currentPage} of {totalPages} ({filteredOrders.length} total)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create / Edit Office Order Modal */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="sm:max-w-5xl w-[95vw] max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingOrder ? "Edit Office Order" : "Create New Office Order"}</DialogTitle>
            <DialogDescription>
              Configure memorandum details, overtime schedule (consecutive, alternating, or pattern), credit limits, and authorized staff.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-6 pt-2">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left Column: Details, Validity & Employees */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="grid gap-1.5">
                    <Label>Memo Number</Label>
                    <Input
                      placeholder="e.g. OO-2026-001"
                      value={form.memo_number}
                      onChange={(e) => setForm({ ...form, memo_number: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label>
                      Subject / Title <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      required
                      placeholder="Authority to Render Overtime..."
                      value={form.subject}
                      onChange={(e) => setForm({ ...form, subject: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid gap-1.5">
                  <Label>Description / Notes (Optional)</Label>
                  <Textarea
                    rows={2}
                    placeholder="Additional details or scope of work..."
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="grid gap-1.5">
                    <Label>
                      Date Issued <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="date"
                      required
                      value={form.date_issued}
                      onChange={(e) => {
                        const newDate = e.target.value;
                        let newValidUntil = form.valid_until;
                        if (newDate) {
                          try {
                            newValidUntil = format(addMonths(parseISO(newDate), 12), "yyyy-MM-dd");
                          } catch {}
                        }
                        setForm({
                          ...form,
                          date_issued: newDate,
                          valid_from: form.ot_dates.length === 0 && !form.ot_start_date ? newDate : form.valid_from,
                          valid_until: form.ot_dates.length === 0 && !form.ot_end_date ? newValidUntil : form.valid_until,
                        });
                      }}
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label>
                      Valid From <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="date"
                      required
                      value={form.valid_from}
                      onChange={(e) => setForm({ ...form, valid_from: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label>
                      Valid Until <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="date"
                      required
                      value={form.valid_until}
                      onChange={(e) => setForm({ ...form, valid_until: e.target.value })}
                    />
                  </div>
                </div>

                {/* Authorized Employees */}
                <div className="grid gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>
                      Authorized Employees ({form.user_ids.length} selected) <span className="text-red-500">*</span>
                    </Label>
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs px-2"
                        onClick={() => setForm({ ...form, user_ids: users.map((u) => u.id) })}
                        disabled={users.length === 0}
                      >
                        Select All
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs px-2"
                        onClick={() => setForm({ ...form, user_ids: [] })}
                        disabled={form.user_ids.length === 0}
                      >
                        Clear
                      </Button>
                    </div>
                  </div>
                  <Input
                    placeholder="Filter employees by name..."
                    className="h-8 text-xs"
                    value={employeeSearch}
                    onChange={(e) => setEmployeeSearch(e.target.value)}
                  />
                  <div className="border rounded-md max-h-56 overflow-y-auto p-2 bg-muted/10 grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {filteredUsers.length === 0 ? (
                      <span className="text-xs text-muted-foreground p-2">
                        {users.length === 0 ? "Loading users..." : "No matching employees."}
                      </span>
                    ) : (
                      filteredUsers.map((u) => (
                        <label
                          key={u.id}
                          className="flex items-center gap-2 p-1.5 hover:bg-muted/50 rounded cursor-pointer text-sm"
                        >
                          <input
                            type="checkbox"
                            className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            checked={form.user_ids.includes(u.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setForm({ ...form, user_ids: [...form.user_ids, u.id] });
                              } else {
                                setForm({
                                  ...form,
                                  user_ids: form.user_ids.filter((id) => id !== u.id),
                                });
                              }
                            }}
                          />
                          <span className="truncate">
                            {u.first_name} {u.last_name}
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  />
                  <span className="text-sm font-medium">Active (Visible to users for OT logging)</span>
                </label>
              </div>

              {/* Right Column: Overtime Schedule & Credit Calculation */}
              <div className="p-4 rounded-lg border bg-muted/15 space-y-3 h-fit">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                  Overtime Schedule &amp; Credit Calculation
                </Label>

                <div className="grid gap-1.5">
                  <Label className="text-xs">Schedule Type</Label>
                  <Select
                    value={form.ot_schedule_mode}
                    onValueChange={(val) => {
                      const nextMode = (val || "consecutive") as OtScheduleMode;
                      if (nextMode === "weekly_pattern") {
                        const startD = form.ot_start_date || form.valid_from;
                        const endD = form.ot_end_date || startD;
                        const nextDates = generateDatesByWeekdays(startD, endD, form.ot_weekdays);
                        setForm({
                          ...form,
                          ot_schedule_mode: nextMode,
                          ot_start_date: startD,
                          ot_end_date: endD,
                          ot_dates: nextDates,
                        });
                        return;
                      }
                      let nextDates = form.ot_dates;
                      if (nextMode === "custom_dates" && nextDates.length === 0 && form.ot_start_date) {
                        nextDates = generateAlternatingDates(
                          form.ot_start_date,
                          form.ot_end_date || form.ot_start_date
                        );
                      }
                      setForm({
                        ...form,
                        ot_schedule_mode: nextMode,
                        ot_dates: nextMode === "consecutive" ? [] : nextDates,
                      });
                    }}
                  >
                    <SelectTrigger className="w-full h-9 text-xs">
                      <SelectValue placeholder="Select schedule type">
                        {SCHEDULE_MODE_LABELS[form.ot_schedule_mode]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      <SelectItem value="consecutive">{SCHEDULE_MODE_LABELS.consecutive}</SelectItem>
                      <SelectItem value="custom_dates">{SCHEDULE_MODE_LABELS.custom_dates}</SelectItem>
                      <SelectItem value="weekly_pattern">{SCHEDULE_MODE_LABELS.weekly_pattern}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {form.ot_schedule_mode === "consecutive" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1.5">
                      <Label className="text-xs">OT Start Date</Label>
                      <Input
                        type="date"
                        value={form.ot_start_date}
                        onChange={(e) => {
                          const startD = e.target.value;
                          const endD = form.ot_end_date || startD;
                          let validUntil = form.valid_until;
                          if (endD) {
                            try {
                              validUntil = format(addMonths(parseISO(endD), 12), "yyyy-MM-dd");
                            } catch {}
                          }
                          setForm({
                            ...form,
                            ot_start_date: startD,
                            ot_end_date: form.ot_end_date || startD,
                            valid_from: startD || form.valid_from,
                            valid_until: validUntil,
                          });
                        }}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label className="text-xs">OT End Date</Label>
                      <Input
                        type="date"
                        value={form.ot_end_date}
                        onChange={(e) => {
                          const endD = e.target.value;
                          let validUntil = form.valid_until;
                          if (endD) {
                            try {
                              validUntil = format(addMonths(parseISO(endD), 12), "yyyy-MM-dd");
                            } catch {}
                          }
                          setForm({
                            ...form,
                            ot_end_date: endD,
                            valid_until: validUntil,
                          });
                        }}
                      />
                    </div>
                  </div>
                )}

                {form.ot_schedule_mode === "custom_dates" && (() => {
                  const monthStart = startOfMonth(otCalendarMonth);
                  const monthEnd = endOfMonth(monthStart);
                  const calStart = startOfWeek(monthStart);
                  const calEnd = endOfWeek(monthEnd);
                  const calDays = eachDayOfInterval({ start: calStart, end: calEnd });
                  const selectedSet = new Set(form.ot_dates);

                  const applyDatesUpdate = (rawDates: string[]) => {
                    const sorted = normalizeIsoDates(rawDates);
                    let validFrom = form.valid_from;
                    let validUntil = form.valid_until;
                    if (sorted.length > 0) {
                      validFrom = sorted[0];
                      try {
                        validUntil = format(addMonths(parseISO(sorted[sorted.length - 1]), 12), "yyyy-MM-dd");
                      } catch {}
                    }
                    setForm({
                      ...form,
                      ot_dates: sorted,
                      ot_start_date: sorted[0] || "",
                      ot_end_date: sorted[sorted.length - 1] || "",
                      ot_holiday_dates: form.ot_holiday_dates.filter((d) => sorted.includes(d)),
                      valid_from: validFrom,
                      valid_until: validUntil,
                    });
                  };

                  return (
                    <div className="space-y-2.5">
                      <div className="p-2.5 rounded border bg-background/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Quick Alternating Fill
                          </span>
                          {form.ot_dates.length > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-5 px-1.5 text-[11px] text-red-600 hover:text-red-700"
                              onClick={() => applyDatesUpdate([])}
                            >
                              Clear Dates
                            </Button>
                          )}
                        </div>
                        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                          <div>
                            <Label className="text-[10px] text-muted-foreground">From</Label>
                            <Input
                              type="date"
                              className="h-8 text-xs"
                              value={altHelperFrom}
                              onChange={(e) => setAltHelperFrom(e.target.value)}
                            />
                          </div>
                          <div>
                            <Label className="text-[10px] text-muted-foreground">To</Label>
                            <Input
                              type="date"
                              className="h-8 text-xs"
                              value={altHelperTo}
                              onChange={(e) => setAltHelperTo(e.target.value)}
                            />
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs px-2.5"
                            onClick={() => {
                              const generated = generateAlternatingDates(altHelperFrom, altHelperTo);
                              if (generated.length === 0) {
                                toast.error("Check From / To dates for alternating fill.");
                                return;
                              }
                              applyDatesUpdate([...form.ot_dates, ...generated]);
                            }}
                          >
                            Every Other Day
                          </Button>
                        </div>
                      </div>

                      <div className="border rounded-md bg-background p-2.5">
                        <div className="flex items-center justify-between mb-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => setOtCalendarMonth(subMonths(otCalendarMonth, 1))}
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </Button>
                          <span className="text-xs font-semibold">
                            {format(otCalendarMonth, "MMMM yyyy")}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => setOtCalendarMonth(addMonths(otCalendarMonth, 1))}
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-muted-foreground mb-1">
                          {WEEKDAY_OPTIONS.map((w) => (
                            <div key={w.day}>{w.label}</div>
                          ))}
                        </div>
                        <div className="grid grid-cols-7 gap-1">
                          {calDays.map((day) => {
                            const dateStr = format(day, "yyyy-MM-dd");
                            const inMonth = isSameMonth(day, monthStart);
                            const isSelected = selectedSet.has(dateStr);
                            return (
                              <button
                                key={dateStr}
                                type="button"
                                onClick={() => {
                                  const next = isSelected
                                    ? form.ot_dates.filter((d) => d !== dateStr)
                                    : [...form.ot_dates, dateStr];
                                  applyDatesUpdate(next);
                                }}
                                className={`h-7 rounded text-xs transition-colors flex items-center justify-center ${
                                  isSelected
                                    ? "bg-blue-600 text-white font-semibold hover:bg-blue-700"
                                    : inMonth
                                    ? "hover:bg-muted text-foreground"
                                    : "text-muted-foreground/40 hover:bg-muted/40"
                                }`}
                              >
                                {format(day, "d")}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {form.ot_schedule_mode === "weekly_pattern" && (() => {
                  const syncPatternDates = (startD: string, endD: string, weekdays: number[]) => {
                    const generated = generateDatesByWeekdays(startD, endD, weekdays);
                    let validFrom = form.valid_from;
                    let validUntil = form.valid_until;
                    if (generated.length > 0) {
                      validFrom = generated[0];
                      try {
                        validUntil = format(addMonths(parseISO(generated[generated.length - 1]), 12), "yyyy-MM-dd");
                      } catch {}
                    }
                    setForm({
                      ...form,
                      ot_start_date: startD,
                      ot_end_date: endD,
                      ot_weekdays: weekdays,
                      ot_dates: generated,
                      ot_holiday_dates: form.ot_holiday_dates.filter((d) => generated.includes(d)),
                      valid_from: validFrom,
                      valid_until: validUntil,
                    });
                  };

                  return (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="grid gap-1.5">
                          <Label className="text-xs">Pattern Start Date</Label>
                          <Input
                            type="date"
                            value={form.ot_start_date}
                            onChange={(e) =>
                              syncPatternDates(e.target.value, form.ot_end_date || e.target.value, form.ot_weekdays)
                            }
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label className="text-xs">Pattern End Date</Label>
                          <Input
                            type="date"
                            value={form.ot_end_date}
                            onChange={(e) =>
                              syncPatternDates(form.ot_start_date, e.target.value, form.ot_weekdays)
                            }
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <Label className="text-xs">Days of Week</Label>
                          <div className="flex flex-wrap gap-1">
                            {[
                              { label: "MWF", days: [1, 3, 5] },
                              { label: "TThS", days: [2, 4, 6] },
                              { label: "Weekdays", days: [1, 2, 3, 4, 5] },
                              { label: "Weekends", days: [0, 6] },
                            ].map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() =>
                                  syncPatternDates(
                                    form.ot_start_date,
                                    form.ot_end_date || form.ot_start_date,
                                    preset.days
                                  )
                                }
                                className="px-2 py-0.5 text-[10px] rounded border bg-background hover:bg-muted transition-colors"
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="grid grid-cols-7 gap-1">
                          {WEEKDAY_OPTIONS.map((w) => {
                            const active = form.ot_weekdays.includes(w.day);
                            return (
                              <button
                                key={w.day}
                                type="button"
                                onClick={() => {
                                  const nextDays = active
                                    ? form.ot_weekdays.filter((d) => d !== w.day)
                                    : [...form.ot_weekdays, w.day].sort((a, b) => a - b);
                                  syncPatternDates(
                                    form.ot_start_date,
                                    form.ot_end_date || form.ot_start_date,
                                    nextDays
                                  );
                                }}
                                className={`py-1.5 rounded text-xs font-medium border transition-colors ${
                                  active
                                    ? "bg-blue-600 text-white border-blue-600"
                                    : "bg-background hover:bg-muted text-muted-foreground"
                                }`}
                              >
                                {w.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {form.ot_schedule_mode !== "consecutive" && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Selected OT Dates ({form.ot_dates.length})</span>
                      <span>Tap ★ on a weekday to mark Holiday (1.5x)</span>
                    </div>
                    {form.ot_dates.length === 0 ? (
                      <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                        Pick dates on the calendar or select a range and pattern above.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1.5 border rounded bg-background/60">
                        {form.ot_dates.map((d) => {
                          const parsed = parseISO(d);
                          const wknd = isWeekend(parsed);
                          const isPerDateHoliday = form.ot_holiday_dates.includes(d);
                          const isSpecial = wknd || form.is_holiday || isPerDateHoliday;
                          return (
                            <span
                              key={d}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border ${
                                isSpecial
                                  ? "bg-amber-50 text-amber-900 border-amber-200"
                                  : "bg-blue-50 text-blue-900 border-blue-200"
                              }`}
                            >
                              <span>
                                {format(parsed, "MMM d")} ({format(parsed, "EEE")})
                              </span>
                              {!wknd && !form.is_holiday && (
                                <button
                                  type="button"
                                  title={
                                    isPerDateHoliday
                                      ? "Unmark Holiday (currently 1.5x)"
                                      : "Mark as Holiday (1.5x)"
                                  }
                                  onClick={() => {
                                    const nextHolidays = isPerDateHoliday
                                      ? form.ot_holiday_dates.filter((h) => h !== d)
                                      : [...form.ot_holiday_dates, d];
                                    setForm({ ...form, ot_holiday_dates: nextHolidays });
                                  }}
                                  className={`hover:scale-110 transition-transform ${
                                    isPerDateHoliday
                                      ? "text-amber-600"
                                      : "text-muted-foreground/50 hover:text-amber-600"
                                  }`}
                                >
                                  <Star
                                    className={`w-3 h-3 ${isPerDateHoliday ? "fill-amber-500" : ""}`}
                                  />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Remove ${d}`}
                                onClick={() => {
                                  const nextDates = form.ot_dates.filter((item) => item !== d);
                                  setForm({
                                    ...form,
                                    ot_dates: nextDates,
                                    ot_holiday_dates: form.ot_holiday_dates.filter((h) => h !== d),
                                    ot_start_date: nextDates[0] || "",
                                    ot_end_date: nextDates[nextDates.length - 1] || "",
                                  });
                                }}
                                className="hover:text-red-600"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Start Time</Label>
                    <Input
                      type="time"
                      value={form.ot_start_time}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        let nextBreak = form.break_minutes;
                        if (nextStart && form.ot_end_time) {
                          const rawH = calculateNetDailyHours(nextStart, form.ot_end_time, 0);
                          if (rawH > 5 && nextBreak === "0") nextBreak = "60";
                        }
                        setForm({ ...form, ot_start_time: nextStart, break_minutes: nextBreak });
                      }}
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label className="text-xs">End Time</Label>
                    <Input
                      type="time"
                      value={form.ot_end_time}
                      onChange={(e) => {
                        const nextEnd = e.target.value;
                        let nextBreak = form.break_minutes;
                        if (form.ot_start_time && nextEnd) {
                          const rawH = calculateNetDailyHours(form.ot_start_time, nextEnd, 0);
                          if (rawH > 5 && nextBreak === "0") nextBreak = "60";
                        }
                        setForm({ ...form, ot_end_time: nextEnd, break_minutes: nextBreak });
                      }}
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Break (mins)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="240"
                      value={form.break_minutes}
                      onChange={(e) => setForm({ ...form, break_minutes: e.target.value })}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    className="rounded border-gray-300 text-blue-600"
                    checked={form.is_holiday}
                    onChange={(e) => setForm({ ...form, is_holiday: e.target.checked })}
                  />
                  <span>All selected weekdays are Holiday OT (1.5x multiplier)</span>
                </label>

                {(() => {
                  const dailyNet = calculateNetDailyHours(
                    form.ot_start_time,
                    form.ot_end_time,
                    Number(form.break_minutes || 0)
                  );
                  const preview = calculateCtoPreview(
                    form.ot_start_date,
                    form.ot_end_date || form.ot_start_date,
                    dailyNet,
                    form.is_holiday,
                    form.ot_schedule_mode !== "consecutive" ? form.ot_dates : undefined,
                    form.ot_holiday_dates
                  );
                  if (preview.days <= 0 || preview.ctoHours <= 0) return null;
                  return (
                    <div className="p-2.5 rounded bg-blue-50 border border-blue-100 text-xs text-blue-900 space-y-1">
                      <div className="flex justify-between">
                        <span>Net Work Hours / Day:</span>
                        <span className="font-medium">
                          {dailyNet} hrs ({preview.days} day{preview.days > 1 ? "s" : ""}
                          {preview.specialDays > 0 ? ` · ${preview.specialDays} at 1.5x` : ""})
                        </span>
                      </div>
                      <div className="flex justify-between font-semibold text-blue-950 border-t border-blue-200/60 pt-1">
                        <span>Accumulated CTO Credits:</span>
                        <span>{preview.ctoHours} hrs</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : editingOrder ? (
                  "Save Changes"
                ) : (
                  "Create Office Order"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog open={!!deletingOrder} onOpenChange={(open) => !open && setDeletingOrder(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Office Order</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deletingOrder?.memo_number
                  ? `${deletingOrder.memo_number}: ${deletingOrder.subject}`
                  : deletingOrder?.subject}
              </span>
              ? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingOrder(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
