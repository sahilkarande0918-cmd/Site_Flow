"use client";
import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button, Empty } from "@/components/ui";

export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="rounded-card bg-card">
      <Empty icon={TriangleAlert} title="This screen could not be loaded" action={<Button onClick={reset}>Try again</Button>}>
        Your data is safe. If this keeps happening, tell your administrator{error.digest ? ` and mention ${error.digest}` : ""}.
      </Empty>
    </div>
  );
}
