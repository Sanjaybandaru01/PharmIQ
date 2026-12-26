"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  FileUp,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

export default function HomePage() {
  const router = useRouter();
  const [query, setQuery] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const target = query.trim()
      ? `/patient/medicines?q=${encodeURIComponent(query.trim())}`
      : "/patient/medicines";
    router.push(target);
  };

  return (
    <div className="flex flex-col">
      {/* Hero Section */}
      <section className="pharmiq-gradient-hero text-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-20">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-[#EAF7F2]">
                <Sparkles className="w-3.5 h-3.5 text-[#9CE8D7]" />
                AI Prescription Extraction • Verified Pharmacy Inventory
              </div>

              <h1 className="font-heading text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
                Your Prescription. Smarter Medicine Discovery.
              </h1>

              <p className="text-base sm:text-lg text-[#EAF7F2]/90 max-w-2xl leading-relaxed">
                Scan your prescription or search medicines directly to compare verified brands, prices, and real nearby pharmacy availability.
              </p>

              {/* Prominent Search Bar */}
              <form
                onSubmit={handleSearch}
                className="flex flex-col sm:flex-row gap-2.5 rounded-2xl bg-white p-2 shadow-xl max-w-2xl"
              >
                <div className="flex flex-1 items-center gap-2.5 px-3 py-2">
                  <Search className="w-5 h-5 text-[#70817E] shrink-0" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search medicine name, brand or composition..."
                    className="w-full text-sm text-[#172B2B] placeholder-[#70817E] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="pharmiq-gradient-primary rounded-xl px-5 py-3 text-sm font-semibold text-white hover:opacity-95 transition shrink-0"
                >
                  Search Medicines
                </button>
              </form>

              {/* Two Primary Workflows */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/patient/prescriptions"
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#123D46] shadow-md hover:bg-[#EAF7F2] transition"
                >
                  <FileUp className="w-4 h-4 text-[#159B75]" />
                  Upload Prescription
                </Link>
                <Link
                  href="/patient/medicines"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-5 py-3 text-sm font-semibold text-white hover:bg-white/20 transition"
                >
                  Find Medicines
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl bg-white/95 text-[#172B2B] p-6 shadow-2xl space-y-4">
                <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
                  <span className="font-heading font-bold text-sm text-[#123D46]">
                    Clinical Accuracy & Transparency
                  </span>
                  <span className="rounded-full bg-[#EAF7F2] px-2.5 py-0.5 text-xs font-semibold text-[#21865A]">
                    Verified Data
                  </span>
                </div>
                <div className="space-y-3 text-sm">
                  <div className="flex items-start gap-3 rounded-xl bg-[#F6FAF9] p-3">
                    <CheckCircle2 className="w-5 h-5 text-[#159B75] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Patient-Verified OCR Extraction</p>
                      <p className="text-xs text-[#70817E]">
                        Uncertain prescription entries are clearly flagged for review—never guessed or altered automatically.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 rounded-xl bg-[#F6FAF9] p-3">
                    <Store className="w-5 h-5 text-[#159B75] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Honest Stock Freshness</p>
                      <p className="text-xs text-[#70817E]">
                        Clearly distinguishes POS-synchronised, Owner-confirmed, and Stale pharmacy inventory.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 rounded-xl bg-[#F6FAF9] p-3">
                    <Lock className="w-5 h-5 text-[#159B75] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Pharmacist Dispensing Authority</p>
                      <p className="text-xs text-[#70817E]">
                        PHARMIQ helps you discover availability; licensed pharmacists always verify prescriptions in person.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Two Simple Ways to Discover */}
      <section className="mx-auto max-w-7xl w-full px-4 py-12 sm:px-6 space-y-10">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="pharmiq-card p-6 space-y-3">
            <span className="inline-block rounded-lg bg-[#EAF7F2] px-2.5 py-1 text-xs font-bold text-[#159B75]">
              OPTION A
            </span>
            <h2 className="font-heading text-xl font-bold text-[#123D46]">Upload Prescription</h2>
            <p className="text-sm text-[#70817E]">
              Upload an image or PDF. Review and confirm or edit the extracted medicines, then immediately see nearby pharmacy availability and prices.
            </p>
            <Link
              href="/patient/prescriptions"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#159B75] hover:underline"
            >
              Upload Prescription →
            </Link>
          </div>

          <div className="pharmiq-card p-6 space-y-3">
            <span className="inline-block rounded-lg bg-[#EAF7F2] px-2.5 py-1 text-xs font-bold text-[#159B75]">
              OPTION B
            </span>
            <h2 className="font-heading text-xl font-bold text-[#123D46]">Manual Medicine Search</h2>
            <p className="text-sm text-[#70817E]">
              Search any medicine name, brand, or active ingredient without uploading a prescription. Filter results by price, distance, and stock status.
            </p>
            <Link
              href="/patient/medicines"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#159B75] hover:underline"
            >
              Search Medicines →
            </Link>
          </div>
        </div>

        {/* Trust & Safety */}
        <div className="pharmiq-card p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF7F2] px-3 py-1 text-xs font-semibold text-[#21865A]">
              <ShieldCheck className="w-4 h-4" /> Clinical & Data Safeguards
            </span>
            <h2 className="font-heading text-2xl font-bold text-[#123D46]">
              Accurate Discovery Without Guesswork
            </h2>
            <p className="text-sm text-[#70817E] leading-relaxed">
              PHARMIQ matches medicines strictly against a verified formulation catalogue (active ingredient, strength, dosage form, and release mechanism) and never fabricates pharmacy availability, prices, or distances.
            </p>
          </div>
          <Link
            href="/register"
            className="pharmiq-gradient-primary rounded-xl px-5 py-3 text-sm font-bold text-white shrink-0"
          >
            Create Free Account
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#123D46]/10 bg-white mt-auto">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 flex flex-col md:flex-row justify-between gap-6">
          <div className="space-y-2 max-w-sm">
            <BrandLogo size="sm" />
            <p className="text-xs text-[#70817E]">
              AI-powered medicine discovery and nearby pharmacy price comparison platform.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-8 text-xs">
            <div className="space-y-2">
              <p className="font-bold text-[#123D46]">Patients</p>
              <Link href="/patient/prescriptions" className="block text-[#70817E] hover:text-[#159B75]">Upload Prescription</Link>
              <Link href="/patient/medicines" className="block text-[#70817E] hover:text-[#159B75]">Search Medicines</Link>
              <Link href="/patient/profile" className="block text-[#70817E] hover:text-[#159B75]">Profile</Link>
            </div>
            <div className="space-y-2">
              <p className="font-bold text-[#123D46]">Portals</p>
              <Link href="/pharmacy/register" className="block text-[#70817E] hover:text-[#159B75]">Register Pharmacy</Link>
              <Link href="/pharmacy/dashboard" className="block text-[#70817E] hover:text-[#159B75]">Pharmacy Dashboard</Link>
              <Link href="/admin/dashboard" className="block text-[#70817E] hover:text-[#159B75]">Admin Control Centre</Link>
            </div>
            <div className="space-y-2">
              <p className="font-bold text-[#123D46]">Support</p>
              <span className="block text-[#70817E]">support@pharmiq.in</span>
              <span className="block text-[#70817E]">Privacy & Consent</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
