"use client";

import React from "react";
import { AdminPharmacyDirectory } from "@/components/admin/AdminPharmacyDirectory";

export default function AdminAllPharmaciesPage() {
  return (
    <AdminPharmacyDirectory
      mode="ALL"
      title="All Registered Pharmacies"
      subtitle="Search and filter every pharmacy registered across PHARMIQ by verification status and area."
    />
  );
}
