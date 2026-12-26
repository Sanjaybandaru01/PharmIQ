import React from "react";

interface BrandLogoProps {
  variant?: "dark" | "light";
  size?: "sm" | "md" | "lg";
}

export function BrandLogo({ variant = "dark", size = "md" }: BrandLogoProps) {
  const dims = size === "sm" ? 30 : size === "lg" ? 42 : 36;
  const textSize = size === "sm" ? "text-lg" : size === "lg" ? "text-2xl" : "text-xl";
  const mainColor = variant === "light" ? "text-white" : "text-[#123D46]";
  const iqColor = variant === "light" ? "text-[#9CE8D7]" : "text-[#159B75]";

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={dims}
        height={dims}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="pharmiqMarkGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop stopColor="#123D46" />
            <stop offset="0.55" stopColor="#159B75" />
            <stop offset="1" stopColor="#27B6A0" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#pharmiqMarkGrad)" />
        {/* Minimal hexagonal molecular pharmacy cross + IQ pulse */}
        <path
          d="M20 9.5V16.5M20 23.5V30.5M9.5 20H15L17.5 16L21.5 24L24.5 20H30.5"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="29.5" cy="11.5" r="2.2" fill="#EAF7F2" />
      </svg>
      <span className={`font-heading font-extrabold tracking-tight ${textSize} ${mainColor}`}>
        PHARM<span className={iqColor}>IQ</span>
      </span>
    </div>
  );
}
