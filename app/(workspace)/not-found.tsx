import { SearchX } from "lucide-react";
import { Empty, LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="rounded-card bg-card">
      <Empty icon={SearchX} title="Not found, or not shared with you" action={<LinkButton href="/overview">Back to overview</LinkButton>}>
        Drawings, queries and files open only for the people they concern. Ask the Project Manager if you need access.
      </Empty>
    </div>
  );
}
