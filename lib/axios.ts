import axios from "axios";
import { useAuthStore } from "@/store/auth-store";

const defaultBackendOrigin =
  process.env.NODE_ENV === "production"
    ? "https://surisync-backend.onrender.com"
    : "http://127.0.0.1:8000";

// Use an environment variable for the backend API URL, or fallback based on environment
const baseURL = process.env.NEXT_PUBLIC_API_URL || `${defaultBackendOrigin}/api/v1`;

export const getAppUrl = () => {
  return process.env.NEXT_PUBLIC_BACKEND_URL || defaultBackendOrigin;
};

export const api = axios.create({
  baseURL,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

let isRedirectingToLogin = false;

// Request interceptor for API calls
api.interceptors.request.use(
  (config) => {
    const token = useAuthStore.getState().token;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor for API calls
api.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      if (!originalRequest.url?.includes("/login") && !originalRequest.url?.includes("/register")) {
        useAuthStore.getState().logout();
        if (typeof window !== "undefined" && !isRedirectingToLogin && window.location.pathname !== "/login") {
          isRedirectingToLogin = true;
          window.location.href = "/login";
        }
      }
    }
    return Promise.reject(error);
  }
);
