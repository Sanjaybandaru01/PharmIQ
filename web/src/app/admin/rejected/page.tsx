"use client";

import React from "react";
import { AdminPharmacyDirectory } from "@/components/admin/AdminPharmacyDirectory";

export default function AdminRejectedPharmaciesPage() {
  return (
    <AdminPharmacyDirectory
      mode="REJECTED"
      title="Rejected Applications"
      subtitle="Pharmacy applications rejected with recorded reviewer notes awaiting owner resubmission."
    />
  );
}
