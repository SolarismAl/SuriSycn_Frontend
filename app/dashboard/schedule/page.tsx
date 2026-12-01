"use client";

import { useRef, useState, useEffect } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import { motion } from "motion/react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Calendar, Clock, RefreshCw, Trash2, Tag, Building2, Edit, Loader2 } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import rrulePlugin from "@fullcalendar/rrule";
import { Users, CheckCircle, XCircle, UserCheck, FileDown } from "lucide-react";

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
import { api } from "@/lib/axios";
import { toast } from "sonner";
import { useAuthStore } from "@/store/auth-store";

interface TaggedUser {
  id: string;
  first_name: string;
  last_name: string;
  pivot?: { status?: string };
}

interface ApiEvent {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  is_meeting?: boolean;
  is_reminder?: boolean;
  department_id?: string | null;
  description?: string | null;
  recurrence?: string | null;
  color?: string | null;
  tagged_users?: TaggedUser[];
  external_participants?: string[];
}

interface CalendarEventItem {
  id: string;
  title: string;
  start: string;
  end: string;
  is_meeting?: boolean;
  is_reminder?: boolean;
  department_id?: string | null;
  description?: string | null;
  tagged_users?: TaggedUser[];
  backgroundColor: string;
  borderColor: string;
}

interface DepartmentItem {
  id: string;
  name: string;
}

interface UserOption {
  id: string;
  first_name: string;
  last_name: string;
  email?: string;
  role?: string;
}

interface CalendarEventApiLike {
  id: string;
  title: string;
  startStr: string;
  endStr: string;
  start?: Date | null;
  end?: Date | null;
  backgroundColor?: string;
  extendedProps?: {
    is_meeting?: boolean;
    is_reminder?: boolean;
    department_id?: string | null;
    description?: string | null;
  };
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  const resMsg = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
  if (resMsg) return resMsg;
  return error instanceof Error ? error.message : fallback;
}

