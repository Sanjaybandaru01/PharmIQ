"use client";

import React from "react";
import { AdminPharmacyDirectory } from "@/components/admin/AdminPharmacyDirectory";

export default function AdminApprovedPharmaciesPage() {
  return (
    <AdminPharmacyDirectory
      mode="APPROVED"
      title="Approved Pharmacies"
      subtitle="Pharmacies legally verified by an authorised administrator and live for patient discovery."
    />
  );
}
