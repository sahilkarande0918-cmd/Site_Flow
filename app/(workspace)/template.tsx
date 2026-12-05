import type { ReactNode } from "react";

/** Re-mounted on every navigation, which gives each page a short fade-in. */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="animate-fade">{children}</div>;
}
