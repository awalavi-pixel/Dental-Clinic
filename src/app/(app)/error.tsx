"use client";
import { ErrorMessage, type ErrorPageProps } from "@/components/error-message";

export default function AppError(props: ErrorPageProps) {
  return <ErrorMessage {...props} />;
}
