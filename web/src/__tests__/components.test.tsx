import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BrandLogo } from "@/components/BrandLogo";
import { StatusBadge } from "@/components/ui/StatusBadge";
import HomePage from "@/app/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    location: { label: "Set Location", city: "", lat: null, lng: null, source: "unset" },
    detectingLocation: false,
    setLocation: vi.fn(),
    detectCurrentLocation: vi.fn(),
  }),
}));

describe("PHARMIQ Web UI Components", () => {
  it("renders BrandLogo wordmark", () => {
    render(<BrandLogo />);
    expect(screen.getByText(/PHARM/i)).toBeInTheDocument();
    expect(screen.getByText(/IQ/i)).toBeInTheDocument();
  });

  it("renders StatusBadge formatting underscores cleanly", () => {
    render(<StatusBadge label="POS_SYNCHRONISED" />);
    expect(screen.getByText("POS SYNCHRONISED")).toBeInTheDocument();
  });

  it("renders HomePage with discovery workflows and zero reservation links", () => {
    render(<HomePage />);
    expect(
      screen.getByText("Your Prescription. Smarter Medicine Discovery.")
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Search medicine name, brand or composition...")
    ).toBeInTheDocument();
    expect(screen.getAllByText("Upload Prescription").length).toBeGreaterThan(0);
    expect(screen.getByText("Find Medicines")).toBeInTheDocument();
    expect(screen.queryByText(/reserve/i)).not.toBeInTheDocument();
  });
});
