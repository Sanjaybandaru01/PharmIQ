"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Smartphone } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAuth, AuthUser } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";

export default function RegisterPage() {
  const { location, setSessionFromTokenResponse } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [role, setRole] = useState<"PATIENT" | "PHARMACY_OWNER">("PATIENT");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // OTP Verification UI step
  const [step, setStep] = useState<"form" | "otp">("form");
  const [otpCode, setOtpCode] = useState("");
  const [demoOtpHint, setDemoOtpHint] = useState<string | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentAccepted) {
      showToast("Consent required", "Please accept the Terms and Privacy Policy.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      const data = await apiFetch<{
        access_token: string;
        refresh_token: string;
        user: AuthUser;
        demo_otp_hint?: string;
      }>("/auth/register", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({
          full_name: fullName,
          email,
          mobile_number: mobile,
          password,
          role,
          consent_accepted: consentAccepted,
          default_city: location.city || undefined,
        }),
      });
      setSessionFromTokenResponse(data);
      setDemoOtpHint(data.demo_otp_hint || null);
      setStep("otp");
      showToast("Account created", "Please verify your mobile OTP to complete setup.", "success");
    } catch (err) {
      showToast("Registration failed", err instanceof ApiError ? err.message : "Error creating account.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/auth/verify-otp", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ target: mobile, otp_code: otpCode, purpose: "REGISTER" }),
      });
      showToast("Mobile verified", "Welcome to PHARMIQ!", "success");
      router.push(role === "PHARMACY_OWNER" ? "/pharmacy/register" : "/patient/dashboard");
    } catch (err) {
      showToast("OTP failed", err instanceof ApiError ? err.message : "Invalid code.", "error");
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
      <div className="pharmiq-card p-7 sm:p-9">
        <BrandLogo size="md" />
        <h1 className="font-heading text-2xl font-bold text-[#123D46] mt-5">
          {step === "form" ? "Create your PHARMIQ account" : "Verify your mobile number"}
        </h1>

        {step === "form" ? (
          <form onSubmit={handleRegister} className="mt-6 space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { key: "PATIENT", label: "Patient", sub: "Scan Rx & compare" },
                { key: "PHARMACY_OWNER", label: "Pharmacy Owner", sub: "Manage stock & orders" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRole(opt.key as "PATIENT" | "PHARMACY_OWNER")}
                  className={`rounded-xl border p-3 text-left transition ${
                    role === opt.key
                      ? "border-[#159B75] bg-[#EAF7F2] text-[#123D46]"
                      : "border-[#123D46]/15 bg-[#F6FAF9] text-[#70817E]"
                  }`}
                >
                  <p className="font-heading text-sm font-bold">{opt.label}</p>
                  <p className="text-[11px]">{opt.sub}</p>
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-4 py-2.5 text-sm outline-none focus:border-[#159B75] focus:bg-white"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Mobile Number</label>
                <input
                  type="tel"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+919876543210"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-4 py-2.5 text-sm outline-none focus:border-[#159B75] focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="aarav@example.com"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-4 py-2.5 text-sm outline-none focus:border-[#159B75] focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-4 py-2.5 text-sm outline-none focus:border-[#159B75] focus:bg-white"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-[#70817E] cursor-pointer">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 rounded border-[#159B75] text-[#159B75]"
              />
              <span>
                I agree to PHARMIQ&apos;s Terms of Service and Privacy Policy, and consent to secure processing of my account and prescription data under applicable Indian data protection standards.
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full pharmiq-gradient-primary rounded-xl py-3 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
            >
              {submitting ? "Creating account..." : "Create Account & Send OTP"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
            <div className="rounded-xl bg-[#EAF7F2] p-4 flex items-start gap-3 text-xs text-[#123D46]">
              <Smartphone className="w-5 h-5 text-[#159B75] shrink-0" />
              <div>
                <p className="font-semibold">OTP dispatched to {mobile}</p>
                {demoOtpHint && (
                  <p className="mt-1 font-mono font-bold text-[#21865A]">
                    Verification Code (Dev SMS Fallback): {demoOtpHint}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">6-Digit OTP Code</label>
              <input
                type="text"
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="Enter OTP"
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-4 py-2.5 text-sm tracking-widest font-mono outline-none focus:border-[#159B75]"
              />
            </div>

            <div className="flex gap-3">
              <button
                type="submit"
                className="flex-1 pharmiq-gradient-primary rounded-xl py-3 text-sm font-bold text-white inline-flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" /> Verify & Continue
              </button>
              <button
                type="button"
                onClick={() => router.push(role === "PHARMACY_OWNER" ? "/pharmacy/register" : "/patient/dashboard")}
                className="rounded-xl border border-[#123D46]/15 px-4 py-3 text-xs font-semibold text-[#70817E] hover:bg-[#F6FAF9]"
              >
                Skip for now
              </button>
            </div>
          </form>
        )}

        <p className="mt-6 text-center text-xs text-[#70817E]">
          Already registered?{" "}
          <Link href="/login" className="font-semibold text-[#159B75] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