export default function SchedulePage() {
  const { user } = useAuthStore();
  const canManageEvents = user?.role === "admin" || user?.role === "manager" || user?.role === "staff";

  const calendarRef = useRef<FullCalendar>(null);

  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const eventsRes = await api.get("/events");
        const deptsRes = await api.get("/departments").catch(() => ({ data: { status: "error", data: [] } }));
        const usersRes = await api.get("/users").catch(() => ({ data: { status: "error", data: [] } }));

        if (eventsRes.data?.status === "success") {
          const eventsList: ApiEvent[] = Array.isArray(eventsRes.data.data)
            ? eventsRes.data.data
            : (eventsRes.data.data?.data || []);
          const mappedEvents: CalendarEventItem[] = eventsList.map((e) => ({
            id: e.id,
            title: e.title,
            start: e.start_date,
            end: e.end_date,
            is_meeting: e.is_meeting,
            is_reminder: e.is_reminder,
            department_id: e.department_id,
            description: e.description,
            tagged_users: e.tagged_users,
            backgroundColor: e.color || "#3b82f6",
            borderColor: e.color || "#3b82f6",
          }));
          setEvents(mappedEvents);
        }

        if (deptsRes.data?.status === "success") {
          setDepartments(deptsRes.data.data);
        }

        if (usersRes.data?.status === "success") {
          const usersList = Array.isArray(usersRes.data.data) ? usersRes.data.data : (usersRes.data.data.data || []);
          setUsers(usersList);
        }
      } catch (error) {
        console.error("Failed to fetch data", error);
        toast.error("Failed to load initial data.");
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, []);
  


  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newEventTitle, setNewEventTitle] = useState("");
  const [newEventDate, setNewEventDate] = useState("");
  const [newEventEndDate, setNewEventEndDate] = useState("");
  const [newEventTime, setNewEventTime] = useState("");
  const [newEventEndTime, setNewEventEndTime] = useState("");
  const [newEventDescription, setNewEventDescription] = useState("");
  const [newEventRecurrence, setNewEventRecurrence] = useState("none");
  const [newEventColor, setNewEventColor] = useState("#3b82f6");
  const [newEventDepartmentId, setNewEventDepartmentId] = useState("");
  const [newEventTaggedUsers, setNewEventTaggedUsers] = useState<string[]>([]);
  const [newEventExternalParticipants, setNewEventExternalParticipants] = useState("");
  const [eventType, setEventType] = useState<"event" | "meeting" | "reminder">("event");
  const [isSaving, setIsSaving] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);

  // View event modal state
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<ApiEvent | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [filterType, setFilterType] = useState<string>("all");
  const [filterDept, setFilterDept] = useState<string>("all");

  const handleRSVP = async (status: string) => {
    if (!selectedEvent) return;
    try {
      await api.post(`/events/${selectedEvent.id}/rsvp`, { status });
      toast.success(`RSVP updated to ${status}!`);
      const updatedEvents = events.map((ev) => {
        if (ev.id === selectedEvent.id) {
          const updatedTaggedUsers = ev.tagged_users?.map((u) => {
            if (u.id === user?.id) {
              return { ...u, pivot: { ...u.pivot, status } };
            }
            return u;
          });
          return { ...ev, tagged_users: updatedTaggedUsers };
        }
        return ev;
      });
      setEvents(updatedEvents);
      setSelectedEvent({
        ...selectedEvent,
        tagged_users: selectedEvent.tagged_users?.map((u) =>
          u.id === user?.id ? { ...u, pivot: { ...u.pivot, status } } : u
        ),
      });
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, "Failed to update RSVP"));
    }
  };

  const handleExportICS = async () => {
    if (!selectedEvent) return;
    try {
      const response = await api.get(`/events/${selectedEvent.id}/export`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `event_${selectedEvent.id}.ics`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success("Event exported to calendar!");
    } catch {
      toast.error("Failed to export event");
    }
  };


  const handleDateClick = (arg: { date: Date }) => {
    if (!canManageEvents) return;
    
    const d = arg.date;
    const offset = d.getTimezoneOffset() * 60000;
    const localISOTime = (new Date(d.getTime() - offset)).toISOString().slice(0, -1);
    
    const dateStr = localISOTime.split("T")[0];
    const timeStr = localISOTime.split("T")[1].substring(0, 5);

    // Default end time to 1 hour later
    const startHour = parseInt(timeStr.split(":")[0], 10);
    const endHourStr = String((startHour + 1) % 24).padStart(2, '0');
    const endTimeStr = timeStr === "00:00" ? "10:00" : `${endHourStr}:${timeStr.split(":")[1]}`;

    setNewEventTitle("");
    setNewEventDate(dateStr);
    setNewEventEndDate(dateStr);
    setNewEventTime(timeStr === "00:00" ? "09:00" : timeStr);
    setNewEventEndTime(endTimeStr);
    setNewEventDescription("");
    setNewEventRecurrence("none");
    setNewEventColor("#3b82f6");
    setNewEventDepartmentId("");
    setNewEventTaggedUsers([]);
    setNewEventExternalParticipants("");
    setEventType("event");
    setEditingEventId(null);
    setIsModalOpen(true);
  };

  const handleEditClick = () => {
    if (!selectedEvent) return;
    
    const startObj = new Date(selectedEvent.start_date);
    const endObj = new Date(selectedEvent.end_date);
    
    const year = startObj.getFullYear();
    const month = String(startObj.getMonth() + 1).padStart(2, '0');
    const day = String(startObj.getDate()).padStart(2, '0');
    const hours = String(startObj.getHours()).padStart(2, '0');
    const minutes = String(startObj.getMinutes()).padStart(2, '0');

    const endHours = String(endObj.getHours()).padStart(2, '0');
    const endMinutes = String(endObj.getMinutes()).padStart(2, '0');
    
    setNewEventTitle(selectedEvent.title || "");
    setNewEventDate(`${year}-${month}-${day}`);
      setNewEventEndDate(`${endObj.getFullYear()}-${String(endObj.getMonth() + 1).padStart(2, "0")}-${String(endObj.getDate()).padStart(2, "0")}`);
    setNewEventTime(`${hours}:${minutes}`);
    setNewEventEndTime(`${endHours}:${endMinutes}`);
    setNewEventDescription(selectedEvent.description || "");
    setNewEventRecurrence(selectedEvent.recurrence || "none");
    setNewEventColor(selectedEvent.color || "#3b82f6");
    setNewEventDepartmentId(selectedEvent.department_id || "");
    
    setNewEventTaggedUsers(selectedEvent.tagged_users ? selectedEvent.tagged_users.map((u) => u.id) : []);
    setNewEventExternalParticipants(selectedEvent.external_participants ? selectedEvent.external_participants.join(", ") : "");
    if (selectedEvent.is_reminder) setEventType("reminder");
    else if (selectedEvent.is_meeting) setEventType("meeting");
    else setEventType("event");
    
    setEditingEventId(selectedEvent.id);
    setIsViewModalOpen(false);
    setIsModalOpen(true);
  };

  const handleSaveEvent = async () => {
    if (!newEventTitle || !newEventDate || !newEventTime) {
      toast.error("Please fill in all required fields before saving.");
      return;
    }

    const [year, month, day] = newEventDate.split("-").map(Number);
    const [endYear, endMonth, endDay] = (newEventEndDate || newEventDate).split("-").map(Number);
    
    const [hours, minutes] = newEventTime.split(":").map(Number);
    
    // If end time is not set, default to 1 hour after start
    let endHours = hours + 1;
    let endMinutes = minutes;
    if (newEventEndTime) {
      [endHours, endMinutes] = newEventEndTime.split(":").map(Number);
    }

    const start = new Date(year, month - 1, day, hours, minutes);
    const end = new Date(endYear, endMonth - 1, endDay, endHours, endMinutes);

    if (end < start) {
      toast.error("End date/time must be after or equal to start date/time.");
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        title: newEventTitle,
        description: newEventDescription || null,
        recurrence: newEventRecurrence === "none" ? null : newEventRecurrence,
        color: newEventColor,
        department_id: newEventDepartmentId || null,
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        tagged_users: newEventTaggedUsers,
        external_participants: newEventExternalParticipants
          ? newEventExternalParticipants.split(",").map(e => e.trim()).filter(Boolean)
          : [],
        is_meeting: eventType === "meeting",
        is_reminder: eventType === "reminder",
      };
      
      let response;
      if (editingEventId) {
        response = await api.put(`/events/${editingEventId}`, payload);
      } else {
        response = await api.post("/events", payload);
      }
      
      if (response.data?.status === "success") {
        const e = response.data.data;
        const newEventObj = {
          id: e.id,
          title: e.title,
          start: e.start_date,
          end: e.end_date,
          is_meeting: e.is_meeting,
          is_reminder: e.is_reminder,
          department_id: e.department_id,
          description: e.description,
          tagged_users: e.tagged_users,
          backgroundColor: e.color || "#10b981",
          borderColor: e.color || "#10b981",
        };

        if (editingEventId) {
          setEvents(events.map(ev => ev.id === editingEventId ? newEventObj : ev));
          toast.success("Event updated successfully!");
        } else {
          setEvents([...events, newEventObj]);
          toast.success("Event created successfully!");
        }
        
        setIsModalOpen(false);
        setEditingEventId(null);
      }
    } catch (error: unknown) {
      console.error("Failed to save event", error);
      toast.error(getApiErrorMessage(error, "Failed to save event"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleEventResize = async (arg: { event: CalendarEventApiLike; revert: () => void }) => {
    if (!canManageEvents) {
      arg.revert();
      toast.error("You don't have permission to modify events.");
      return;
    }
    if (!arg.event.start) return;
    try {
      const payload = {
        start_date: arg.event.start.toISOString(),
        end_date: arg.event.end ? arg.event.end.toISOString() : arg.event.start.toISOString(),
      };
      await api.put(`/events/${arg.event.id}`, payload);
      toast.success("Event resized successfully!");

      const newEvents = events.map((e) =>
        e.id === arg.event.id ? { ...e, start: payload.start_date, end: payload.end_date } : e
      );
      setEvents(newEvents);
    } catch (error: unknown) {
      arg.revert();
      toast.error(getApiErrorMessage(error, "Failed to update event"));
    }
  };

  const handleSelect = (arg: { startStr: string; allDay: boolean; start: Date; end: Date }) => {
    if (!canManageEvents) return;
    const startStr = arg.startStr;
    const isAllDay = arg.allDay;
    
    setNewEventTitle("");
    if (isAllDay) {
        setNewEventDate(startStr);
        setNewEventEndDate(startStr);
        setNewEventTime("08:00");
        setNewEventEndTime("17:00");
    } else {
        const startT = new Date(arg.start);
        const endT = new Date(arg.end);
        
        const localStart = new Date(startT.getTime() - startT.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        const localEnd = new Date(endT.getTime() - endT.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        
        setNewEventDate(localStart.split("T")[0]);
        setNewEventEndDate(localEnd.split("T")[0]);
        setNewEventTime(localStart.split("T")[1]);
        setNewEventEndTime(localEnd.split("T")[1]);
    }
    
    setNewEventDescription("");
    setNewEventRecurrence("none");
    setNewEventColor("#3b82f6");
    setNewEventDepartmentId("");
    setNewEventTaggedUsers([]);
    setNewEventExternalParticipants("");
    setEventType("event");
    setEditingEventId(null);
    setIsModalOpen(true);
    calendarRef.current?.getApi().unselect();
  };

  const renderEventContent = (eventInfo: { event: CalendarEventApiLike; timeText: string }) => {
    const isMeeting = eventInfo.event.extendedProps?.is_meeting;
    const isReminder = eventInfo.event.extendedProps?.is_reminder;
    const deptId = eventInfo.event.extendedProps?.department_id;
    const dept = departments.find(d => d.id === deptId)?.name;

    return (
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <div className="flex flex-col w-full h-full p-1 overflow-hidden">
            <div className="flex items-center gap-1 font-semibold text-xs truncate">
              {isMeeting && <Users className="w-3 h-3 flex-shrink-0" />}
              {isReminder && <Clock className="w-3 h-3 flex-shrink-0" />}
              {!isMeeting && !isReminder && <Calendar className="w-3 h-3 flex-shrink-0" />}
              <span className="truncate">{eventInfo.event.title}</span>
            </div>
            {dept && <div className="text-[10px] opacity-80 truncate">{dept}</div>}
            {eventInfo.timeText && <div className="text-[10px] opacity-75">{eventInfo.timeText}</div>}
          </div>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="z-50 max-w-xs rounded-lg bg-black/90 p-3 text-sm text-white shadow-xl dark:bg-white/90 dark:text-black" sideOffset={5}>
             <p className="font-semibold mb-1">{eventInfo.event.title}</p>
             <p className="text-xs opacity-80">{eventInfo.timeText}</p>
             {eventInfo.event.extendedProps?.description && (
                <p className="text-xs mt-2 opacity-90 line-clamp-3">{eventInfo.event.extendedProps.description}</p>
             )}
             <Tooltip.Arrow className="fill-black/90 dark:fill-white/90" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    );
  };
  
  const filteredEvents = events.filter(ev => {
    if (filterType === "meetings" && !ev.is_meeting) return false;
    if (filterType === "reminders" && !ev.is_reminder) return false;
    if (filterType === "events" && (ev.is_meeting || ev.is_reminder)) return false;
    if (filterDept !== "all" && ev.department_id !== filterDept) return false;
    return true;
  });
  
  const upcomingEvents = [...events].filter(ev => new Date(ev.start) > new Date()).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()).slice(0, 5);

  const handleEventDrop = async (arg: { event: CalendarEventApiLike; revert: () => void }) => {
    if (!canManageEvents) {
      arg.revert();
      toast.error("You don't have permission to modify events.");
      return;
    }
    if (!arg.event.start) return;

    try {
      const payload = {
        start_date: arg.event.start.toISOString(),
        end_date: arg.event.end ? arg.event.end.toISOString() : arg.event.start.toISOString(),
      };
      await api.put(`/events/${arg.event.id}`, payload);
      setEvents((prev) =>
        prev.map((e) =>
          e.id === arg.event.id ? { ...e, start: payload.start_date, end: payload.end_date } : e
        )
      );
      toast.success("Event rescheduled successfully!");
    } catch (error: unknown) {
      arg.revert();
      toast.error(getApiErrorMessage(error, "Failed to reschedule event"));
    }
  };

  const handleEventClick = async (arg: { event: CalendarEventApiLike }) => {
    try {
      const response = await api.get(`/events/${arg.event.id}`);
      if (response.data?.status === "success") {
        setSelectedEvent(response.data.data);
      } else {
        setSelectedEvent({
          id: arg.event.id,
          title: arg.event.title,
          start_date: arg.event.startStr,
          end_date: arg.event.endStr,
          is_meeting: arg.event.extendedProps?.is_meeting,
          color: arg.event.backgroundColor,
        });
      }
    } catch {
      setSelectedEvent({
        id: arg.event.id,
        title: arg.event.title,
        start_date: arg.event.startStr,
        end_date: arg.event.endStr,
        is_meeting: arg.event.extendedProps?.is_meeting,
        color: arg.event.backgroundColor,
      });
    }
    setIsViewModalOpen(true);
  };

  const handleDeleteEvent = async () => {
    if (!selectedEvent) return;
    setIsDeleting(true);
    try {
      await api.delete(`/events/${selectedEvent.id}`);
      setEvents((prev) => prev.filter((e) => e.id !== selectedEvent.id));
      setIsViewModalOpen(false);
      setIsConfirmingDelete(false);
      setSelectedEvent(null);
      toast.success("Event deleted successfully!");
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, "Failed to delete event"));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Tooltip.Provider delayDuration={300}>
      <div className="flex flex-col gap-6 w-full h-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <motion.h1 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="text-3xl font-semibold tracking-tight"
          >
            Calendar
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.1 }}
            className="text-muted-foreground"
          >
            Manage department schedules and city events.
          </motion.p>
        </div>
        
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.3, delay: 0.2 }}
        >
          {canManageEvents && (
            <Button 
              className="rounded-xl shadow-md bg-blue-600 hover:bg-blue-700 text-white gap-2"
              onClick={() => handleDateClick({ date: new Date() })}
            >
              <Plus className="w-4 h-4" />
              New Event
            </Button>
          )}
        </motion.div>
      </div>

      
      <div className="flex flex-col lg:flex-row gap-6 items-start w-full">
        <div className="w-full lg:w-64 flex-shrink-0 flex flex-col gap-6">
          <Card className="p-4 border-black/5 dark:border-white/10 bg-white/50 dark:bg-black/20 backdrop-blur-xl shadow-sm rounded-2xl">
            <h3 className="font-semibold mb-4 text-sm tracking-tight flex items-center gap-2">
              <Calendar className="w-4 h-4" /> Filters
            </h3>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Type</Label>
                <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm dark:bg-black">
                  <option value="all">All Events</option>
                  <option value="events">Events</option>
                  <option value="meetings">Meetings</option>
                  <option value="reminders">Reminders</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Department</Label>
                <select value={filterDept} onChange={(e) => setFilterDept(e.target.value)} className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm dark:bg-black">
                  <option value="all">All Departments</option>
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </Card>

          <Card className="p-4 border-black/5 dark:border-white/10 bg-white/50 dark:bg-black/20 backdrop-blur-xl shadow-sm rounded-2xl">
            <h3 className="font-semibold mb-4 text-sm tracking-tight flex items-center gap-2">
              <Clock className="w-4 h-4" /> Upcoming Agenda
            </h3>
            <div className="flex flex-col gap-3">
              {upcomingEvents.length === 0 ? (
                <p className="text-xs text-muted-foreground">No upcoming events.</p>
              ) : (
                upcomingEvents.map(ev => (
                  <div
                    key={ev.id}
                    onClick={() =>
                      handleEventClick({
                        event: {
                          id: ev.id,
                          title: ev.title,
                          startStr: ev.start,
                          endStr: ev.end,
                          backgroundColor: ev.backgroundColor,
                          extendedProps: { is_meeting: ev.is_meeting },
                        },
                      })
                    }
                    className="flex flex-col gap-1 p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer transition-colors border border-transparent hover:border-black/5 dark:hover:border-white/5"
                  >
                    <div className="flex items-center gap-1.5 font-medium text-sm">
                      <div className="w-2 h-2 rounded-full" style={{ backgroundColor: ev.backgroundColor }}></div>
                      <span className="truncate">{ev.title}</span>
                    </div>
                    <span className="text-xs text-muted-foreground pl-3.5">
                      {new Date(ev.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.3 }}
        className="flex-1 w-full min-h-[600px] max-w-full lg:max-w-[calc(100%-17rem)]"
      >
        <Card className="p-4 md:p-6 border-black/5 dark:border-white/10 bg-white/50 dark:bg-black/20 backdrop-blur-3xl shadow-sm rounded-2xl [&_.fc-theme-standard]:border-black/5 dark:[&_.fc-theme-standard]:border-white/5 [&_.fc-col-header-cell]:py-2 [&_.fc-col-header-cell]:font-medium dark:[&_th.fc-col-header-cell]:!bg-transparent dark:[&_.fc-theme-standard_th]:!bg-transparent [&_.fc-day-today]:!bg-blue-500/10 dark:[&_.fc-day-today]:!bg-blue-500/20 overflow-hidden dark:[&_.fc-col-header-cell-cushion]:!text-zinc-100 dark:[&_.fc-daygrid-day-number]:!text-zinc-100 dark:[&_.fc-toolbar-title]:!text-zinc-100 dark:[&_th]:!border-white/5 [&_td.fc-day]:!bg-white/90 dark:[&_td.fc-day]:!bg-white/10 [&_td.fc-day-other]:!bg-black/5 dark:[&_td.fc-day-other]:!bg-transparent [&_.fc-daygrid-day-top]:flex [&_.fc-daygrid-day-top]:justify-end [&_.fc-daygrid-day-top]:p-1 [&_.fc-daygrid-day-events]:p-1 [&_td.fc-day-today]:!bg-blue-500/20 dark:[&_td.fc-day-today]:!bg-blue-500/30 [&_.fc-event]:!border-dashed [&_.fc-event]:!border-2 [&_.fc-event-main]:p-1 [&_.fc-event-main-frame]:!items-start [&_.fc-event-time]:!mr-1 [&_.fc-event-title]:!whitespace-normal [&_.fc-event-title]:!break-words [&_.fc-event-title]:!font-normal">
          {isLoading ? (
            <div className="animate-pulse flex flex-col h-[600px] w-full bg-white dark:bg-black rounded-xl border border-black/5 dark:border-white/5 overflow-hidden">
              {/* Header skeleton */}
              <div className="flex justify-between items-center p-4 border-b border-black/5 dark:border-white/5">
                <div className="flex gap-2">
                  <div className="w-8 h-8 rounded-md bg-black/10 dark:bg-white/10" />
                  <div className="w-8 h-8 rounded-md bg-black/10 dark:bg-white/10" />
                  <div className="w-16 h-8 rounded-md bg-black/10 dark:bg-white/10" />
                </div>
                <div className="w-32 h-8 rounded-md bg-black/10 dark:bg-white/10" />
                <div className="flex gap-1">
                  <div className="w-16 h-8 rounded-md bg-black/10 dark:bg-white/10" />
                  <div className="w-16 h-8 rounded-md bg-black/10 dark:bg-white/10" />
                  <div className="w-16 h-8 rounded-md bg-black/10 dark:bg-white/10" />
                </div>
              </div>
              {/* Grid skeleton */}
              <div className="flex-1 grid grid-cols-7 grid-rows-5 gap-px bg-black/5 dark:bg-white/5 p-px">
                {Array.from({ length: 35 }).map((_, i) => (
                  <div key={i} className="bg-white/50 dark:bg-black/50 p-2">
                    <div className="w-6 h-4 bg-black/10 dark:bg-white/10 rounded ml-auto mb-2" />
                    {i % 7 === 2 && i < 14 && <div className="w-full h-5 bg-blue-500/20 rounded mb-1" />}
                    {i % 7 === 4 && i > 14 && <div className="w-full h-5 bg-purple-500/20 rounded mb-1" />}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <FullCalendar
              ref={calendarRef}
              plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, rrulePlugin]}
              initialView="dayGridMonth"
              headerToolbar={{
                left: "prev,next today",
                center: "title",
                right: "dayGridMonth,timeGridWeek,timeGridDay",
              }}
              events={filteredEvents}
              editable={canManageEvents}
              selectable={true}
              selectMirror={true}
              dayMaxEvents={true}
              weekends={true}
              select={handleSelect}
              eventResize={handleEventResize}
              eventContent={renderEventContent}
              dateClick={handleDateClick}
              eventClick={handleEventClick}
              eventDrop={handleEventDrop}
              height="auto"
              slotMinTime="07:00:00"
              slotMaxTime="21:00:00"
              allDaySlot={false}
              eventTimeFormat={{
                hour: 'numeric',
                minute: '2-digit',
                meridiem: 'short'
              }}
              slotLabelFormat={{
                hour: 'numeric',
                minute: '2-digit',
                meridiem: 'short'
              }}
            />
          )}
        </Card>
      </motion.div>
      </div>

      <Dialog open={isModalOpen} onOpenChange={(open) => { setIsModalOpen(open); if (!open) setEditingEventId(null); }}>
        <DialogContent className="sm:max-w-[800px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingEventId ? "Edit Event" : "Add New Event"}</DialogTitle>
            <DialogDescription>
              {editingEventId ? "Update the details of your event." : "Schedule a new event. Click save when you're done."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label htmlFor="title">
                Title <span className="text-destructive">*</span>
              </Label>
              <Input
                id="title"
                value={newEventTitle}
                onChange={(e) => setNewEventTitle(e.target.value)}
                placeholder="Event title..."
              />
            </div>
            
            <div className="grid gap-2 mt-2 mb-2">
              <Label>Type</Label>
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="event_type"
                    checked={eventType === "event"}
                    onChange={() => setEventType("event")}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="text-sm">Event</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="event_type"
                    checked={eventType === "meeting"}
                    onChange={() => setEventType("meeting")}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="text-sm">Meeting</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="event_type"
                    checked={eventType === "reminder"}
                    onChange={() => setEventType("reminder")}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="text-sm">Reminder</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="grid gap-2 col-span-2">
                <Label htmlFor="date">
                  Start Date <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="date"
                  type="date"
                  value={newEventDate}
                  onChange={(e) => { setNewEventDate(e.target.value); if(!newEventEndDate) setNewEventEndDate(e.target.value); }}
                />
              </div>
              <div className="grid gap-2 col-span-2">
                <Label htmlFor="enddate">
                  End Date
                </Label>
                <Input
                  id="enddate"
                  type="date"
                  value={newEventEndDate}
                  onChange={(e) => setNewEventEndDate(e.target.value)}
                />
              </div>
              <div className="grid gap-2 col-span-2">
                <Label htmlFor="time">
                  Start Time <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="time"
                  type="time"
                  value={newEventTime}
                  onChange={(e) => setNewEventTime(e.target.value)}
                />
              </div>
              <div className="grid gap-2 col-span-2">
                <Label htmlFor="endtime">
                  End Time <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="endtime"
                  type="time"
                  value={newEventEndTime}
                  onChange={(e) => setNewEventEndTime(e.target.value)}
                />
              </div>
            </div>

            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => { setNewEventTime("08:00"); setNewEventEndTime("17:00"); }} className="text-xs">
                Whole Day (8 AM - 5 PM)
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => { setNewEventTime("08:00"); setNewEventEndTime("12:00"); }} className="text-xs">
                Half Day AM (8-12)
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => { setNewEventTime("13:00"); setNewEventEndTime("17:00"); }} className="text-xs">
                Half Day PM (1-5)
              </Button>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="description">
                Description
              </Label>
              <textarea
                id="description"
                value={newEventDescription}
                onChange={(e) => setNewEventDescription(e.target.value)}
                className="flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                placeholder="Event details..."
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="department">
                  Department
                </Label>
                <select
                  id="department"
                  value={newEventDepartmentId}
                  onChange={(e) => setNewEventDepartmentId(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:bg-black"
                >
                  <option value="" className="dark:bg-slate-900">No Department (General)</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id} className="dark:bg-slate-900">{dept.name}</option>
                  ))}
                </select>
              </div>
              
              <div className="grid gap-2">
                <Label htmlFor="recurrence">
                  Recurrence
                </Label>
                <select
                  id="recurrence"
                  value={newEventRecurrence}
                  onChange={(e) => setNewEventRecurrence(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:bg-black"
                >
                  <option value="none" className="dark:bg-slate-900">None</option>
                  <option value="daily" className="dark:bg-slate-900">Daily</option>
                  <option value="weekly" className="dark:bg-slate-900">Weekly</option>
                  <option value="monthly" className="dark:bg-slate-900">Monthly</option>
                </select>
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-4 items-start">
              <div className="grid gap-2">
                <Label>Internal Participants</Label>
                <div className="flex w-full flex-col max-h-[140px] overflow-y-auto rounded-md border border-input bg-transparent p-1 text-sm shadow-sm dark:bg-black/20">
                  {users.map((user) => (
                    <label key={user.id} className="flex items-center gap-2 py-1.5 px-2 cursor-pointer hover:bg-accent hover:text-accent-foreground rounded-sm transition-colors">
                      <input
                        type="checkbox"
                        checked={newEventTaggedUsers.includes(user.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setNewEventTaggedUsers(prev => [...prev, user.id]);
                          } else {
                            setNewEventTaggedUsers(prev => prev.filter(id => id !== user.id));
                          }
                        }}
                        className="w-4 h-4 rounded border-input bg-background accent-blue-600 cursor-pointer flex-shrink-0"
                      />
                      <span className="truncate">{user.first_name} {user.last_name} <span className="text-muted-foreground hidden sm:inline">({user.email})</span></span>
                    </label>
                  ))}
                  {users.length === 0 && (
                    <div className="p-2 text-muted-foreground text-center text-xs">No users available</div>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground leading-tight">Select users from your organization.</p>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="external_participants">
                  External Participants
                </Label>
                <Input
                  id="external_participants"
                  value={newEventExternalParticipants}
                  onChange={(e) => setNewEventExternalParticipants(e.target.value)}
                  placeholder="email1@example.com, email2@example.com"
                />
                <p className="text-[10px] text-muted-foreground leading-tight">Comma-separated email addresses.</p>
                
                <div className="mt-2">
                  <Label htmlFor="color" className="block mb-2">
                    Event Color
                  </Label>
                  <Input
                    id="color"
                    type="color"
                    value={newEventColor}
                    onChange={(e) => setNewEventColor(e.target.value)}
                    className="h-10 w-full px-1 py-1 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setIsModalOpen(false); setEditingEventId(null); }} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              onClick={handleSaveEvent}
              disabled={isSaving}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              {isSaving ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Saving Event...</>
              ) : (
                editingEventId ? "Update Event" : "Save Event"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Event Details Modal */}
      <Dialog open={isViewModalOpen} onOpenChange={setIsViewModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              {selectedEvent?.color && (
                <span
                  className="inline-block w-3 h-3 rounded-full flex-shrink-0"
                  style={{ backgroundColor: selectedEvent.color }}
                />
              )}
              <DialogTitle className="text-xl leading-tight">
                {selectedEvent?.is_meeting && <span className="mr-2 px-2 py-0.5 rounded text-xs bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">Meeting</span>}
                {selectedEvent?.title}
              </DialogTitle>
            </div>
            <DialogDescription>Event details</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 max-h-[60vh] overflow-y-auto pr-2">
            {selectedEvent?.description && (
              <div className="flex gap-3 text-sm">
                <Tag className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                <div className="w-full">
                  <p className="font-medium">Description</p>
                  <p className="text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">{selectedEvent.description}</p>
                </div>
              </div>
            )}

            {(() => {
              if (!selectedEvent?.start_date || !selectedEvent?.end_date) return null;
              const start = new Date(selectedEvent.start_date);
              const end = new Date(selectedEvent.end_date);
              
              const startDateStr = start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
              const endDateStr = end.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
              const startTimeStr = start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
              const endTimeStr = end.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

              return (
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex gap-3 text-sm">
                    <Calendar className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="font-medium">Date</p>
                      <p className="text-muted-foreground">
                        {startDateStr === endDateStr ? startDateStr : `${startDateStr} to ${endDateStr}`}
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex gap-3 text-sm">
                    <Clock className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="font-medium">Time</p>
                      <p className="text-muted-foreground">
                        {startTimeStr} - {endTimeStr}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {selectedEvent?.recurrence && selectedEvent.recurrence !== "none" && (
              <div className="flex gap-3 text-sm">
                <RefreshCw className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                <div>
                  <p className="font-medium">Recurrence</p>
                  <p className="text-muted-foreground capitalize">{selectedEvent.recurrence}</p>
                </div>
              </div>
            )}

            {selectedEvent?.department_id && (
              <div className="flex gap-3 text-sm">
                <Building2 className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                <div>
                  <p className="font-medium">Department</p>
                  <p className="text-muted-foreground">
                    {departments.find((d) => d.id === selectedEvent.department_id)?.name || selectedEvent.department_id}
                  </p>
                </div>
              </div>
            )}

            
            {selectedEvent?.tagged_users && selectedEvent.tagged_users.length > 0 && (
                <div className="flex gap-3 text-sm border-t pt-4 mt-2 border-black/5 dark:border-white/10">
                  <UserCheck className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                  <div className="w-full">
                    <p className="font-medium mb-2">My RSVP</p>
                    {(() => {
                      const myTag = selectedEvent.tagged_users.find((u) => u.id === user?.id);
                      if (!myTag) return <p className="text-xs text-muted-foreground">You are not invited.</p>;
                      
                      const status = myTag.pivot?.status || 'pending';
                      return (
                        <div className="flex items-center gap-2">
                          <Button size="sm" variant={status === 'going' ? 'default' : 'outline'} className={status === 'going' ? 'bg-green-600 hover:bg-green-700 text-white' : ''} onClick={() => handleRSVP('going')}>
                            <CheckCircle className="w-4 h-4 mr-2" /> Going
                          </Button>
                          <Button size="sm" variant={status === 'declined' ? 'default' : 'outline'} className={status === 'declined' ? 'bg-red-600 hover:bg-red-700 text-white' : ''} onClick={() => handleRSVP('declined')}>
                            <XCircle className="w-4 h-4 mr-2" /> Declined
                          </Button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
            )}

            {((selectedEvent?.tagged_users && selectedEvent.tagged_users.length > 0) || (selectedEvent?.external_participants && selectedEvent.external_participants.length > 0)) && (
              <div className="flex gap-3 text-sm border-t pt-4 mt-2 border-black/5 dark:border-white/10">
                <Tag className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                <div className="w-full">
                  <p className="font-medium mb-2">Participants (Invited Users)</p>
                  
                  {selectedEvent?.tagged_users && selectedEvent.tagged_users.length > 0 && (
                    <div className="mb-3">
                      <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1.5 font-semibold">Internal Users</p>
                      <div className="flex flex-col gap-1.5">
                        {selectedEvent.tagged_users.map((taggedUser) => (
                          <div key={taggedUser.id} className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 flex items-center justify-center text-xs font-medium">
                              {taggedUser.first_name?.charAt(0)}{taggedUser.last_name?.charAt(0)}
                            </div>
                            <span className="text-sm flex-1">{taggedUser.first_name} {taggedUser.last_name}</span>
                            {taggedUser.pivot?.status === 'going' && <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">Going</span>}
                            {taggedUser.pivot?.status === 'declined' && <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">Declined</span>}
                            {(taggedUser.pivot?.status === 'pending' || !taggedUser.pivot?.status) && <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400">Pending</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedEvent?.external_participants && selectedEvent.external_participants.length > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1.5 font-semibold">External Guests</p>
                      <div className="flex flex-col gap-1.5">
                        {selectedEvent.external_participants.map((email: string, idx: number) => (
                          <div key={idx} className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 flex items-center justify-center text-xs font-medium">
                              @
                            </div>
                            <span className="text-sm">{email}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="sm:justify-end gap-2">
            {!canManageEvents ? (
              <Button variant="outline" onClick={() => setIsViewModalOpen(false)}>Close</Button>
            ) : isConfirmingDelete ? (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <Button variant="outline" onClick={() => setIsConfirmingDelete(false)} disabled={isDeleting}>Cancel</Button>
                <Button variant="destructive" onClick={handleDeleteEvent} disabled={isDeleting}>
                  {isDeleting ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Deleting...</>
                  ) : (
                    "Yes, Delete Event"
                  )}
                </Button>
              </div>
            ) : (
              <>
                <Button variant="outline" onClick={handleExportICS} className="gap-2"><FileDown className="w-4 h-4" /> Export (.ics)</Button>
                <Button variant="outline" onClick={handleEditClick} className="gap-2">
                  <Edit className="w-4 h-4" />
                  Edit
                </Button>
                <Button variant="destructive" onClick={() => setIsConfirmingDelete(true)} className="gap-2">
                  <Trash2 className="w-4 h-4" />
                  Delete
                </Button>
                <Button variant="outline" onClick={() => setIsViewModalOpen(false)}>Close</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </div>
    </Tooltip.Provider>
  );
}
