"use client";

import React from "react";
import { useAppState } from "@/lib/design-context";
import { StaffView } from "@/components/staff-view";

export default function DashboardStampPage() {
  const { activeBusiness } = useAppState();
  return <StaffView business={activeBusiness} embedded />;
}
