"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, KeyRound, ShieldCheck, UserPlus } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { AuthUser, useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";

export default function LoginPage() {
  const { login, setSessionFromTokenResponse } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // First-run Admin initialization check (hidden permanently once an Admin exists)
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [setupEnabled, setSetupEnabled] = useState<boolean>(false);
  const [setupToken, setSetupToken] = useState("");
  const [adminForm, setAdminForm] = useState({
    full_name: "",
    email: "",
    mobile_number: "",
    password: "",
  });
  const [creatingAdmin, setCreatingAdmin] = useState(false);

  // Forgot password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState("");
  const [resetOtp, setResetOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpPreview, setOtpPreview] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ has_admin: boolean; setup_enabled?: boolean }>("/auth/system-status", { skipAuth: true })
      .then((res) => {
        setHasAdmin(Boolean(res.has_admin));
        setSetupEnabled(Boolean(res.setup_enabled));
      })
      .catch(() => {
        setHasAdmin(true);
        setSetupEnabled(false);
      });
  }, []);

  const routeByRole = (role: string) => {
    if (role === "PHARMACY_OWNER") router.push("/pharmacy/dashboard");
    else if (role === "ADMIN") router.push("/admin/dashboard");
    else router.push("/patient/dashboard");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const user = await login(identifier, password);
      showToast("Signed in", `Welcome back, ${user.full_name}`, "success");
      routeByRole(user.role);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to sign in.";
      showToast("Authentication failed", msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingAdmin(true);
    try {
      const data = await apiFetch<{
        access_token: string;
        refresh_token: string;
        user: AuthUser;
      }>("/auth/setup-admin", {
        method: "POST",
        skipAuth: true,
        headers: {
          "X-Admin-Setup-Token": setupToken,
        },
        body: JSON.stringify(adminForm),
      });
      setSetupToken("");
      setSessionFromTokenResponse(data);
      setHasAdmin(true);
      setSetupEnabled(false);
      showToast("Administrator Configured", "Welcome to the PHARMIQ Admin Control Centre.", "success");
      router.push("/admin/dashboard");
    } catch (err) {
      showToast("Setup failed", err instanceof ApiError ? err.message : "Unable to configure admin.", "error");
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string; demo_otp_hint?: string }>("/auth/forgot-password", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ target: resetTarget }),
      });
      setOtpRequested(true);
      setOtpPreview(res.demo_otp_hint || null);
      showToast("Reset OTP sent", res.message, "info");
    } catch (err) {
      showToast("Error", err instanceof ApiError ? err.message : "Unable to request OTP.", "error");
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/auth/reset-password", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ target: resetTarget, otp_code: resetOtp, new_password: newPassword }),
      });
      showToast("Password updated", "You can now sign in with your new password.", "success");
      setForgotOpen(false);
      setOtpRequested(false);
    } catch (err) {
      showToast("Reset failed", err instanceof ApiError ? err.message : "Invalid OTP.", "error");
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 grid gap-8 lg:grid-cols-12 items-start">
      <div className="lg:col-span-7 pharmiq-card p-7 sm:p-9">
        <BrandLogo size="md" />
        <h1 className="font-heading text-2xl font-bold text-[#123D46] mt-5">
          Sign in to PHARMIQ
        </h1>
        <p className="text-sm text-[#70817E] mt-1">
          Access your Patient, Pharmacy Owner, or Admin workspace securely.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#172B2B] mb-1.5">
              Email or Mobile Number
            </label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="you@example.com or +919876543210"
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-4 py-2.5 text-sm outline-none focus:border-[#159B75] focus:bg-white"
            />
          </div>
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="block text-xs font-semibold text-[#172B2B]">Password</label>
              <button
                type="button"
                onClick={() => setForgotOpen(!forgotOpen)}
                className="text-xs font-semibold text-[#159B75] hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-4 py-2.5 text-sm outline-none focus:border-[#159B75] focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full pharmiq-gradient-primary rounded-xl py-3 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 transition"
          >
            {submitting ? "Signing in..." : "Sign In"}
          </button>
        </form>

        {forgotOpen && (
          <div className="mt-6 rounded-2xl border border-[#159B75]/25 bg-[#EAF7F2]/60 p-4 space-y-3">
            <h2 className="font-heading text-sm font-bold text-[#123D46] flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#159B75]" /> Password Reset via OTP
            </h2>
            {!otpRequested ? (
              <form onSubmit={handleForgotRequest} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={resetTarget}
                  onChange={(e) => setResetTarget(e.target.value)}
                  placeholder="Registered email"
                  className="flex-1 rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#123D46] px-4 py-2 text-xs font-semibold text-white"
                >
                  Send OTP
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetSubmit} className="space-y-2">
                {otpPreview && (
                  <p className="text-xs font-semibold text-[#21865A]">
                    Verification Code (Dev SMS Fallback): <span className="font-mono">{otpPreview}</span>
                  </p>
                )}
                <input
                  type="text"
                  required
                  value={resetOtp}
                  onChange={(e) => setResetOtp(e.target.value)}
                  placeholder="6-digit OTP"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#159B75] px-4 py-2 text-xs font-semibold text-white"
                >
                  Update Password
                </button>
              </form>
            )}
          </div>
        )}

        <p className="mt-6 text-center text-xs text-[#70817E]">
          New to PHARMIQ?{" "}
          <Link href="/register" className="font-semibold text-[#159B75] hover:underline">
            Create an account
          </Link>
        </p>
      </div>

      {/* Right Column: Initial Admin Setup (only before first admin exists) or Real Account Portals */}
      <div className="lg:col-span-5 pharmiq-card p-6 space-y-4 bg-[#EAF7F2]/50">
        {!hasAdmin ? (
          <>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#159B75]" />
              <h2 className="font-heading text-base font-bold text-[#123D46]">
                Initial Platform Admin Setup
              </h2>
            </div>
            <p className="text-xs text-[#70817E]">
              {setupEnabled
                ? "No administrator account exists yet. Enter the server-side ADMIN_SETUP_TOKEN and primary Admin details below."
                : "Initial administrator setup is locked until ADMIN_SETUP_TOKEN is configured in backend environment settings."}
            </p>
            {setupEnabled && (
            <form onSubmit={handleAdminBootstrap} className="space-y-3 text-xs">
              <input
                type="password"
                required
                autoComplete="off"
                value={setupToken}
                onChange={(e) => setSetupToken(e.target.value)}
                placeholder="Server Admin Setup Token"
                className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2"
              />
              <input
                type="text"
                required
                value={adminForm.full_name}
                onChange={(e) => setAdminForm({ ...adminForm, full_name: e.target.value })}
                placeholder="Administrator full name"
                className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2"
              />
              <input
                type="email"
                required
                value={adminForm.email}
                onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                placeholder="Admin email address"
                className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2"
              />
              <input
                type="tel"
                required
                value={adminForm.mobile_number}
                onChange={(e) => setAdminForm({ ...adminForm, mobile_number: e.target.value })}
                placeholder="+919876543210"
                className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2"
              />
              <input
                type="password"
                required
                minLength={8}
                value={adminForm.password}
                onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                placeholder="Strong password (min 8 chars)"
                className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2"
              />
              <button
                type="submit"
                disabled={creatingAdmin}
                className="w-full pharmiq-gradient-primary rounded-xl py-2.5 text-xs font-bold text-white"
              >
                {creatingAdmin ? "Configuring Admin..." : "Initialize Admin Account"}
              </button>
            </form>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#159B75]" />
              <h2 className="font-heading text-base font-bold text-[#123D46]">
                Get Started on PHARMIQ
              </h2>
            </div>
            <p className="text-xs text-[#70817E]">
              Register a real Patient or Pharmacy Owner account to discover medicines, manage live stock, and generate pharmacy bills.
            </p>
            <div className="space-y-3">
              <Link
                href="/register"
                className="block rounded-2xl border border-[#123D46]/10 bg-white p-4 hover:border-[#159B75] hover:shadow-md transition"
              >
                <div className="flex items-center justify-between">
                  <span className="font-heading font-bold text-sm text-[#123D46] flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-[#159B75]" /> Patient Registration
                  </span>
                  <ArrowRight className="w-4 h-4 text-[#159B75]" />
                </div>
                <p className="text-xs text-[#70817E] mt-1">
                  Scan prescriptions, detect your live location, and navigate to nearby stocked pharmacies.
                </p>
              </Link>
              <Link
                href="/register"
                className="block rounded-2xl border border-[#123D46]/10 bg-white p-4 hover:border-[#159B75] hover:shadow-md transition"
              >
                <div className="flex items-center justify-between">
                  <span className="font-heading font-bold text-sm text-[#123D46] flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#159B75]" /> Pharmacy Owner Onboarding
                  </span>
                  <ArrowRight className="w-4 h-4 text-[#159B75]" />
                </div>
                <p className="text-xs text-[#70817E] mt-1">
                  Submit drug licence verification, publish live inventory, run billing, and track sales analytics.
                </p>
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
