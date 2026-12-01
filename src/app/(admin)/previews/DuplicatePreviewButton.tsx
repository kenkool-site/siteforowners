"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function DuplicatePreviewButton({
  slug,
  appearance = "list",
}: {
  slug: string;
  appearance?: "list" | "editor";
}) {
  const router = useRouter();
  const [working, setWorking] = useState(false);

  const handleDuplicate = async () => {
    if (!confirm("Create a copy of this preview? The original and its live demo stay as they are. The copy is not live until you click Go live.")) {
      return;
    }
    setWorking(true);
    try {
      const res = await fetch("/api/admin/duplicate-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(typeof data.error === "string" ? data.error : "Failed to duplicate");
        return;
      }
      if (typeof data.slug !== "string" || !data.slug) {
        alert("Failed to duplicate");
        return;
      }
      router.push(`/previews/${data.slug}/edit`);
      router.refresh();
    } catch {
      alert("Failed to duplicate");
    } finally {
      setWorking(false);
    }
  };

  if (appearance === "editor") {
    return (
      <Button
        type="button"
        onClick={handleDuplicate}
        disabled={working}
        variant="outline"
        className="border-gray-300 text-gray-700 hover:bg-gray-50"
      >
        {working ? "Duplicating..." : "Duplicate"}
      </Button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleDuplicate}
      disabled={working}
      className="rounded-lg border px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50"
    >
      {working ? "..." : "Duplicate"}
    </button>
  );
}
